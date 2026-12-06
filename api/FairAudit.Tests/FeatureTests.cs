using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using FairAudit.Api.Data;
using FairAudit.Api.Domain;
using FairAudit.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FairAudit.Tests;

public class ThrowingEmailSender : IEmailSender
{
    public Task SendAsync(EmailMessage message, CancellationToken ct = default) =>
        throw new InvalidOperationException($"smtp down for {message.To} password=hunter2");
}

public class NotificationTests
{
    private static void MarkVerified(string email) =>
        Mail.Db(db => db.Users.Where(u => u.Email == email).ExecuteUpdate(s => s.SetProperty(u => u.EmailVerifiedUtc, DateTime.UtcNow)));

    [Fact]
    public async Task Publishing_notifies_customer_users_in_app_and_by_email_exactly_once()
    {
        var t = await Tenant.CreateAsync();
        var email = $"cu-{t.Tag}@test.local";
        MarkVerified(email);
        var audit = await t.RunAuditAsync(await t.UploadAsCustomerAsync());
        await t.AnalystClient.PostAsync($"/api/audits/{audit}/publish", null).Ok();

        var list = await t.CustomerClient.GetAsync("/api/notifications").Ok();
        var mine = list.GetProperty("items").EnumerateArray().Where(n => n.GetProperty("type").GetString() == "Report").ToList();
        Assert.Single(mine);
        Assert.True(list.GetProperty("unread").GetInt32() >= 1);
        var mail = await Mail.WaitFor(email, "audit report is available");
        Assert.DoesNotContain("token=", mail.TextBody);

        // mark read, and nobody else can read or mark it
        var id = mine[0].GetProperty("id").GetGuid();
        var other = await Tenant.CreateAsync();
        await other.CustomerClient.PostAsync($"/api/notifications/{id}/read", null);
        Assert.False(Mail.Db(db => db.Notifications.Single(n => n.Id == id).ReadUtc != null));
        await t.CustomerClient.PostAsync($"/api/notifications/{id}/read", null);
        Assert.True(Mail.Db(db => db.Notifications.Single(n => n.Id == id).ReadUtc != null));
        Assert.Empty((await other.CustomerClient.GetAsync("/api/notifications").Ok()).GetProperty("items").EnumerateArray().Where(n => n.GetProperty("type").GetString() == "Report"));
        Assert.Equal(HttpStatusCode.Unauthorized, (await Shared.Factory.CreateClient().GetAsync("/api/notifications")).StatusCode);
    }

    [Fact]
    public async Task Unverified_recipients_get_in_app_notifications_but_no_email()
    {
        var t = await Tenant.CreateAsync();
        var audit = await t.RunAuditAsync(await t.UploadAsCustomerAsync());
        await t.AnalystClient.PostAsync($"/api/audits/{audit}/publish", null).Ok();
        var n = Mail.Db(db => db.Notifications.Where(x => x.Type == "Report" && x.Subject.Contains("report") && x.UserId == db.Users.First(u => u.Email == $"cu-{t.Tag}@test.local").Id).ToList());
        Assert.Single(n);
        Assert.Equal("Skipped", n[0].EmailStatus);
        Assert.Null(DevEmailSink.Latest($"cu-{t.Tag}@test.local", "audit report"));
    }

    [Fact]
    public async Task Analyst_is_notified_of_new_submissions_and_completed_audits()
    {
        var t = await Tenant.CreateAsync();
        var ds = await t.UploadAsCustomerAsync();
        var audit = await t.RunAuditAsync(ds);
        var items = (await t.AnalystClient.GetAsync("/api/notifications").Ok()).GetProperty("items").EnumerateArray().Select(n => n.GetProperty("subject").GetString()).ToList();
        Assert.Contains("New dataset submitted", items);
        Assert.Contains("Audit completed", items);
        _ = audit;
    }

    [Fact]
    public async Task Quota_warnings_are_sent_once_at_80_and_100_percent()
    {
        var t = await Tenant.CreateAsync(maxSubmissions: 5);
        for (var i = 0; i < 5; i++) await t.UploadAsCustomerAsync();
        var subjects = (await t.CustomerClient.GetAsync("/api/notifications").Ok()).GetProperty("items").EnumerateArray().Select(n => n.GetProperty("subject").GetString()).ToList();
        Assert.Single(subjects, "Submission quota almost used");   // at 4 of 5
        Assert.Single(subjects, "Submission quota fully used");    // at 5 of 5
    }

    [Fact]
    public async Task Subscription_changes_and_expiry_notify_without_duplicates()
    {
        var t = await Tenant.CreateAsync(days: 5); // inside the 14-day expiring window
        await t.Admin.PostAsJsonAsync($"/api/admin/subscriptions/{t.SubscriptionId}/action", new { action = "suspend" }).Ok();
        var subj = (await t.CustomerClient.GetAsync("/api/notifications").Ok()).GetProperty("items").EnumerateArray().Select(n => n.GetProperty("subject").GetString()).ToList();
        Assert.Contains("Subscription updated", subj);
        Assert.Contains("Subscription suspended", subj);

        var t2 = await Tenant.CreateAsync(days: 5);
        using var scope = Shared.Factory.Services.CreateScope();
        var monitor = scope.ServiceProvider.GetRequiredService<SubscriptionMonitor>();
        await monitor.RunOnceAsync();
        await monitor.RunOnceAsync(); // second run must not duplicate
        var n = (await t2.CustomerClient.GetAsync("/api/notifications").Ok()).GetProperty("items").EnumerateArray().Count(x => x.GetProperty("subject").GetString() == "Your subscription is expiring soon");
        Assert.Equal(1, n);
    }

    [Fact]
    public async Task Email_provider_failure_is_recorded_safely_and_does_not_break_the_request()
    {
        var t = await Tenant.CreateAsync();
        var email = $"cu-{t.Tag}@test.local";
        MarkVerified(email);
        var audit = await t.RunAuditAsync(await t.UploadAsCustomerAsync());
        await using var failing = new ApiFactory(migrate: false, failingEmail: true);
        var analyst = await failing.LoginAsync($"an-{t.Tag}@test.local", Tenant.Pw);
        Assert.Equal(HttpStatusCode.NoContent, (await analyst.PostAsync($"/api/audits/{audit}/publish", null)).StatusCode);
        var n = Mail.Db(db => db.Notifications.Single(x => x.Type == "Report" && x.UserId == db.Users.First(u => u.Email == email).Id));
        Assert.Equal("Failed", n.EmailStatus);
        Assert.Equal("InvalidOperationException", n.EmailError);          // type only
        Assert.DoesNotContain("hunter2", n.EmailError);
        Assert.DoesNotContain(email, n.EmailError ?? "");
        // still visible in-app
        Assert.Single((await t.CustomerClient.GetAsync("/api/notifications").Ok()).GetProperty("items").EnumerateArray().Where(x => x.GetProperty("type").GetString() == "Report"));
    }
}

public class PiiScannerTests
{
    private static (List<string> H, List<string[]> R) Make(string[] header, Func<int, string[]> row, int n = 100) =>
        (header.ToList(), Enumerable.Range(0, n).Select(row).ToList());

    private static PiiColumn? Col(PiiScan s, string name) => s.Columns.FirstOrDefault(c => c.Column == name);

    [Fact]
    public void Detects_emails_ssn_pan_cards_and_aadhaar_with_high_confidence()
    {
        var (h, r) = Make(["contact", "ssn", "tax", "card", "uid", "score"], i => [$"user{i}@example.com", $"123-45-{1000 + i}", "ABCDE1234F", "4111 1111 1111 1111", "2345 6789 0124".Replace("0124", VerhoeffCheck("234567890", 0)), i.ToString()]);
        var s = PiiScanner.Scan(h, r);
        Assert.Equal("High", Col(s, "contact")!.Confidence);
        Assert.Equal("Email", Col(s, "contact")!.Type);
        Assert.Equal("High", Col(s, "ssn")!.Confidence);
        Assert.Equal("High", Col(s, "tax")!.Confidence);
        Assert.Equal("High", Col(s, "card")!.Confidence);
        Assert.Null(Col(s, "score"));
        Assert.True(s.HasHighConfidence);
    }

    // Computes a Verhoeff check digit so the sample Aadhaar-like number is structurally valid (synthetic).
    private static string VerhoeffCheck(string first11, int _)
    {
        for (var d = 0; d <= 9; d++) if (PiiScanner.Verhoeff(first11 + "0".Substring(0, 0) + d) || PiiScanner.Verhoeff(first11.PadRight(11, '0') + d)) return d.ToString();
        return "0";
    }

    [Fact]
    public void Plain_numeric_columns_are_not_flagged_as_high_confidence_pii()
    {
        var (h, r) = Make(["income", "account_no", "age"], i => [(1_000_000_000L + i * 7919).ToString(), (2_000_000_000L + i).ToString(), (20 + i % 40).ToString()]);
        var s = PiiScanner.Scan(h, r);
        Assert.DoesNotContain(s.Columns, c => c.Confidence == "High");
        Assert.Null(Col(s, "age"));
    }

    [Fact]
    public void Phone_numbers_are_high_only_with_a_header_hint_otherwise_uncertain()
    {
        var (h, r) = Make(["phone", "misc"], i => [$"+91 98765 {40000 + i}", $"+91 98765 {40000 + i}"]);
        var s = PiiScanner.Scan(h, r);
        Assert.Equal("High", Col(s, "phone")!.Confidence);
        Assert.NotEqual("High", Col(s, "misc")!.Confidence);
    }

    [Fact]
    public void Header_hints_without_matching_values_are_low_confidence_and_names_are_not_claimed()
    {
        var (h, r) = Make(["full_name", "gender"], i => [$"Person Number{i}", i % 2 == 0 ? "F" : "M"]);
        var s = PiiScanner.Scan(h, r);
        Assert.Equal("Low", Col(s, "full_name")!.Confidence);
        Assert.Null(Col(s, "gender")); // protected attributes are never flagged as identifiers
        Assert.Contains("Heuristic", s.Notice);
    }

    [Fact]
    public void Missing_values_and_isolated_coincidences_do_not_cause_findings()
    {
        var (h, r) = Make(["notes", "email"], i => [i == 3 ? "ping a@b.co" : "", i % 2 == 0 ? "" : $"u{i}@example.org"]);
        var s = PiiScanner.Scan(h, r);
        Assert.Null(Col(s, "notes"));
        Assert.Equal("High", Col(s, "email")!.Confidence); // ratio is computed over NON-empty values
    }

    [Fact]
    public void Results_never_contain_the_detected_values()
    {
        var (h, r) = Make(["email"], i => [$"secret{i}@example.com"]);
        var json = JsonSerializer.Serialize(PiiScanner.Scan(h, r));
        Assert.DoesNotContain("secret", json);
        Assert.DoesNotContain("example.com", json);
    }

    [Fact]
    public void Large_inputs_are_sampled_and_stay_fast()
    {
        var (h, r) = Make(["email", "x"], i => [$"u{i}@example.com", i.ToString()], 100_000);
        var sw = Stopwatch.StartNew();
        var s = PiiScanner.Scan(h, r);
        Assert.True(sw.Elapsed < TimeSpan.FromSeconds(5), $"took {sw.Elapsed}");
        Assert.True(s.Sampled);
        Assert.Equal(PiiScanner.MaxScanRows, s.RowsScanned);
    }

    [Theory]
    [InlineData("4111111111111111", true)]
    [InlineData("4111111111111112", false)]
    [InlineData("12345", false)]
    public void Luhn_check(string digits, bool expected) => Assert.Equal(expected, PiiScanner.Luhn(digits));

    [Fact]
    public void Masker_redacts_hashes_drops_and_leaves_other_columns_and_blanks_untouched()
    {
        var header = new List<string> { "email", "id", "gender", "score" };
        var rows = new List<string[]> { new[] { "a@b.co", "A1", "F", "1" }, new[] { "", "A2", "M", "0" } };
        var bytes = Masker.Mask(header, rows, [new("email", "redact"), new("id", "hash")], out var newHeader);
        var csv = Encoding.UTF8.GetString(bytes);
        Assert.DoesNotContain("a@b.co", csv);
        Assert.DoesNotContain("A1", csv);
        Assert.Contains("[REDACTED]", csv);
        Assert.Matches("h_[0-9a-f]{12}", csv);
        Assert.Contains("F,1", csv);                                // protected attribute and outcome untouched
        Assert.Equal(4, newHeader.Count);

        var dropped = Masker.Mask(header, rows, [new("email", "drop")], out var h2);
        Assert.Equal(["id", "gender", "score"], h2);
        Assert.DoesNotContain("a@b.co", Encoding.UTF8.GetString(dropped));

        // pseudonyms differ between runs (random per-operation key) so they cannot be linked across files
        var again = Encoding.UTF8.GetString(Masker.Mask(header, rows, [new("id", "hash")], out _));
        var first = Encoding.UTF8.GetString(Masker.Mask(header, rows, [new("id", "hash")], out _));
        Assert.NotEqual(first, again);
    }
}

public class PiiWorkflowTests
{
    private static string PiiCsv(int rows = 40)
    {
        var sb = new StringBuilder("email,gender,age_band,actual,pred_ok,pred_fail,pred_boom,pred_invalid\n");
        for (var i = 0; i < rows; i++) sb.AppendLine($"person{i}@example.com,{(i % 2 == 0 ? "F" : "M")},{(i % 3 == 0 ? "18-25" : "26-40")},{i % 2},{i % 2},{i % 2},{i % 2},{i % 2}");
        return sb.ToString();
    }

    private static string StoredPath(Guid datasetId) =>
        Path.Combine(Shared.Factory.StorageRoot, Mail.Db(db => db.Datasets.Single(d => d.Id == datasetId).StoredName));

    [Fact]
    public async Task Upload_reports_pii_findings_without_values_and_keeps_the_original_file_intact()
    {
        var t = await Tenant.CreateAsync();
        var csv = PiiCsv();
        var r = await t.CustomerClient.PostAsync("/api/datasets", Http.Csv("people.csv", csv)).Ok();
        Assert.Contains(r.GetProperty("pii").GetProperty("columns").EnumerateArray(), c => c.GetProperty("column").GetString() == "email" && c.GetProperty("confidence").GetString() == "High");
        Assert.DoesNotContain("person1@example.com", r.GetRawText());
        Assert.Equal(csv.Replace("\r\n", "\n"), File.ReadAllText(StoredPath(r.GetProperty("id").GetGuid())).Replace("\r\n", "\n")); // stored unchanged
        var list = await t.CustomerClient.GetAsync("/api/datasets").Ok();
        Assert.DoesNotContain("person1@example.com", list.GetRawText());
    }

    [Fact]
    public async Task Masking_creates_a_new_dataset_and_never_changes_the_original()
    {
        var t = await Tenant.CreateAsync();
        var up = await t.CustomerClient.PostAsync("/api/datasets", Http.Csv("people.csv", PiiCsv())).Ok();
        var id = up.GetProperty("id").GetGuid();
        var before = SHA256.HashData(File.ReadAllBytes(StoredPath(id)));

        var m = await t.CustomerClient.PostAsJsonAsync($"/api/datasets/{id}/mask", new { columns = new[] { new { column = "email", mode = "hash" } } }).Ok();
        var mid = m.GetProperty("id").GetGuid();
        Assert.NotEqual(id, mid);
        Assert.Equal(id, m.GetProperty("parentDatasetId").GetGuid());
        Assert.Equal(before, SHA256.HashData(File.ReadAllBytes(StoredPath(id))));            // original untouched
        var masked = File.ReadAllText(StoredPath(mid));
        Assert.DoesNotContain("@example.com", masked);
        Assert.Contains("F,18-25", masked);                                                   // protected attributes preserved (only chosen columns masked)
        var expires = m.GetProperty("expiresUtc").GetDateTime();
        Assert.InRange(expires, DateTime.UtcNow.AddDays(29), DateTime.UtcNow.AddDays(31));

        // the masked copy can be audited, and does not consume a submission
        var sub = await t.CustomerClient.GetAsync("/api/me/subscription").Ok();
        Assert.Equal(1, sub.GetProperty("subscription").GetProperty("usedSubmissions").GetInt32());
        var audit = await t.RunAuditAsync(mid);
        Assert.NotEqual(Guid.Empty, audit);
        var logs = await t.Admin.GetAsync("/api/admin/audit-logs?pageSize=200").Ok();
        Assert.Contains(logs.GetProperty("items").EnumerateArray(), l => l.GetProperty("action").GetString() == "DatasetMasked");
    }

    [Fact]
    public async Task Masking_validates_input_and_enforces_ownership()
    {
        var a = await Tenant.CreateAsync();
        var b = await Tenant.CreateAsync();
        var id = await a.UploadAsCustomerAsync(PiiCsv());
        async Task<HttpStatusCode> Mask(HttpClient c, object cols) => (await c.PostAsJsonAsync($"/api/datasets/{id}/mask", new { columns = cols })).StatusCode;
        Assert.Equal(HttpStatusCode.NotFound, await Mask(b.CustomerClient, new[] { new { column = "email", mode = "redact" } }));
        Assert.Equal(HttpStatusCode.NotFound, await Mask(b.AnalystClient, new[] { new { column = "email", mode = "redact" } }));
        Assert.Equal(HttpStatusCode.BadRequest, await Mask(a.CustomerClient, Array.Empty<object>()));
        Assert.Equal(HttpStatusCode.BadRequest, await Mask(a.CustomerClient, new[] { new { column = "nope", mode = "redact" } }));
        Assert.Equal(HttpStatusCode.BadRequest, await Mask(a.CustomerClient, new[] { new { column = "email", mode = "encrypt" } }));
        Assert.Equal(HttpStatusCode.Created, await Mask(a.AnalystClient, new[] { new { column = "email", mode = "drop" } })); // the assigned analyst may mask
    }

    [Fact]
    public async Task High_confidence_pii_adds_a_caveat_to_the_report()
    {
        var t = await Tenant.CreateAsync();
        var id = await t.UploadAsCustomerAsync(PiiCsv());
        var a = await t.AnalystClient.GetAsync($"/api/audits/{await t.RunAuditAsync(id)}").Ok();
        Assert.Contains(a.GetProperty("caveats").EnumerateArray(), c => c.GetString()!.Contains("direct identifiers"));
    }

    [Fact]
    public async Task Retention_cleanup_deletes_expired_files_records_it_and_blocks_new_audits()
    {
        var t = await Tenant.CreateAsync();
        var up = await t.CustomerClient.PostAsync("/api/datasets", Http.Csv("people.csv", PiiCsv())).Ok();
        var id = up.GetProperty("id").GetGuid();
        var m = await t.CustomerClient.PostAsJsonAsync($"/api/datasets/{id}/mask", new { columns = new[] { new { column = "email", mode = "redact" } } }).Ok();
        var mid = m.GetProperty("id").GetGuid();
        var path = StoredPath(mid);
        Assert.True(File.Exists(path));
        var storageBefore = (await t.CustomerClient.GetAsync("/api/me/subscription").Ok()).GetProperty("subscription").GetProperty("usedStorageBytes").GetInt64();

        Mail.Db(db => db.Datasets.Where(d => d.Id == mid).ExecuteUpdate(s => s.SetProperty(d => d.ExpiresUtc, DateTime.UtcNow.AddMinutes(-1))));
        using (var scope = Shared.Factory.Services.CreateScope())
            Assert.True(await scope.ServiceProvider.GetRequiredService<RetentionCleaner>().RunOnceAsync() >= 1);

        Assert.False(File.Exists(path));
        Assert.NotNull(Mail.Db(db => db.Datasets.Single(d => d.Id == mid).FileDeletedUtc));
        var storageAfter = (await t.CustomerClient.GetAsync("/api/me/subscription").Ok()).GetProperty("subscription").GetProperty("usedStorageBytes").GetInt64();
        Assert.True(storageAfter < storageBefore);
        var run = await t.AnalystClient.PostAsJsonAsync("/api/audits", new { datasetId = mid, yPred = "pred_ok", sensitiveAttributes = new[] { "gender" } });
        Assert.Equal(HttpStatusCode.Conflict, run.StatusCode);
        var logs = await t.Admin.GetAsync("/api/admin/audit-logs?pageSize=200").Ok();
        Assert.Contains(logs.GetProperty("items").EnumerateArray(), l => l.GetProperty("action").GetString() == "DatasetFileDeleted" && l.GetProperty("entityId").GetString() == mid.ToString());
        Assert.True(File.Exists(StoredPath(id))); // the original is not touched by masked-copy retention
    }

    [Fact]
    public async Task Owner_can_delete_a_dataset_file_but_audit_results_remain()
    {
        var a = await Tenant.CreateAsync();
        var b = await Tenant.CreateAsync();
        var id = await a.UploadAsCustomerAsync();
        var audit = await a.RunAuditAsync(id);
        await a.AnalystClient.PostAsync($"/api/audits/{audit}/publish", null).Ok();
        var path = StoredPath(id);
        Assert.Equal(HttpStatusCode.NotFound, (await b.CustomerClient.DeleteAsync($"/api/datasets/{id}/file")).StatusCode);
        Assert.True(File.Exists(path));
        Assert.Equal(HttpStatusCode.NoContent, (await a.CustomerClient.DeleteAsync($"/api/datasets/{id}/file")).StatusCode);
        Assert.False(File.Exists(path));
        Assert.Equal(HttpStatusCode.OK, (await a.CustomerClient.GetAsync($"/api/reports/{audit}")).StatusCode);
    }

    [Fact]
    public async Task Malformed_and_oversized_row_counts_are_rejected()
    {
        var t = await Tenant.CreateAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await t.CustomerClient.PostAsync("/api/datasets", Http.Csv("a.csv", "a,b\n\"unterminated,1\n" + string.Concat(Enumerable.Repeat("1,2\n", 30))))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await t.CustomerClient.PostAsync("/api/datasets", Http.Csv("a.csv", "email,b\n" + string.Concat(Enumerable.Repeat("x@y.co,2,9\n", 30))))).StatusCode);
    }
}

public class PdfTests
{
    private static async Task<(Tenant T, Guid Audit)> PublishedAsync(string? truth = "actual", string pred = "pred_fail", string fileName = "data.csv")
    {
        var t = await Tenant.CreateAsync();
        var up = await t.CustomerClient.PostAsync("/api/datasets", Http.Csv(fileName, Http.ValidCsv())).Ok();
        var audit = await t.RunAuditAsync(up.GetProperty("id").GetGuid(), pred, truth);
        await t.AnalystClient.PostAsync($"/api/audits/{audit}/publish", null).Ok();
        return (t, audit);
    }

    private static void AssertPdf(byte[] b)
    {
        Assert.True(b.Length > 1500, $"pdf too small: {b.Length}");
        Assert.Equal("%PDF-", Encoding.ASCII.GetString(b, 0, 5));
        Assert.Contains("%%EOF", Encoding.ASCII.GetString(b, b.Length - 32, 32));
        Assert.True(Regex.Matches(Encoding.Latin1.GetString(b), @"/Type\s*/Page\b").Count >= 1, "no page objects");
    }

    [Fact]
    public async Task Owner_downloads_a_valid_pdf_and_it_is_audit_logged()
    {
        var (t, audit) = await PublishedAsync();
        var r = await t.CustomerClient.GetAsync($"/api/reports/{audit}/pdf");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Equal("application/pdf", r.Content.Headers.ContentType!.MediaType);
        AssertPdf(await r.Content.ReadAsByteArrayAsync());
        var logs = await t.Admin.GetAsync("/api/admin/audit-logs?pageSize=200").Ok();
        Assert.Contains(logs.GetProperty("items").EnumerateArray(), l => l.GetProperty("action").GetString() == "ReportDownloaded" && l.GetProperty("detail").GetString() == "pdf");
    }

    [Fact]
    public async Task Pdf_access_follows_report_ownership_and_publication()
    {
        var (a, audit) = await PublishedAsync();
        var b = await Tenant.CreateAsync();
        Assert.Equal(HttpStatusCode.NotFound, (await b.CustomerClient.GetAsync($"/api/reports/{audit}/pdf")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await b.AnalystClient.GetAsync($"/api/reports/{audit}/pdf")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Shared.Factory.CreateClient().GetAsync($"/api/reports/{audit}/pdf")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await a.AnalystClient.GetAsync($"/api/reports/{audit}/pdf")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await a.Admin.GetAsync($"/api/reports/{audit}/pdf")).StatusCode);

        // drafts are not downloadable by customers
        var ds = await a.UploadAsCustomerAsync();
        var draft = await a.RunAuditAsync(ds);
        Assert.Equal(HttpStatusCode.NotFound, (await a.CustomerClient.GetAsync($"/api/reports/{draft}/pdf")).StatusCode);
    }

    [Fact]
    public async Task Undefined_metrics_and_hostile_text_are_handled()
    {
        var (t, audit) = await PublishedAsync(truth: null, pred: "pred_ok", fileName: "<script>alert(1)</script>{{7*7}}&amp;.csv");
        var r = await t.CustomerClient.GetAsync($"/api/reports/{audit}/pdf");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        AssertPdf(await r.Content.ReadAsByteArrayAsync());

        // client-supplied query values are ignored: the PDF is built from the stored audit only
        var q = await t.CustomerClient.GetAsync($"/api/reports/{audit}/pdf?risk=Low&value=0");
        Assert.Equal(HttpStatusCode.OK, q.StatusCode);
        AssertPdf(await q.Content.ReadAsByteArrayAsync());
    }
}
