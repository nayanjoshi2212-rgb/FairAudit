using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using FairAudit.Api.Data;
using FairAudit.Api.Domain;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

namespace FairAudit.Api.Services;

public class JwtOptions
{
    public string Key { get; set; } = "";
    public string Issuer { get; set; } = "fairaudit-api";
    public string Audience { get; set; } = "fairaudit-web";
    public int ExpiryMinutes { get; set; } = 60;
}

public class StorageOptions
{
    /// <summary>Private upload directory. Must not be web-served. The engine's FAIRNESS_STORAGE_ROOT must point here.</summary>
    public string Root { get; set; } = "";
}

public class TokenService(Microsoft.Extensions.Options.IOptions<JwtOptions> options)
{
    private readonly JwtOptions _o = options.Value;

    public (string Token, DateTime ExpiresUtc) Create(User u)
    {
        var creds = new SigningCredentials(new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_o.Key)), SecurityAlgorithms.HmacSha256);
        var expires = DateTime.UtcNow.AddMinutes(_o.ExpiryMinutes);
        var claims = new List<Claim>
        {
            new(JwtRegisteredClaimNames.Sub, u.Id.ToString()),
            new(ClaimTypes.NameIdentifier, u.Id.ToString()),
            new(ClaimTypes.Role, u.Role),
            new(ClaimTypes.Email, u.Email),
            new("tv", u.TokenVersion.ToString()),
        };
        var token = new JwtSecurityToken(_o.Issuer, _o.Audience, claims, expires: expires, signingCredentials: creds);
        return (new JwtSecurityTokenHandler().WriteToken(token), expires);
    }

    private SymmetricSecurityKey Key => new(Encoding.UTF8.GetBytes(_o.Key));

    /// <summary>Short-lived ticket proving the password step passed. It is NOT accepted as an API bearer token (different audience).</summary>
    public string CreateMfaTicket(User u)
    {
        var claims = new[] { new Claim(JwtRegisteredClaimNames.Sub, u.Id.ToString()), new Claim("tv", u.TokenVersion.ToString()), new Claim("purpose", "mfa") };
        var t = new JwtSecurityToken(_o.Issuer, MfaTicket.Audience, claims, expires: DateTime.UtcNow.AddMinutes(5), signingCredentials: new SigningCredentials(Key, SecurityAlgorithms.HmacSha256));
        return new JwtSecurityTokenHandler().WriteToken(t);
    }

    public (Guid UserId, int Tv)? ReadMfaTicket(string? ticket)
    {
        if (string.IsNullOrWhiteSpace(ticket)) return null;
        try
        {
            var handler = new JwtSecurityTokenHandler { MapInboundClaims = false };
            var principal = handler.ValidateToken(ticket, new TokenValidationParameters
            {
                ValidateIssuer = true, ValidIssuer = _o.Issuer, ValidateAudience = true, ValidAudience = MfaTicket.Audience,
                ValidateLifetime = true, ClockSkew = TimeSpan.FromSeconds(10), ValidateIssuerSigningKey = true, IssuerSigningKey = Key
            }, out _);
            if (principal.FindFirstValue("purpose") != "mfa") return null;
            return (Guid.Parse(principal.FindFirstValue(JwtRegisteredClaimNames.Sub)!), int.Parse(principal.FindFirstValue("tv")!));
        }
        catch { return null; }
    }
}

public static class MfaTicket
{
    public const string Audience = "fairaudit-mfa";
}

public class PasswordService
{
    private readonly PasswordHasher<User> _hasher = new();
    public const int MinLength = 10;

    public string Hash(string password) => _hasher.HashPassword(null!, password);
    public bool Verify(User u, string password) =>
        _hasher.VerifyHashedPassword(u, u.PasswordHash, password) != PasswordVerificationResult.Failed;

    public static string? Validate(string? password)
    {
        if (string.IsNullOrEmpty(password) || password.Length < MinLength) return $"Password must be at least {MinLength} characters.";
        if (!password.Any(char.IsLetter) || !password.Any(char.IsDigit)) return "Password must contain letters and digits.";
        return null;
    }
}

public class AuditLogger(AppDbContext db)
{
    /// <summary>Queues a log row; saved with the caller's next SaveChanges. Never pass raw data or PII in detail.</summary>
    public void Log(ClaimsPrincipal? actor, string action, string entity, string entityId, string detail = "")
    {
        Guid? uid = Guid.TryParse(actor?.FindFirstValue(ClaimTypes.NameIdentifier), out var g) ? g : null;
        Log(uid, actor?.FindFirstValue(ClaimTypes.Email) ?? "", action, entity, entityId, detail);
    }

    /// <summary>For flows with no authenticated principal (password reset, invitation, MFA login).</summary>
    public void Log(Guid? userId, string email, string action, string entity, string entityId, string detail = "")
    {
        db.AuditLogs.Add(new AuditLog
        {
            UserId = userId, UserEmail = email, Action = action, Entity = entity, EntityId = entityId, Detail = detail.Length > 1000 ? detail[..1000] : detail
        });
    }
}

public static class SubscriptionRules
{
    public const int ExpiringWindowDays = 14;

    public static string EffectiveStatus(Subscription s, DateTime nowUtc)
    {
        if (s.Status is SubStatus.Suspended or SubStatus.Cancelled or SubStatus.Pending or SubStatus.Expired) return s.Status;
        if (s.ExpiryUtc <= nowUtc) return SubStatus.Expired;
        if (s.StartUtc > nowUtc) return SubStatus.Pending;
        if (s.ExpiryUtc <= nowUtc.AddDays(ExpiringWindowDays)) return SubStatus.Expiring;
        return s.Status; // Active or Trial
    }

    public static bool CanSubmit(string effective) => effective is SubStatus.Active or SubStatus.Trial or SubStatus.Expiring;

    /// <summary>The customer's current subscription: the newest one.</summary>
    public static Task<Subscription?> Current(AppDbContext db, Guid customerId) =>
        db.Subscriptions.Include(s => s.Plan).Where(s => s.CustomerId == customerId)
            .OrderByDescending(s => s.CreatedUtc).FirstOrDefaultAsync();
}

public class StorageService(Microsoft.Extensions.Options.IOptions<StorageOptions> options)
{
    private readonly string _root = Path.GetFullPath(options.Value.Root);

    public string Root => _root;

    public async Task<string> SaveAsync(byte[] bytes)
    {
        Directory.CreateDirectory(_root);
        var name = $"{Guid.NewGuid():N}.csv";
        await File.WriteAllBytesAsync(Path.Combine(_root, name), bytes);
        return name;
    }

    public void Delete(string storedName)
    {
        var p = Path.Combine(_root, Path.GetFileName(storedName));
        if (File.Exists(p)) File.Delete(p);
    }
}
