using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authorization.Infrastructure;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Http.Metadata;
using Microsoft.Extensions.DependencyInjection;

namespace FairAudit.Tests;

public class SecurityReviewTests
{
    /// <summary>The ONLY routes that may be reached without a signed-in user. Anything else must carry authorization metadata.</summary>
    private static readonly HashSet<string> Anonymous = new(StringComparer.OrdinalIgnoreCase)
    {
        "GET /api/health",
        "GET /api/public/plans",
        "POST /api/public/contact",
        "POST /api/auth/login",
        "POST /api/auth/mfa/verify",
        "POST /api/auth/forgot-password",
        "POST /api/auth/reset-password",
        "POST /api/auth/accept-invite",
        "POST /api/auth/verify-email",
        "POST /api/webhooks/razorpay", // authenticated by HMAC signature, not by a user
    };

    private static IEnumerable<(string Key, RouteEndpoint Ep)> Routes()
    {
        var src = Shared.Factory.Services.GetRequiredService<EndpointDataSource>();
        foreach (var ep in src.Endpoints.OfType<RouteEndpoint>())
        {
            var methods = ep.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods ?? [];
            foreach (var m in methods) yield return ($"{m} /{ep.RoutePattern.RawText!.TrimStart('/')}".TrimEnd('/'), ep);
        }
    }

    [Fact]
    public void Every_endpoint_requires_authorization_unless_explicitly_allow_listed()
    {
        var all = Routes().ToList();
        Assert.True(all.Count > 50, $"expected the full API surface, found {all.Count}");
        var offenders = all.Where(r => !Anonymous.Contains(r.Key) && !r.Ep.Metadata.OfType<IAuthorizeData>().Any()).Select(r => r.Key).ToList();
        Assert.True(offenders.Count == 0, "Endpoints reachable without authorization: " + string.Join(", ", offenders));
    }

    [Fact]
    public void Allow_list_has_no_stale_entries_and_admin_routes_require_the_SuperAdmin_role()
    {
        var all = Routes().ToList();
        var keys = all.Select(r => r.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
        Assert.All(Anonymous, a => Assert.Contains(a, keys));
        var admin = all.Where(r => r.Key.Contains("/api/admin/", StringComparison.OrdinalIgnoreCase)).ToList();
        Assert.True(admin.Count >= 20, $"expected the admin surface, found {admin.Count}");
        foreach (var r in admin)
            Assert.True(r.Ep.Metadata.OfType<AuthorizationPolicy>().Any(p => p.Requirements.OfType<RolesAuthorizationRequirement>().Any(q => q.AllowedRoles.Contains("SuperAdmin"))),
                $"{r.Key} is not restricted to SuperAdmin");
    }

    [Fact]
    public void Rate_limited_endpoints_include_every_credential_or_token_accepting_route()
    {
        var limited = Routes().Where(r => r.Ep.Metadata.OfType<EnableRateLimitingAttribute>().Any()).Select(r => r.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var must in new[] { "POST /api/auth/login", "POST /api/auth/mfa/verify", "POST /api/auth/forgot-password", "POST /api/auth/reset-password",
                                     "POST /api/auth/accept-invite", "POST /api/auth/verify-email", "POST /api/public/contact", "POST /api/auth/mfa/setup",
                                     "POST /api/auth/mfa/enable", "POST /api/auth/mfa/disable" })
            Assert.Contains(must, limited);
    }
}
