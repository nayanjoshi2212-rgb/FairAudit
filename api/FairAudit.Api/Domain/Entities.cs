namespace FairAudit.Api.Domain;

public static class Roles
{
    public const string SuperAdmin = "SuperAdmin";
    public const string Analyst = "Analyst";
    public const string Customer = "Customer";
    public static readonly string[] All = [SuperAdmin, Analyst, Customer];
}

public static class SubStatus
{
    public const string Pending = "Pending";
    public const string Trial = "Trial";
    public const string Active = "Active";
    public const string Expiring = "Expiring";   // effective only (computed)
    public const string Expired = "Expired";     // stored or effective
    public const string Suspended = "Suspended";
    public const string Cancelled = "Cancelled";
    public static readonly string[] Stored = [Pending, Trial, Active, Expired, Suspended, Cancelled];
}

public static class AuditStatus
{
    public const string Draft = "Draft";          // analysis done, not yet published
    public const string Published = "Published";
    public const string Failed = "Failed";
}

public class User
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Email { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public string Role { get; set; } = Roles.Customer;
    public bool IsActive { get; set; } = true;
    public bool MustChangePassword { get; set; }
    public Guid? CustomerId { get; set; }
    public Customer? Customer { get; set; }
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
    public DateTime? LastLoginUtc { get; set; }
    public DateTime? EmailVerifiedUtc { get; set; }
    /// <summary>Incremented to revoke every outstanding session token of this user.</summary>
    public int TokenVersion { get; set; }
    public bool MfaEnabled { get; set; }
    /// <summary>TOTP secret, encrypted with ASP.NET Data Protection. Never returned by the API.</summary>
    public string? MfaSecretProtected { get; set; }
    public long MfaLastStep { get; set; }
    public int MfaFailedCount { get; set; }
    public DateTime? MfaLockedUntilUtc { get; set; }
}

public static class TokenPurpose
{
    public const string Invite = "Invite";
    public const string VerifyEmail = "VerifyEmail";
    public const string ResetPassword = "ResetPassword";
}

/// <summary>One-time, expiring token. Only a SHA-256 hash of the token is stored.</summary>
public class UserToken
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public User? User { get; set; }
    public string Purpose { get; set; } = "";
    public string TokenHash { get; set; } = "";
    public DateTime ExpiresUtc { get; set; }
    public DateTime? UsedUtc { get; set; }
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
}

public class RecoveryCode
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public string CodeHash { get; set; } = "";
    public DateTime? UsedUtc { get; set; }
}

public class Notification
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid UserId { get; set; }
    public string Type { get; set; } = "";
    public string Subject { get; set; } = "";
    /// <summary>Short in-app text. Never contains tokens, credentials or dataset contents.</summary>
    public string Body { get; set; } = "";
    public string? DedupeKey { get; set; }
    /// <summary>None | Sent | Failed | Skipped</summary>
    public string EmailStatus { get; set; } = "None";
    /// <summary>Exception type only, so no addresses or credentials leak into the database.</summary>
    public string? EmailError { get; set; }
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
    public DateTime? ReadUtc { get; set; }
}

public class Customer
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = "";
    public bool IsActive { get; set; } = true;
    public Guid? AnalystId { get; set; }
    public User? Analyst { get; set; }
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
}

public class Plan
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public decimal MonthlyPrice { get; set; }
    public decimal YearlyPrice { get; set; }
    public string Currency { get; set; } = "INR";
    /// <summary>False = proposed/sample pricing, not a confirmed business decision.</summary>
    public bool IsPriceConfirmed { get; set; }
    public int MaxSubmissions { get; set; }
    public int MaxUploadMb { get; set; }
    public int StorageMb { get; set; }
    public string ReportAccess { get; set; } = "";
    public string SupportLevel { get; set; } = "";
    /// <summary>One feature per line.</summary>
    public string Features { get; set; } = "";
    public bool IsActive { get; set; } = true;
    public int SortOrder { get; set; }
}

public class Subscription
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CustomerId { get; set; }
    public Customer? Customer { get; set; }
    public Guid PlanId { get; set; }
    public Plan? Plan { get; set; }
    public string Status { get; set; } = SubStatus.Pending;
    public DateTime StartUtc { get; set; }
    public DateTime ExpiryUtc { get; set; }
    public int UsedSubmissions { get; set; }
    public long UsedStorageBytes { get; set; }
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
    /// <summary>Set only for subscriptions paid through a gateway; manual subscriptions leave these at their defaults.</summary>
    public bool AutoRenew { get; set; }
    public string? PaidInterval { get; set; }
    public string? GatewayProvider { get; set; }
    public string? GatewaySubscriptionId { get; set; }
}

public class SubscriptionEvent
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid SubscriptionId { get; set; }
    public Guid CustomerId { get; set; }
    public string Action { get; set; } = "";
    public string Detail { get; set; } = "";
    public Guid? ActorId { get; set; }
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
}

public class SubscriptionRequest
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CustomerId { get; set; }
    public Customer? Customer { get; set; }
    public Guid RequestedByUserId { get; set; }
    public string Kind { get; set; } = "Renewal"; // Renewal | Upgrade
    public Guid? RequestedPlanId { get; set; }
    public string Message { get; set; } = "";
    public string Status { get; set; } = "Open"; // Open | Resolved | Rejected
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
}

public class Dataset
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CustomerId { get; set; }
    public Customer? Customer { get; set; }
    public Guid UploadedByUserId { get; set; }
    public string OriginalName { get; set; } = "";
    /// <summary>Server-generated file name inside private storage. Never user supplied.</summary>
    public string StoredName { get; set; } = "";
    public long SizeBytes { get; set; }
    public int RowCount { get; set; }
    /// <summary>Header columns, comma-joined with JSON encoding.</summary>
    public string ColumnsJson { get; set; } = "[]";
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
    /// <summary>Heuristic PII scan summary (column names, types, confidence, counts). Never contains values.</summary>
    public string PiiScanJson { get; set; } = "{}";
    public Guid? ParentDatasetId { get; set; }
    public bool IsMasked { get; set; }
    /// <summary>When the stored file is deleted by the retention policy.</summary>
    public DateTime? ExpiresUtc { get; set; }
    public DateTime? FileDeletedUtc { get; set; }
}

public class Audit
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid DatasetId { get; set; }
    public Dataset? Dataset { get; set; }
    public Guid CustomerId { get; set; }
    public Customer? Customer { get; set; }
    public Guid RunByUserId { get; set; }
    public string ConfigJson { get; set; } = "{}";
    public string Status { get; set; } = AuditStatus.Draft;
    public string? Risk { get; set; }
    public string PolicyVersion { get; set; } = "";
    public string EngineVersion { get; set; } = "";
    public int TotalRows { get; set; }
    public int UsedRows { get; set; }
    public string CaveatsJson { get; set; } = "[]";
    /// <summary>Internal. Never returned to customers.</summary>
    public string? AnalystNotes { get; set; }
    /// <summary>Internal. Never returned to customers.</summary>
    public string? FailureReason { get; set; }
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
    public DateTime? PublishedUtc { get; set; }
    public List<AuditMetric> Metrics { get; set; } = [];
    public List<GroupStat> Groups { get; set; } = [];
    public List<Recommendation> Recommendations { get; set; } = [];
}

public class AuditMetric
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AuditId { get; set; }
    public string Attribute { get; set; } = "";
    public string Key { get; set; } = "";
    public string Label { get; set; } = "";
    public double? Value { get; set; }
    public string Status { get; set; } = "";
    public string? Note { get; set; }
}

public class GroupStat
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AuditId { get; set; }
    public string Attribute { get; set; } = "";
    public string Group { get; set; } = "";
    public int Count { get; set; }
    public double SelectionRate { get; set; }
    public double? TruePositiveRate { get; set; }
    public double? FalsePositiveRate { get; set; }
    public bool SmallSample { get; set; }
}

public class Recommendation
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid AuditId { get; set; }
    public string Priority { get; set; } = "Medium";
    public string Trigger { get; set; } = "";
    public string Title { get; set; } = "";
    public string Body { get; set; } = "";
}

public class ContactRequest
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Name { get; set; } = "";
    public string Email { get; set; } = "";
    public string Organization { get; set; } = "";
    public string Kind { get; set; } = "Contact"; // Contact | Demo | GetStarted
    public string Message { get; set; } = "";
    public bool Handled { get; set; }
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
}

public class AuditLog
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid? UserId { get; set; }
    public string UserEmail { get; set; } = "";
    public string Action { get; set; } = "";
    public string Entity { get; set; } = "";
    public string EntityId { get; set; } = "";
    public string Detail { get; set; } = "";
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
}
