using System.Security.Claims;
using FairAudit.Api.Data;
using FairAudit.Api.Domain;
using FairAudit.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace FairAudit.Api.Endpoints;

public record LoginRequest(string? Email, string? Password);
public record ChangePasswordRequest(string? CurrentPassword, string? NewPassword);
public record ForgotRequest(string? Email);
public record TokenPasswordRequest(string? Token, string? NewPassword);
public record TokenRequest(string? Token);
public record PasswordRequest(string? Password);
public record CodeRequest(string? Code);
public record ReauthCodeRequest(string? Password, string? Code);
public record MfaVerifyRequest(string? Ticket, string? Code, string? RecoveryCode);

public static class AuthEndpoints
{
    public const string GenericLoginError = "Invalid email or password.";

    public static object UserDto(User u) => new
    {
        u.Id, u.Email, u.DisplayName, u.Role, u.IsActive, u.MustChangePassword, u.CustomerId, customerName = u.Customer?.Name,
        emailVerified = u.EmailVerifiedUtc != null, mfaEnabled = u.MfaEnabled
    };

    public static void MapAuthEndpoints(this WebApplication app)
    {
        var g = app.MapGroup("/api/auth");

        // ------------------------------------------------------------ login (+ MFA second step)
        g.MapPost("/login", async (LoginRequest req, AppDbContext db, PasswordService pw, TokenService tokens, IOptions<AppOptions> opts) =>
        {
            var email = req.Email?.Trim().ToLowerInvariant();
            if (string.IsNullOrEmpty(email) || string.IsNullOrEmpty(req.Password)) return Ctx.Error(400, GenericLoginError);
            var user = await db.Users.Include(u => u.Customer).FirstOrDefaultAsync(u => u.Email == email);
            if (user is null) { pw.Verify(new User { PasswordHash = pw.Hash("dummy-password-1") }, req.Password); return Ctx.Error(401, GenericLoginError); }
            if (!pw.Verify(user, req.Password)) return Ctx.Error(401, GenericLoginError);
            if (!user.IsActive || (user.Customer is { IsActive: false })) return Ctx.Error(401, GenericLoginError);
            if (opts.Value.RequireVerifiedEmail && user.EmailVerifiedUtc is null)
                return Results.Json(new { error = "Please verify your email address before signing in.", code = "email_unverified" }, statusCode: 403);

            if (user.MfaEnabled) // a correct password alone never yields a session
                return Results.Ok(new { mfaRequired = true, ticket = tokens.CreateMfaTicket(user) });

            user.LastLoginUtc = DateTime.UtcNow;
            await db.SaveChangesAsync();
            var (token, expires) = tokens.Create(user);
            return Results.Ok(new { token, expiresUtc = expires, user = UserDto(user) });
        }).RequireRateLimiting("login");

        g.MapPost("/mfa/verify", async (MfaVerifyRequest req, AppDbContext db, TokenService tokens, MfaService mfa, AuditLogger audit) =>
        {
            const string bad = "Invalid or expired code.";
            var t = tokens.ReadMfaTicket(req.Ticket);
            if (t is null) return Ctx.Error(401, bad);
            var user = await db.Users.Include(u => u.Customer).FirstOrDefaultAsync(u => u.Id == t.Value.UserId);
            if (user is null || !user.IsActive || !user.MfaEnabled || user.TokenVersion != t.Value.Tv || user.Customer is { IsActive: false }) return Ctx.Error(401, bad);
            if (mfa.IsLocked(user)) return Ctx.Error(429, "Too many failed attempts. Try again later.");

            var ok = !string.IsNullOrWhiteSpace(req.RecoveryCode)
                ? await mfa.UseRecoveryCodeAsync(user.Id, req.RecoveryCode)
                : mfa.VerifyTotp(user, req.Code);
            if (!ok)
            {
                mfa.RegisterFailure(user);
                audit.Log(user.Id, user.Email, "MfaFailed", "User", user.Id.ToString());
                await db.SaveChangesAsync();
                return Ctx.Error(401, bad);
            }
            mfa.RegisterSuccess(user);
            user.LastLoginUtc = DateTime.UtcNow;
            if (!string.IsNullOrWhiteSpace(req.RecoveryCode)) audit.Log(user.Id, user.Email, "MfaRecoveryCodeUsed", "User", user.Id.ToString());
            await db.SaveChangesAsync();
            var (token, expires) = tokens.Create(user);
            return Results.Ok(new { token, expiresUtc = expires, user = UserDto(user) });
        }).RequireRateLimiting("sensitive");

        g.MapGet("/me", async (ClaimsPrincipal me, AppDbContext db) =>
            Results.Ok(UserDto(await db.Users.AsNoTracking().Include(u => u.Customer).FirstAsync(u => u.Id == me.UserId())))).RequireAuthorization();

        // ------------------------------------------------------------ change password / revoke sessions
        g.MapPost("/change-password", async (ChangePasswordRequest req, ClaimsPrincipal me, AppDbContext db, PasswordService pw, TokenService tokens, AuditLogger audit, Notifier notify) =>
        {
            var user = await db.Users.FirstAsync(u => u.Id == me.UserId());
            if (string.IsNullOrEmpty(req.CurrentPassword) || !pw.Verify(user, req.CurrentPassword)) return Ctx.Error(400, "Current password is incorrect.");
            var err = PasswordService.Validate(req.NewPassword);
            if (err is not null) return Ctx.Error(400, err);
            if (req.NewPassword == req.CurrentPassword) return Ctx.Error(400, "Choose a password different from the current one.");
            user.PasswordHash = pw.Hash(req.NewPassword!);
            user.MustChangePassword = false;
            user.TokenVersion++; // revokes every other session
            audit.Log(me, "PasswordChanged", "User", user.Id.ToString());
            await db.SaveChangesAsync();
            await notify.NotifyUserAsync(user.Id, "Security", "Your password was changed", "Your FairAudit password was changed and other sessions were signed out. If this wasn't you, contact your administrator immediately.");
            var (token, expires) = tokens.Create(user);
            return Results.Ok(new { token, expiresUtc = expires });
        }).RequireAuthorization();

        g.MapPost("/logout-all", async (ClaimsPrincipal me, AppDbContext db, AuditLogger audit) =>
        {
            var user = await db.Users.FirstAsync(u => u.Id == me.UserId());
            user.TokenVersion++;
            audit.Log(me, "SessionsRevoked", "User", user.Id.ToString());
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireAuthorization();

        // ------------------------------------------------------------ forgot / reset password (no account enumeration)
        g.MapPost("/forgot-password", (ForgotRequest req, IServiceScopeFactory scopes, IOptions<AppOptions> opts) =>
        {
            var email = req.Email?.Trim().ToLowerInvariant();
            if (Ctx.IsValidEmail(email))
            {
                // Work happens off the request path so response timing does not reveal whether the account exists.
                _ = Task.Run(async () =>
                {
                    using var scope = scopes.CreateScope();
                    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                    var user = await db.Users.FirstOrDefaultAsync(u => u.Email == email && u.IsActive);
                    if (user is null) return;
                    var raw = await new OneTimeTokens(db).CreateAsync(user.Id, TokenPurpose.ResetPassword, TimeSpan.FromMinutes(opts.Value.ResetMinutes));
                    scope.ServiceProvider.GetRequiredService<AuditLogger>().Log(user.Id, user.Email, "PasswordResetRequested", "User", user.Id.ToString());
                    await db.SaveChangesAsync();
                    await scope.ServiceProvider.GetRequiredService<Notifier>().SendLinkEmailAsync(user.Email, "Reset your FairAudit password",
                        "A password reset was requested for your account. Use the link below to choose a new password.", "/reset-password", "token", raw,
                        $"The link expires in {opts.Value.ResetMinutes} minutes and works once. If you did not request this, ignore this email.");
                });
            }
            return Results.Accepted(value: new { message = "If an account exists for that address, a reset link has been sent." });
        }).RequireRateLimiting("sensitive");

        g.MapPost("/reset-password", async (TokenPasswordRequest req, AppDbContext db, PasswordService pw, AuditLogger audit, Notifier notify) =>
        {
            var err = PasswordService.Validate(req.NewPassword);
            if (err is not null) return Ctx.Error(400, err);
            var userId = await new OneTimeTokens(db).ConsumeAsync(req.Token, TokenPurpose.ResetPassword);
            if (userId is null) return Ctx.Error(400, "This reset link is invalid or has expired.");
            var user = await db.Users.FirstAsync(u => u.Id == userId);
            user.PasswordHash = pw.Hash(req.NewPassword!);
            user.MustChangePassword = false;
            user.EmailVerifiedUtc ??= DateTime.UtcNow; // the link proved control of the inbox
            user.TokenVersion++;                        // all existing sessions are revoked
            await db.UserTokens.Where(t => t.UserId == user.Id && t.UsedUtc == null).ExecuteUpdateAsync(s => s.SetProperty(t => t.UsedUtc, DateTime.UtcNow));
            audit.Log(user.Id, user.Email, "PasswordResetCompleted", "User", user.Id.ToString());
            await db.SaveChangesAsync();
            await notify.NotifyUserAsync(user.Id, "Security", "Your password was reset", "Your FairAudit password was reset using an emailed link. If this wasn't you, contact your administrator immediately. Two-step verification, if enabled, still applies.");
            return Results.NoContent(); // MFA is NOT bypassed: the next login still requires the second factor
        }).RequireRateLimiting("sensitive");

        // ------------------------------------------------------------ invitations
        g.MapPost("/accept-invite", async (TokenPasswordRequest req, AppDbContext db, PasswordService pw, AuditLogger audit) =>
        {
            var err = PasswordService.Validate(req.NewPassword);
            if (err is not null) return Ctx.Error(400, err);
            var userId = await new OneTimeTokens(db).ConsumeAsync(req.Token, TokenPurpose.Invite);
            if (userId is null) return Ctx.Error(400, "This invitation link is invalid or has expired. Ask your administrator for a new one.");
            var user = await db.Users.FirstAsync(u => u.Id == userId);
            if (!user.IsActive) return Ctx.Error(400, "This invitation link is invalid or has expired. Ask your administrator for a new one.");
            user.PasswordHash = pw.Hash(req.NewPassword!);
            user.MustChangePassword = false;
            user.EmailVerifiedUtc ??= DateTime.UtcNow;
            user.TokenVersion++;
            audit.Log(user.Id, user.Email, "InvitationAccepted", "User", user.Id.ToString());
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireRateLimiting("sensitive");

        // ------------------------------------------------------------ email verification
        g.MapPost("/send-verification", async (ClaimsPrincipal me, AppDbContext db, Notifier notify, IOptions<AppOptions> opts) =>
        {
            var user = await db.Users.FirstAsync(u => u.Id == me.UserId());
            if (user.EmailVerifiedUtc is not null) return Results.Ok(new { message = "Your email is already verified." });
            var raw = await new OneTimeTokens(db).CreateAsync(user.Id, TokenPurpose.VerifyEmail, TimeSpan.FromHours(opts.Value.VerifyHours));
            await notify.SendLinkEmailAsync(user.Email, "Verify your FairAudit email address", "Confirm this email address for your FairAudit account.", "/verify-email", "token", raw,
                $"The link expires in {opts.Value.VerifyHours} hours and works once.");
            return Results.Ok(new { message = "Verification email sent." });
        }).RequireAuthorization().RequireRateLimiting("sensitive");

        g.MapPost("/verify-email", async (TokenRequest req, AppDbContext db, AuditLogger audit) =>
        {
            var userId = await new OneTimeTokens(db).ConsumeAsync(req.Token, TokenPurpose.VerifyEmail);
            if (userId is null) return Ctx.Error(400, "This verification link is invalid or has expired.");
            var user = await db.Users.FirstAsync(u => u.Id == userId);
            user.EmailVerifiedUtc ??= DateTime.UtcNow;
            audit.Log(user.Id, user.Email, "EmailVerified", "User", user.Id.ToString());
            await db.SaveChangesAsync();
            return Results.NoContent();
        }).RequireRateLimiting("sensitive");

        // ------------------------------------------------------------ MFA management (requires re-authentication)
        var m = g.MapGroup("/mfa").RequireAuthorization();

        m.MapPost("/setup", async (PasswordRequest req, ClaimsPrincipal me, AppDbContext db, PasswordService pw, MfaService mfa) =>
        {
            var user = await db.Users.FirstAsync(u => u.Id == me.UserId());
            if (user.MfaEnabled) return Ctx.Error(409, "Two-step verification is already enabled. Disable it first to re-enroll.");
            if (string.IsNullOrEmpty(req.Password) || !pw.Verify(user, req.Password)) return Ctx.Error(400, "Password is incorrect.");
            var setup = mfa.BeginSetup(user); // pending until a valid code is confirmed
            await db.SaveChangesAsync();
            return Results.Ok(new { secret = setup.Secret, otpAuthUri = setup.OtpAuthUri });
        }).RequireRateLimiting("sensitive");

        m.MapPost("/enable", async (CodeRequest req, ClaimsPrincipal me, AppDbContext db, MfaService mfa, AuditLogger audit, Notifier notify) =>
        {
            var user = await db.Users.FirstAsync(u => u.Id == me.UserId());
            if (user.MfaEnabled || user.MfaSecretProtected is null) return Ctx.Error(409, "Start enrollment first.");
            if (mfa.IsLocked(user)) return Ctx.Error(429, "Too many failed attempts. Try again later.");
            if (!mfa.VerifyTotp(user, req.Code)) { mfa.RegisterFailure(user); await db.SaveChangesAsync(); return Ctx.Error(400, "That code is not valid. Check your authenticator app's clock and try again."); }
            mfa.RegisterSuccess(user);
            user.MfaEnabled = true;
            user.TokenVersion++; // other sessions must sign in again, now with the second factor
            var codes = await mfa.GenerateRecoveryCodesAsync(user.Id);
            audit.Log(me, "MfaEnabled", "User", user.Id.ToString());
            await db.SaveChangesAsync();
            await notify.NotifyUserAsync(user.Id, "Security", "Two-step verification enabled", "Two-step verification was turned on for your account.");
            return Results.Ok(new { recoveryCodes = codes });
        }).RequireRateLimiting("sensitive");

        m.MapPost("/disable", async (ReauthCodeRequest req, ClaimsPrincipal me, AppDbContext db, PasswordService pw, MfaService mfa, AuditLogger audit, Notifier notify) =>
        {
            var user = await db.Users.FirstAsync(u => u.Id == me.UserId());
            if (!user.MfaEnabled) return Ctx.Error(409, "Two-step verification is not enabled.");
            var failure = await ReauthWithSecondFactor(user, req, pw, mfa, db);
            if (failure is not null) return failure;
            await mfa.ClearAsync(user);
            user.TokenVersion++;
            audit.Log(me, "MfaDisabled", "User", user.Id.ToString());
            await db.SaveChangesAsync();
            await notify.NotifyUserAsync(user.Id, "Security", "Two-step verification disabled", "Two-step verification was turned off for your account. If this wasn't you, contact your administrator immediately.");
            return Results.NoContent();
        }).RequireRateLimiting("sensitive");

        m.MapPost("/recovery-codes", async (ReauthCodeRequest req, ClaimsPrincipal me, AppDbContext db, PasswordService pw, MfaService mfa, AuditLogger audit) =>
        {
            var user = await db.Users.FirstAsync(u => u.Id == me.UserId());
            if (!user.MfaEnabled) return Ctx.Error(409, "Two-step verification is not enabled.");
            var failure = await ReauthWithSecondFactor(user, req, pw, mfa, db);
            if (failure is not null) return failure;
            var codes = await mfa.GenerateRecoveryCodesAsync(user.Id);
            audit.Log(me, "MfaRecoveryCodesRegenerated", "User", user.Id.ToString());
            await db.SaveChangesAsync();
            return Results.Ok(new { recoveryCodes = codes });
        }).RequireRateLimiting("sensitive");

        // ------------------------------------------------------------ notifications (any signed-in user, own only)
        var n = app.MapGroup("/api/notifications").RequireAuthorization();
        n.MapGet("/", async (ClaimsPrincipal me, AppDbContext db) =>
        {
            var uid = me.UserId();
            var items = await db.Notifications.AsNoTracking().Where(x => x.UserId == uid).OrderByDescending(x => x.CreatedUtc).Take(50)
                .Select(x => new { x.Id, x.Type, x.Subject, x.Body, x.CreatedUtc, read = x.ReadUtc != null }).ToListAsync();
            return Results.Ok(new { unread = await db.Notifications.CountAsync(x => x.UserId == uid && x.ReadUtc == null), items });
        });
        n.MapPost("/{id:guid}/read", async (Guid id, ClaimsPrincipal me, AppDbContext db) =>
        {
            var uid = me.UserId();
            await db.Notifications.Where(x => x.Id == id && x.UserId == uid && x.ReadUtc == null).ExecuteUpdateAsync(s => s.SetProperty(x => x.ReadUtc, DateTime.UtcNow));
            return Results.NoContent();
        });
        n.MapPost("/read-all", async (ClaimsPrincipal me, AppDbContext db) =>
        {
            var uid = me.UserId();
            await db.Notifications.Where(x => x.UserId == uid && x.ReadUtc == null).ExecuteUpdateAsync(s => s.SetProperty(x => x.ReadUtc, DateTime.UtcNow));
            return Results.NoContent();
        });
    }

    /// <summary>Password plus a valid TOTP or recovery code. Failures count toward the MFA lockout.</summary>
    private static async Task<IResult?> ReauthWithSecondFactor(User user, ReauthCodeRequest req, PasswordService pw, MfaService mfa, AppDbContext db)
    {
        if (string.IsNullOrEmpty(req.Password) || !pw.Verify(user, req.Password)) return Ctx.Error(400, "Password is incorrect.");
        if (mfa.IsLocked(user)) return Ctx.Error(429, "Too many failed attempts. Try again later.");
        var ok = mfa.VerifyTotp(user, req.Code) || await mfa.UseRecoveryCodeAsync(user.Id, req.Code);
        if (!ok) { mfa.RegisterFailure(user); await db.SaveChangesAsync(); return Ctx.Error(400, "The verification code is not valid."); }
        mfa.RegisterSuccess(user);
        return null;
    }
}
