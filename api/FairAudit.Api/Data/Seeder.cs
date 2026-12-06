using FairAudit.Api.Domain;
using FairAudit.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace FairAudit.Api.Data;

public static class Seeder
{
    /// <summary>Idempotent. Sample plans are PROPOSED pricing only (IsPriceConfirmed = false).</summary>
    public static async Task SeedAsync(AppDbContext db, PasswordService passwords, IConfiguration cfg, ILogger log)
    {
        if (!await db.Plans.AnyAsync())
        {
            db.Plans.AddRange(
                new Plan
                {
                    Name = "Starter", SortOrder = 1, MonthlyPrice = 4999, YearlyPrice = 49990, MaxSubmissions = 5, MaxUploadMb = 5, StorageMb = 100,
                    Description = "For teams running their first fairness audits.", ReportAccess = "Published reports, CSV export", SupportLevel = "Email support",
                    Features = "5 dataset submissions per period\nAll four fairness metrics\nPublished report access\nCSV report export"
                },
                new Plan
                {
                    Name = "Professional", SortOrder = 2, MonthlyPrice = 14999, YearlyPrice = 149990, MaxSubmissions = 25, MaxUploadMb = 15, StorageMb = 1000,
                    Description = "For organisations with regular audit needs.", ReportAccess = "Published reports, CSV export, history", SupportLevel = "Priority email support",
                    Features = "25 dataset submissions per period\nAll four fairness metrics\nAnalyst-reviewed reports\nCSV report export\nPriority support"
                },
                new Plan
                {
                    Name = "Enterprise", SortOrder = 3, MonthlyPrice = 49999, YearlyPrice = 499990, MaxSubmissions = 200, MaxUploadMb = 25, StorageMb = 10000,
                    Description = "For large programmes with dedicated Analyst support.", ReportAccess = "Published reports, CSV export, history", SupportLevel = "Dedicated Analyst + SLA",
                    Features = "200 dataset submissions per period\nAll four fairness metrics\nDedicated Analyst\nCustom onboarding\nSLA-backed support"
                });
            await db.SaveChangesAsync();
        }

        var email = cfg["Seed:AdminEmail"]?.Trim().ToLowerInvariant();
        var password = cfg["Seed:AdminPassword"];
        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(password))
        {
            if (!await db.Users.AnyAsync(u => u.Role == Roles.SuperAdmin))
                log.LogWarning("No Super Admin exists and Seed:AdminEmail / Seed:AdminPassword are not configured. Set them via user-secrets or environment variables.");
            return;
        }
        if (!await db.Users.AnyAsync(u => u.Email == email))
        {
            var err = PasswordService.Validate(password);
            if (err is not null) { log.LogError("Seed admin password rejected: {Err}", err); return; }
            db.Users.Add(new User
            {
                Email = email, DisplayName = cfg["Seed:AdminName"] ?? "Super Admin", Role = Roles.SuperAdmin,
                PasswordHash = passwords.Hash(password), EmailVerifiedUtc = DateTime.UtcNow
            });
            await db.SaveChangesAsync();
            log.LogInformation("Seeded Super Admin account {Email}", email);
        }
    }
}
