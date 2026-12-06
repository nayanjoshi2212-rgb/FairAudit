using System.Security.Claims;
using System.Text;
using System.Threading.RateLimiting;
using FairAudit.Api.Data;
using FairAudit.Api.Domain;
using FairAudit.Api.Endpoints;
using FairAudit.Api.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);
var cfg = builder.Configuration;

// ---- configuration (secrets come from user-secrets / environment, never from source) ----
var jwt = cfg.GetSection("Jwt").Get<JwtOptions>() ?? new JwtOptions();
if (string.IsNullOrWhiteSpace(jwt.Key) || jwt.Key.Length < 32)
    throw new InvalidOperationException("Jwt:Key must be configured (>= 32 characters) via user-secrets or the Jwt__Key environment variable.");

builder.Services.Configure<JwtOptions>(cfg.GetSection("Jwt"));
builder.Services.Configure<StorageOptions>(o =>
{
    var root = cfg["Storage:Root"] ?? "";
    o.Root = Path.IsPathRooted(root) ? root : Path.GetFullPath(Path.Combine(builder.Environment.ContentRootPath, root));
});

builder.Services.Configure<AppOptions>(cfg.GetSection("App"));
builder.Services.Configure<EmailOptions>(cfg.GetSection("Email"));
builder.Services.Configure<RetentionOptions>(cfg.GetSection("Retention"));
var emailProvider = cfg["Email:Provider"] ?? "DevSink";
if (builder.Environment.IsProduction() && emailProvider.Equals("DevSink", StringComparison.OrdinalIgnoreCase))
    throw new InvalidOperationException("Email:Provider must be 'Smtp' in Production. The DevSink adapter sends nothing.");
if (emailProvider.Equals("Smtp", StringComparison.OrdinalIgnoreCase)) builder.Services.AddScoped<IEmailSender, SmtpEmailSender>();
else builder.Services.AddScoped<IEmailSender, DevEmailSink>();

// MFA secrets are encrypted with Data Protection. Keys are persisted so secrets survive restarts.
var keysPath = cfg["DataProtection:KeysPath"];
var dp = builder.Services.AddDataProtection().SetApplicationName("FairAudit");
if (!string.IsNullOrWhiteSpace(keysPath))
    dp.PersistKeysToFileSystem(new DirectoryInfo(Path.IsPathRooted(keysPath) ? keysPath : Path.GetFullPath(Path.Combine(builder.Environment.ContentRootPath, keysPath))));
else if (builder.Environment.IsProduction())
    throw new InvalidOperationException("DataProtection:KeysPath must be configured in Production so MFA secrets remain readable after restarts.");

// ---- payments: off unless Billing:Provider is set. Simulated moves no money and is refused in Production.
builder.Services.Configure<BillingOptions>(cfg.GetSection("Billing"));
var billingProvider = cfg["Billing:Provider"] ?? "None";
if (billingProvider.Equals("Simulated", StringComparison.OrdinalIgnoreCase) && builder.Environment.IsProduction())
    throw new InvalidOperationException("Billing:Provider must not be 'Simulated' in Production. It accepts payments that never happened.");
if (billingProvider.Equals("Razorpay", StringComparison.OrdinalIgnoreCase))
{
    var rz = cfg.GetSection("Billing:Razorpay").Get<RazorpayOptions>() ?? new RazorpayOptions();
    if (string.IsNullOrWhiteSpace(rz.KeyId) || string.IsNullOrWhiteSpace(rz.KeySecret) || string.IsNullOrWhiteSpace(rz.WebhookSecret))
        throw new InvalidOperationException("Billing:Razorpay:KeyId, KeySecret and WebhookSecret must be configured via user-secrets or environment variables.");
    builder.Services.AddHttpClient<IPaymentProvider, RazorpayProvider>(c =>
    {
        c.BaseAddress = new Uri(rz.BaseUrl);
        c.Timeout = TimeSpan.FromSeconds(30);
        c.DefaultRequestHeaders.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes($"{rz.KeyId}:{rz.KeySecret}")));
    });
}
else if (billingProvider.Equals("Simulated", StringComparison.OrdinalIgnoreCase)) builder.Services.AddScoped<IPaymentProvider, SimulatedPaymentProvider>();
else builder.Services.AddScoped<IPaymentProvider, DisabledPaymentProvider>();
builder.Services.AddScoped<BillingService>();

builder.Services.AddScoped<Notifier>();
builder.Services.AddScoped<MfaService>();
builder.Services.AddScoped<SubscriptionMonitor>();
builder.Services.AddScoped<RetentionCleaner>();
if (cfg.GetValue("Monitor:Enabled", true)) builder.Services.AddHostedService<BackgroundJobs>();

builder.Services.AddDbContext<AppDbContext>(o => o.UseSqlServer(cfg.GetConnectionString("Default")));
builder.Services.AddScoped<AuditLogger>();
builder.Services.AddSingleton<PasswordService>();
builder.Services.AddSingleton<TokenService>();
builder.Services.AddSingleton<StorageService>();

builder.Services.AddHttpClient<IAnalysisClient, HttpAnalysisClient>(c =>
{
    c.BaseAddress = new Uri(cfg["Engine:BaseUrl"] ?? "http://127.0.0.1:8000/");
    c.Timeout = TimeSpan.FromSeconds(int.TryParse(cfg["Engine:TimeoutSeconds"], out var t) ? t : 120);
    var secret = cfg["Engine:Secret"];
    if (!string.IsNullOrEmpty(secret)) c.DefaultRequestHeaders.Add("X-Service-Secret", secret);
});

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(o =>
{
    o.MapInboundClaims = false;
    o.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true, ValidIssuer = jwt.Issuer,
        ValidateAudience = true, ValidAudience = jwt.Audience,
        ValidateLifetime = true, ClockSkew = TimeSpan.FromSeconds(30),
        ValidateIssuerSigningKey = true,
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Key)),
        RoleClaimType = ClaimTypes.Role,
        NameClaimType = ClaimTypes.NameIdentifier,
    };
    // Re-check the account on every request so suspension / role change / reassignment is immediate.
    o.Events = new JwtBearerEvents
    {
        OnTokenValidated = async ctx =>
        {
            var db = ctx.HttpContext.RequestServices.GetRequiredService<AppDbContext>();
            var idStr = ctx.Principal?.FindFirstValue(ClaimTypes.NameIdentifier) ?? ctx.Principal?.FindFirstValue("sub");
            if (!Guid.TryParse(idStr, out var id)) { ctx.Fail("invalid"); return; }
            var u = await db.Users.AsNoTracking().Where(x => x.Id == id)
                .Select(x => new { x.IsActive, x.Role, x.TokenVersion, CustomerActive = x.Customer == null || x.Customer.IsActive }).FirstOrDefaultAsync();
            if (u is null || !u.IsActive || !u.CustomerActive) { ctx.Fail("inactive"); return; }
            // Password change / reset / MFA change / "sign out everywhere" bump TokenVersion and revoke older tokens.
            if (ctx.Principal?.FindFirstValue("tv") != u.TokenVersion.ToString()) { ctx.Fail("revoked"); return; }
            var tokenRole = ctx.Principal?.FindFirstValue(ClaimTypes.Role);
            if (tokenRole != u.Role) ctx.Fail("role changed");
        }
    };
});
builder.Services.AddAuthorization();

builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(cfg.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [])
    .AllowAnyHeader().AllowAnyMethod()));

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy("login", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = cfg.GetValue("RateLimit:LoginPerMinute", 10), Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("sensitive", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = cfg.GetValue("RateLimit:SensitivePerMinute", 10), Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("contact", ctx => RateLimitPartition.GetFixedWindowLimiter(
        ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = cfg.GetValue("RateLimit:ContactPerMinute", 5), Window = TimeSpan.FromMinutes(1) }));
});

builder.Services.Configure<FormOptions>(o => o.MultipartBodyLengthLimit = 30 * 1024 * 1024);
builder.WebHost.ConfigureKestrel(k => k.Limits.MaxRequestBodySize = 32 * 1024 * 1024);

var app = builder.Build();

if (cfg.GetValue("Database:MigrateOnStartup", true))
{
    using var scope = app.Services.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    await db.Database.MigrateAsync();
    await Seeder.SeedAsync(db, scope.ServiceProvider.GetRequiredService<PasswordService>(), cfg,
        scope.ServiceProvider.GetRequiredService<ILogger<Program>>());
}

if (!app.Environment.IsDevelopment() && !app.Environment.IsEnvironment("Testing"))
{
    app.UseHsts();
    app.UseHttpsRedirection(); // terminate TLS at the proxy and forward X-Forwarded-Proto, or serve HTTPS directly
}
app.Use(async (ctx, next) =>
{
    ctx.Response.Headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'";
    ctx.Response.Headers["Cache-Control"] = "no-store";
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    ctx.Response.Headers["X-Frame-Options"] = "DENY";
    ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
    await next();
});
app.UseCors();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/api/health", async (AppDbContext db, IConfiguration c) =>
{
    var dbOk = await db.Database.CanConnectAsync();
    var engineOk = false;
    try
    {
        using var http = new HttpClient { BaseAddress = new Uri(c["Engine:BaseUrl"] ?? "http://127.0.0.1:8000/"), Timeout = TimeSpan.FromSeconds(3) };
        engineOk = (await http.GetAsync("health")).IsSuccessStatusCode;
    }
    catch { }
    return Results.Ok(new { api = "ok", database = dbOk ? "ok" : "down", engine = engineOk ? "ok" : "down" });
});

app.MapAuthEndpoints();
app.MapPublicEndpoints();
app.MapAdminEndpoints();
app.MapWorkEndpoints();
app.MapBillingEndpoints();

app.Run();

public partial class Program;
