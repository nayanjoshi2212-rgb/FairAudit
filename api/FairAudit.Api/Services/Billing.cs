using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FairAudit.Api.Data;
using FairAudit.Api.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace FairAudit.Api.Services;

public class RazorpayOptions
{
    public string KeyId { get; set; } = "";
    public string KeySecret { get; set; } = "";
    public string WebhookSecret { get; set; } = "";
    public string BaseUrl { get; set; } = "https://api.razorpay.com/v1/";
}

public class BillingOptions
{
    /// <summary>None (default: payments off, manual subscriptions only) | Razorpay | Simulated (development only, no money moves).</summary>
    public string Provider { get; set; } = "None";
    /// <summary>Added on top of the plan price. 0 = no tax line. Confirm the correct rate with your accountant.</summary>
    public decimal GstPercent { get; set; }
    public string SellerName { get; set; } = "FairAudit";
    public string SellerAddress { get; set; } = "";
    public string SellerGstin { get; set; } = "";
    public RazorpayOptions Razorpay { get; set; } = new();
}

/// <summary>A gateway notification reduced to what the platform needs, whatever the gateway calls it.</summary>
public record GatewayEvent(string EventId, string Type, string? GatewaySubscriptionId, string? GatewayPaymentId, long AmountMinor, string Currency, string? Reason);

public static class GatewayEventType
{
    public const string Charged = "Charged";
    public const string Failed = "Failed";
    public const string Cancelled = "Cancelled";
    public const string Completed = "Completed";
}

public record CheckoutResult(string GatewaySubscriptionId, string Url);

/// <summary>Never carries gateway response bodies: the message is safe to show a customer.</summary>
public class PaymentGatewayException(string message) : Exception(message);

public interface IPaymentProvider
{
    string Name { get; }
    bool Enabled { get; }
    Task<string> CreatePlanAsync(string name, string interval, long amountMinor, string currency, CancellationToken ct);
    Task<CheckoutResult> CreateSubscriptionAsync(string gatewayPlanId, string interval, string sessionRef, CancellationToken ct);
    /// <summary>Stops future charges; the paid period keeps running.</summary>
    Task CancelAtPeriodEndAsync(string gatewaySubscriptionId, CancellationToken ct);
    bool VerifyWebhookSignature(string body, string? signature);
    GatewayEvent? ParseWebhook(string body, string eventId);
}

public class DisabledPaymentProvider : IPaymentProvider
{
    public string Name => "None";
    public bool Enabled => false;
    private static Exception Off() => new InvalidOperationException("Payments are not enabled.");
    public Task<string> CreatePlanAsync(string name, string interval, long amountMinor, string currency, CancellationToken ct) => throw Off();
    public Task<CheckoutResult> CreateSubscriptionAsync(string gatewayPlanId, string interval, string sessionRef, CancellationToken ct) => throw Off();
    public Task CancelAtPeriodEndAsync(string gatewaySubscriptionId, CancellationToken ct) => throw Off();
    public bool VerifyWebhookSignature(string body, string? signature) => false;
    public GatewayEvent? ParseWebhook(string body, string eventId) => null;
}

/// <summary>Development stand-in: no money moves. The checkout "page" is an in-app screen that triggers the same code path as a real webhook.</summary>
public class SimulatedPaymentProvider(IOptions<AppOptions> app) : IPaymentProvider
{
    public string Name => "Simulated";
    public bool Enabled => true;
    public Task<string> CreatePlanAsync(string name, string interval, long amountMinor, string currency, CancellationToken ct) =>
        Task.FromResult("sim_plan_" + Guid.NewGuid().ToString("N"));
    public Task<CheckoutResult> CreateSubscriptionAsync(string gatewayPlanId, string interval, string sessionRef, CancellationToken ct) =>
        Task.FromResult(new CheckoutResult("sim_sub_" + Guid.NewGuid().ToString("N"), app.Value.BaseUrl.TrimEnd('/') + "/portal/billing/simulate/" + sessionRef));
    public Task CancelAtPeriodEndAsync(string gatewaySubscriptionId, CancellationToken ct) => Task.CompletedTask;
    public bool VerifyWebhookSignature(string body, string? signature) => false; // there is no real webhook in simulation
    public GatewayEvent? ParseWebhook(string body, string eventId) => null;
}

public class RazorpayProvider(HttpClient http, IOptions<BillingOptions> options, ILogger<RazorpayProvider> log) : IPaymentProvider
{
    private RazorpayOptions Cfg => options.Value.Razorpay;
    public string Name => "Razorpay";
    public bool Enabled => true;

    private async Task<JsonElement> PostAsync(string path, object body, CancellationToken ct)
    {
        HttpResponseMessage res;
        try { res = await http.PostAsJsonAsync(path, body, ct); }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            log.LogWarning("Razorpay request {Path} failed ({Type})", path, ex.GetType().Name);
            throw new PaymentGatewayException("The payment service is currently unavailable. Please try again later.");
        }
        using (res)
        {
            if (!res.IsSuccessStatusCode)
            {
                log.LogWarning("Razorpay {Path} returned {Status}", path, (int)res.StatusCode); // body deliberately not logged or returned
                throw new PaymentGatewayException("The payment service rejected the request. Please try again later or contact the administrator.");
            }
            return JsonSerializer.Deserialize<JsonElement>(await res.Content.ReadAsStringAsync(ct));
        }
    }

    public async Task<string> CreatePlanAsync(string name, string interval, long amountMinor, string currency, CancellationToken ct)
    {
        var r = await PostAsync("plans", new
        {
            period = interval == BillingInterval.Yearly ? "yearly" : "monthly", interval = 1,
            item = new { name = $"{name} ({interval})", amount = amountMinor, currency }
        }, ct);
        return r.GetProperty("id").GetString() ?? throw new PaymentGatewayException("Unexpected payment service response.");
    }

    public async Task<CheckoutResult> CreateSubscriptionAsync(string gatewayPlanId, string interval, string sessionRef, CancellationToken ct)
    {
        var r = await PostAsync("subscriptions", new
        {
            plan_id = gatewayPlanId, total_count = interval == BillingInterval.Yearly ? 10 : 120, customer_notify = 1,
            notes = new { session = sessionRef }
        }, ct);
        var id = r.GetProperty("id").GetString();
        var url = r.TryGetProperty("short_url", out var u) ? u.GetString() : null;
        if (id is null || url is null) throw new PaymentGatewayException("Unexpected payment service response.");
        return new CheckoutResult(id, url);
    }

    public async Task CancelAtPeriodEndAsync(string gatewaySubscriptionId, CancellationToken ct) =>
        await PostAsync($"subscriptions/{Uri.EscapeDataString(gatewaySubscriptionId)}/cancel", new { cancel_at_cycle_end = 1 }, ct);

    /// <summary>HMAC-SHA256 of the exact request body with the webhook secret, hex encoded, compared in constant time.</summary>
    public bool VerifyWebhookSignature(string body, string? signature)
    {
        if (string.IsNullOrEmpty(signature) || string.IsNullOrEmpty(Cfg.WebhookSecret)) return false;
        var expected = Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(Cfg.WebhookSecret), Encoding.UTF8.GetBytes(body))).ToLowerInvariant();
        return CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(expected), Encoding.UTF8.GetBytes(signature.Trim().ToLowerInvariant()));
    }

    /// <summary>Maps Razorpay subscription events. A failed charge (pending) and exhausted retries (halted) both count as failures: there is no grace period.</summary>
    public GatewayEvent? ParseWebhook(string body, string eventId)
    {
        JsonElement root;
        try { root = JsonSerializer.Deserialize<JsonElement>(body); } catch (JsonException) { return null; }
        if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("event", out var ev) || ev.GetString() is not { } name) return null;
        var type = name switch
        {
            "subscription.charged" => GatewayEventType.Charged,
            "subscription.pending" or "subscription.halted" => GatewayEventType.Failed,
            "subscription.cancelled" => GatewayEventType.Cancelled,
            "subscription.completed" => GatewayEventType.Completed,
            _ => null
        };
        if (type is null || !root.TryGetProperty("payload", out var payload)) return null;

        string? subId = payload.TryGetProperty("subscription", out var s) && s.TryGetProperty("entity", out var se) && se.TryGetProperty("id", out var sid) ? sid.GetString() : null;
        string? payId = null; long amount = 0; var currency = "INR"; string? reason = name;
        if (payload.TryGetProperty("payment", out var p) && p.TryGetProperty("entity", out var pe))
        {
            payId = pe.TryGetProperty("id", out var pid) ? pid.GetString() : null;
            amount = pe.TryGetProperty("amount", out var a) && a.ValueKind == JsonValueKind.Number ? a.GetInt64() : 0;
            currency = pe.TryGetProperty("currency", out var c) ? c.GetString() ?? "INR" : "INR";
        }
        if (type == GatewayEventType.Charged && (payId is null || amount <= 0)) return null;
        return new GatewayEvent(eventId, type, subId, payId, amount, currency, reason);
    }
}

public record Quote(decimal Subtotal, decimal TaxPercent, decimal Tax, decimal Total, long TotalMinor);

public enum ApplyResult { Applied, Duplicate, UnknownSession, AmountMismatch }

public class BillingService(AppDbContext db, IPaymentProvider provider, IOptions<BillingOptions> options, Notifier notify, AuditLogger audit)
{
    public bool Enabled => provider.Enabled;
    public string ProviderName => provider.Name;
    public BillingOptions Options => options.Value;

    public Quote QuoteFor(Plan plan, string interval)
    {
        var price = interval == BillingInterval.Yearly ? plan.YearlyPrice : plan.MonthlyPrice;
        var pct = options.Value.GstPercent;
        var tax = Math.Round(price * pct / 100m, 2, MidpointRounding.AwayFromZero);
        var total = price + tax;
        return new Quote(price, pct, tax, total, (long)Math.Round(total * 100m, MidpointRounding.AwayFromZero));
    }

    /// <summary>
    /// Null when the customer may buy this plan now. An active plan cannot be paid for twice and cannot be swapped for a smaller one
    /// online; an expiring, expired, suspended or trial subscription (or a bigger plan) can be bought.
    /// </summary>
    public string? CheckEligibility(Subscription? current, Plan plan, DateTime now)
    {
        if (current?.Plan is null) return null;
        var status = SubscriptionRules.EffectiveStatus(current, now);
        if (status is not (SubStatus.Active or SubStatus.Trial)) return null;
        if (status == SubStatus.Active && current.PlanId == plan.Id)
            return $"Your {plan.Name} plan is already active until {current.ExpiryUtc:yyyy-MM-dd}" + (current.AutoRenew ? " and renews automatically." : $". You can pay for it again within {SubscriptionRules.ExpiringWindowDays} days of expiry.");
        if (current.PlanId != plan.Id && plan.MonthlyPrice < current.Plan.MonthlyPrice) return "To move to a smaller plan, please contact the administrator.";
        return null;
    }

    /// <summary>Creates the session and the gateway-side recurring subscription. Plan, interval and amount are decided here, never by the client.</summary>
    public async Task<(CheckoutSession Session, string Url)> CreateCheckoutAsync(Guid customerId, Guid userId, Plan plan, string interval, CancellationToken ct)
    {
        var quote = QuoteFor(plan, interval);
        var session = new CheckoutSession
        {
            CustomerId = customerId, RequestedByUserId = userId, PlanId = plan.Id, Interval = interval, Provider = provider.Name,
            AmountMinor = quote.TotalMinor, Currency = plan.Currency
        };
        db.CheckoutSessions.Add(session);
        await db.SaveChangesAsync(ct);
        try
        {
            var gp = await db.GatewayPlans.FirstOrDefaultAsync(x => x.Provider == provider.Name && x.PlanId == plan.Id && x.Interval == interval && x.AmountMinor == quote.TotalMinor, ct);
            if (gp is null)
            {
                var gid = await provider.CreatePlanAsync(plan.Name, interval, quote.TotalMinor, plan.Currency, ct);
                gp = new GatewayPlan { Provider = provider.Name, PlanId = plan.Id, Interval = interval, AmountMinor = quote.TotalMinor, GatewayPlanId = gid };
                db.GatewayPlans.Add(gp);
                await db.SaveChangesAsync(ct);
            }
            var result = await provider.CreateSubscriptionAsync(gp.GatewayPlanId, interval, session.Id.ToString(), ct);
            session.GatewaySubscriptionId = result.GatewaySubscriptionId;
            await db.SaveChangesAsync(ct);
            return (session, result.Url);
        }
        catch
        {
            session.Status = CheckoutStatus.Failed;
            await db.SaveChangesAsync(CancellationToken.None);
            throw;
        }
    }

    public async Task<string> NextInvoiceNumberAsync(CancellationToken ct)
    {
        var n = (await db.Database.SqlQuery<long>($"SELECT NEXT VALUE FOR InvoiceNumbers AS [Value]").ToListAsync(ct)).Single();
        return $"FA-{n:D6}";
    }

    /// <summary>
    /// The single place a gateway outcome changes platform state, used by the real webhook and the simulator alike.
    /// Idempotent per event id. A failed charge suspends immediately (no grace period); a successful charge activates or renews.
    /// </summary>
    public async Task<ApplyResult> ApplyAsync(GatewayEvent e, CancellationToken ct = default)
    {
        var after = new List<Func<Task>>();
        ApplyResult result;
        await using (var tx = await db.Database.BeginTransactionAsync(ct))
        {
            db.WebhookEvents.Add(new WebhookEvent { Provider = provider.Name, EventId = Cap(e.EventId, 100), Type = Cap(e.Type, 60) });
            try { await db.SaveChangesAsync(ct); }
            catch (DbUpdateException)
            {
                db.ChangeTracker.Clear();
                if (await db.WebhookEvents.AnyAsync(w => w.Provider == provider.Name && w.EventId == e.EventId, ct)) return ApplyResult.Duplicate;
                throw;
            }

            var session = e.GatewaySubscriptionId is null ? null
                : await db.CheckoutSessions.Include(s => s.Plan).FirstOrDefaultAsync(s => s.Provider == provider.Name && s.GatewaySubscriptionId == e.GatewaySubscriptionId, ct);
            if (session is null) { await tx.CommitAsync(ct); return ApplyResult.UnknownSession; }

            result = e.Type switch
            {
                GatewayEventType.Charged => await ApplyChargedAsync(e, session, after, ct),
                GatewayEventType.Failed => await ApplyFailedAsync(e, session, after, ct),
                _ => await ApplyStoppedAsync(e, session, after, ct),
            };
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        }
        foreach (var a in after) await a(); // notifications/emails only after the state change is durable
        return result;
    }

    private async Task<ApplyResult> ApplyChargedAsync(GatewayEvent e, CheckoutSession session, List<Func<Task>> after, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var paymentKey = e.GatewayPaymentId ?? "evt:" + e.EventId;
        var sub = session.SubscriptionId is { } sid ? await db.Subscriptions.FirstOrDefaultAsync(s => s.Id == sid, ct) : null;

        if (e.AmountMinor != session.AmountMinor || !string.Equals(e.Currency, session.Currency, StringComparison.OrdinalIgnoreCase))
        {
            // Never activate for an amount we did not agree to. Record it so an administrator can look.
            var bad = NewPayment(session, sub?.Id, paymentKey, e.AmountMinor, e.Currency, PaymentStatus.Failed, "Amount did not match the checkout");
            db.Payments.Add(bad);
            audit.Log(null, "gateway", "PaymentAmountMismatch", "Payment", bad.Id.ToString(), $"expected={session.AmountMinor} got={e.AmountMinor}");
            after.Add(() => NotifyAdminsAsync("Payment amount mismatch", $"A payment for customer {session.CustomerId} did not match its checkout and was not applied. Review it under Payments.", $"mismatch:{bad.Id}"));
            return ApplyResult.AmountMismatch;
        }

        DateTime start, end;
        if (sub is null)
        {
            var previous = await SubscriptionRules.Current(db, session.CustomerId);
            start = now; end = BillingInterval.Add(now, session.Interval);
            sub = new Subscription
            {
                CustomerId = session.CustomerId, PlanId = session.PlanId, Status = SubStatus.Active, StartUtc = start, ExpiryUtc = end,
                UsedStorageBytes = previous?.UsedStorageBytes ?? 0, // stored files do not disappear when the plan changes
                AutoRenew = true, PaidInterval = session.Interval, GatewayProvider = provider.Name, GatewaySubscriptionId = session.GatewaySubscriptionId
            };
            db.Subscriptions.Add(sub);
            session.SubscriptionId = sub.Id; session.Status = CheckoutStatus.Completed;
            if (previous is not null && previous.Status is not (SubStatus.Cancelled or SubStatus.Expired))
            {
                // The paid subscription replaces the old one, so the customer never has two live plans (and is not billed twice).
                var wasAutoRenewing = previous.AutoRenew && previous.GatewaySubscriptionId is not null;
                previous.Status = SubStatus.Cancelled; previous.AutoRenew = false;
                db.SubscriptionEvents.Add(new SubscriptionEvent { SubscriptionId = previous.Id, CustomerId = previous.CustomerId, Action = "replaced", Detail = "Replaced by a newly paid subscription" });
                if (wasAutoRenewing)
                {
                    var oldGw = previous.GatewaySubscriptionId!;
                    after.Add(async () => { try { await provider.CancelAtPeriodEndAsync(oldGw, CancellationToken.None); } catch (Exception) { /* an administrator can cancel it at the gateway */ } });
                }
            }
        }
        else
        {
            start = sub.ExpiryUtc > now ? sub.ExpiryUtc : now;
            end = BillingInterval.Add(start, session.Interval);
            if (sub.Status != SubStatus.Cancelled) { sub.Status = SubStatus.Active; sub.ExpiryUtc = end; sub.UsedSubmissions = 0; }
        }

        var payment = NewPayment(session, sub.Id, paymentKey, e.AmountMinor, e.Currency, PaymentStatus.Succeeded, null);
        var customerName = await db.Customers.Where(c => c.Id == session.CustomerId).Select(c => c.Name).FirstAsync(ct);
        var total = e.AmountMinor / 100m;
        var pct = options.Value.GstPercent;
        var subtotal = Math.Round(total / (1 + pct / 100m), 2, MidpointRounding.AwayFromZero);
        var invoice = new Invoice
        {
            Number = await NextInvoiceNumberAsync(ct), PaymentId = payment.Id, CustomerId = session.CustomerId, CustomerName = customerName,
            PlanName = session.Plan?.Name ?? "", Interval = session.Interval, PeriodStartUtc = start, PeriodEndUtc = end,
            Subtotal = subtotal, TaxPercent = pct, TaxAmount = total - subtotal, Total = total, Currency = session.Currency,
            SellerName = options.Value.SellerName, SellerAddress = options.Value.SellerAddress, SellerGstin = options.Value.SellerGstin
        };
        payment.InvoiceId = invoice.Id;
        db.Payments.Add(payment);
        db.Invoices.Add(invoice);
        var cancelled = sub.Status == SubStatus.Cancelled;
        db.SubscriptionEvents.Add(new SubscriptionEvent
        {
            SubscriptionId = sub.Id, CustomerId = sub.CustomerId, Action = "payment",
            Detail = cancelled ? $"Payment {invoice.Number} received but the subscription is cancelled; needs administrator attention"
                : $"Payment {invoice.Number} of {session.Currency} {total:0.00} received; active until {end:u}"
        });
        audit.Log(null, "gateway", "PaymentReceived", "Payment", payment.Id.ToString(), $"invoice={invoice.Number} amount={total:0.00}");

        var customerId = session.CustomerId;
        if (cancelled)
            after.Add(() => NotifyAdminsAsync("Payment on a cancelled subscription", $"Invoice {invoice.Number} was paid for a cancelled subscription of customer {customerName}. Review it.", $"paidcancelled:{payment.Id}"));
        else
            after.Add(() => notify.NotifyCustomerUsersAsync(customerId, "Payment", "Payment received",
                $"We received {session.Currency} {total:0.00} for your {session.Plan?.Name} plan. Invoice {invoice.Number} is available under Subscription. Your subscription is active until {end:yyyy-MM-dd}.", $"paid:{payment.Id}"));
        return ApplyResult.Applied;
    }

    private async Task<ApplyResult> ApplyFailedAsync(GatewayEvent e, CheckoutSession session, List<Func<Task>> after, CancellationToken ct)
    {
        var sub = session.SubscriptionId is { } sid ? await db.Subscriptions.FirstOrDefaultAsync(s => s.Id == sid, ct) : null;
        var payment = NewPayment(session, sub?.Id, e.GatewayPaymentId ?? "evt:" + e.EventId, e.AmountMinor > 0 ? e.AmountMinor : session.AmountMinor, session.Currency, PaymentStatus.Failed, Cap(e.Reason ?? "Payment failed", 300));
        db.Payments.Add(payment);

        var suspended = false;
        if (sub is not null && sub.Status != SubStatus.Cancelled)
        {
            sub.Status = SubStatus.Suspended; suspended = true; // no grace period: new submissions stop now; an administrator can reactivate
            db.SubscriptionEvents.Add(new SubscriptionEvent { SubscriptionId = sub.Id, CustomerId = sub.CustomerId, Action = "payment-failed", Detail = "Payment failed; suspended immediately" });
        }
        else if (sub is null) session.Status = CheckoutStatus.Failed;
        audit.Log(null, "gateway", "PaymentFailed", "Payment", payment.Id.ToString(), suspended ? "suspended" : "no subscription affected");

        var customerId = session.CustomerId;
        after.Add(() => notify.NotifyCustomerUsersAsync(customerId, "Payment", "Payment failed",
            suspended ? "Your subscription payment failed and your subscription is suspended: new submissions are paused, published reports remain available. Update your payment method or contact the administrator."
                      : "Your payment did not go through. No charge was made; you can try again from the Subscription page.", $"payfail:{payment.Id}"));
        if (suspended) after.Add(() => NotifyAdminsAsync("Subscription suspended: payment failed", $"A subscription payment failed and the subscription was suspended. You can reactivate it under Subscriptions.", $"payfailadmin:{payment.Id}"));
        return ApplyResult.Applied;
    }

    /// <summary>Gateway-side cancellation or completion: stop auto-renew, keep the paid period running.</summary>
    private async Task<ApplyResult> ApplyStoppedAsync(GatewayEvent e, CheckoutSession session, List<Func<Task>> after, CancellationToken ct)
    {
        if (session.SubscriptionId is { } sid && await db.Subscriptions.FirstOrDefaultAsync(s => s.Id == sid, ct) is { } sub)
        {
            sub.AutoRenew = false;
            db.SubscriptionEvents.Add(new SubscriptionEvent { SubscriptionId = sub.Id, CustomerId = sub.CustomerId, Action = "auto-renew-off", Detail = $"Auto-renew stopped ({e.Type.ToLowerInvariant()}); active until {sub.ExpiryUtc:u}" });
        }
        else if (session.Status == CheckoutStatus.Created) session.Status = CheckoutStatus.Cancelled;
        return ApplyResult.Applied;
    }

    private Payment NewPayment(CheckoutSession s, Guid? subscriptionId, string gatewayPaymentId, long amountMinor, string currency, string status, string? reason) => new()
    {
        CustomerId = s.CustomerId, SubscriptionId = subscriptionId, CheckoutSessionId = s.Id, PlanId = s.PlanId, Provider = provider.Name,
        GatewayPaymentId = Cap(gatewayPaymentId, 100), Amount = amountMinor / 100m, Currency = currency, Status = status, FailureReason = reason
    };

    private async Task NotifyAdminsAsync(string subject, string body, string dedupe)
    {
        var admins = await db.Users.AsNoTracking().Where(u => u.Role == Roles.SuperAdmin && u.IsActive).Select(u => u.Id).ToListAsync();
        foreach (var id in admins) await notify.NotifyUserAsync(id, "Payment", subject, body, $"{dedupe}:{id}");
    }

    /// <summary>Customer turns auto-renew off. The paid period keeps running; turning it back on means a new checkout.</summary>
    public async Task StopAutoRenewAsync(Subscription sub, CancellationToken ct)
    {
        if (!sub.AutoRenew || sub.GatewaySubscriptionId is null) return;
        await provider.CancelAtPeriodEndAsync(sub.GatewaySubscriptionId, ct);
        sub.AutoRenew = false;
        db.SubscriptionEvents.Add(new SubscriptionEvent { SubscriptionId = sub.Id, CustomerId = sub.CustomerId, Action = "auto-renew-off", Detail = $"Customer turned auto-renew off; active until {sub.ExpiryUtc:u}" });
        await db.SaveChangesAsync(ct);
    }

    private static string Cap(string s, int n) => s.Length <= n ? s : s[..n];
}
