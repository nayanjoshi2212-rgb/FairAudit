using System.Security.Claims;
using System.Text;
using FairAudit.Api.Data;
using FairAudit.Api.Domain;
using FairAudit.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace FairAudit.Api.Endpoints;

public record CheckoutDto(Guid PlanId, string? Interval);
public record AutoRenewDto(bool Enabled);
public record SimulateDto(string? Outcome);

public static class BillingEndpoints
{
    private const int MaxWebhookBytes = 256 * 1024;

    public static void MapBillingEndpoints(this WebApplication app)
    {
        // =========================================================== customer
        var me = app.MapGroup("/api/me/billing").RequireAuthorization(p => p.RequireRole(Roles.Customer));

        me.MapGet("", async (ClaimsPrincipal user, AppDbContext db, BillingService billing) =>
        {
            var who = await WorkEndpoints.Me(user, db);
            var cid = who.CustomerId!.Value;
            var sub = await SubscriptionRules.Current(db, cid);
            var invoices = await db.Invoices.AsNoTracking().Where(i => i.CustomerId == cid).OrderByDescending(i => i.IssuedUtc).Take(100)
                .Select(i => new { i.Id, i.Number, i.IssuedUtc, i.PlanName, i.Interval, i.Total, i.Currency }).ToListAsync();
            var payments = await db.Payments.AsNoTracking().Where(p => p.CustomerId == cid).OrderByDescending(p => p.CreatedUtc).Take(100)
                .Select(p => new { p.Id, p.CreatedUtc, p.Amount, p.Currency, p.Status, failureReason = p.Status == PaymentStatus.Failed ? "Payment did not go through" : null }).ToListAsync();
            return Results.Ok(new
            {
                enabled = billing.Enabled, simulated = billing.ProviderName == "Simulated", gstPercent = billing.Options.GstPercent,
                subscription = sub is null ? null : new { sub.Id, sub.AutoRenew, interval = sub.PaidInterval, paid = sub.GatewaySubscriptionId != null },
                invoices, payments
            });
        });

        me.MapPost("/checkout", async (CheckoutDto req, ClaimsPrincipal user, AppDbContext db, BillingService billing, AuditLogger audit, ILogger<BillingService> log, CancellationToken ct) =>
        {
            if (!billing.Enabled) return Ctx.Error(404, "Online payment is not available.");
            if (!BillingInterval.IsValid(req.Interval)) return Ctx.Error(400, "Interval must be Monthly or Yearly.");
            var plan = await db.Plans.AsNoTracking().FirstOrDefaultAsync(p => p.Id == req.PlanId && p.IsActive, ct);
            if (plan is null) return Ctx.Error(400, "Plan not found.");
            if ((req.Interval == BillingInterval.Yearly ? plan.YearlyPrice : plan.MonthlyPrice) <= 0) return Ctx.Error(400, "This plan cannot be bought online.");
            var who = await WorkEndpoints.Me(user, db);
            var cid = who.CustomerId!.Value;
            var notAllowed = billing.CheckEligibility(await SubscriptionRules.Current(db, cid), plan, DateTime.UtcNow);
            if (notAllowed is not null) return Ctx.Error(409, notAllowed);
            var since = DateTime.UtcNow.AddHours(-1);
            if (await db.CheckoutSessions.CountAsync(s => s.CustomerId == cid && s.CreatedUtc > since, ct) >= 10) return Ctx.Error(429, "Too many checkout attempts. Please wait a while and try again.");
            try
            {
                var (session, url) = await billing.CreateCheckoutAsync(cid, who.Id, plan, req.Interval!, ct);
                audit.Log(user, "CheckoutStarted", "CheckoutSession", session.Id.ToString(), $"plan={plan.Name} interval={req.Interval}");
                await db.SaveChangesAsync(ct);
                return Results.Ok(new { sessionId = session.Id, url });
            }
            catch (PaymentGatewayException ex) { return Ctx.Error(502, ex.Message); }
            catch (Exception ex) { log.LogError("Checkout failed ({Type})", ex.GetType().Name); return Ctx.Error(502, "The payment service is currently unavailable. Please try again later."); }
        }).RequireRateLimiting("sensitive");

        me.MapPost("/auto-renew", async (AutoRenewDto req, ClaimsPrincipal user, AppDbContext db, BillingService billing, AuditLogger audit, CancellationToken ct) =>
        {
            if (!billing.Enabled) return Ctx.Error(404, "Online payment is not available.");
            if (req.Enabled) return Ctx.Error(400, "To turn auto-renew back on, subscribe again from the Subscription page.");
            var who = await WorkEndpoints.Me(user, db);
            var sub = await SubscriptionRules.Current(db, who.CustomerId!.Value);
            if (sub is null || sub.GatewaySubscriptionId is null || !sub.AutoRenew) return Ctx.Error(409, "Auto-renew is not on for this subscription.");
            try { await billing.StopAutoRenewAsync(sub, ct); }
            catch (PaymentGatewayException ex) { return Ctx.Error(502, ex.Message); }
            audit.Log(user, "AutoRenewOff", "Subscription", sub.Id.ToString());
            await db.SaveChangesAsync(ct);
            return Results.NoContent();
        }).RequireRateLimiting("sensitive");

        me.MapGet("/invoices/{id:guid}/pdf", async (Guid id, ClaimsPrincipal user, AppDbContext db, AuditLogger audit) =>
        {
            var who = await WorkEndpoints.Me(user, db);
            var inv = await db.Invoices.AsNoTracking().FirstOrDefaultAsync(i => i.Id == id && i.CustomerId == who.CustomerId);
            if (inv is null) return Ctx.Error(404, "Invoice not found.");
            audit.Log(user, "InvoiceDownloaded", "Invoice", id.ToString());
            await db.SaveChangesAsync();
            return Results.File(InvoicePdf.Build(inv), "application/pdf", $"invoice-{inv.Number}.pdf");
        });

        // Development only: stands in for the gateway's hosted page. Same code path as a real webhook, no money moves.
        me.MapGet("/simulate/{sessionId:guid}", async (Guid sessionId, ClaimsPrincipal user, AppDbContext db, BillingService billing) =>
        {
            if (billing.ProviderName != "Simulated") return Ctx.Error(404, "Not found.");
            var who = await WorkEndpoints.Me(user, db);
            var s = await db.CheckoutSessions.AsNoTracking().Include(x => x.Plan).FirstOrDefaultAsync(x => x.Id == sessionId && x.CustomerId == who.CustomerId);
            if (s is null) return Ctx.Error(404, "Checkout not found.");
            return Results.Ok(new { s.Id, plan = s.Plan!.Name, s.Interval, amount = s.AmountMinor / 100m, s.Currency, s.Status });
        });

        me.MapPost("/simulate/{sessionId:guid}", async (Guid sessionId, SimulateDto req, ClaimsPrincipal user, AppDbContext db, BillingService billing, CancellationToken ct) =>
        {
            if (billing.ProviderName != "Simulated") return Ctx.Error(404, "Not found.");
            if (req.Outcome is not ("success" or "failure")) return Ctx.Error(400, "Outcome must be success or failure.");
            var who = await WorkEndpoints.Me(user, db);
            var s = await db.CheckoutSessions.AsNoTracking().FirstOrDefaultAsync(x => x.Id == sessionId && x.CustomerId == who.CustomerId, ct);
            if (s is null || s.GatewaySubscriptionId is null) return Ctx.Error(404, "Checkout not found.");
            if (s.Status is CheckoutStatus.Cancelled) return Ctx.Error(409, "This checkout was cancelled.");
            var id = Guid.NewGuid().ToString("N");
            var e = new GatewayEvent("sim_evt_" + id, req.Outcome == "success" ? GatewayEventType.Charged : GatewayEventType.Failed,
                s.GatewaySubscriptionId, "sim_pay_" + id, s.AmountMinor, s.Currency, req.Outcome == "failure" ? "Simulated card decline" : null);
            await billing.ApplyAsync(e, ct);
            return Results.NoContent();
        }).RequireRateLimiting("sensitive");

        // =========================================================== admin (read only)
        var admin = app.MapGroup("/api/admin/billing").RequireAuthorization(p => p.RequireRole(Roles.SuperAdmin));

        admin.MapGet("/payments", async (AppDbContext db) =>
        {
            var rows = await (from p in db.Payments.AsNoTracking()
                              join c in db.Customers.AsNoTracking() on p.CustomerId equals c.Id
                              join pl in db.Plans.AsNoTracking() on p.PlanId equals pl.Id
                              join i in db.Invoices.AsNoTracking() on p.InvoiceId equals i.Id into inv
                              from i in inv.DefaultIfEmpty()
                              orderby p.CreatedUtc descending
                              select new { p.Id, p.CreatedUtc, customerName = c.Name, planName = pl.Name, p.Amount, p.Currency, p.Status, p.Provider, p.FailureReason, invoiceId = (Guid?)i.Id, invoiceNumber = i.Number })
                .Take(500).ToListAsync();
            return Results.Ok(rows);
        });

        admin.MapGet("/invoices/{id:guid}/pdf", async (Guid id, AppDbContext db) =>
        {
            var inv = await db.Invoices.AsNoTracking().FirstOrDefaultAsync(i => i.Id == id);
            return inv is null ? Ctx.Error(404, "Invoice not found.") : Results.File(InvoicePdf.Build(inv), "application/pdf", $"invoice-{inv.Number}.pdf");
        });

        // =========================================================== gateway webhook (anonymous by design; authenticated by signature)
        app.MapPost("/api/webhooks/razorpay", async (HttpRequest request, IPaymentProvider provider, BillingService billing, ILogger<BillingService> log, CancellationToken ct) =>
        {
            if (provider.Name != "Razorpay") return Results.NotFound();
            if (request.ContentLength is null or > MaxWebhookBytes) return Results.StatusCode(StatusCodes.Status413PayloadTooLarge);
            string body;
            using (var reader = new StreamReader(request.Body, Encoding.UTF8)) body = await reader.ReadToEndAsync(ct);
            if (!provider.VerifyWebhookSignature(body, request.Headers["X-Razorpay-Signature"].FirstOrDefault()))
            {
                log.LogWarning("Webhook rejected: bad signature");
                return Results.Json(new { error = "Invalid signature." }, statusCode: 400);
            }
            var eventId = request.Headers["X-Razorpay-Event-Id"].FirstOrDefault();
            if (string.IsNullOrWhiteSpace(eventId) || eventId.Length > 100) return Results.Json(new { error = "Missing event id." }, statusCode: 400);
            var e = provider.ParseWebhook(body, eventId);
            if (e is null) return Results.Ok(new { ignored = true }); // an event type we do not act on
            var r = await billing.ApplyAsync(e, ct);
            return Results.Ok(new { result = r.ToString() });
        });
    }
}
