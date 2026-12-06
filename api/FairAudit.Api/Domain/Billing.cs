namespace FairAudit.Api.Domain;

public static class BillingInterval
{
    public const string Monthly = "Monthly";
    public const string Yearly = "Yearly";
    public static bool IsValid(string? v) => v is Monthly or Yearly;
    public static DateTime Add(DateTime from, string interval) => interval == Yearly ? from.AddYears(1) : from.AddMonths(1);
}

public static class PaymentStatus
{
    public const string Succeeded = "Succeeded";
    public const string Failed = "Failed";
}

public static class CheckoutStatus
{
    public const string Created = "Created";
    public const string Completed = "Completed";
    public const string Failed = "Failed";
    public const string Cancelled = "Cancelled";
}

/// <summary>One customer-started attempt to subscribe. Amount and plan are fixed server-side when it is created.</summary>
public class CheckoutSession
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CustomerId { get; set; }
    public Guid RequestedByUserId { get; set; }
    public Guid PlanId { get; set; }
    public Plan? Plan { get; set; }
    public string Interval { get; set; } = BillingInterval.Monthly;
    public string Provider { get; set; } = "";
    /// <summary>The gateway's recurring-subscription id; how webhooks find this session.</summary>
    public string? GatewaySubscriptionId { get; set; }
    /// <summary>What the gateway charges per cycle, in minor units (paise), tax included.</summary>
    public long AmountMinor { get; set; }
    public string Currency { get; set; } = "INR";
    public string Status { get; set; } = CheckoutStatus.Created;
    public Guid? SubscriptionId { get; set; }
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
}

public class Payment
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CustomerId { get; set; }
    public Guid? SubscriptionId { get; set; }
    public Guid? CheckoutSessionId { get; set; }
    public Guid PlanId { get; set; }
    public string Provider { get; set; } = "";
    public string GatewayPaymentId { get; set; } = "";
    public decimal Amount { get; set; }
    public string Currency { get; set; } = "INR";
    public string Status { get; set; } = PaymentStatus.Succeeded;
    public string? FailureReason { get; set; }
    public Guid? InvoiceId { get; set; }
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
}

/// <summary>Immutable snapshot: later plan, price or customer edits never change an issued invoice.</summary>
public class Invoice
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Number { get; set; } = "";
    public Guid PaymentId { get; set; }
    public Guid CustomerId { get; set; }
    public string CustomerName { get; set; } = "";
    public string PlanName { get; set; } = "";
    public string Interval { get; set; } = BillingInterval.Monthly;
    public DateTime PeriodStartUtc { get; set; }
    public DateTime PeriodEndUtc { get; set; }
    public decimal Subtotal { get; set; }
    public decimal TaxPercent { get; set; }
    public decimal TaxAmount { get; set; }
    public decimal Total { get; set; }
    public string Currency { get; set; } = "INR";
    public string SellerName { get; set; } = "";
    public string SellerAddress { get; set; } = "";
    public string SellerGstin { get; set; } = "";
    public DateTime IssuedUtc { get; set; } = DateTime.UtcNow;
}

/// <summary>Remembers processed gateway events so a retried webhook is applied once.</summary>
public class WebhookEvent
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Provider { get; set; } = "";
    public string EventId { get; set; } = "";
    public string Type { get; set; } = "";
    public DateTime ReceivedUtc { get; set; } = DateTime.UtcNow;
}

/// <summary>Cache of the gateway-side recurring plan created for a (plan, interval, amount).</summary>
public class GatewayPlan
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Provider { get; set; } = "";
    public Guid PlanId { get; set; }
    public string Interval { get; set; } = BillingInterval.Monthly;
    public long AmountMinor { get; set; }
    public string GatewayPlanId { get; set; } = "";
}
