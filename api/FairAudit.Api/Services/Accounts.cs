using System.Security.Cryptography;
using System.Text;
using FairAudit.Api.Data;
using FairAudit.Api.Domain;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using OtpNet;

namespace FairAudit.Api.Services;

public class AppOptions
{
    /// <summary>Public base URL of the web app; used to build links in emails.</summary>
    public string BaseUrl { get; set; } = "http://localhost:5173";
    public bool RequireVerifiedEmail { get; set; }
    public int InviteHours { get; set; } = 72;
    public int ResetMinutes { get; set; } = 60;
    public int VerifyHours { get; set; } = 48;
}

/// <summary>Creates and consumes single-use, expiring, cryptographically random tokens. Only hashes are stored.</summary>
public class OneTimeTokens(AppDbContext db)
{
    public static string Hash(string raw) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw))).ToLowerInvariant();

    public async Task<string> CreateAsync(Guid userId, string purpose, TimeSpan lifetime)
    {
        // A new token of the same purpose supersedes any older unused one.
        await db.UserTokens.Where(t => t.UserId == userId && t.Purpose == purpose && t.UsedUtc == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.UsedUtc, DateTime.UtcNow));
        var raw = Base64Url(RandomNumberGenerator.GetBytes(32));
        db.UserTokens.Add(new UserToken { UserId = userId, Purpose = purpose, TokenHash = Hash(raw), ExpiresUtc = DateTime.UtcNow.Add(lifetime) });
        await db.SaveChangesAsync();
        return raw;
    }

    /// <summary>Atomically marks the token used. Returns the user id, or null if unknown / expired / already used.</summary>
    public async Task<Guid?> ConsumeAsync(string? raw, string purpose)
    {
        if (string.IsNullOrWhiteSpace(raw) || raw.Length > 200) return null;
        var hash = Hash(raw);
        var now = DateTime.UtcNow;
        var claimed = await db.UserTokens.Where(t => t.TokenHash == hash && t.Purpose == purpose && t.UsedUtc == null && t.ExpiresUtc > now)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.UsedUtc, now));
        if (claimed == 0) return null;
        return await db.UserTokens.Where(t => t.TokenHash == hash).Select(t => (Guid?)t.UserId).FirstOrDefaultAsync();
    }

    private static string Base64Url(byte[] b) => Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}

public record MfaSetup(string Secret, string OtpAuthUri);

/// <summary>TOTP (RFC 6238) enrollment/verification and recovery codes. Secrets are encrypted at rest.</summary>
public class MfaService(IDataProtectionProvider dp, AppDbContext db)
{
    private readonly IDataProtector _protector = dp.CreateProtector("FairAudit.Mfa.Secret.v1");
    public const int MaxFailures = 5;
    public static readonly TimeSpan Lockout = TimeSpan.FromMinutes(15);

    public MfaSetup BeginSetup(User u)
    {
        var secret = KeyGeneration.GenerateRandomKey(20);
        u.MfaSecretProtected = _protector.Protect(Base32Encoding.ToString(secret));
        u.MfaEnabled = false;
        u.MfaLastStep = 0;
        var b32 = Base32Encoding.ToString(secret);
        var uri = $"otpauth://totp/FairAudit:{Uri.EscapeDataString(u.Email)}?secret={b32}&issuer=FairAudit&algorithm=SHA1&digits=6&period=30";
        return new MfaSetup(b32, uri);
    }

    public bool IsLocked(User u) => u.MfaLockedUntilUtc is { } t && t > DateTime.UtcNow;

    /// <summary>Verifies a TOTP code. Each time step can be used once (replay protection).</summary>
    public bool VerifyTotp(User u, string? code)
    {
        if (u.MfaSecretProtected is null || string.IsNullOrWhiteSpace(code)) return false;
        code = new string(code.Where(char.IsDigit).ToArray());
        if (code.Length != 6) return false;
        var secret = Base32Encoding.ToBytes(_protector.Unprotect(u.MfaSecretProtected));
        var ok = new Totp(secret).VerifyTotp(code, out var step, new VerificationWindow(previous: 1, future: 1));
        if (!ok || step <= u.MfaLastStep) return false;
        u.MfaLastStep = step;
        return true;
    }

    public void RegisterFailure(User u)
    {
        u.MfaFailedCount++;
        if (u.MfaFailedCount >= MaxFailures) { u.MfaLockedUntilUtc = DateTime.UtcNow.Add(Lockout); u.MfaFailedCount = 0; }
    }
    public void RegisterSuccess(User u) { u.MfaFailedCount = 0; u.MfaLockedUntilUtc = null; }

    public async Task<string[]> GenerateRecoveryCodesAsync(Guid userId)
    {
        await db.RecoveryCodes.Where(r => r.UserId == userId).ExecuteDeleteAsync();
        var codes = new string[10];
        for (var i = 0; i < codes.Length; i++)
        {
            var raw = Base32Encoding.ToString(RandomNumberGenerator.GetBytes(8))[..12]; // 60 bits
            codes[i] = $"{raw[..4]}-{raw[4..8]}-{raw[8..]}";
            db.RecoveryCodes.Add(new RecoveryCode { UserId = userId, CodeHash = HashCode(codes[i]) });
        }
        return codes; // shown to the user once; only hashes are stored
    }

    public static string HashCode(string code) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Normalize(code)))).ToLowerInvariant();
    private static string Normalize(string c) => new string(c.Where(char.IsLetterOrDigit).ToArray()).ToUpperInvariant();

    /// <summary>Consumes a recovery code (single use). Atomic, so a code cannot be used twice concurrently.</summary>
    public async Task<bool> UseRecoveryCodeAsync(Guid userId, string? code)
    {
        if (string.IsNullOrWhiteSpace(code) || Normalize(code).Length != 12) return false;
        var h = HashCode(code);
        var n = await db.RecoveryCodes.Where(r => r.UserId == userId && r.CodeHash == h && r.UsedUtc == null)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.UsedUtc, DateTime.UtcNow));
        return n == 1;
    }

    public async Task ClearAsync(User u)
    {
        u.MfaEnabled = false; u.MfaSecretProtected = null; u.MfaLastStep = 0; u.MfaFailedCount = 0; u.MfaLockedUntilUtc = null;
        await db.RecoveryCodes.Where(r => r.UserId == u.Id).ExecuteDeleteAsync();
    }
}

/// <summary>In-app notifications plus best-effort email. Provider failures are recorded, never thrown or leaked.</summary>
public class Notifier(AppDbContext db, IEmailSender email, Microsoft.Extensions.Options.IOptions<AppOptions> app, ILogger<Notifier> log)
{
    public string Link(string path) => app.Value.BaseUrl.TrimEnd('/') + path;

    public async Task NotifyUserAsync(Guid userId, string type, string subject, string body, string? dedupeKey = null)
    {
        if (dedupeKey is not null && await db.Notifications.AnyAsync(n => n.UserId == userId && n.DedupeKey == dedupeKey)) return;
        var user = await db.Users.AsNoTracking().Where(u => u.Id == userId && u.IsActive)
            .Select(u => new { u.Email, Verified = u.EmailVerifiedUtc != null }).FirstOrDefaultAsync();
        if (user is null) return;

        var n = new Notification { UserId = userId, Type = type, Subject = Cap(subject, 200), Body = Cap(body, 1000), DedupeKey = dedupeKey, EmailStatus = user.Verified ? "None" : "Skipped" };
        db.Notifications.Add(n);
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateException) { db.Entry(n).State = EntityState.Detached; return; } // concurrent duplicate
        if (!user.Verified) return;

        try { await email.SendAsync(new EmailMessage(user.Email, subject, body + "\n\n-- FairAudit")); n.EmailStatus = "Sent"; }
        catch (Exception ex) { n.EmailStatus = "Failed"; n.EmailError = ex.GetType().Name; log.LogWarning("Email delivery failed ({Type}) for notification {Id}", ex.GetType().Name, n.Id); }
        await db.SaveChangesAsync();
    }

    public async Task NotifyCustomerUsersAsync(Guid customerId, string type, string subject, string body, string? dedupeKey = null)
    {
        var ids = await db.Users.AsNoTracking().Where(u => u.CustomerId == customerId && u.IsActive).Select(u => u.Id).ToListAsync();
        foreach (var id in ids) await NotifyUserAsync(id, type, subject, body, dedupeKey is null ? null : $"{dedupeKey}:{id}");
    }

    /// <summary>Sends a transactional email that contains a one-time link. The link is never stored.</summary>
    public async Task SendLinkEmailAsync(string to, string subject, string intro, string path, string tokenParam, string raw, string footer)
    {
        var url = Link($"{path}?{tokenParam}={Uri.EscapeDataString(raw)}");
        try { await email.SendAsync(new EmailMessage(to, subject, $"{intro}\n\n{url}\n\n{footer}\n\n-- FairAudit")); }
        catch (Exception ex) { log.LogWarning("Transactional email failed ({Type})", ex.GetType().Name); }
    }

    private static string Cap(string s, int n) => s.Length <= n ? s : s[..n];
}
