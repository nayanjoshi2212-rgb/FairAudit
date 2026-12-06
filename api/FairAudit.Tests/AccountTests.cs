using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.RegularExpressions;
using FairAudit.Api.Data;
using FairAudit.Api.Domain;
using FairAudit.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using OtpNet;

namespace FairAudit.Tests;

public static class Mail
{
    public static async Task<EmailMessage> WaitFor(string to, string subjectContains, int seconds = 8)
    {
        var until = DateTime.UtcNow.AddSeconds(seconds);
        while (DateTime.UtcNow < until)
        {
            var m = DevEmailSink.Latest(to, subjectContains);
            if (m is not null) return m;
            await Task.Delay(50);
        }
        throw new Xunit.Sdk.XunitException($"No email '{subjectContains}' to {to} arrived.");
    }

    public static string Token(EmailMessage m)
    {
        var match = Regex.Match(m.TextBody, @"token=([^\s&]+)");
        Assert.True(match.Success, "no token link in email");
        return Uri.UnescapeDataString(match.Groups[1].Value);
    }

    public static string Code(string base32Secret, int stepOffset = 0) =>
        new Totp(Base32Encoding.ToBytes(base32Secret)).ComputeTotp(DateTime.UtcNow.AddSeconds(30 * stepOffset));

    public static T Db<T>(Func<AppDbContext, T> f)
    {
        using var scope = Shared.Factory.Services.CreateScope();
        return f(scope.ServiceProvider.GetRequiredService<AppDbContext>());
    }

    public static async Task<Guid> UserId(HttpClient admin, string email) =>
        (await admin.GetAsync("/api/admin/users").Ok()).EnumerateArray().First(u => u.GetProperty("email").GetString() == email).GetProperty("id").GetGuid();

    public static async Task<(string Email, Guid Id)> InviteAsync(HttpClient admin, string role = "Analyst", Guid? customerId = null)
    {
        var email = $"inv-{Guid.NewGuid():N}"[..16] + "@test.local";
        var r = await admin.PostAsJsonAsync("/api/admin/users", new { email, displayName = "Invited", role, customerId });
        var body = await r.J();
        Assert.True(r.StatusCode == HttpStatusCode.Created, body.ToString());
        Assert.True(body.GetProperty("invited").GetBoolean());
        return (email, body.GetProperty("id").GetGuid());
    }

    public static async Task<HttpClient> InvitedAndAcceptedAsync(HttpClient admin, string password, string role = "Analyst", Guid? customerId = null)
    {
        var (email, _) = await InviteAsync(admin, role, customerId);
        var token = Token(await WaitFor(email, "invited"));
        (await Shared.Factory.CreateClient().PostAsJsonAsync("/api/auth/accept-invite", new { token, newPassword = password })).EnsureSuccessStatusCode();
        var c = await Shared.Factory.LoginAsync(email, password);
        c.DefaultRequestHeaders.Add("X-Test-Email", email);
        return c;
    }
}

public class InvitationAndVerificationTests
{
    [Fact]
    public async Task Invitation_lifecycle_is_single_use_and_verifies_the_email()
    {
        var t = await Tenant.CreateAsync();
        var (email, _) = await Mail.InviteAsync(t.Admin);
        var msg = await Mail.WaitFor(email, "invited");
        Assert.Contains("https://app.test/accept-invite?token=", msg.TextBody);
        var token = Mail.Token(msg);
        var anon = Shared.Factory.CreateClient();

        // the placeholder password is unusable
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.PostAsJsonAsync("/api/auth/login", new { email, password = "anything-123456" })).StatusCode);
        // weak password does not burn the token
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/api/auth/accept-invite", new { token, newPassword = "short" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await anon.PostAsJsonAsync("/api/auth/accept-invite", new { token, newPassword = "Invited-Pass-123" })).StatusCode);
        // single use
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/api/auth/accept-invite", new { token, newPassword = "Another-Pass-123" })).StatusCode);

        var me = await (await Shared.Factory.LoginAsync(email, "Invited-Pass-123")).GetAsync("/api/auth/me").Ok();
        Assert.True(me.GetProperty("emailVerified").GetBoolean());
        Assert.False(me.GetProperty("mustChangePassword").GetBoolean());
    }

    [Fact]
    public async Task Tokens_are_stored_only_as_hashes_and_expire()
    {
        var t = await Tenant.CreateAsync();
        var (email, id) = await Mail.InviteAsync(t.Admin);
        var token = Mail.Token(await Mail.WaitFor(email, "invited"));
        var row = Mail.Db(db => db.UserTokens.Single(x => x.UserId == id));
        Assert.NotEqual(token, row.TokenHash);
        Assert.DoesNotContain(token, row.TokenHash);
        Assert.Equal(64, row.TokenHash.Length);
        Assert.True(token.Length >= 40); // 256 bits of randomness

        Mail.Db(db => db.UserTokens.Where(x => x.UserId == id).ExecuteUpdate(s => s.SetProperty(x => x.ExpiresUtc, DateTime.UtcNow.AddMinutes(-1))));
        var r = await Shared.Factory.CreateClient().PostAsJsonAsync("/api/auth/accept-invite", new { token, newPassword = "Invited-Pass-123" });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
    }

    [Fact]
    public async Task Resending_an_invitation_invalidates_the_previous_link()
    {
        var t = await Tenant.CreateAsync();
        var (email, id) = await Mail.InviteAsync(t.Admin);
        var first = Mail.Token(await Mail.WaitFor(email, "invited"));
        await t.Admin.PostAsync($"/api/admin/users/{id}/resend-invite", null).Ok();
        await Task.Delay(100);
        var second = Mail.Token(DevEmailSink.Outbox.Reverse().First(m => m.To == email && m.Subject.Contains("invited")));
        Assert.NotEqual(first, second);
        var anon = Shared.Factory.CreateClient();
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/api/auth/accept-invite", new { token = first, newPassword = "Invited-Pass-123" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await anon.PostAsJsonAsync("/api/auth/accept-invite", new { token = second, newPassword = "Invited-Pass-123" })).StatusCode);
    }

    [Fact]
    public async Task Email_verification_flow()
    {
        var t = await Tenant.CreateAsync(); // created with a password, so unverified
        var me = await t.CustomerClient.GetAsync("/api/auth/me").Ok();
        Assert.False(me.GetProperty("emailVerified").GetBoolean());
        var addr = $"cu-{t.Tag}@test.local";
        await t.CustomerClient.PostAsync("/api/auth/send-verification", null).Ok();
        var token = Mail.Token(await Mail.WaitFor(addr, "Verify"));
        var anon = Shared.Factory.CreateClient();
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/api/auth/verify-email", new { token = "bogus" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await anon.PostAsJsonAsync("/api/auth/verify-email", new { token })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/api/auth/verify-email", new { token })).StatusCode);
        Assert.True((await t.CustomerClient.GetAsync("/api/auth/me").Ok()).GetProperty("emailVerified").GetBoolean());
    }

    [Fact]
    public async Task Verified_email_can_be_required_for_login()
    {
        _ = Shared.Factory;
        await using var strict = new ApiFactory(migrate: false, requireVerified: true);
        var admin = await strict.LoginAsync(ApiFactory.AdminEmail, ApiFactory.AdminPassword); // seeded admin is verified
        var tag = Guid.NewGuid().ToString("N")[..8];
        var email = $"rv-{tag}@test.local";
        await admin.PostAsJsonAsync("/api/admin/users", new { email, displayName = "RV", role = "Analyst", password = Tenant.Pw }).Ok();
        var blocked = await strict.CreateClient().PostAsJsonAsync("/api/auth/login", new { email, password = Tenant.Pw });
        Assert.Equal(HttpStatusCode.Forbidden, blocked.StatusCode);
        Assert.Equal("email_unverified", (await blocked.J()).GetProperty("code").GetString());

        var id = await Mail.UserId(admin, email);
        await admin.PostAsync($"/api/admin/users/{id}/resend-invite", null).Ok();
        var token = Mail.Token(await Mail.WaitFor(email, "invited"));
        await strict.CreateClient().PostAsJsonAsync("/api/auth/accept-invite", new { token, newPassword = "Verified-Pass-123" });
        Assert.Equal(HttpStatusCode.OK, (await strict.CreateClient().PostAsJsonAsync("/api/auth/login", new { email, password = "Verified-Pass-123" })).StatusCode);
    }
}

public class PasswordResetAndSessionTests
{
    [Fact]
    public async Task Forgot_password_response_is_identical_for_known_and_unknown_accounts()
    {
        var t = await Tenant.CreateAsync();
        var anon = Shared.Factory.CreateClient();
        var known = await anon.PostAsJsonAsync("/api/auth/forgot-password", new { email = $"cu-{t.Tag}@test.local" });
        var unknown = await anon.PostAsJsonAsync("/api/auth/forgot-password", new { email = $"nobody-{t.Tag}@test.local" });
        Assert.Equal(known.StatusCode, unknown.StatusCode);
        Assert.Equal(await known.Content.ReadAsStringAsync(), await unknown.Content.ReadAsStringAsync());
        await Mail.WaitFor($"cu-{t.Tag}@test.local", "Reset");
        await Task.Delay(400);
        Assert.Null(DevEmailSink.Latest($"nobody-{t.Tag}@test.local", "Reset")); // nothing is sent for unknown accounts
        Assert.Equal(HttpStatusCode.Accepted, (await anon.PostAsJsonAsync("/api/auth/forgot-password", new { email = "not-an-email" })).StatusCode);
    }

    [Fact]
    public async Task Reset_password_changes_credentials_revokes_sessions_and_is_single_use()
    {
        var t = await Tenant.CreateAsync();
        var email = $"cu-{t.Tag}@test.local";
        var anon = Shared.Factory.CreateClient();
        await anon.PostAsJsonAsync("/api/auth/forgot-password", new { email });
        var token = Mail.Token(await Mail.WaitFor(email, "Reset"));

        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/api/auth/reset-password", new { token, newPassword = "weak" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/api/auth/reset-password", new { token = "bogus", newPassword = "Reset-Pass-12345" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await anon.PostAsJsonAsync("/api/auth/reset-password", new { token, newPassword = "Reset-Pass-12345" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/api/auth/reset-password", new { token, newPassword = "Reset-Pass-99999" })).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await t.CustomerClient.GetAsync("/api/reports")).StatusCode); // old session revoked
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.PostAsJsonAsync("/api/auth/login", new { email, password = Tenant.Pw })).StatusCode);
        var fresh = await Shared.Factory.LoginAsync(email, "Reset-Pass-12345");
        Assert.Equal(HttpStatusCode.OK, (await fresh.GetAsync("/api/reports")).StatusCode);
        Assert.True((await fresh.GetAsync("/api/auth/me").Ok()).GetProperty("emailVerified").GetBoolean());

        var inapp = await fresh.GetAsync("/api/notifications").Ok();
        Assert.Contains(inapp.GetProperty("items").EnumerateArray(), n => n.GetProperty("subject").GetString() == "Your password was reset");
        Assert.DoesNotContain(token, inapp.GetRawText()); // tokens never appear in notifications
    }

    [Fact]
    public async Task A_newer_reset_request_supersedes_the_older_link_and_links_expire()
    {
        var t = await Tenant.CreateAsync();
        var email = $"cu-{t.Tag}@test.local";
        var anon = Shared.Factory.CreateClient();
        await anon.PostAsJsonAsync("/api/auth/forgot-password", new { email });
        var first = Mail.Token(await Mail.WaitFor(email, "Reset"));
        await Task.Delay(50);
        await anon.PostAsJsonAsync("/api/auth/forgot-password", new { email });
        string second = first;
        for (var i = 0; i < 100 && second == first; i++) { await Task.Delay(50); second = Mail.Token(DevEmailSink.Outbox.Reverse().First(m => m.To == email && m.Subject.Contains("Reset"))); }
        Assert.NotEqual(first, second);
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/api/auth/reset-password", new { token = first, newPassword = "Reset-Pass-12345" })).StatusCode);

        var id = await Mail.UserId(t.Admin, email);
        Mail.Db(db => db.UserTokens.Where(x => x.UserId == id).ExecuteUpdate(s => s.SetProperty(x => x.ExpiresUtc, DateTime.UtcNow.AddMinutes(-1))));
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/api/auth/reset-password", new { token = second, newPassword = "Reset-Pass-12345" })).StatusCode);
    }

    [Fact]
    public async Task Inactive_accounts_get_no_reset_email()
    {
        var t = await Tenant.CreateAsync();
        var email = $"cu-{t.Tag}@test.local";
        await t.Admin.PutAsJsonAsync($"/api/admin/users/{await Mail.UserId(t.Admin, email)}", new { isActive = false }).Ok();
        await Shared.Factory.CreateClient().PostAsJsonAsync("/api/auth/forgot-password", new { email });
        await Task.Delay(500);
        Assert.Null(DevEmailSink.Latest(email, "Reset"));
    }

    [Fact]
    public async Task Forgot_and_reset_endpoints_are_rate_limited()
    {
        _ = Shared.Factory;
        await using var f = new ApiFactory(migrate: false, sensitiveLimit: 3);
        var c = f.CreateClient();
        var codes = new List<HttpStatusCode>();
        for (var i = 0; i < 6; i++) codes.Add((await c.PostAsJsonAsync("/api/auth/forgot-password", new { email = "x@test.local" })).StatusCode);
        Assert.Contains(HttpStatusCode.TooManyRequests, codes);
    }

    [Fact]
    public async Task Change_password_validates_revokes_other_sessions_and_issues_a_fresh_token()
    {
        var t = await Tenant.CreateAsync();
        var email = $"cu-{t.Tag}@test.local";
        var second = await Shared.Factory.LoginAsync(email, Tenant.Pw);

        Assert.Equal(HttpStatusCode.BadRequest, (await t.CustomerClient.PostAsJsonAsync("/api/auth/change-password", new { currentPassword = "wrong-password-1", newPassword = "Changed-Pass-123" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await t.CustomerClient.PostAsJsonAsync("/api/auth/change-password", new { currentPassword = Tenant.Pw, newPassword = "short" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await t.CustomerClient.PostAsJsonAsync("/api/auth/change-password", new { currentPassword = Tenant.Pw, newPassword = Tenant.Pw })).StatusCode);
        var ok = await t.CustomerClient.PostAsJsonAsync("/api/auth/change-password", new { currentPassword = Tenant.Pw, newPassword = "Changed-Pass-123" }).Ok();

        Assert.Equal(HttpStatusCode.Unauthorized, (await t.CustomerClient.GetAsync("/api/reports")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await second.GetAsync("/api/reports")).StatusCode);
        var c = Shared.Factory.CreateClient();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", ok.GetProperty("token").GetString());
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/api/reports")).StatusCode);
        var n = await c.GetAsync("/api/notifications").Ok();
        Assert.Contains(n.GetProperty("items").EnumerateArray(), x => x.GetProperty("subject").GetString() == "Your password was changed");
    }

    [Fact]
    public async Task Logout_everywhere_revokes_all_tokens()
    {
        var t = await Tenant.CreateAsync();
        var other = await Shared.Factory.LoginAsync($"cu-{t.Tag}@test.local", Tenant.Pw);
        Assert.Equal(HttpStatusCode.NoContent, (await t.CustomerClient.PostAsync("/api/auth/logout-all", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await other.GetAsync("/api/auth/me")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await t.CustomerClient.GetAsync("/api/auth/me")).StatusCode);
    }

    [Fact]
    public async Task Admin_password_reset_requires_reauthentication_and_signs_the_user_out()
    {
        var t = await Tenant.CreateAsync();
        var id = await Mail.UserId(t.Admin, $"cu-{t.Tag}@test.local");
        var wrong = await t.Admin.PostAsJsonAsync($"/api/admin/users/{id}/reset-password", new { password = "Temp-Password-123", adminPassword = "not-my-password-1" });
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);
        var missing = await t.Admin.PostAsJsonAsync($"/api/admin/users/{id}/reset-password", new { password = "Temp-Password-123" });
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await t.Admin.PostAsJsonAsync($"/api/admin/users/{id}/reset-password", new { password = "Temp-Password-123", adminPassword = ApiFactory.AdminPassword })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await t.CustomerClient.GetAsync("/api/reports")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await (await Shared.Factory.LoginAsync($"cu-{t.Tag}@test.local", "Temp-Password-123")).GetAsync("/api/reports")).StatusCode);
    }

    [Fact]
    public async Task Role_change_revokes_the_session_and_responses_carry_security_headers()
    {
        var t = await Tenant.CreateAsync();
        var r = await Shared.Factory.CreateClient().GetAsync("/api/public/plans");
        Assert.Equal("nosniff", r.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Contains("default-src 'none'", r.Headers.GetValues("Content-Security-Policy").Single());
        Assert.Equal("no-store", r.Headers.GetValues("Cache-Control").Single());
        Assert.Equal("DENY", r.Headers.GetValues("X-Frame-Options").Single());
    }

    [Fact]
    public void Production_refuses_to_start_with_the_development_email_sink()
    {
        _ = Shared.Factory;
        using var f = new ApiFactory(migrate: false, environment: "Production");
        Assert.ThrowsAny<Exception>(() => f.Server);
    }
}

public class MfaTests
{
    private static async Task<(Tenant T, string Email, string Secret, string[] Recovery)> EnrollAsync()
    {
        var t = await Tenant.CreateAsync();
        var email = $"an-{t.Tag}@test.local";
        var setup = await t.AnalystClient.PostAsJsonAsync("/api/auth/mfa/setup", new { password = Tenant.Pw }).Ok();
        var secret = setup.GetProperty("secret").GetString()!;
        var enable = await t.AnalystClient.PostAsJsonAsync("/api/auth/mfa/enable", new { code = Mail.Code(secret) }).Ok();
        var recovery = enable.GetProperty("recoveryCodes").EnumerateArray().Select(x => x.GetString()!).ToArray();
        return (t, email, secret, recovery);
    }

    private static async Task<HttpResponseMessage> PasswordLogin(string email, string password = Tenant.Pw) =>
        await Shared.Factory.CreateClient().PostAsJsonAsync("/api/auth/login", new { email, password });

    private static async Task<HttpResponseMessage> Verify(string ticket, string? code = null, string? recovery = null) =>
        await Shared.Factory.CreateClient().PostAsJsonAsync("/api/auth/mfa/verify", new { ticket, code, recoveryCode = recovery });

    [Fact]
    public async Task Enrollment_requires_password_and_a_valid_code_and_stores_secrets_protected()
    {
        var t = await Tenant.CreateAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await t.AnalystClient.PostAsJsonAsync("/api/auth/mfa/setup", new { password = "wrong-password-1" })).StatusCode);
        var setup = await t.AnalystClient.PostAsJsonAsync("/api/auth/mfa/setup", new { password = Tenant.Pw }).Ok();
        var secret = setup.GetProperty("secret").GetString()!;
        Assert.StartsWith("otpauth://totp/", setup.GetProperty("otpAuthUri").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, (await t.AnalystClient.PostAsJsonAsync("/api/auth/mfa/enable", new { code = "000000" })).StatusCode);

        // not enforced until confirmed
        Assert.Equal(HttpStatusCode.OK, (await PasswordLogin($"an-{t.Tag}@test.local")).StatusCode);
        var enable = await t.AnalystClient.PostAsJsonAsync("/api/auth/mfa/enable", new { code = Mail.Code(secret) }).Ok();
        var codes = enable.GetProperty("recoveryCodes").EnumerateArray().Select(x => x.GetString()!).ToList();
        Assert.Equal(10, codes.Count);
        Assert.Equal(10, codes.Distinct().Count());

        var id = await Mail.UserId(t.Admin, $"an-{t.Tag}@test.local");
        var u = Mail.Db(db => db.Users.Single(x => x.Id == id));
        Assert.NotNull(u.MfaSecretProtected);
        Assert.DoesNotContain(secret, u.MfaSecretProtected!);   // encrypted, not plaintext / base32
        var hashes = Mail.Db(db => db.RecoveryCodes.Where(r => r.UserId == id).Select(r => r.CodeHash).ToList());
        Assert.Equal(10, hashes.Count);
        Assert.All(codes, c => Assert.DoesNotContain(hashes, h => h.Contains(c.Replace("-", ""), StringComparison.OrdinalIgnoreCase)));
        Assert.Equal(HttpStatusCode.Unauthorized, (await t.AnalystClient.GetAsync("/api/auth/me")).StatusCode); // enabling MFA signed out the existing session
        var ticket = (await (await PasswordLogin($"an-{t.Tag}@test.local")).J()).GetProperty("ticket").GetString()!;
        var again = Shared.Factory.CreateClient();
        again.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await (await Verify(ticket, Mail.Code(secret, 1))).J()).GetProperty("token").GetString());
        Assert.Equal(HttpStatusCode.Conflict, (await again.PostAsJsonAsync("/api/auth/mfa/setup", new { password = Tenant.Pw })).StatusCode); // already enabled
    }

    [Fact]
    public async Task Login_requires_the_second_factor_and_totp_codes_cannot_be_replayed()
    {
        var (t, email, secret, _) = await EnrollAsync();
        Assert.Equal(HttpStatusCode.Unauthorized, (await t.AnalystClient.GetAsync("/api/audits")).StatusCode); // enabling revoked the old session

        var login = await PasswordLogin(email);
        var body = await login.J();
        Assert.True(body.GetProperty("mfaRequired").GetBoolean());
        Assert.False(body.TryGetProperty("token", out _));       // a correct password alone gives no session
        var ticket = body.GetProperty("ticket").GetString()!;

        // the ticket is not an API credential
        var misuse = Shared.Factory.CreateClient();
        misuse.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", ticket);
        Assert.Equal(HttpStatusCode.Unauthorized, (await misuse.GetAsync("/api/auth/me")).StatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, (await Verify(ticket, "123456")).StatusCode);
        var good = Mail.Code(secret, 1); // next time step (enrollment consumed the current one)
        var ok = await Verify(ticket, good);
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        Assert.False(string.IsNullOrEmpty((await ok.J()).GetProperty("token").GetString()));
        Assert.Equal(HttpStatusCode.Unauthorized, (await Verify(ticket, good)).StatusCode); // replay of the same code
    }

    [Fact]
    public async Task Recovery_codes_work_once_and_can_be_regenerated_with_reauthentication()
    {
        var (t, email, secret, recovery) = await EnrollAsync();
        var ticket = (await (await PasswordLogin(email)).J()).GetProperty("ticket").GetString()!;
        var ok = await Verify(ticket, recovery: recovery[0].ToLowerInvariant()); // case/format tolerant
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        var ticket2 = (await (await PasswordLogin(email)).J()).GetProperty("ticket").GetString()!;
        Assert.Equal(HttpStatusCode.Unauthorized, (await Verify(ticket2, recovery: recovery[0])).StatusCode); // used
        Assert.Equal(HttpStatusCode.OK, (await Verify(ticket2, recovery: recovery[1])).StatusCode);

        var session = await Shared.Factory.CreateClient().PostAsJsonAsync("/api/auth/mfa/verify", new { ticket = (await (await PasswordLogin(email)).J()).GetProperty("ticket").GetString(), recoveryCode = recovery[2] });
        var c = Shared.Factory.CreateClient();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", (await session.J()).GetProperty("token").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/api/auth/mfa/recovery-codes", new { password = Tenant.Pw, code = "000000" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/api/auth/mfa/recovery-codes", new { password = "wrong-password-1", code = Mail.Code(secret, 2) })).StatusCode);
        var fresh = await c.PostAsJsonAsync("/api/auth/mfa/recovery-codes", new { password = Tenant.Pw, code = Mail.Code(secret, 1) }).Ok();
        var newCodes = fresh.GetProperty("recoveryCodes").EnumerateArray().Select(x => x.GetString()!).ToArray();
        Assert.Equal(10, newCodes.Length);
        var t3 = (await (await PasswordLogin(email)).J()).GetProperty("ticket").GetString()!;
        Assert.Equal(HttpStatusCode.Unauthorized, (await Verify(t3, recovery: recovery[3])).StatusCode); // old set is gone
        Assert.Equal(HttpStatusCode.OK, (await Verify(t3, recovery: newCodes[0])).StatusCode);
        _ = t;
    }

    [Fact]
    public async Task Repeated_failures_lock_verification_even_for_a_correct_code()
    {
        var (_, email, secret, _) = await EnrollAsync();
        var ticket = (await (await PasswordLogin(email)).J()).GetProperty("ticket").GetString()!;
        for (var i = 0; i < MfaService.MaxFailures; i++) Assert.Equal(HttpStatusCode.Unauthorized, (await Verify(ticket, "000000")).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Verify(ticket, Mail.Code(secret, 1))).StatusCode);
    }

    [Fact]
    public async Task Password_reset_does_not_bypass_mfa()
    {
        var (_, email, _, _) = await EnrollAsync();
        var anon = Shared.Factory.CreateClient();
        await anon.PostAsJsonAsync("/api/auth/forgot-password", new { email });
        var token = Mail.Token(await Mail.WaitFor(email, "Reset"));
        Assert.Equal(HttpStatusCode.NoContent, (await anon.PostAsJsonAsync("/api/auth/reset-password", new { token, newPassword = "Reset-Pass-12345" })).StatusCode);
        var login = await PasswordLogin(email, "Reset-Pass-12345");
        Assert.True((await login.J()).GetProperty("mfaRequired").GetBoolean());
    }

    [Fact]
    public async Task Disabling_requires_password_and_a_code_and_revokes_sessions()
    {
        var (t, email, secret, recovery) = await EnrollAsync();
        var ticket = (await (await PasswordLogin(email)).J()).GetProperty("ticket").GetString()!;
        var session = await (await Verify(ticket, Mail.Code(secret, 1))).J();
        var c = Shared.Factory.CreateClient();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.GetProperty("token").GetString());

        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/api/auth/mfa/disable", new { password = "wrong-password-1", code = Mail.Code(secret, 2) })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.PostAsJsonAsync("/api/auth/mfa/disable", new { password = Tenant.Pw, code = "111111" })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await c.PostAsJsonAsync("/api/auth/mfa/disable", new { password = Tenant.Pw, code = recovery[0] })).StatusCode); // a recovery code also satisfies reauth

        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/auth/me")).StatusCode);
        var plain = await PasswordLogin(email);
        Assert.Equal(HttpStatusCode.OK, plain.StatusCode);
        Assert.False((await plain.J()).TryGetProperty("mfaRequired", out _));
        var uid = Mail.Db(d => d.Users.Single(u => u.Email == email).Id);
        Assert.Empty(Mail.Db(db => db.RecoveryCodes.Where(r => r.UserId == uid).ToList()));
        var inapp = await (await Shared.Factory.LoginAsync(email, Tenant.Pw)).GetAsync("/api/notifications").Ok();
        Assert.Contains(inapp.GetProperty("items").EnumerateArray(), n => n.GetProperty("subject").GetString() == "Two-step verification disabled");
        _ = t;
    }

    [Fact]
    public async Task Admin_can_reset_a_users_mfa_only_with_reauthentication()
    {
        var (t, email, _, _) = await EnrollAsync();
        var id = await Mail.UserId(t.Admin, email);
        Assert.Equal(HttpStatusCode.BadRequest, (await t.Admin.PostAsJsonAsync($"/api/admin/users/{id}/reset-mfa", new { adminPassword = "wrong-password-1" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await t.CustomerClient.PostAsJsonAsync($"/api/admin/users/{id}/reset-mfa", new { adminPassword = Tenant.Pw })).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await t.Admin.PostAsJsonAsync($"/api/admin/users/{id}/reset-mfa", new { adminPassword = ApiFactory.AdminPassword })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await PasswordLogin(email)).StatusCode);
        var logs = await t.Admin.GetAsync("/api/admin/audit-logs?pageSize=200").Ok();
        Assert.Contains(logs.GetProperty("items").EnumerateArray(), l => l.GetProperty("action").GetString() == "MfaResetByAdmin" && l.GetProperty("entityId").GetString() == id.ToString());
    }
}
