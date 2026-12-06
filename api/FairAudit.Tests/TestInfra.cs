using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using FairAudit.Api.Data;
using FairAudit.Api.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.EntityFrameworkCore;

namespace FairAudit.Tests;

/// <summary>Deterministic stand-in for the Python engine, selected by the prediction column name.</summary>
public class FakeEngine : IAnalysisClient
{
    public Task<EngineResponse> AnalyzeAsync(EngineRequest r, string correlationId, CancellationToken ct)
    {
        if (r.YPred == "pred_boom") throw new AnalysisException("The analysis service is currently unavailable. Please try again later.", false);
        if (r.YPred == "pred_invalid") throw new AnalysisException("Column 'pred_invalid' has 3 distinct values.", true);

        bool biased = r.YPred == "pred_fail";
        bool hasTruth = r.YTrue != null;
        EngineMetric M(string key, string label, bool needs, double v) => new()
        { Key = key, Label = label, NeedsTruth = needs, Computed = !needs || hasTruth, Value = (!needs || hasTruth) ? v : null,
          Note = (!needs || hasTruth) ? null : "Needs a real-outcome column." };
        var attrs = r.SensitiveAttributes.Select(a => new EngineAttribute
        {
            Attribute = a,
            Groups =
            [
                new EngineGroup { Group = "A", Count = 100, SelectionRate = biased ? 0.7 : 0.5, TruePositiveRate = hasTruth ? 0.8 : null, FalsePositiveRate = hasTruth ? 0.2 : null },
                new EngineGroup { Group = "B", Count = 10, SelectionRate = biased ? 0.4 : 0.49, SmallSample = true, TruePositiveRate = hasTruth ? 0.6 : null, FalsePositiveRate = hasTruth ? 0.3 : null },
            ],
            Metrics =
            [
                M(MetricKeys.DemographicParity, "Demographic parity difference", false, biased ? 0.30 : 0.01),
                M(MetricKeys.EqualOpportunity, "Equal opportunity difference", true, biased ? 0.20 : 0.02),
                M(MetricKeys.DisparateImpact, "Disparate impact ratio", false, biased ? 0.57 : 0.98),
                M(MetricKeys.EqualizedOdds, "Equalized odds difference", true, biased ? 0.20 : 0.03),
            ]
        }).ToList();
        return Task.FromResult(new EngineResponse { Engine = "fake", Attributes = attrs,
            Dataset = new EngineDataset { TotalRows = 110, UsedRows = 110, DroppedRows = 0, HasGroundTruth = hasTruth } });
    }
}

public class ApiFactory : WebApplicationFactory<Program>
{
    public const string AdminEmail = "root@test.local";
    public const string AdminPassword = "Admin-Password-123";
    public const string TestDb = "FairAuditTest";
    public string StorageRoot { get; } = Path.Combine(Path.GetTempPath(), "fairaudit-tests-" + Guid.NewGuid().ToString("N"));
    private readonly int _loginLimit;
    private readonly bool _migrate;
    private readonly int _sensitiveLimit;
    private readonly bool _requireVerified;

    private readonly string _environment;
    private readonly bool _failingEmail;
    private readonly string _billingProvider;
    public const string WebhookSecret = "whsec_test_secret_0123456789";

    public ApiFactory(int loginLimit = 100000, bool migrate = true, int sensitiveLimit = 100000, bool requireVerified = false, string environment = "Testing", bool failingEmail = false, string billingProvider = "Simulated")
    { _billingProvider = billingProvider; _failingEmail = failingEmail; _environment = environment; _loginLimit = loginLimit; _migrate = migrate; _sensitiveLimit = sensitiveLimit; _requireVerified = requireVerified; }

    protected override void ConfigureWebHost(IWebHostBuilder b)
    {
        b.UseEnvironment(_environment); // "Testing": user-secrets are only loaded in Development
        b.UseSetting("ConnectionStrings:Default", $"Server=localhost\\SQLEXPRESS;Database={TestDb};Trusted_Connection=True;TrustServerCertificate=True;");
        b.UseSetting("Jwt:Key", "test-signing-key-test-signing-key-0123456789");
        b.UseSetting("Storage:Root", StorageRoot);
        b.UseSetting("Seed:AdminEmail", AdminEmail);
        b.UseSetting("Seed:AdminPassword", AdminPassword);
        b.UseSetting("RateLimit:LoginPerMinute", _loginLimit.ToString());
        b.UseSetting("Database:MigrateOnStartup", _migrate.ToString());
        b.UseSetting("RateLimit:SensitivePerMinute", _sensitiveLimit.ToString());
        b.UseSetting("App:RequireVerifiedEmail", _requireVerified.ToString());
        b.UseSetting("App:BaseUrl", "https://app.test");
        b.UseSetting("Email:Provider", "DevSink");
        b.UseSetting("Email:DevSinkDir", "");
        b.UseSetting("DataProtection:KeysPath", "");
        b.UseSetting("Monitor:Enabled", "false");
        b.UseSetting("Billing:Provider", _billingProvider);
        b.UseSetting("Billing:GstPercent", "18");
        b.UseSetting("Billing:SellerName", "FairAudit Test Seller");
        b.UseSetting("Billing:SellerGstin", "22AAAAA0000A1Z5");
        b.UseSetting("Billing:Razorpay:KeyId", "rzp_test_key");
        b.UseSetting("Billing:Razorpay:KeySecret", "rzp_test_secret");
        b.UseSetting("Billing:Razorpay:WebhookSecret", WebhookSecret);
        b.ConfigureServices(s =>
        {
            s.RemoveAll<IAnalysisClient>();
            s.AddSingleton<IAnalysisClient, FakeEngine>();
            if (_failingEmail) { s.RemoveAll<IEmailSender>(); s.AddScoped<IEmailSender, ThrowingEmailSender>(); }
        });
    }

    public static void ResetDatabase()
    {
        var o = new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlServer($"Server=localhost\\SQLEXPRESS;Database={TestDb};Trusted_Connection=True;TrustServerCertificate=True;").Options;
        using var db = new AppDbContext(o);
        db.Database.EnsureDeleted();
    }
}

public static class Shared
{
    private static readonly Lazy<ApiFactory> F = new(() => { ApiFactory.ResetDatabase(); var f = new ApiFactory(); _ = f.Server; return f; }, true);
    public static ApiFactory Factory => F.Value;
}

public static class Http
{
    public static readonly JsonSerializerOptions Json = new() { PropertyNameCaseInsensitive = true };

    public static async Task<HttpClient> LoginAsync(this ApiFactory f, string email, string password)
    {
        var c = f.CreateClient();
        var r = await c.PostAsJsonAsync("/api/auth/login", new { email, password });
        r.EnsureSuccessStatusCode();
        var doc = await r.Content.ReadFromJsonAsync<JsonElement>();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", doc.GetProperty("token").GetString());
        return c;
    }

    public static async Task<JsonElement> J(this HttpResponseMessage r) => await r.Content.ReadFromJsonAsync<JsonElement>();

    public static async Task<JsonElement> Ok(this Task<HttpResponseMessage> t)
    {
        var r = await t;
        var body = await r.Content.ReadAsStringAsync();
        Assert.True(r.IsSuccessStatusCode, $"{(int)r.StatusCode}: {body}");
        return body.Length == 0 ? default : JsonSerializer.Deserialize<JsonElement>(body);
    }

    public static MultipartFormDataContent Csv(string fileName, string content, Guid? customerId = null)
    {
        var form = new MultipartFormDataContent();
        var file = new ByteArrayContent(Encoding.UTF8.GetBytes(content));
        file.Headers.ContentType = new MediaTypeHeaderValue("text/csv");
        form.Add(file, "file", fileName);
        if (customerId is not null) form.Add(new StringContent(customerId.ToString()!), "customerId");
        return form;
    }

    /// <summary>A valid dataset with every column the fake engine scenarios use.</summary>
    public static string ValidCsv(int rows = 40)
    {
        var sb = new StringBuilder("gender,age_band,actual,pred_ok,pred_fail,pred_boom,pred_invalid\n");
        for (var i = 0; i < rows; i++) sb.AppendLine($"{(i % 2 == 0 ? "F" : "M")},{(i % 3 == 0 ? "18-25" : "26-40")},{i % 2},{i % 2},{i % 2},{i % 2},{i % 2}");
        return sb.ToString();
    }
}

/// <summary>One isolated customer + analyst + subscription, created through the real admin API.</summary>
public class Tenant
{
    public required HttpClient Admin;
    public required HttpClient AnalystClient;
    public required HttpClient CustomerClient;
    public required Guid CustomerId;
    public required Guid AnalystId;
    public required Guid SubscriptionId;
    public required Guid PlanId;
    public required string Tag;
    public const string Pw = "Tenant-Pass-12345";

    public static async Task<Tenant> CreateAsync(int maxSubmissions = 10, int maxUploadMb = 5, int storageMb = 100, string status = "Active", int days = 60)
    {
        var f = Shared.Factory;
        var tag = Guid.NewGuid().ToString("N")[..8];
        var admin = await f.LoginAsync(ApiFactory.AdminEmail, ApiFactory.AdminPassword);

        var analyst = await admin.PostAsJsonAsync("/api/admin/users", new { email = $"an-{tag}@test.local", displayName = "Analyst " + tag, role = "Analyst", password = Pw }).Ok();
        var analystId = analyst.GetProperty("id").GetGuid();
        var cust = await admin.PostAsJsonAsync("/api/admin/customers", new { name = "Cust " + tag, analystId }).Ok();
        var customerId = cust.GetProperty("id").GetGuid();
        await admin.PostAsJsonAsync("/api/admin/users", new { email = $"cu-{tag}@test.local", displayName = "Customer " + tag, role = "Customer", password = Pw, customerId }).Ok();
        var plan = await admin.PostAsJsonAsync("/api/admin/plans", new
        {
            name = "Plan " + tag, description = "t", monthlyPrice = 10, yearlyPrice = 100, currency = "INR", isPriceConfirmed = false,
            maxSubmissions, maxUploadMb, storageMb, reportAccess = "r", supportLevel = "s", features = "a\nb", isActive = true, sortOrder = 9
        }).Ok();
        var planId = plan.GetProperty("id").GetGuid();
        var sub = await admin.PostAsJsonAsync("/api/admin/subscriptions", new { customerId, planId, status, expiryUtc = DateTime.UtcNow.AddDays(days) }).Ok();

        return new Tenant
        {
            Admin = admin, CustomerId = customerId, AnalystId = analystId, PlanId = planId, Tag = tag,
            SubscriptionId = sub.GetProperty("id").GetGuid(),
            AnalystClient = await f.LoginAsync($"an-{tag}@test.local", Pw),
            CustomerClient = await f.LoginAsync($"cu-{tag}@test.local", Pw),
        };
    }

    public async Task<Guid> UploadAsCustomerAsync(string? csv = null)
    {
        var r = await CustomerClient.PostAsync("/api/datasets", Http.Csv("data.csv", csv ?? Http.ValidCsv())).Ok();
        return r.GetProperty("id").GetGuid();
    }

    public async Task<Guid> RunAuditAsync(Guid datasetId, string pred = "pred_ok", string? truth = "actual")
    {
        var r = await AnalystClient.PostAsJsonAsync("/api/audits", new { datasetId, yTrue = truth, yPred = pred, positiveLabel = "1", sensitiveAttributes = new[] { "gender" } }).Ok();
        return r.GetProperty("id").GetGuid();
    }
}
