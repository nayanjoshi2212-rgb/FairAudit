using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using FairAudit.Api.Data;
using FairAudit.Api.Domain;
using FairAudit.Api.Services;
using Microsoft.EntityFrameworkCore;

namespace FairAudit.Api.Endpoints;

public record ContactDto(string? Name, string? Email, string? Organization, string? Kind, string? Message);

public static class Ctx
{
    public static Guid UserId(this ClaimsPrincipal p) => Guid.Parse(p.FindFirstValue(ClaimTypes.NameIdentifier)!);
    public static string Role(this ClaimsPrincipal p) => p.FindFirstValue(ClaimTypes.Role) ?? "";

    public static bool IsValidEmail(string? e) => !string.IsNullOrWhiteSpace(e) && e.Length <= 256 && new EmailAddressAttribute().IsValid(e);
    public static IResult Error(int status, string message) => Results.Json(new { error = message }, statusCode: status);
}

public static class PublicEndpoints
{
    public static void MapPublicEndpoints(this WebApplication app)
    {
        var g = app.MapGroup("/api/public");

        g.MapGet("/plans", async (AppDbContext db) =>
        {
            var plans = await db.Plans.AsNoTracking().Where(p => p.IsActive).OrderBy(p => p.SortOrder).ToListAsync();
            return Results.Ok(plans.Select(PlanDto));
        });

        g.MapPost("/contact", async (ContactDto req, AppDbContext db) =>
        {
            if (string.IsNullOrWhiteSpace(req.Name) || req.Name.Length > 200) return Ctx.Error(400, "Name is required.");
            if (!Ctx.IsValidEmail(req.Email)) return Ctx.Error(400, "A valid email is required.");
            if (string.IsNullOrWhiteSpace(req.Message) || req.Message.Length > 4000) return Ctx.Error(400, "Message is required (max 4000 characters).");
            var kind = req.Kind is "Demo" or "GetStarted" or "Contact" ? req.Kind : "Contact";
            db.ContactRequests.Add(new ContactRequest
            {
                Name = req.Name.Trim(), Email = req.Email!.Trim().ToLowerInvariant(),
                Organization = (req.Organization ?? "").Trim()[..Math.Min(200, (req.Organization ?? "").Trim().Length)],
                Kind = kind, Message = req.Message.Trim()
            });
            await db.SaveChangesAsync();
            return Results.Accepted(value: new { message = "Thanks, your request has been received." });
        }).RequireRateLimiting("contact");
    }

    public static object PlanDto(Plan p) => new
    {
        p.Id, p.Name, p.Description, p.MonthlyPrice, p.YearlyPrice, p.Currency, p.IsPriceConfirmed,
        p.MaxSubmissions, p.MaxUploadMb, p.StorageMb, p.ReportAccess, p.SupportLevel, p.IsActive, p.SortOrder,
        features = p.Features.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
    };
}
