using System.Security.Claims;
using FairAudit.Api.Data;
using FairAudit.Api.Domain;
using FairAudit.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace FairAudit.Api.Endpoints;

public record CreateUserDto(string? Email, string? DisplayName, string? Role, string? Password, Guid? CustomerId);
public record UpdateUserDto(string? DisplayName, string? Role, bool? IsActive, Guid? CustomerId);
public record ResetPasswordDto(string? Password, string? AdminPassword);
public record AdminReauthDto(string? AdminPassword);
public record CustomerDto(string? Name, bool? IsActive, Guid? AnalystId);
public record PlanInput(string? Name, string? Description, decimal MonthlyPrice, decimal YearlyPrice, string? Currency, bool IsPriceConfirmed,
    int MaxSubmissions, int MaxUploadMb, int StorageMb, string? ReportAccess, string? SupportLevel, string? Features, bool IsActive, int SortOrder);
public record AssignSubscriptionDto(Guid CustomerId, Guid PlanId, string? Status, DateTime? StartUtc, DateTime? ExpiryUtc);
public record SubscriptionActionDto(string? Action, int? Days, Guid? PlanId);
public record ResolveDto(string? Status);

public static class AdminEndpoints
{
    public static void MapAdminEndpoints(this WebApplication app)
    {
        var g = app.MapGroup("/api/admin").RequireAuthorization(p => p.RequireRole(Roles.SuperAdmin));

        // ------------------------------------------------------------ overview
        g.MapGet("/overview", async (AppDbContext db) =>
        {
            var now = DateTime.UtcNow;
            var subs = await db.Subscriptions.AsNoTracking().ToListAsync();
            var latest = subs.GroupBy(s => s.CustomerId).Select(x => x.OrderByDescending(s => s.CreatedUtc).First()).ToList();
            return Results.Ok(new
            {
                customers = await db.Customers.CountAsync(),
                analysts = await db.Users.CountAsync(u => u.Role == Roles.Analyst && u.IsActive),
                users = await db.Users.CountAsync(),
                datasets = await db.Datasets.CountAsync(),
                audits = await db.Audits.CountAsync(),
                published = await db.Audits.CountAsync(a => a.Status == AuditStatus.Published),
                failed = await db.Audits.CountAsync(a => a.Status == AuditStatus.Failed),
                pendingReview = await db.Audits.CountAsync(a => a.Status == AuditStatus.Draft),
                openContactRequests = await db.ContactRequests.CountAsync(c => !c.Handled),
                openSubscriptionRequests = await db.SubscriptionRequests.CountAsync(r => r.Status == "Open"),
                subscriptionsByStatus = latest.GroupBy(s => SubscriptionRules.EffectiveStatus(s, now)).ToDictionary(x => x.Key, x => x.Count()),
                riskDistribution = await db.Audits.Where(a => a.Status != AuditStatus.Failed && a.Risk != null)
                    .GroupBy(a => a.Risk!).Select(x => new { risk = x.Key, count = x.Count() }).ToListAsync(),
                analystWorkload = await db.Users.Where(u => u.Role == Roles.Analyst)
                    .Select(u => new
                    {
                        u.Id, u.DisplayName, u.IsActive,
                        customers = db.Customers.Count(c => c.AnalystId == u.Id),
                        audits = db.Audits.Count(a => a.Customer!.AnalystId == u.Id),
                        drafts = db.Audits.Count(a => a.Customer!.AnalystId == u.Id && a.Status == AuditStatus.Draft)
                    }).ToListAsync(),
            });
        });

        // ------------------------------------------------------------ users
        g.MapGet("/users", async (AppDbContext db) =>
            Results.Ok(await db.Users.AsNoTracking().Include(u => u.Customer).OrderBy(u => u.Email).Select(u => new
            {
                u.Id, u.Email, u.DisplayName, u.Role, u.IsActive, u.CustomerId, customerName = u.Customer != null ? u.Customer.Name : null, u.CreatedUtc, u.LastLoginUtc,
                emailVerified = u.EmailVerifiedUtc != null, u.MfaEnabled
            }).ToListAsync()));

        g.MapPost("/users", async (CreateUserDto req, ClaimsPrincipal me, AppDbContext db, PasswordService pw, AuditLogger audit, Notifier notify, IOptions<AppOptions> opts) =>
        {
            var email = req.Email?.Trim().ToLowerInvariant();
            if (!Ctx.IsValidEmail(email)) return Ctx.Error(400, "A valid email is required.");
            if (string.IsNullOrWhiteSpace(req.DisplayName)) return Ctx.Error(400, "Display name is required.");
            if (req.Role is null || !Roles.All.Contains(req.Role)) return Ctx.Error(400, "Role must be SuperAdmin, Analyst or Customer.");
            var invite = string.IsNullOrWhiteSpace(req.Password); // no password supplied => email an invitation instead
            if (!invite)
            {
                var perr = PasswordService.Validate(req.Password);
                if (perr is not null) return Ctx.Error(400, perr);
            }
            if (req.Role == Roles.Customer)
            {
                if (req.CustomerId is null || !await db.Customers.AnyAsync(c => c.Id == req.CustomerId)) return Ctx.Error(400, "Customer users must belong to an existing customer.");
            }
            else if (req.CustomerId is not null) return Ctx.Error(400, "Only Customer users can belong to a customer.");
            if (await db.Users.AnyAsync(u => u.Email == email)) return Ctx.Error(409, "A user with this email already exists.");

            var u = new User
            {
                Email = email!, DisplayName = req.DisplayName.Trim(), Role = req.Role, CustomerId = req.CustomerId,
                // an invited user gets an unguessable placeholder; the real password is set from the emailed link
                PasswordHash = pw.Hash(invite ? Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(48)) + "aA1" : req.Password!),
                MustChangePassword = true
            };
            db.Users.Add(u);
            audit.Log(me, "UserCreated", "User", u.Id.ToString(), $"role={u.Role} invited={invite}");
            await db.SaveChangesAsync();
            if (invite) await SendInviteAsync(u, db, notify, opts.Value);
            return Results.Created($"/api/admin/users/{u.Id}", new { u.Id, u.Email, u.DisplayName, u.Role, invited = invite });
        });

        g.MapPut("/users/{id:guid}", async (Guid id, UpdateUserDto req, ClaimsPrincipal me, AppDbContext db, AuditLogger audit) =>
        {
            var u = await db.Users.FirstOrDefaultAsync(x => x.Id == id);
            if (u is null) return Ctx.Error(404, "User not found.");
            if (req.Role is not null && !Roles.All.Contains(req.Role)) return Ctx.Error(400, "Invalid role.");
            var newRole = req.Role ?? u.Role;
            var newActive = req.IsActive ?? u.IsActive;
            if (id == me.UserId() && (newRole != Roles.SuperAdmin || !newActive)) return Ctx.Error(400, "You cannot demote or deactivate your own account.");
            var newCustomer = newRole == Roles.Customer ? (req.CustomerId ?? u.CustomerId) : null;
            if (newRole == Roles.Customer && (newCustomer is null || !await db.Customers.AnyAsync(c => c.Id == newCustomer)))
                return Ctx.Error(400, "Customer users must belong to an existing customer.");
            if (u.Role == Roles.Analyst && (newRole != Roles.Analyst || !newActive) && await db.Customers.AnyAsync(c => c.AnalystId == id))
                return Ctx.Error(409, "Reassign this Analyst's customers before changing their role or deactivating them.");

            if (!string.IsNullOrWhiteSpace(req.DisplayName)) u.DisplayName = req.DisplayName.Trim();
            if (u.Role != newRole || u.IsActive != newActive) u.TokenVersion++;
            u.Role = newRole; u.IsActive = newActive; u.CustomerId = newCustomer;
            audit.Log(me, "UserUpdated", "User", id.ToString(), $"role={u.Role} active={u.IsActive}");
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        // Sensitive operations require the Super Admin to re-enter their own password.
        g.MapPost("/users/{id:guid}/reset-password", async (Guid id, ResetPasswordDto req, ClaimsPrincipal me, AppDbContext db, PasswordService pw, AuditLogger audit, Notifier notify) =>
        {
            var admin = await db.Users.FirstAsync(x => x.Id == me.UserId());
            if (string.IsNullOrEmpty(req.AdminPassword) || !pw.Verify(admin, req.AdminPassword)) return Ctx.Error(400, "Your password is incorrect.");
            var u = await db.Users.FirstOrDefaultAsync(x => x.Id == id);
            if (u is null) return Ctx.Error(404, "User not found.");
            var err = PasswordService.Validate(req.Password);
            if (err is not null) return Ctx.Error(400, err);
            u.PasswordHash = pw.Hash(req.Password!);
            u.MustChangePassword = true;
            u.TokenVersion++; // signs the user out everywhere
            audit.Log(me, "PasswordReset", "User", id.ToString());
            await db.SaveChangesAsync();
            await notify.NotifyUserAsync(u.Id, "Security", "Your password was reset by an administrator", "An administrator set a new temporary password for your account. You will be asked to change it at next sign-in.");
            return Results.NoContent();
        });

        g.MapPost("/users/{id:guid}/reset-mfa", async (Guid id, AdminReauthDto req, ClaimsPrincipal me, AppDbContext db, PasswordService pw, MfaService mfa, AuditLogger audit, Notifier notify) =>
        {
            var admin = await db.Users.FirstAsync(x => x.Id == me.UserId());
            if (string.IsNullOrEmpty(req.AdminPassword) || !pw.Verify(admin, req.AdminPassword)) return Ctx.Error(400, "Your password is incorrect.");
            var u = await db.Users.FirstOrDefaultAsync(x => x.Id == id);
            if (u is null) return Ctx.Error(404, "User not found.");
            if (!u.MfaEnabled && u.MfaSecretProtected is null) return Ctx.Error(409, "Two-step verification is not set up for this user.");
            await mfa.ClearAsync(u);
            u.TokenVersion++;
            audit.Log(me, "MfaResetByAdmin", "User", id.ToString());
            await db.SaveChangesAsync();
            await notify.NotifyUserAsync(u.Id, "Security", "Two-step verification was reset", "An administrator reset two-step verification on your account. You can enroll again from the Account page.");
            return Results.NoContent();
        });

        g.MapPost("/users/{id:guid}/resend-invite", async (Guid id, ClaimsPrincipal me, AppDbContext db, AuditLogger audit, Notifier notify, IOptions<AppOptions> opts) =>
        {
            var u = await db.Users.FirstOrDefaultAsync(x => x.Id == id);
            if (u is null) return Ctx.Error(404, "User not found.");
            if (u.EmailVerifiedUtc is not null) return Ctx.Error(409, "This user has already accepted an invitation or verified their email.");
            await SendInviteAsync(u, db, notify, opts.Value);
            audit.Log(me, "InvitationResent", "User", id.ToString());
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        // ------------------------------------------------------------ customers
        g.MapGet("/customers", async (AppDbContext db) =>
        {
            var customers = await db.Customers.AsNoTracking().Include(c => c.Analyst).OrderBy(c => c.Name).ToListAsync();
            var now = DateTime.UtcNow;
            var result = new List<object>();
            foreach (var c in customers)
            {
                var s = await SubscriptionRules.Current(db, c.Id);
                result.Add(new
                {
                    c.Id, c.Name, c.IsActive, c.AnalystId, analystName = c.Analyst?.DisplayName, c.CreatedUtc,
                    subscription = s is null ? null : new { s.Id, plan = s.Plan!.Name, status = SubscriptionRules.EffectiveStatus(s, now), s.ExpiryUtc }
                });
            }
            return Results.Ok(result);
        });

        g.MapPost("/customers", async (CustomerDto req, ClaimsPrincipal me, AppDbContext db, AuditLogger audit) =>
        {
            if (string.IsNullOrWhiteSpace(req.Name) || req.Name.Length > 200) return Ctx.Error(400, "Customer name is required.");
            if (await db.Customers.AnyAsync(c => c.Name == req.Name.Trim())) return Ctx.Error(409, "A customer with this name already exists.");
            var err = await ValidateAnalyst(db, req.AnalystId);
            if (err is not null) return Ctx.Error(400, err);
            var c = new Customer { Name = req.Name.Trim(), AnalystId = req.AnalystId };
            db.Customers.Add(c);
            audit.Log(me, "CustomerCreated", "Customer", c.Id.ToString(), c.Name);
            await db.SaveChangesAsync();
            return Results.Created($"/api/admin/customers/{c.Id}", new { c.Id, c.Name });
        });

        g.MapPut("/customers/{id:guid}", async (Guid id, CustomerDto req, ClaimsPrincipal me, AppDbContext db, AuditLogger audit) =>
        {
            var c = await db.Customers.FirstOrDefaultAsync(x => x.Id == id);
            if (c is null) return Ctx.Error(404, "Customer not found.");
            if (!string.IsNullOrWhiteSpace(req.Name)) c.Name = req.Name.Trim();
            if (req.IsActive is not null) c.IsActive = req.IsActive.Value;
            if (req.AnalystId != c.AnalystId)
            {
                var err = await ValidateAnalyst(db, req.AnalystId);
                if (err is not null) return Ctx.Error(400, err);
                audit.Log(me, "AnalystAssigned", "Customer", id.ToString(), $"from={c.AnalystId} to={req.AnalystId}");
                c.AnalystId = req.AnalystId; // effective immediately: every Analyst query joins on this column
            }
            audit.Log(me, "CustomerUpdated", "Customer", id.ToString(), $"active={c.IsActive}");
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        // ------------------------------------------------------------ plans
        g.MapGet("/plans", async (AppDbContext db) =>
            Results.Ok((await db.Plans.AsNoTracking().OrderBy(p => p.SortOrder).ToListAsync()).Select(PublicEndpoints.PlanDto)));

        g.MapPost("/plans", async (PlanInput req, ClaimsPrincipal me, AppDbContext db, AuditLogger audit) =>
        {
            var err = ValidatePlan(req);
            if (err is not null) return Ctx.Error(400, err);
            if (await db.Plans.AnyAsync(p => p.Name == req.Name!.Trim())) return Ctx.Error(409, "A plan with this name already exists.");
            var p = new Plan(); Apply(p, req);
            db.Plans.Add(p);
            audit.Log(me, "PlanCreated", "Plan", p.Id.ToString(), p.Name);
            await db.SaveChangesAsync();
            return Results.Created($"/api/admin/plans/{p.Id}", PublicEndpoints.PlanDto(p));
        });

        g.MapPut("/plans/{id:guid}", async (Guid id, PlanInput req, ClaimsPrincipal me, AppDbContext db, AuditLogger audit) =>
        {
            var p = await db.Plans.FirstOrDefaultAsync(x => x.Id == id);
            if (p is null) return Ctx.Error(404, "Plan not found.");
            var err = ValidatePlan(req);
            if (err is not null) return Ctx.Error(400, err);
            if (await db.Plans.AnyAsync(x => x.Name == req.Name!.Trim() && x.Id != id)) return Ctx.Error(409, "A plan with this name already exists.");
            Apply(p, req);
            audit.Log(me, "PlanUpdated", "Plan", id.ToString(), $"active={p.IsActive}");
            await db.SaveChangesAsync();
            return Results.Ok(PublicEndpoints.PlanDto(p));
        });

        // ------------------------------------------------------------ subscriptions
        g.MapGet("/subscriptions", async (AppDbContext db) =>
        {
            var now = DateTime.UtcNow;
            var subs = await db.Subscriptions.AsNoTracking().Include(s => s.Plan).Include(s => s.Customer).OrderByDescending(s => s.CreatedUtc).ToListAsync();
            return Results.Ok(subs.Select(s => SubDto(s, now)));
        });

        g.MapGet("/subscriptions/{id:guid}/history", async (Guid id, AppDbContext db) =>
            Results.Ok(await db.SubscriptionEvents.AsNoTracking().Where(e => e.SubscriptionId == id).OrderByDescending(e => e.CreatedUtc)
                .Select(e => new { e.Id, e.Action, e.Detail, e.ActorId, e.CreatedUtc }).ToListAsync()));

        g.MapPost("/subscriptions", async (AssignSubscriptionDto req, ClaimsPrincipal me, AppDbContext db, AuditLogger audit, Notifier notify) =>
        {
            if (!await db.Customers.AnyAsync(c => c.Id == req.CustomerId)) return Ctx.Error(400, "Customer not found.");
            var plan = await db.Plans.FirstOrDefaultAsync(p => p.Id == req.PlanId);
            if (plan is null) return Ctx.Error(400, "Plan not found.");
            var status = req.Status ?? SubStatus.Active;
            if (status is not (SubStatus.Active or SubStatus.Trial or SubStatus.Pending)) return Ctx.Error(400, "Initial status must be Pending, Trial or Active.");
            var start = req.StartUtc ?? DateTime.UtcNow;
            var expiry = req.ExpiryUtc ?? start.AddDays(status == SubStatus.Trial ? 14 : 30);
            if (expiry <= start) return Ctx.Error(400, "Expiry must be after the start date.");

            var s = new Subscription { CustomerId = req.CustomerId, PlanId = plan.Id, Status = status, StartUtc = start, ExpiryUtc = expiry };
            db.Subscriptions.Add(s);
            db.SubscriptionEvents.Add(new SubscriptionEvent { SubscriptionId = s.Id, CustomerId = s.CustomerId, Action = "Assigned", ActorId = me.UserId(), Detail = $"{plan.Name} {status} until {expiry:u}" });
            audit.Log(me, "SubscriptionAssigned", "Subscription", s.Id.ToString(), $"customer={s.CustomerId} plan={plan.Name}");
            await db.SaveChangesAsync();
            await notify.NotifyCustomerUsersAsync(s.CustomerId, "Subscription", "Subscription updated", $"The {plan.Name} plan ({status}) is now assigned to your organization until {expiry:yyyy-MM-dd}.", $"assigned:{s.Id}");
            return Results.Created($"/api/admin/subscriptions/{s.Id}", new { s.Id });
        });

        g.MapPost("/subscriptions/{id:guid}/action", async (Guid id, SubscriptionActionDto req, ClaimsPrincipal me, AppDbContext db, AuditLogger audit, Notifier notify) =>
        {
            var s = await db.Subscriptions.Include(x => x.Plan).FirstOrDefaultAsync(x => x.Id == id);
            if (s is null) return Ctx.Error(404, "Subscription not found.");
            var now = DateTime.UtcNow;
            var detail = "";
            switch (req.Action?.ToLowerInvariant())
            {
                case "activate":
                    if (s.Status == SubStatus.Cancelled) return Ctx.Error(409, "A cancelled subscription cannot be reactivated; assign a new one.");
                    if (s.ExpiryUtc <= now) return Ctx.Error(409, "The subscription has expired; renew it instead.");
                    s.Status = SubStatus.Active; if (s.StartUtc > now) s.StartUtc = now; detail = "Activated"; break;
                case "suspend":
                    if (s.Status == SubStatus.Cancelled) return Ctx.Error(409, "Subscription is cancelled.");
                    s.Status = SubStatus.Suspended; detail = "Suspended"; break;
                case "cancel":
                    s.Status = SubStatus.Cancelled; detail = "Cancelled"; break;
                case "renew":
                    if (s.Status == SubStatus.Cancelled) return Ctx.Error(409, "A cancelled subscription cannot be renewed; assign a new one.");
                    var days = req.Days ?? 30;
                    if (days is < 1 or > 3650) return Ctx.Error(400, "Days must be between 1 and 3650.");
                    if (req.PlanId is not null)
                    {
                        var plan = await db.Plans.FirstOrDefaultAsync(p => p.Id == req.PlanId);
                        if (plan is null) return Ctx.Error(400, "Plan not found.");
                        s.PlanId = plan.Id;
                    }
                    var from = s.ExpiryUtc > now ? s.ExpiryUtc : now;
                    s.ExpiryUtc = from.AddDays(days);
                    s.UsedSubmissions = 0; // new period, quota resets
                    s.Status = SubStatus.Active;
                    detail = $"Renewed {days} days, new expiry {s.ExpiryUtc:u}, quota reset"; break;
                default: return Ctx.Error(400, "Action must be activate, suspend, renew or cancel.");
            }
            db.SubscriptionEvents.Add(new SubscriptionEvent { SubscriptionId = s.Id, CustomerId = s.CustomerId, Action = req.Action!.ToLowerInvariant(), ActorId = me.UserId(), Detail = detail });
            audit.Log(me, "Subscription" + char.ToUpper(req.Action![0]) + req.Action[1..].ToLower(), "Subscription", s.Id.ToString(), detail);
            await db.SaveChangesAsync();
            await notify.NotifyCustomerUsersAsync(s.CustomerId, "Subscription", $"Subscription {req.Action.ToLowerInvariant()}{(req.Action.EndsWith('e') ? "d" : "ed")}",
                $"Your {s.Plan?.Name} subscription was {req.Action.ToLowerInvariant()}{(req.Action.EndsWith('e') ? "d" : "ed")} by an administrator. Status now: {SubscriptionRules.EffectiveStatus(s, DateTime.UtcNow)}. Published reports remain available.", $"action:{s.Id}:{s.ExpiryUtc.Ticks}:{req.Action.ToLowerInvariant()}:{s.Status}");
            return Results.NoContent();
        });

        g.MapGet("/subscriptions/expiring", async (AppDbContext db) =>
        {
            var now = DateTime.UtcNow;
            var subs = await db.Subscriptions.AsNoTracking().Include(s => s.Plan).Include(s => s.Customer).ToListAsync();
            var latest = subs.GroupBy(s => s.CustomerId).Select(x => x.OrderByDescending(s => s.CreatedUtc).First());
            return Results.Ok(latest.Where(s => SubscriptionRules.EffectiveStatus(s, now) is SubStatus.Expiring or SubStatus.Expired)
                .OrderBy(s => s.ExpiryUtc).Select(s => SubDto(s, now)));
        });

        // ------------------------------------------------------------ requests
        g.MapGet("/contact-requests", async (AppDbContext db) =>
            Results.Ok(await db.ContactRequests.AsNoTracking().OrderByDescending(c => c.CreatedUtc).Take(500).ToListAsync()));

        g.MapPost("/contact-requests/{id:guid}/handled", async (Guid id, ClaimsPrincipal me, AppDbContext db, AuditLogger audit) =>
        {
            var c = await db.ContactRequests.FirstOrDefaultAsync(x => x.Id == id);
            if (c is null) return Ctx.Error(404, "Not found.");
            c.Handled = true;
            audit.Log(me, "ContactRequestHandled", "ContactRequest", id.ToString());
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        g.MapGet("/subscription-requests", async (AppDbContext db) =>
            Results.Ok(await db.SubscriptionRequests.AsNoTracking().Include(r => r.Customer).OrderByDescending(r => r.CreatedUtc).Take(500)
                .Select(r => new { r.Id, r.CustomerId, customerName = r.Customer!.Name, r.Kind, r.RequestedPlanId, r.Message, r.Status, r.CreatedUtc }).ToListAsync()));

        g.MapPost("/subscription-requests/{id:guid}/resolve", async (Guid id, ResolveDto req, ClaimsPrincipal me, AppDbContext db, AuditLogger audit) =>
        {
            var r = await db.SubscriptionRequests.FirstOrDefaultAsync(x => x.Id == id);
            if (r is null) return Ctx.Error(404, "Not found.");
            if (req.Status is not ("Resolved" or "Rejected")) return Ctx.Error(400, "Status must be Resolved or Rejected.");
            r.Status = req.Status;
            audit.Log(me, "SubscriptionRequest" + req.Status, "SubscriptionRequest", id.ToString());
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        // ------------------------------------------------------------ audit log
        g.MapGet("/audit-logs", async (AppDbContext db, int? page, int? pageSize) =>
        {
            var size = Math.Clamp(pageSize ?? 50, 1, 200);
            var skip = Math.Max(0, (page ?? 1) - 1) * size;
            var q = db.AuditLogs.AsNoTracking().OrderByDescending(l => l.CreatedUtc);
            return Results.Ok(new { total = await q.CountAsync(), items = await q.Skip(skip).Take(size).ToListAsync() });
        });
    }

    private static async Task SendInviteAsync(User u, AppDbContext db, Notifier notify, AppOptions opts)
    {
        var raw = await new OneTimeTokens(db).CreateAsync(u.Id, TokenPurpose.Invite, TimeSpan.FromHours(opts.InviteHours));
        await notify.SendLinkEmailAsync(u.Email, "You're invited to FairAudit", $"Hello {u.DisplayName}, an administrator created a FairAudit account for you. Use the link below to set your password.",
            "/accept-invite", "token", raw, $"The link expires in {opts.InviteHours} hours and can be used once.");
    }

    private static async Task<string?> ValidateAnalyst(AppDbContext db, Guid? analystId)
    {
        if (analystId is null) return null;
        var ok = await db.Users.AnyAsync(u => u.Id == analystId && u.Role == Roles.Analyst && u.IsActive);
        return ok ? null : "The assigned user must be an active Analyst.";
    }

    private static string? ValidatePlan(PlanInput p)
    {
        if (string.IsNullOrWhiteSpace(p.Name) || p.Name.Length > 100) return "Plan name is required.";
        if (p.MonthlyPrice < 0 || p.YearlyPrice < 0) return "Prices cannot be negative.";
        if (p.MaxSubmissions < 0 || p.MaxUploadMb is < 1 or > 25 || p.StorageMb < 0) return "Quota values are invalid (upload size must be 1-25 MB).";
        if (!string.IsNullOrEmpty(p.Currency) && p.Currency.Length != 3) return "Currency must be a 3-letter code.";
        return null;
    }

    private static void Apply(Plan p, PlanInput r)
    {
        p.Name = r.Name!.Trim(); p.Description = r.Description ?? ""; p.MonthlyPrice = r.MonthlyPrice; p.YearlyPrice = r.YearlyPrice;
        p.Currency = (r.Currency ?? "INR").ToUpperInvariant(); p.IsPriceConfirmed = r.IsPriceConfirmed;
        p.MaxSubmissions = r.MaxSubmissions; p.MaxUploadMb = r.MaxUploadMb; p.StorageMb = r.StorageMb;
        p.ReportAccess = r.ReportAccess ?? ""; p.SupportLevel = r.SupportLevel ?? ""; p.Features = r.Features ?? "";
        p.IsActive = r.IsActive; p.SortOrder = r.SortOrder;
    }

    public static object SubDto(Subscription s, DateTime now) => new
    {
        s.Id, s.CustomerId, customerName = s.Customer?.Name, s.PlanId, planName = s.Plan?.Name,
        storedStatus = s.Status, status = SubscriptionRules.EffectiveStatus(s, now), s.StartUtc, s.ExpiryUtc,
        s.UsedSubmissions, maxSubmissions = s.Plan?.MaxSubmissions,
        remainingSubmissions = s.Plan is null ? (int?)null : Math.Max(0, s.Plan.MaxSubmissions - s.UsedSubmissions),
        s.UsedStorageBytes, storageMb = s.Plan?.StorageMb, maxUploadMb = s.Plan?.MaxUploadMb, s.CreatedUtc
    };
}
