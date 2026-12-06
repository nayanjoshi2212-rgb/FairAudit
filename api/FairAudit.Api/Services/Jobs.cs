using FairAudit.Api.Data;
using FairAudit.Api.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace FairAudit.Api.Services;

public class RetentionOptions
{
    /// <summary>Masked/derived copies are deleted this many days after creation.</summary>
    public int MaskedDays { get; set; } = 30;
    /// <summary>Original uploads are deleted after this many days. 0 = keep until deleted by the owner/admin.</summary>
    public int OriginalDays { get; set; } = 0;
    public int IntervalMinutes { get; set; } = 60;
}

/// <summary>Raises expiry notifications. Safe to run repeatedly: notifications are de-duplicated.</summary>
public class SubscriptionMonitor(AppDbContext db, Notifier notify)
{
    public async Task<int> RunOnceAsync()
    {
        var now = DateTime.UtcNow;
        var subs = await db.Subscriptions.AsNoTracking().Include(s => s.Plan).ToListAsync();
        var latest = subs.GroupBy(s => s.CustomerId).Select(g => g.OrderByDescending(s => s.CreatedUtc).First()).ToList();
        var sent = 0;
        foreach (var s in latest)
        {
            var status = SubscriptionRules.EffectiveStatus(s, now);
            if (status == SubStatus.Expiring)
            {
                await notify.NotifyCustomerUsersAsync(s.CustomerId, "Subscription", "Your subscription is expiring soon",
                    $"Your {s.Plan!.Name} subscription expires on {s.ExpiryUtc:yyyy-MM-dd}. Contact the administrator to renew. Published reports remain available.", $"expiring:{s.Id}:{s.ExpiryUtc:yyyyMMdd}");
                sent++;
            }
            else if (status == SubStatus.Expired && s.Status != SubStatus.Cancelled)
            {
                await notify.NotifyCustomerUsersAsync(s.CustomerId, "Subscription", "Your subscription has expired",
                    $"Your {s.Plan!.Name} subscription expired on {s.ExpiryUtc:yyyy-MM-dd}. New submissions are paused; published reports remain available. Contact the administrator to renew.", $"expired:{s.Id}");
                sent++;
            }
        }
        return sent;
    }
}

/// <summary>Deletes stored files whose retention period has passed and records the deletion.</summary>
public class RetentionCleaner(AppDbContext db, StorageService storage, AuditLogger audit)
{
    public async Task<int> RunOnceAsync()
    {
        var now = DateTime.UtcNow;
        var due = await db.Datasets.Where(d => d.ExpiresUtc != null && d.ExpiresUtc <= now && d.FileDeletedUtc == null).ToListAsync();
        foreach (var d in due) await DeleteFileAsync(d, "retention policy", null);
        return due.Count;
    }

    /// <summary>Removes the file, keeps the record and any audit results, releases storage allowance.</summary>
    public async Task DeleteFileAsync(Dataset d, string reason, System.Security.Claims.ClaimsPrincipal? actor)
    {
        storage.Delete(d.StoredName);
        d.FileDeletedUtc = DateTime.UtcNow;
        var sub = await SubscriptionRules.Current(db, d.CustomerId);
        if (sub is not null)
        {
            var size = d.SizeBytes; var id = sub.Id;
            await db.Subscriptions.Where(s => s.Id == id).ExecuteUpdateAsync(s => s.SetProperty(x => x.UsedStorageBytes, x => x.UsedStorageBytes >= size ? x.UsedStorageBytes - size : 0));
        }
        audit.Log(actor, "DatasetFileDeleted", "Dataset", d.Id.ToString(), reason);
        await db.SaveChangesAsync();
    }
}

public class BackgroundJobs(IServiceScopeFactory scopes, IOptions<RetentionOptions> options, ILogger<BackgroundJobs> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        await Task.Delay(TimeSpan.FromSeconds(30), ct).ConfigureAwait(false);
        var interval = TimeSpan.FromMinutes(Math.Max(1, options.Value.IntervalMinutes));
        while (!ct.IsCancellationRequested)
        {
            try
            {
                using var scope = scopes.CreateScope();
                await scope.ServiceProvider.GetRequiredService<SubscriptionMonitor>().RunOnceAsync();
                await scope.ServiceProvider.GetRequiredService<RetentionCleaner>().RunOnceAsync();
            }
            catch (Exception ex) when (ex is not OperationCanceledException) { log.LogError("Background job failed ({Type})", ex.GetType().Name); }
            try { await Task.Delay(interval, ct); } catch (OperationCanceledException) { break; }
        }
    }
}
