using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FairAudit.Api.Data;
using FairAudit.Api.Domain;
using FairAudit.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace FairAudit.Tests;

/// <summary>Tenants here expire in 10 days (inside the renewal window) so checkout is allowed. Plans in tests cost 10/month and 100/year; the test factory adds 18% GST, so a monthly charge is 11.80.</summary>
public class BillingTests
{
    private static async Task<Guid> PayAsync(Tenant t, string outcome = "success", string interval = "Monthly", Guid? sessionId = null)
    {
        if (sessionId is null)
        {
            var co = await t.CustomerClient.PostAsJsonAsync("/api/me/billing/checkout", new { planId = t.PlanId, interval }).Ok();
            sessionId = co.GetProperty("sessionId").GetGuid();
        }
        var r = await t.CustomerClient.PostAsJsonAsync($"/api/me/billing/simulate/{sessionId}", new { outcome });
        Assert.Equal(HttpStatusCode.NoContent, r.StatusCode);
        return sessionId.Value;
    }

    private static async Task<JsonElement> SubAsync(Tenant t) =>
        (await t.CustomerClient.GetAsync("/api/me/subscription").Ok()).GetProperty("subscription");

    private static async Task<JsonElement> BillingAsync(Tenant t) => await t.CustomerClient.GetAsync("/api/me/billing").Ok();

    [Fact]
    public async Task A_successful_payment_activates_the_plan_and_issues_a_numbered_invoice_with_a_pdf()
    {
        var t = await Tenant.CreateAsync(status: "Pending"); // proves payment, not an admin, made it active
        await PayAsync(t);

        var sub = await SubAsync(t);
        Assert.Equal("Active", sub.GetProperty("status").GetString());
        Assert.NotEqual(t.SubscriptionId, sub.GetProperty("id").GetGuid()); // a new subscription; the manual one stays as history

        var b = await BillingAsync(t);
        Assert.True(b.GetProperty("enabled").GetBoolean());
        Assert.True(b.GetProperty("subscription").GetProperty("autoRenew").GetBoolean());
        var inv = Assert.Single(b.GetProperty("invoices").EnumerateArray());
        Assert.StartsWith("FA-", inv.GetProperty("number").GetString());
        Assert.Equal(11.80m, inv.GetProperty("total").GetDecimal()); // 10 + 18% GST, computed on the server

        var pdf = await t.CustomerClient.GetAsync($"/api/me/billing/invoices/{inv.GetProperty("id").GetGuid()}/pdf");
        Assert.Equal("application/pdf", pdf.Content.Headers.ContentType!.MediaType);
        Assert.StartsWith("%PDF", Encoding.ASCII.GetString((await pdf.Content.ReadAsByteArrayAsync())[..4]));

        var all = await t.Admin.GetAsync("/api/admin/billing/payments").Ok();
        Assert.Contains(all.EnumerateArray(), p => p.GetProperty("customerName").GetString() == "Cust " + t.Tag && p.GetProperty("status").GetString() == "Succeeded");
    }

    [Fact]
    public async Task The_amount_is_decided_by_the_server_not_the_client()
    {
        var t = await Tenant.CreateAsync(days: 10);
        var r = await t.CustomerClient.PostAsJsonAsync("/api/me/billing/checkout", new { planId = t.PlanId, interval = "Monthly", amount = 1, price = 0.01 }).Ok();
        var s = await t.CustomerClient.GetAsync($"/api/me/billing/simulate/{r.GetProperty("sessionId").GetGuid()}").Ok();
        Assert.Equal(11.80m, s.GetProperty("amount").GetDecimal());

        var yearly = await t.CustomerClient.PostAsJsonAsync("/api/me/billing/checkout", new { planId = t.PlanId, interval = "Yearly" }).Ok();
        Assert.Equal(118m, (await t.CustomerClient.GetAsync($"/api/me/billing/simulate/{yearly.GetProperty("sessionId").GetGuid()}").Ok()).GetProperty("amount").GetDecimal());
    }

    private static Task<Guid> OtherPlanAsync(Tenant t, decimal monthly)
    {
        return Task.Run(async () => (await t.Admin.PostAsJsonAsync("/api/admin/plans", new
        {
            name = "Other " + Guid.NewGuid().ToString("N")[..8], description = "t", monthlyPrice = monthly, yearlyPrice = monthly * 10, currency = "INR", isPriceConfirmed = true,
            maxSubmissions = 10, maxUploadMb = 5, storageMb = 100, reportAccess = "r", supportLevel = "s", features = "a", isActive = true, sortOrder = 9
        }).Ok()).GetProperty("id").GetGuid());
    }

    [Fact]
    public async Task An_active_plan_cannot_be_paid_for_twice_but_an_expiring_one_can()
    {
        var active = await Tenant.CreateAsync(days: 60);
        var r = await active.CustomerClient.PostAsJsonAsync("/api/me/billing/checkout", new { planId = active.PlanId, interval = "Monthly" });
        Assert.Equal(HttpStatusCode.Conflict, r.StatusCode);
        Assert.Contains("already active", (await r.J()).GetProperty("error").GetString());

        var expiring = await Tenant.CreateAsync(days: 10);
        Assert.Equal(HttpStatusCode.OK, (await expiring.CustomerClient.PostAsJsonAsync("/api/me/billing/checkout", new { planId = expiring.PlanId, interval = "Monthly" })).StatusCode);
    }

    [Fact]
    public async Task A_smaller_plan_is_refused_online_and_an_upgrade_replaces_the_old_subscription()
    {
        var t = await Tenant.CreateAsync(days: 60);
        var smaller = await OtherPlanAsync(t, 5);
        Assert.Equal(HttpStatusCode.Conflict, (await t.CustomerClient.PostAsJsonAsync("/api/me/billing/checkout", new { planId = smaller, interval = "Monthly" })).StatusCode);

        var bigger = await OtherPlanAsync(t, 20);
        var co = await t.CustomerClient.PostAsJsonAsync("/api/me/billing/checkout", new { planId = bigger, interval = "Monthly" }).Ok();
        await PayAsync(t, sessionId: co.GetProperty("sessionId").GetGuid());

        var current = await SubAsync(t);
        Assert.Equal("Active", current.GetProperty("status").GetString());
        Assert.Equal(bigger, current.GetProperty("plan").GetProperty("id").GetGuid());
        var all = await t.Admin.GetAsync("/api/admin/subscriptions").Ok();
        var old = all.EnumerateArray().Single(s => s.GetProperty("id").GetGuid() == t.SubscriptionId);
        Assert.Equal("Cancelled", old.GetProperty("storedStatus").GetString()); // one live plan only
        Assert.Equal(1, all.EnumerateArray().Count(s => s.GetProperty("customerId").GetGuid() == t.CustomerId && s.GetProperty("status").GetString() == "Active"));
    }

    [Fact]
    public async Task Checkout_rejects_a_bad_interval_and_an_unknown_plan()
    {
        var t = await Tenant.CreateAsync(days: 10);
        Assert.Equal(HttpStatusCode.BadRequest, (await t.CustomerClient.PostAsJsonAsync("/api/me/billing/checkout", new { planId = t.PlanId, interval = "Weekly" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await t.CustomerClient.PostAsJsonAsync("/api/me/billing/checkout", new { planId = Guid.NewGuid(), interval = "Monthly" })).StatusCode);
    }

    [Fact]
    public async Task A_failed_payment_suspends_immediately_and_an_administrator_can_lift_it()
    {
        var t = await Tenant.CreateAsync(days: 10);
        var session = await PayAsync(t);
        Assert.Equal("Active", (await SubAsync(t)).GetProperty("status").GetString());

        await PayAsync(t, "failure", sessionId: session); // the next renewal charge fails
        var sub = await SubAsync(t);
        Assert.Equal("Suspended", sub.GetProperty("status").GetString()); // no grace period

        var blocked = await t.CustomerClient.PostAsync("/api/datasets", Http.Csv("d.csv", Http.ValidCsv()));
        Assert.Equal(HttpStatusCode.Forbidden, blocked.StatusCode);
        Assert.Equal("subscription_inactive", (await blocked.J()).GetProperty("code").GetString());

        Assert.Equal(HttpStatusCode.NoContent, (await t.Admin.PostAsJsonAsync($"/api/admin/subscriptions/{sub.GetProperty("id").GetGuid()}/action", new { action = "activate" })).StatusCode);
        Assert.Equal("Active", (await SubAsync(t)).GetProperty("status").GetString());
        await t.UploadAsCustomerAsync(); // working again straight away

        var payments = (await BillingAsync(t)).GetProperty("payments").EnumerateArray().Select(p => p.GetProperty("status").GetString()).ToList();
        Assert.Contains("Failed", payments);
        Assert.Contains("Succeeded", payments);
    }

    [Fact]
    public async Task A_failed_first_payment_creates_no_subscription()
    {
        var t = await Tenant.CreateAsync(days: 10);
        await PayAsync(t, "failure");
        Assert.Equal(t.SubscriptionId, (await SubAsync(t)).GetProperty("id").GetGuid()); // still the manual one
        Assert.Empty((await BillingAsync(t)).GetProperty("invoices").EnumerateArray());
    }

    [Fact]
    public async Task A_renewal_extends_the_period_and_resets_the_quota()
    {
        var t = await Tenant.CreateAsync(days: 10);
        var session = await PayAsync(t);
        var first = await SubAsync(t);
        await t.UploadAsCustomerAsync();
        Assert.Equal(1, (await SubAsync(t)).GetProperty("usedSubmissions").GetInt32());

        await PayAsync(t, sessionId: session);
        var renewed = await SubAsync(t);
        Assert.Equal(first.GetProperty("id").GetGuid(), renewed.GetProperty("id").GetGuid());
        Assert.True(renewed.GetProperty("expiryUtc").GetDateTime() > first.GetProperty("expiryUtc").GetDateTime().AddDays(27));
        Assert.Equal(0, renewed.GetProperty("usedSubmissions").GetInt32());
        Assert.Equal(2, (await BillingAsync(t)).GetProperty("invoices").GetArrayLength());
    }

    [Fact]
    public async Task Invoice_numbers_are_unique_and_a_replayed_event_is_applied_once()
    {
        var t = await Tenant.CreateAsync(days: 10);
        var session = await PayAsync(t);
        await PayAsync(t, sessionId: session);
        var numbers = (await BillingAsync(t)).GetProperty("invoices").EnumerateArray().Select(i => i.GetProperty("number").GetString()).ToList();
        Assert.Equal(numbers.Count, numbers.Distinct().Count());

        using var scope = Shared.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var gw = (await db.CheckoutSessions.AsNoTracking().FirstAsync(s => s.Id == session)).GatewaySubscriptionId!;
        var billing = scope.ServiceProvider.GetRequiredService<BillingService>();
        var ev = new GatewayEvent("evt-replay-" + t.Tag, GatewayEventType.Charged, gw, "pay-replay-" + t.Tag, 1180, "INR", null);
        Assert.Equal(ApplyResult.Applied, await billing.ApplyAsync(ev));
        Assert.Equal(ApplyResult.Duplicate, await billing.ApplyAsync(ev));
        Assert.Equal(3, await db.Invoices.CountAsync(i => i.CustomerId == t.CustomerId));
    }

    [Fact]
    public async Task A_payment_for_the_wrong_amount_is_recorded_but_never_activates_anything()
    {
        var t = await Tenant.CreateAsync(days: 10);
        var session = await PayAsync(t, "failure"); // creates the checkout; first payment failed so no subscription yet
        using var scope = Shared.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var gw = (await db.CheckoutSessions.AsNoTracking().FirstAsync(s => s.Id == session)).GatewaySubscriptionId!;
        var r = await scope.ServiceProvider.GetRequiredService<BillingService>()
            .ApplyAsync(new GatewayEvent("evt-bad-" + t.Tag, GatewayEventType.Charged, gw, "pay-bad-" + t.Tag, 100, "INR", null));
        Assert.Equal(ApplyResult.AmountMismatch, r);
        Assert.Equal(t.SubscriptionId, (await SubAsync(t)).GetProperty("id").GetGuid());
        Assert.Equal(0, await db.Invoices.CountAsync(i => i.CustomerId == t.CustomerId));
    }

    [Fact]
    public async Task Customers_cannot_see_each_others_invoices_or_checkouts_and_the_simulator_needs_a_session()
    {
        var a = await Tenant.CreateAsync(days: 10);
        var b = await Tenant.CreateAsync(days: 10);
        var session = await PayAsync(a);
        var invoiceId = (await BillingAsync(a)).GetProperty("invoices")[0].GetProperty("id").GetGuid();

        Assert.Equal(HttpStatusCode.NotFound, (await b.CustomerClient.GetAsync($"/api/me/billing/invoices/{invoiceId}/pdf")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await b.CustomerClient.PostAsJsonAsync($"/api/me/billing/simulate/{session}", new { outcome = "success" })).StatusCode);
        Assert.Empty((await BillingAsync(b)).GetProperty("invoices").EnumerateArray());
        Assert.Equal(HttpStatusCode.Forbidden, (await a.AnalystClient.GetAsync("/api/me/billing")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await a.CustomerClient.GetAsync("/api/admin/billing/payments")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await a.Admin.GetAsync($"/api/admin/billing/invoices/{invoiceId}/pdf")).StatusCode);
    }

    [Fact]
    public async Task Turning_auto_renew_off_keeps_the_paid_period()
    {
        var t = await Tenant.CreateAsync(days: 10);
        await PayAsync(t);
        Assert.Equal(HttpStatusCode.NoContent, (await t.CustomerClient.PostAsJsonAsync("/api/me/billing/auto-renew", new { enabled = false })).StatusCode);
        Assert.False((await BillingAsync(t)).GetProperty("subscription").GetProperty("autoRenew").GetBoolean());
        Assert.Equal("Active", (await SubAsync(t)).GetProperty("status").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, (await t.CustomerClient.PostAsJsonAsync("/api/me/billing/auto-renew", new { enabled = true })).StatusCode);
    }

    [Fact]
    public async Task With_payments_off_nothing_changes_and_the_simulator_does_not_exist()
    {
        var t = await Tenant.CreateAsync(days: 10);
        using var off = new ApiFactory(migrate: false, billingProvider: "None");
        var c = off.CreateClient();
        c.DefaultRequestHeaders.Authorization = t.CustomerClient.DefaultRequestHeaders.Authorization;
        var b = await c.GetAsync("/api/me/billing").Ok();
        Assert.False(b.GetProperty("enabled").GetBoolean());
        Assert.Equal(HttpStatusCode.NotFound, (await c.PostAsJsonAsync("/api/me/billing/checkout", new { planId = t.PlanId, interval = "Monthly" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await c.PostAsJsonAsync($"/api/me/billing/simulate/{Guid.NewGuid()}", new { outcome = "success" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await c.PostAsync("/api/webhooks/razorpay", new StringContent("{}"))).StatusCode);
    }

    [Fact]
    public void Production_refuses_the_simulated_provider()
    {
        _ = Shared.Factory;
        using var f = new ApiFactory(migrate: false, environment: "Production", billingProvider: "Simulated")
            .WithWebHostBuilder(b => b.UseSetting("Email:Provider", "Smtp").UseSetting("DataProtection:KeysPath", Path.GetTempPath()));
        var ex = Assert.ThrowsAny<Exception>(() => f.Server);
        Assert.Contains("Simulated", ex.ToString());
    }

    [Fact]
    public void Gst_is_added_on_top_of_the_plan_price()
    {
        using var scope = Shared.Factory.Services.CreateScope();
        var q = scope.ServiceProvider.GetRequiredService<BillingService>().QuoteFor(new Plan { MonthlyPrice = 4999, YearlyPrice = 49990 }, BillingInterval.Monthly);
        Assert.Equal(899.82m, q.Tax);
        Assert.Equal(5898.82m, q.Total);
        Assert.Equal(589882, q.TotalMinor);
    }
}

public class RazorpayWebhookTests
{
    private static string Sign(string body, string secret = ApiFactory.WebhookSecret) =>
        Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes(body))).ToLowerInvariant();

    private static HttpRequestMessage Req(string body, string? signature, string? eventId)
    {
        var r = new HttpRequestMessage(HttpMethod.Post, "/api/webhooks/razorpay") { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        if (signature is not null) r.Headers.Add("X-Razorpay-Signature", signature);
        if (eventId is not null) r.Headers.Add("X-Razorpay-Event-Id", eventId);
        return r;
    }

    private static string Charged(string sub, string pay, long amount) => JsonSerializer.Serialize(new
    {
        @event = "subscription.charged",
        payload = new { subscription = new { entity = new { id = sub } }, payment = new { entity = new { id = pay, amount, currency = "INR" } } }
    });

    private static string SubEvent(string name, string sub) => JsonSerializer.Serialize(new
    {
        @event = name,
        payload = new { subscription = new { entity = new { id = sub } } }
    });

    [Fact]
    public async Task Only_a_correctly_signed_webhook_is_accepted_and_it_is_applied_once()
    {
        var t = await Tenant.CreateAsync(days: 10);
        using var f = new ApiFactory(migrate: false, billingProvider: "Razorpay");
        var gw = "sub_" + t.Tag;
        using (var scope = f.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.CheckoutSessions.Add(new CheckoutSession { CustomerId = t.CustomerId, PlanId = t.PlanId, Interval = "Monthly", Provider = "Razorpay", GatewaySubscriptionId = gw, AmountMinor = 1180 });
            await db.SaveChangesAsync();
        }
        var c = f.CreateClient();
        var body = Charged(gw, "pay_" + t.Tag, 1180);

        Assert.Equal(HttpStatusCode.BadRequest, (await c.SendAsync(Req(body, null, "e1-" + t.Tag))).StatusCode);                      // unsigned
        Assert.Equal(HttpStatusCode.BadRequest, (await c.SendAsync(Req(body, Sign(body, "wrong-secret"), "e1-" + t.Tag))).StatusCode); // wrong secret
        Assert.Equal(HttpStatusCode.BadRequest, (await c.SendAsync(Req(body + " ", Sign(body), "e1-" + t.Tag))).StatusCode);            // body altered after signing
        Assert.Equal("Active", (await t.CustomerClient.GetAsync("/api/me/subscription").Ok()).GetProperty("subscription").GetProperty("status").GetString());
        Assert.Equal(t.SubscriptionId, (await t.CustomerClient.GetAsync("/api/me/subscription").Ok()).GetProperty("subscription").GetProperty("id").GetGuid()); // nothing applied yet

        var ok = await c.SendAsync(Req(body, Sign(body), "e1-" + t.Tag));
        Assert.Equal("Applied", (await ok.J()).GetProperty("result").GetString());
        Assert.NotEqual(t.SubscriptionId, (await t.CustomerClient.GetAsync("/api/me/subscription").Ok()).GetProperty("subscription").GetProperty("id").GetGuid());

        var again = await c.SendAsync(Req(body, Sign(body), "e1-" + t.Tag)); // gateway retry
        Assert.Equal("Duplicate", (await again.J()).GetProperty("result").GetString());

        var halted = SubEvent("subscription.halted", gw);
        await c.SendAsync(Req(halted, Sign(halted), "e2-" + t.Tag));
        Assert.Equal("Suspended", (await t.CustomerClient.GetAsync("/api/me/subscription").Ok()).GetProperty("subscription").GetProperty("status").GetString());

        var unknown = Charged("sub_unknown", "pay_x", 1180);
        Assert.Equal("UnknownSession", (await (await c.SendAsync(Req(unknown, Sign(unknown), "e3-" + t.Tag))).J()).GetProperty("result").GetString());
        var irrelevant = SubEvent("subscription.authenticated", gw);
        Assert.True((await (await c.SendAsync(Req(irrelevant, Sign(irrelevant), "e4-" + t.Tag))).J()).GetProperty("ignored").GetBoolean());
    }

    [Fact]
    public void Signature_check_and_event_mapping()
    {
        var p = new RazorpayProvider(new HttpClient(), Options.Create(new BillingOptions { Razorpay = new RazorpayOptions { WebhookSecret = "s3cret" } }),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<RazorpayProvider>.Instance);
        var body = "{\"x\":1}";
        var good = Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes("s3cret"), Encoding.UTF8.GetBytes(body))).ToLowerInvariant();
        Assert.True(p.VerifyWebhookSignature(body, good));
        Assert.True(p.VerifyWebhookSignature(body, good.ToUpperInvariant()));
        Assert.False(p.VerifyWebhookSignature(body, "deadbeef"));
        Assert.False(p.VerifyWebhookSignature(body, null));
        Assert.False(p.VerifyWebhookSignature(body + "x", good));

        Assert.Equal(GatewayEventType.Charged, p.ParseWebhook(Charged("s", "p", 500), "e")!.Type);
        Assert.Equal(GatewayEventType.Failed, p.ParseWebhook(SubEvent("subscription.pending", "s"), "e")!.Type);
        Assert.Equal(GatewayEventType.Failed, p.ParseWebhook(SubEvent("subscription.halted", "s"), "e")!.Type);
        Assert.Equal(GatewayEventType.Cancelled, p.ParseWebhook(SubEvent("subscription.cancelled", "s"), "e")!.Type);
        Assert.Null(p.ParseWebhook(SubEvent("subscription.authenticated", "s"), "e"));
        Assert.Null(p.ParseWebhook(SubEvent("subscription.charged", "s"), "e")); // a charge with no payment is not trusted
        Assert.Null(p.ParseWebhook("not json", "e"));
    }
}
