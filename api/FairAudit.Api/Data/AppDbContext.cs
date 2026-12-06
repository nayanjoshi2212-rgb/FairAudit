using FairAudit.Api.Domain;
using Microsoft.EntityFrameworkCore;

namespace FairAudit.Api.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<Plan> Plans => Set<Plan>();
    public DbSet<Subscription> Subscriptions => Set<Subscription>();
    public DbSet<SubscriptionEvent> SubscriptionEvents => Set<SubscriptionEvent>();
    public DbSet<SubscriptionRequest> SubscriptionRequests => Set<SubscriptionRequest>();
    public DbSet<Dataset> Datasets => Set<Dataset>();
    public DbSet<Audit> Audits => Set<Audit>();
    public DbSet<AuditMetric> AuditMetrics => Set<AuditMetric>();
    public DbSet<GroupStat> GroupStats => Set<GroupStat>();
    public DbSet<Recommendation> Recommendations => Set<Recommendation>();
    public DbSet<ContactRequest> ContactRequests => Set<ContactRequest>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<UserToken> UserTokens => Set<UserToken>();
    public DbSet<RecoveryCode> RecoveryCodes => Set<RecoveryCode>();
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<CheckoutSession> CheckoutSessions => Set<CheckoutSession>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<Invoice> Invoices => Set<Invoice>();
    public DbSet<WebhookEvent> WebhookEvents => Set<WebhookEvent>();
    public DbSet<GatewayPlan> GatewayPlans => Set<GatewayPlan>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<User>(e =>
        {
            e.HasIndex(x => x.Email).IsUnique();
            e.Property(x => x.Email).HasMaxLength(256);
            e.Property(x => x.DisplayName).HasMaxLength(200);
            e.Property(x => x.Role).HasMaxLength(32);
            e.HasOne(x => x.Customer).WithMany().HasForeignKey(x => x.CustomerId).OnDelete(DeleteBehavior.Restrict);
            e.HasIndex(x => x.CustomerId);
        });
        b.Entity<Customer>(e =>
        {
            e.Property(x => x.Name).HasMaxLength(200);
            e.HasIndex(x => x.Name).IsUnique();
            e.HasOne(x => x.Analyst).WithMany().HasForeignKey(x => x.AnalystId).OnDelete(DeleteBehavior.Restrict);
            e.HasIndex(x => x.AnalystId);
        });
        b.Entity<Plan>(e =>
        {
            e.Property(x => x.Name).HasMaxLength(100);
            e.HasIndex(x => x.Name).IsUnique();
            e.Property(x => x.MonthlyPrice).HasPrecision(12, 2);
            e.Property(x => x.YearlyPrice).HasPrecision(12, 2);
            e.Property(x => x.Currency).HasMaxLength(3);
        });
        b.Entity<Subscription>(e =>
        {
            e.HasOne(x => x.Customer).WithMany().HasForeignKey(x => x.CustomerId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Plan).WithMany().HasForeignKey(x => x.PlanId).OnDelete(DeleteBehavior.Restrict);
            e.Property(x => x.Status).HasMaxLength(20);
            e.HasIndex(x => new { x.CustomerId, x.CreatedUtc });
        });
        b.Entity<SubscriptionEvent>(e => e.HasIndex(x => x.SubscriptionId));
        b.Entity<SubscriptionRequest>(e =>
        {
            e.HasOne(x => x.Customer).WithMany().HasForeignKey(x => x.CustomerId).OnDelete(DeleteBehavior.Restrict);
            e.Property(x => x.Message).HasMaxLength(2000);
        });
        b.Entity<Dataset>(e =>
        {
            e.HasOne(x => x.Customer).WithMany().HasForeignKey(x => x.CustomerId).OnDelete(DeleteBehavior.Restrict);
            e.Property(x => x.OriginalName).HasMaxLength(260);
            e.Property(x => x.StoredName).HasMaxLength(100);
            e.HasIndex(x => x.StoredName).IsUnique();
            e.HasIndex(x => x.CustomerId);
            e.HasOne<Dataset>().WithMany().HasForeignKey(x => x.ParentDatasetId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<Audit>(e =>
        {
            e.HasOne(x => x.Dataset).WithMany().HasForeignKey(x => x.DatasetId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Customer).WithMany().HasForeignKey(x => x.CustomerId).OnDelete(DeleteBehavior.Restrict);
            e.Property(x => x.Status).HasMaxLength(20);
            e.Property(x => x.Risk).HasMaxLength(20);
            e.HasIndex(x => new { x.CustomerId, x.Status });
            e.HasMany(x => x.Metrics).WithOne().HasForeignKey(x => x.AuditId).OnDelete(DeleteBehavior.Cascade);
            e.HasMany(x => x.Groups).WithOne().HasForeignKey(x => x.AuditId).OnDelete(DeleteBehavior.Cascade);
            e.HasMany(x => x.Recommendations).WithOne().HasForeignKey(x => x.AuditId).OnDelete(DeleteBehavior.Cascade);
        });
        b.Entity<AuditMetric>(e => { e.Property(x => x.Status).HasMaxLength(20); e.HasIndex(x => x.AuditId); });
        b.Entity<GroupStat>(e => e.HasIndex(x => x.AuditId));
        b.Entity<Recommendation>(e => e.HasIndex(x => x.AuditId));
        b.Entity<ContactRequest>(e =>
        {
            e.Property(x => x.Email).HasMaxLength(256);
            e.Property(x => x.Message).HasMaxLength(4000);
        });
        b.Entity<AuditLog>(e => e.HasIndex(x => x.CreatedUtc));
        b.Entity<UserToken>(e =>
        {
            e.HasOne(x => x.User).WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.Purpose).HasMaxLength(20);
            e.Property(x => x.TokenHash).HasMaxLength(64);
            e.HasIndex(x => x.TokenHash).IsUnique();
            e.HasIndex(x => new { x.UserId, x.Purpose });
        });
        b.Entity<RecoveryCode>(e =>
        {
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.CodeHash).HasMaxLength(64);
            e.HasIndex(x => new { x.UserId, x.CodeHash }).IsUnique();
        });
        b.Entity<Notification>(e =>
        {
            e.HasOne<User>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
            e.Property(x => x.Type).HasMaxLength(40);
            e.Property(x => x.Subject).HasMaxLength(200);
            e.Property(x => x.Body).HasMaxLength(1000);
            e.Property(x => x.DedupeKey).HasMaxLength(200);
            e.Property(x => x.EmailStatus).HasMaxLength(10);
            e.Property(x => x.EmailError).HasMaxLength(100);
            e.HasIndex(x => new { x.UserId, x.CreatedUtc });
            e.HasIndex(x => new { x.UserId, x.DedupeKey }).IsUnique().HasFilter("[DedupeKey] IS NOT NULL");
        });

        // ---- payments (additive; manual subscriptions never touch these tables)
        b.HasSequence<long>("InvoiceNumbers");
        b.Entity<Subscription>(e =>
        {
            e.Property(x => x.PaidInterval).HasMaxLength(10);
            e.Property(x => x.GatewayProvider).HasMaxLength(20);
            e.Property(x => x.GatewaySubscriptionId).HasMaxLength(100);
            e.HasIndex(x => x.GatewaySubscriptionId).HasFilter("[GatewaySubscriptionId] IS NOT NULL");
        });
        b.Entity<CheckoutSession>(e =>
        {
            e.HasOne(x => x.Plan).WithMany().HasForeignKey(x => x.PlanId).OnDelete(DeleteBehavior.Restrict);
            e.Property(x => x.Interval).HasMaxLength(10);
            e.Property(x => x.Provider).HasMaxLength(20);
            e.Property(x => x.Currency).HasMaxLength(3);
            e.Property(x => x.Status).HasMaxLength(20);
            e.Property(x => x.GatewaySubscriptionId).HasMaxLength(100);
            e.HasIndex(x => x.GatewaySubscriptionId).IsUnique().HasFilter("[GatewaySubscriptionId] IS NOT NULL");
            e.HasIndex(x => new { x.CustomerId, x.CreatedUtc });
        });
        b.Entity<Payment>(e =>
        {
            e.Property(x => x.Provider).HasMaxLength(20);
            e.Property(x => x.GatewayPaymentId).HasMaxLength(100);
            e.Property(x => x.Amount).HasPrecision(12, 2);
            e.Property(x => x.Currency).HasMaxLength(3);
            e.Property(x => x.Status).HasMaxLength(20);
            e.Property(x => x.FailureReason).HasMaxLength(300);
            e.HasIndex(x => new { x.Provider, x.GatewayPaymentId }).IsUnique();
            e.HasIndex(x => new { x.CustomerId, x.CreatedUtc });
        });
        b.Entity<Invoice>(e =>
        {
            e.Property(x => x.Number).HasMaxLength(30);
            e.HasIndex(x => x.Number).IsUnique();
            e.HasIndex(x => x.PaymentId).IsUnique();
            e.HasIndex(x => new { x.CustomerId, x.IssuedUtc });
            e.Property(x => x.CustomerName).HasMaxLength(200);
            e.Property(x => x.PlanName).HasMaxLength(100);
            e.Property(x => x.Interval).HasMaxLength(10);
            e.Property(x => x.Subtotal).HasPrecision(12, 2);
            e.Property(x => x.TaxPercent).HasPrecision(5, 2);
            e.Property(x => x.TaxAmount).HasPrecision(12, 2);
            e.Property(x => x.Total).HasPrecision(12, 2);
            e.Property(x => x.Currency).HasMaxLength(3);
            e.Property(x => x.SellerName).HasMaxLength(200);
            e.Property(x => x.SellerAddress).HasMaxLength(500);
            e.Property(x => x.SellerGstin).HasMaxLength(20);
        });
        b.Entity<WebhookEvent>(e =>
        {
            e.Property(x => x.Provider).HasMaxLength(20);
            e.Property(x => x.EventId).HasMaxLength(100);
            e.Property(x => x.Type).HasMaxLength(60);
            e.HasIndex(x => new { x.Provider, x.EventId }).IsUnique();
        });
        b.Entity<GatewayPlan>(e =>
        {
            e.Property(x => x.Provider).HasMaxLength(20);
            e.Property(x => x.Interval).HasMaxLength(10);
            e.Property(x => x.GatewayPlanId).HasMaxLength(100);
            e.HasIndex(x => new { x.Provider, x.PlanId, x.Interval, x.AmountMinor }).IsUnique();
        });
    }
}
