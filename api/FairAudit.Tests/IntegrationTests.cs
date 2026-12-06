using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FairAudit.Api.Data;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.EntityFrameworkCore;

namespace FairAudit.Tests;

public class AuthTests
{
    [Fact]
    public async Task Login_succeeds_and_failures_are_generic()
    {
        var f = Shared.Factory;
        var c = f.CreateClient();
        var bad = await c.PostAsJsonAsync("/api/auth/login", new { email = ApiFactory.AdminEmail, password = "wrong-password-1" });
        var unknown = await c.PostAsJsonAsync("/api/auth/login", new { email = "nobody@test.local", password = "wrong-password-1" });
        Assert.Equal(HttpStatusCode.Unauthorized, bad.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, unknown.StatusCode);
        Assert.Equal(await bad.Content.ReadAsStringAsync(), await unknown.Content.ReadAsStringAsync()); // no user enumeration
        var ok = await f.LoginAsync(ApiFactory.AdminEmail, ApiFactory.AdminPassword);
        var me = await ok.GetAsync("/api/auth/me").Ok();
        Assert.Equal("SuperAdmin", me.GetProperty("role").GetString());
    }

    [Fact]
    public async Task Passwords_are_stored_hashed()
    {
        var t = await Tenant.CreateAsync();
        using var scope = Shared.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var hash = await db.Users.Where(u => u.Email == $"cu-{t.Tag}@test.local").Select(u => u.PasswordHash).SingleAsync();
        Assert.NotEqual(Tenant.Pw, hash);
        Assert.DoesNotContain(Tenant.Pw, hash);
        Assert.True(hash.Length > 40);
    }

    [Fact]
    public async Task Protected_endpoints_require_a_token()
    {
        var c = Shared.Factory.CreateClient();
        foreach (var url in new[] { "/api/auth/me", "/api/datasets", "/api/reports", "/api/audits", "/api/admin/users", "/api/me/subscription" })
            Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync(url)).StatusCode);
    }

    [Fact]
    public async Task Deactivated_user_is_locked_out_immediately_even_with_a_valid_token()
    {
        var t = await Tenant.CreateAsync();
        Assert.Equal(HttpStatusCode.OK, (await t.CustomerClient.GetAsync("/api/reports")).StatusCode);
        var users = await t.Admin.GetAsync("/api/admin/users").Ok();
        var id = users.EnumerateArray().First(u => u.GetProperty("email").GetString() == $"cu-{t.Tag}@test.local").GetProperty("id").GetGuid();
        await t.Admin.PutAsJsonAsync($"/api/admin/users/{id}", new { isActive = false }).Ok();
        Assert.Equal(HttpStatusCode.Unauthorized, (await t.CustomerClient.GetAsync("/api/reports")).StatusCode);
        var login = await Shared.Factory.CreateClient().PostAsJsonAsync("/api/auth/login", new { email = $"cu-{t.Tag}@test.local", password = Tenant.Pw });
        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
    }

    [Fact]
    public async Task Deactivating_a_customer_blocks_its_users()
    {
        var t = await Tenant.CreateAsync();
        await t.Admin.PutAsJsonAsync($"/api/admin/customers/{t.CustomerId}", new { isActive = false, analystId = t.AnalystId }).Ok();
        Assert.Equal(HttpStatusCode.Unauthorized, (await t.CustomerClient.GetAsync("/api/reports")).StatusCode);
    }

    [Fact]
    public async Task Login_is_rate_limited()
    {
        _ = Shared.Factory; // make sure the test database exists first
        await using var f = new ApiFactory(loginLimit: 3, migrate: false);
        var c = f.CreateClient();
        var codes = new List<HttpStatusCode>();
        for (var i = 0; i < 5; i++)
            codes.Add((await c.PostAsJsonAsync("/api/auth/login", new { email = "x@test.local", password = "wrong-password-1" })).StatusCode);
        Assert.Contains(HttpStatusCode.TooManyRequests, codes);
        Assert.Equal(HttpStatusCode.Unauthorized, codes[0]);
    }

    [Fact]
    public async Task Weak_passwords_are_rejected_when_creating_users()
    {
        var t = await Tenant.CreateAsync();
        var r = await t.Admin.PostAsJsonAsync("/api/admin/users", new { email = $"weak-{t.Tag}@test.local", displayName = "W", role = "Analyst", password = "short1" });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
    }
}

public class RoleAuthorizationTests
{
    [Fact]
    public async Task Only_super_admin_can_use_admin_endpoints()
    {
        var t = await Tenant.CreateAsync();
        foreach (var url in new[] { "/api/admin/users", "/api/admin/customers", "/api/admin/plans", "/api/admin/subscriptions", "/api/admin/audit-logs", "/api/admin/overview" })
        {
            Assert.Equal(HttpStatusCode.Forbidden, (await t.CustomerClient.GetAsync(url)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await t.AnalystClient.GetAsync(url)).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await t.Admin.GetAsync(url)).StatusCode);
        }
        var promote = await t.CustomerClient.PostAsJsonAsync("/api/admin/users", new { email = "evil@test.local", displayName = "E", role = "SuperAdmin", password = "Evil-Password-123" });
        Assert.Equal(HttpStatusCode.Forbidden, promote.StatusCode);
    }

    [Fact]
    public async Task Customers_cannot_run_publish_or_view_internal_audits()
    {
        var t = await Tenant.CreateAsync();
        var ds = await t.UploadAsCustomerAsync();
        var run = await t.CustomerClient.PostAsJsonAsync("/api/audits", new { datasetId = ds, yPred = "pred_ok", sensitiveAttributes = new[] { "gender" } });
        Assert.Equal(HttpStatusCode.Forbidden, run.StatusCode);
        var audit = await t.RunAuditAsync(ds);
        Assert.Equal(HttpStatusCode.Forbidden, (await t.CustomerClient.PostAsync($"/api/audits/{audit}/publish", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await t.CustomerClient.GetAsync($"/api/audits/{audit}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await t.CustomerClient.PutAsJsonAsync($"/api/audits/{audit}/notes", new { notes = "x" })).StatusCode);
    }

    [Fact]
    public async Task Staff_cannot_use_customer_only_subscription_endpoints()
    {
        var t = await Tenant.CreateAsync();
        Assert.Equal(HttpStatusCode.Forbidden, (await t.AnalystClient.GetAsync("/api/me/subscription")).StatusCode);
    }

    [Fact]
    public async Task Admin_cannot_demote_themselves()
    {
        var t = await Tenant.CreateAsync();
        var me = await t.Admin.GetAsync("/api/auth/me").Ok();
        var r = await t.Admin.PutAsJsonAsync($"/api/admin/users/{me.GetProperty("id").GetGuid()}", new { role = "Analyst" });
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
    }
}

public class IsolationTests
{
    [Fact]
    public async Task Customer_cannot_see_another_customers_datasets_or_reports()
    {
        var a = await Tenant.CreateAsync();
        var b = await Tenant.CreateAsync();
        var dsA = await a.UploadAsCustomerAsync();
        var auditA = await a.RunAuditAsync(dsA);
        await a.AnalystClient.PostAsync($"/api/audits/{auditA}/publish", null).Ok();

        Assert.Equal(HttpStatusCode.NotFound, (await b.CustomerClient.GetAsync($"/api/reports/{auditA}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await b.CustomerClient.GetAsync($"/api/reports/{auditA}/csv")).StatusCode);
        var listB = await b.CustomerClient.GetAsync("/api/datasets").Ok();
        Assert.DoesNotContain(listB.EnumerateArray(), d => d.GetProperty("id").GetGuid() == dsA);
        var reportsB = await b.CustomerClient.GetAsync("/api/reports").Ok();
        Assert.Empty(reportsB.EnumerateArray());
        Assert.Equal(HttpStatusCode.OK, (await a.CustomerClient.GetAsync($"/api/reports/{auditA}")).StatusCode);
    }

    [Fact]
    public async Task Customer_cannot_upload_into_another_customer_by_supplying_an_id()
    {
        var a = await Tenant.CreateAsync();
        var b = await Tenant.CreateAsync();
        // customerId is ignored for customers: the upload lands in the caller's own customer.
        var r = await a.CustomerClient.PostAsync("/api/datasets", Http.Csv("x.csv", Http.ValidCsv(), b.CustomerId)).Ok();
        var mine = await a.CustomerClient.GetAsync("/api/datasets").Ok();
        var theirs = await b.CustomerClient.GetAsync("/api/datasets").Ok();
        Assert.Contains(mine.EnumerateArray(), d => d.GetProperty("id").GetGuid() == r.GetProperty("id").GetGuid());
        Assert.Empty(theirs.EnumerateArray());
    }

    [Fact]
    public async Task Analyst_only_accesses_assigned_customers_and_reassignment_is_immediate()
    {
        var a = await Tenant.CreateAsync();
        var b = await Tenant.CreateAsync();
        var dsB = await b.UploadAsCustomerAsync();
        var auditB = await b.RunAuditAsync(dsB);

        // analyst A is not assigned to customer B
        var list = await a.AnalystClient.GetAsync("/api/datasets").Ok();
        Assert.DoesNotContain(list.EnumerateArray(), d => d.GetProperty("id").GetGuid() == dsB);
        Assert.Equal(HttpStatusCode.NotFound, (await a.AnalystClient.GetAsync($"/api/audits/{auditB}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await a.AnalystClient.PostAsync($"/api/audits/{auditB}/publish", null)).StatusCode);
        var run = await a.AnalystClient.PostAsJsonAsync("/api/audits", new { datasetId = dsB, yPred = "pred_ok", sensitiveAttributes = new[] { "gender" } });
        Assert.Equal(HttpStatusCode.NotFound, run.StatusCode);
        var up = await a.AnalystClient.PostAsync("/api/datasets", Http.Csv("x.csv", Http.ValidCsv(), b.CustomerId));
        Assert.Equal(HttpStatusCode.NotFound, up.StatusCode);

        // reassign customer B to analyst A: access changes at once, with the same token
        await a.Admin.PutAsJsonAsync($"/api/admin/customers/{b.CustomerId}", new { analystId = a.AnalystId }).Ok();
        Assert.Equal(HttpStatusCode.OK, (await a.AnalystClient.GetAsync($"/api/audits/{auditB}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await b.AnalystClient.GetAsync($"/api/audits/{auditB}")).StatusCode);
    }

    [Fact]
    public async Task Draft_reports_are_invisible_to_customers()
    {
        var t = await Tenant.CreateAsync();
        var audit = await t.RunAuditAsync(await t.UploadAsCustomerAsync());
        Assert.Equal(HttpStatusCode.NotFound, (await t.CustomerClient.GetAsync($"/api/reports/{audit}")).StatusCode);
        Assert.Empty((await t.CustomerClient.GetAsync("/api/reports").Ok()).EnumerateArray());
    }
}

public class WorkflowTests
{
    [Fact]
    public async Task Full_workflow_upload_audit_publish_customer_report_and_download()
    {
        var t = await Tenant.CreateAsync();
        var ds = await t.UploadAsCustomerAsync();
        var run = await t.AnalystClient.PostAsJsonAsync("/api/audits", new { datasetId = ds, yTrue = "actual", yPred = "pred_fail", positiveLabel = "1", sensitiveAttributes = new[] { "gender", "age_band" } }).Ok();
        Assert.Equal("High", run.GetProperty("risk").GetString());
        var id = run.GetProperty("id").GetGuid();

        await t.AnalystClient.PutAsJsonAsync($"/api/audits/{id}/notes", new { notes = "INTERNAL-ONLY-NOTE" }).Ok();
        var internalView = await t.AnalystClient.GetAsync($"/api/audits/{id}").Ok();
        Assert.Equal("INTERNAL-ONLY-NOTE", internalView.GetProperty("analystNotes").GetString());
        Assert.Equal(8, internalView.GetProperty("metrics").GetArrayLength());       // 4 metrics x 2 attributes
        Assert.Equal("Fail", internalView.GetProperty("metrics").EnumerateArray().First(m => m.GetProperty("key").GetString() == "demographic_parity_difference").GetProperty("status").GetString());

        await t.AnalystClient.PostAsync($"/api/audits/{id}/publish", null).Ok();
        Assert.Equal(HttpStatusCode.Conflict, (await t.AnalystClient.PostAsync($"/api/audits/{id}/publish", null)).StatusCode);

        var report = await t.CustomerClient.GetAsync($"/api/reports/{id}").Ok();
        Assert.Equal("High", report.GetProperty("risk").GetString());
        Assert.True(report.GetProperty("recommendations").GetArrayLength() > 0);
        Assert.True(report.GetProperty("caveats").GetArrayLength() > 0);
        var raw = report.GetRawText();
        Assert.DoesNotContain("INTERNAL-ONLY-NOTE", raw);
        Assert.False(report.TryGetProperty("analystNotes", out _));
        Assert.False(report.TryGetProperty("failureReason", out _));

        var csv = await t.CustomerClient.GetAsync($"/api/reports/{id}/csv");
        Assert.Equal(HttpStatusCode.OK, csv.StatusCode);
        Assert.Contains("text/csv", csv.Content.Headers.ContentType!.ToString());
        var body = await csv.Content.ReadAsStringAsync();
        Assert.Contains("Demographic parity difference", body);
        Assert.DoesNotContain("INTERNAL-ONLY-NOTE", body);
    }

    [Fact]
    public async Task Missing_ground_truth_marks_metrics_not_available_and_never_low_risk_by_default()
    {
        var t = await Tenant.CreateAsync();
        var id = await t.RunAuditAsync(await t.UploadAsCustomerAsync(), "pred_ok", truth: null);
        var a = await t.AnalystClient.GetAsync($"/api/audits/{id}").Ok();
        var statuses = a.GetProperty("metrics").EnumerateArray().Select(m => (m.GetProperty("key").GetString()!, m.GetProperty("status").GetString()!)).ToList();
        Assert.Contains(("equal_opportunity_difference", "NotAvailable"), statuses);
        Assert.Contains(("equalized_odds_difference", "NotAvailable"), statuses);
        Assert.Contains(a.GetProperty("caveats").EnumerateArray(), c => c.GetString()!.Contains("could not be computed"));
        Assert.Contains(a.GetProperty("recommendations").EnumerateArray(), r => r.GetProperty("body").GetString()!.Contains("NOT been treated as a pass"));
    }

    [Fact]
    public async Task Engine_failure_is_persisted_as_failed_hidden_from_customer_and_unpublishable()
    {
        var t = await Tenant.CreateAsync();
        var ds = await t.UploadAsCustomerAsync();
        var r = await t.AnalystClient.PostAsJsonAsync("/api/audits", new { datasetId = ds, yTrue = "actual", yPred = "pred_boom", sensitiveAttributes = new[] { "gender" } });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, r.StatusCode);
        var body = await r.J();
        var id = body.GetProperty("id").GetGuid();
        Assert.Equal("Failed", body.GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.Conflict, (await t.AnalystClient.PostAsync($"/api/audits/{id}/publish", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await t.CustomerClient.GetAsync($"/api/reports/{id}")).StatusCode);
        var detail = await t.AnalystClient.GetAsync($"/api/audits/{id}").Ok();
        Assert.Equal("Failed", detail.GetProperty("status").GetString());
    }

    [Fact]
    public async Task Invalid_audit_requests_are_rejected_before_calling_the_engine()
    {
        var t = await Tenant.CreateAsync();
        var ds = await t.UploadAsCustomerAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await t.AnalystClient.PostAsJsonAsync("/api/audits", new { datasetId = ds, yPred = "nope", sensitiveAttributes = new[] { "gender" } })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await t.AnalystClient.PostAsJsonAsync("/api/audits", new { datasetId = ds, yPred = "pred_ok", sensitiveAttributes = new[] { "ghost" } })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await t.AnalystClient.PostAsJsonAsync("/api/audits", new { datasetId = ds, yPred = "pred_ok", sensitiveAttributes = Array.Empty<string>() })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await t.AnalystClient.PostAsJsonAsync("/api/audits", new { datasetId = ds, yPred = "pred_ok", sensitiveAttributes = new[] { "pred_ok" } })).StatusCode);
    }

    [Fact]
    public async Task Audit_actions_are_logged()
    {
        var t = await Tenant.CreateAsync();
        var id = await t.RunAuditAsync(await t.UploadAsCustomerAsync());
        await t.AnalystClient.PostAsync($"/api/audits/{id}/publish", null).Ok();
        var logs = await t.Admin.GetAsync("/api/admin/audit-logs?pageSize=200").Ok();
        var actions = logs.GetProperty("items").EnumerateArray().Where(l => l.GetProperty("entityId").GetString() == id.ToString()).Select(l => l.GetProperty("action").GetString()).ToList();
        Assert.Contains("AuditRun", actions);
        Assert.Contains("ReportPublished", actions);
    }
}

public class UploadValidationTests
{
    [Fact]
    public async Task Bad_files_are_rejected()
    {
        var t = await Tenant.CreateAsync();
        async Task<HttpStatusCode> Up(string name, string content) => (await t.CustomerClient.PostAsync("/api/datasets", Http.Csv(name, content))).StatusCode;
        Assert.Equal(HttpStatusCode.BadRequest, await Up("data.txt", Http.ValidCsv()));            // wrong extension
        Assert.Equal(HttpStatusCode.BadRequest, await Up("data.csv", "a,b\n1,2\n"));                // too few rows
        Assert.Equal(HttpStatusCode.BadRequest, await Up("data.csv", "a,b\n" + string.Concat(Enumerable.Repeat("1,2,3\n", 30)))); // ragged
        Assert.Equal(HttpStatusCode.BadRequest, await Up("../../evil.csv", "x"));                   // junk content, name is never trusted
        var empty = await t.CustomerClient.PostAsync("/api/datasets", new MultipartFormDataContent());
        Assert.Equal(HttpStatusCode.BadRequest, empty.StatusCode);
    }

    [Fact]
    public async Task Uploaded_file_is_stored_privately_under_a_server_generated_name()
    {
        var t = await Tenant.CreateAsync();
        await t.CustomerClient.PostAsync("/api/datasets", Http.Csv("../../traversal name.csv", Http.ValidCsv())).Ok();
        var files = Directory.GetFiles(Shared.Factory.StorageRoot, "*.csv");
        Assert.NotEmpty(files);
        Assert.All(files, f => Assert.Matches("^[0-9a-f]{32}\\.csv$", Path.GetFileName(f)));
        var list = await t.CustomerClient.GetAsync("/api/datasets").Ok();
        Assert.DoesNotContain("storedName", list.GetRawText(), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task File_larger_than_plan_limit_is_rejected_413()
    {
        var t = await Tenant.CreateAsync(maxUploadMb: 1);
        var big = Http.ValidCsv(40) + string.Concat(Enumerable.Repeat("F,18-25,1,1,1,1,1,pad-pad-pad-pad-pad-pad-pad-pad-pad-pad-pad-pad\n", 0)) + new string('x', 1_100_000);
        var r = await t.CustomerClient.PostAsync("/api/datasets", Http.Csv("big.csv", big));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, r.StatusCode);
    }
}

public class SubscriptionEnforcementTests
{
    [Fact]
    public async Task Quota_is_enforced_on_the_server_and_counted()
    {
        var t = await Tenant.CreateAsync(maxSubmissions: 2);
        await t.UploadAsCustomerAsync();
        await t.UploadAsCustomerAsync();
        var third = await t.CustomerClient.PostAsync("/api/datasets", Http.Csv("d.csv", Http.ValidCsv()));
        Assert.Equal(HttpStatusCode.Forbidden, third.StatusCode);
        Assert.Equal("quota_exceeded", (await third.J()).GetProperty("code").GetString());
        // an Analyst submitting on the customer's behalf consumes the same quota
        var viaAnalyst = await t.AnalystClient.PostAsync("/api/datasets", Http.Csv("d.csv", Http.ValidCsv(), t.CustomerId));
        Assert.Equal(HttpStatusCode.Forbidden, viaAnalyst.StatusCode);
        var sub = await t.CustomerClient.GetAsync("/api/me/subscription").Ok();
        var s = sub.GetProperty("subscription");
        Assert.Equal(2, s.GetProperty("usedSubmissions").GetInt32());
        Assert.Equal(0, s.GetProperty("remainingSubmissions").GetInt32());
    }

    [Fact]
    public async Task Concurrent_uploads_cannot_exceed_the_quota()
    {
        var t = await Tenant.CreateAsync(maxSubmissions: 3);
        var tasks = Enumerable.Range(0, 8).Select(_ => t.CustomerClient.PostAsync("/api/datasets", Http.Csv("d.csv", Http.ValidCsv()))).ToArray();
        var results = await Task.WhenAll(tasks);
        Assert.Equal(3, results.Count(r => r.StatusCode == HttpStatusCode.Created));
        Assert.Equal(5, results.Count(r => r.StatusCode == HttpStatusCode.Forbidden));
    }

    [Theory]
    [InlineData("suspend")]
    [InlineData("cancel")]
    public async Task Suspended_or_cancelled_subscription_blocks_new_submissions(string action)
    {
        var t = await Tenant.CreateAsync();
        await t.Admin.PostAsJsonAsync($"/api/admin/subscriptions/{t.SubscriptionId}/action", new { action }).Ok();
        var r = await t.CustomerClient.PostAsync("/api/datasets", Http.Csv("d.csv", Http.ValidCsv()));
        Assert.Equal(HttpStatusCode.Forbidden, r.StatusCode);
        Assert.Equal("subscription_inactive", (await r.J()).GetProperty("code").GetString());
    }

    [Fact]
    public async Task Pending_and_missing_subscriptions_block_submissions()
    {
        var pending = await Tenant.CreateAsync(status: "Pending");
        Assert.Equal(HttpStatusCode.Forbidden, (await pending.CustomerClient.PostAsync("/api/datasets", Http.Csv("d.csv", Http.ValidCsv()))).StatusCode);

        var t = await Tenant.CreateAsync();
        var cust = await t.Admin.PostAsJsonAsync("/api/admin/customers", new { name = "NoSub " + t.Tag, analystId = t.AnalystId }).Ok();
        var cid = cust.GetProperty("id").GetGuid();
        var r = await t.AnalystClient.PostAsync("/api/datasets", Http.Csv("d.csv", Http.ValidCsv(), cid));
        Assert.Equal(HttpStatusCode.Forbidden, r.StatusCode);
    }

    [Fact]
    public async Task Expired_subscription_blocks_new_submissions_but_published_reports_stay_accessible()
    {
        var t = await Tenant.CreateAsync();
        var ds = await t.UploadAsCustomerAsync();
        var audit = await t.RunAuditAsync(ds);
        await t.AnalystClient.PostAsync($"/api/audits/{audit}/publish", null).Ok();

        // force expiry directly in the database
        using (var scope = Shared.Factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Subscriptions.Where(s => s.Id == t.SubscriptionId).ExecuteUpdateAsync(s => s.SetProperty(x => x.ExpiryUtc, DateTime.UtcNow.AddDays(-1)).SetProperty(x => x.StartUtc, DateTime.UtcNow.AddDays(-40)));
        }
        var sub = await t.CustomerClient.GetAsync("/api/me/subscription").Ok();
        Assert.Equal("Expired", sub.GetProperty("subscription").GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.Forbidden, (await t.CustomerClient.PostAsync("/api/datasets", Http.Csv("d.csv", Http.ValidCsv()))).StatusCode);
        // documented policy: previously published reports stay accessible to their owner
        Assert.Equal(HttpStatusCode.OK, (await t.CustomerClient.GetAsync($"/api/reports/{audit}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await t.CustomerClient.GetAsync($"/api/reports/{audit}/csv")).StatusCode);
    }

    [Fact]
    public async Task Expiring_status_is_reported_but_submissions_are_still_allowed()
    {
        var t = await Tenant.CreateAsync(days: 5);
        var sub = await t.CustomerClient.GetAsync("/api/me/subscription").Ok();
        Assert.Equal("Expiring", sub.GetProperty("subscription").GetProperty("status").GetString());
        await t.UploadAsCustomerAsync();
        var expiring = await t.Admin.GetAsync("/api/admin/subscriptions/expiring").Ok();
        Assert.Contains(expiring.EnumerateArray(), e => e.GetProperty("customerId").GetGuid() == t.CustomerId);
    }

    [Fact]
    public async Task Renewal_restores_access_resets_quota_and_records_history()
    {
        var t = await Tenant.CreateAsync(maxSubmissions: 1);
        await t.UploadAsCustomerAsync();
        Assert.Equal(HttpStatusCode.Forbidden, (await t.CustomerClient.PostAsync("/api/datasets", Http.Csv("d.csv", Http.ValidCsv()))).StatusCode);
        await t.Admin.PostAsJsonAsync($"/api/admin/subscriptions/{t.SubscriptionId}/action", new { action = "suspend" }).Ok();
        await t.Admin.PostAsJsonAsync($"/api/admin/subscriptions/{t.SubscriptionId}/action", new { action = "renew", days = 30 }).Ok();
        await t.UploadAsCustomerAsync();
        var history = await t.Admin.GetAsync($"/api/admin/subscriptions/{t.SubscriptionId}/history").Ok();
        var actions = history.EnumerateArray().Select(h => h.GetProperty("action").GetString()).ToList();
        Assert.Contains("assigned", actions.Select(a => a!.ToLowerInvariant()));
        Assert.Contains("suspend", actions);
        Assert.Contains("renew", actions);
    }

    [Fact]
    public async Task Cancelled_subscription_cannot_be_reactivated_or_renewed()
    {
        var t = await Tenant.CreateAsync();
        await t.Admin.PostAsJsonAsync($"/api/admin/subscriptions/{t.SubscriptionId}/action", new { action = "cancel" }).Ok();
        Assert.Equal(HttpStatusCode.Conflict, (await t.Admin.PostAsJsonAsync($"/api/admin/subscriptions/{t.SubscriptionId}/action", new { action = "activate" })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await t.Admin.PostAsJsonAsync($"/api/admin/subscriptions/{t.SubscriptionId}/action", new { action = "renew" })).StatusCode);
    }

    [Fact]
    public async Task Customer_can_request_renewal_and_admin_sees_and_resolves_it()
    {
        var t = await Tenant.CreateAsync();
        var r = await t.CustomerClient.PostAsJsonAsync("/api/me/subscription-requests", new { kind = "Upgrade", requestedPlanId = t.PlanId, message = "Need more quota" });
        Assert.Equal(HttpStatusCode.Accepted, r.StatusCode);
        Assert.DoesNotContain("paid", (await r.Content.ReadAsStringAsync()), StringComparison.OrdinalIgnoreCase);
        var bad = await t.CustomerClient.PostAsJsonAsync("/api/me/subscription-requests", new { kind = "Gift", message = "x" });
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        var all = await t.Admin.GetAsync("/api/admin/subscription-requests").Ok();
        var mine = all.EnumerateArray().First(x => x.GetProperty("customerId").GetGuid() == t.CustomerId);
        Assert.Equal("Open", mine.GetProperty("status").GetString());
        await t.Admin.PostAsJsonAsync($"/api/admin/subscription-requests/{mine.GetProperty("id").GetGuid()}/resolve", new { status = "Resolved" }).Ok();
        Assert.Equal(HttpStatusCode.Forbidden, (await t.AnalystClient.GetAsync("/api/admin/subscription-requests")).StatusCode);
    }

    [Fact]
    public async Task Plan_changes_are_persisted_and_disabled_plans_are_hidden_from_the_public()
    {
        var t = await Tenant.CreateAsync();
        var anon = Shared.Factory.CreateClient();
        var before = await anon.GetAsync("/api/public/plans").Ok();
        Assert.Contains(before.EnumerateArray(), p => p.GetProperty("id").GetGuid() == t.PlanId);
        Assert.All(before.EnumerateArray(), p => Assert.True(p.TryGetProperty("isPriceConfirmed", out _)));

        await t.Admin.PutAsJsonAsync($"/api/admin/plans/{t.PlanId}", new
        {
            name = "Plan " + t.Tag, description = "t", monthlyPrice = 99, yearlyPrice = 990, currency = "INR", isPriceConfirmed = true,
            maxSubmissions = 10, maxUploadMb = 5, storageMb = 100, reportAccess = "r", supportLevel = "s", features = "a", isActive = false, sortOrder = 9
        }).Ok();
        var after = await anon.GetAsync("/api/public/plans").Ok();
        Assert.DoesNotContain(after.EnumerateArray(), p => p.GetProperty("id").GetGuid() == t.PlanId);
        var adminView = await t.Admin.GetAsync("/api/admin/plans").Ok();
        var p = adminView.EnumerateArray().First(x => x.GetProperty("id").GetGuid() == t.PlanId);
        Assert.Equal(99m, p.GetProperty("monthlyPrice").GetDecimal());
        Assert.False(p.GetProperty("isActive").GetBoolean());
    }
}

public class PublicTests
{
    [Fact]
    public async Task Seeded_plans_are_marked_as_proposed_pricing()
    {
        var plans = await Shared.Factory.CreateClient().GetAsync("/api/public/plans").Ok();
        var seeded = plans.EnumerateArray().Where(p => new[] { "Starter", "Professional", "Enterprise" }.Contains(p.GetProperty("name").GetString())).ToList();
        Assert.Equal(3, seeded.Count);
        Assert.All(seeded, p => Assert.False(p.GetProperty("isPriceConfirmed").GetBoolean()));
    }

    [Fact]
    public async Task Contact_request_is_validated_stored_and_visible_to_admin_only()
    {
        var anon = Shared.Factory.CreateClient();
        var tag = Guid.NewGuid().ToString("N")[..8];
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/api/public/contact", new { name = "", email = "a@b.co", message = "hi" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await anon.PostAsJsonAsync("/api/public/contact", new { name = "N", email = "not-an-email", message = "hi" })).StatusCode);
        Assert.Equal(HttpStatusCode.Accepted, (await anon.PostAsJsonAsync("/api/public/contact", new { name = "N " + tag, email = "lead@example.com", organization = "Org", kind = "Demo", message = "Please demo " + tag })).StatusCode);
        var admin = await Shared.Factory.LoginAsync(ApiFactory.AdminEmail, ApiFactory.AdminPassword);
        var list = await admin.GetAsync("/api/admin/contact-requests").Ok();
        Assert.Contains(list.EnumerateArray(), c => c.GetProperty("message").GetString()!.Contains(tag));
        Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/admin/contact-requests")).StatusCode);
    }

    [Fact]
    public async Task Cors_only_allows_the_configured_origin()
    {
        var c = Shared.Factory.CreateClient();
        var req = new HttpRequestMessage(HttpMethod.Get, "/api/public/plans");
        req.Headers.Add("Origin", "http://evil.example");
        var r = await c.SendAsync(req);
        Assert.False(r.Headers.Contains("Access-Control-Allow-Origin"));
    }
}
