using System.Security.Claims;
using System.Text;
using System.Text.Json;
using FairAudit.Api.Data;
using FairAudit.Api.Domain;
using FairAudit.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace FairAudit.Api.Endpoints;

public record RunAuditDto(Guid DatasetId, string? YTrue, string? YPred, string? PositiveLabel, List<string>? SensitiveAttributes, int? MinGroupSize);
public record NotesDto(string? Notes);
public record MaskRequest(List<MaskSpec>? Columns);
public record SubscriptionRequestDto(string? Kind, Guid? RequestedPlanId, string? Message);

public static class WorkEndpoints
{
    private static readonly string[] Staff = [Roles.Analyst, Roles.SuperAdmin];
    private static readonly JsonSerializerOptions JsonCamel = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    // ---- record-level visibility. Every dataset / audit query goes through these. ----
    public static async Task<(Guid Id, string Role, Guid? CustomerId)> Me(ClaimsPrincipal p, AppDbContext db)
    {
        var id = p.UserId();
        var cid = await db.Users.AsNoTracking().Where(u => u.Id == id).Select(u => u.CustomerId).FirstAsync();
        return (id, p.Role(), cid);
    }

    public static IQueryable<Dataset> VisibleDatasets(AppDbContext db, (Guid Id, string Role, Guid? CustomerId) me) => me.Role switch
    {
        Roles.SuperAdmin => db.Datasets,
        Roles.Analyst => db.Datasets.Where(d => d.Customer!.AnalystId == me.Id),
        Roles.Customer => db.Datasets.Where(d => d.CustomerId == me.CustomerId),
        _ => db.Datasets.Where(_ => false)
    };

    /// <summary>Staff see every audit of their customers; customers see ONLY their own PUBLISHED audits.</summary>
    public static IQueryable<Audit> VisibleAudits(AppDbContext db, (Guid Id, string Role, Guid? CustomerId) me) => me.Role switch
    {
        Roles.SuperAdmin => db.Audits,
        Roles.Analyst => db.Audits.Where(a => a.Customer!.AnalystId == me.Id),
        Roles.Customer => db.Audits.Where(a => a.CustomerId == me.CustomerId && a.Status == AuditStatus.Published),
        _ => db.Audits.Where(_ => false)
    };

    public static void MapWorkEndpoints(this WebApplication app)
    {
        // =========================================================== datasets
        var ds = app.MapGroup("/api/datasets").RequireAuthorization();

        ds.MapGet("/", async (ClaimsPrincipal user, AppDbContext db) =>
        {
            var me = await Me(user, db);
            var items = await VisibleDatasets(db, me).AsNoTracking().OrderByDescending(d => d.CreatedUtc).Take(500)
                .Select(d => new { d.Id, d.CustomerId, customerName = d.Customer!.Name, d.OriginalName, d.RowCount, d.SizeBytes, d.ColumnsJson, d.CreatedUtc,
                    d.PiiScanJson, d.IsMasked, d.ParentDatasetId, d.ExpiresUtc, d.FileDeletedUtc,
                    auditCount = db.Audits.Count(a => a.DatasetId == d.Id) }).ToListAsync();
            return Results.Ok(items.Select(d => new
            {
                d.Id, d.CustomerId, d.customerName, d.OriginalName, d.RowCount, d.SizeBytes, d.CreatedUtc, d.auditCount,
                d.IsMasked, d.ParentDatasetId, d.ExpiresUtc, d.FileDeletedUtc,
                pii = JsonSerializer.Deserialize<JsonElement>(string.IsNullOrWhiteSpace(d.PiiScanJson) ? "{}" : d.PiiScanJson),
                columns = JsonSerializer.Deserialize<string[]>(d.ColumnsJson)
            }));
        });

        ds.MapPost("/", async (HttpRequest request, ClaimsPrincipal user, AppDbContext db, StorageService storage, AuditLogger audit, Notifier notify, IOptions<RetentionOptions> retention) =>
        {
            var me = await Me(user, db);
            if (!request.HasFormContentType) return Ctx.Error(400, "Expected a multipart form upload.");
            IFormCollection form;
            try { form = await request.ReadFormAsync(); }
            catch (Exception ex) when (ex is InvalidDataException or IOException or BadHttpRequestException) { return Ctx.Error(400, "The upload could not be read."); }
            var file = form.Files.GetFile("file");
            if (file is null || file.Length == 0) return Ctx.Error(400, "Choose a CSV file to upload.");

            // 1. who is the target customer? Customers can only upload for themselves; never trust a supplied id.
            Guid customerId;
            if (me.Role == Roles.Customer) customerId = me.CustomerId!.Value;
            else
            {
                if (!Guid.TryParse(form["customerId"], out customerId)) return Ctx.Error(400, "customerId is required.");
                var allowed = me.Role == Roles.SuperAdmin || await db.Customers.AnyAsync(c => c.Id == customerId && c.AnalystId == me.Id);
                if (!allowed) return Ctx.Error(404, "Customer not found.");
            }
            var customer = await db.Customers.AsNoTracking().FirstOrDefaultAsync(c => c.Id == customerId);
            if (customer is null || !customer.IsActive) return Ctx.Error(403, "This customer account is not active.");

            // 2. subscription gate (server-side)
            var sub = await SubscriptionRules.Current(db, customerId);
            var effective = sub is null ? "None" : SubscriptionRules.EffectiveStatus(sub, DateTime.UtcNow);
            if (sub is null || !SubscriptionRules.CanSubmit(effective))
                return Results.Json(new { error = $"New submissions are not permitted while the subscription is {effective}. Contact the administrator to renew or upgrade.", code = "subscription_inactive" }, statusCode: 403);
            var plan = sub.Plan!;
            if (sub.UsedSubmissions >= plan.MaxSubmissions)
                return Results.Json(new { error = "The submission quota for this plan has been used. Contact the administrator to upgrade or renew.", code = "quota_exceeded" }, statusCode: 403);
            if (file.Length > plan.MaxUploadMb * 1024L * 1024L)
                return Results.Json(new { error = $"The file exceeds the {plan.MaxUploadMb} MB limit of this plan.", code = "file_too_large" }, statusCode: 413);
            if (sub.UsedStorageBytes + file.Length > plan.StorageMb * 1024L * 1024L)
                return Results.Json(new { error = "The storage allowance for this plan would be exceeded.", code = "storage_exceeded" }, statusCode: 403);

            // 3. file validation
            if (!Path.GetExtension(file.FileName).Equals(".csv", StringComparison.OrdinalIgnoreCase)) return Ctx.Error(400, "Only .csv files are accepted.");
            byte[] bytes;
            await using (var s = file.OpenReadStream()) { using var ms = new MemoryStream(); await s.CopyToAsync(ms); bytes = ms.ToArray(); }
            CsvData data; PiiScan pii;
            try { data = CsvInspector.Parse(bytes); pii = PiiScanner.Scan(data.Header, data.Rows); }
            catch (CsvValidationException ex) { return Ctx.Error(400, ex.Message); }
            var info = new CsvInfo(data.Header, data.Rows.Count);

            // 4. private storage + atomic quota consumption
            var stored = await storage.SaveAsync(bytes);
            var subId = sub.Id; var size = file.Length; var max = plan.MaxSubmissions;
            var updated = await db.Subscriptions.Where(x => x.Id == subId && x.UsedSubmissions < max && x.Status != SubStatus.Suspended && x.Status != SubStatus.Cancelled)
                .ExecuteUpdateAsync(x => x.SetProperty(p => p.UsedSubmissions, p => p.UsedSubmissions + 1)
                                          .SetProperty(p => p.UsedStorageBytes, p => p.UsedStorageBytes + size));
            if (updated == 0)
            {
                storage.Delete(stored);
                return Results.Json(new { error = "The submission quota for this plan has been used.", code = "quota_exceeded" }, statusCode: 403);
            }
            var name = Path.GetFileName(file.FileName);
            var d = new Dataset
            {
                CustomerId = customerId, UploadedByUserId = me.Id, OriginalName = name.Length > 260 ? name[..260] : name,
                StoredName = stored, SizeBytes = file.Length, RowCount = info.RowCount, ColumnsJson = JsonSerializer.Serialize(info.Columns),
                PiiScanJson = JsonSerializer.Serialize(pii, JsonCamel),
                ExpiresUtc = retention.Value.OriginalDays > 0 ? DateTime.UtcNow.AddDays(retention.Value.OriginalDays) : null
            };
            db.Datasets.Add(d);
            audit.Log(user, "DatasetUploaded", "Dataset", d.Id.ToString(), $"customer={customerId} rows={info.RowCount}");
            try { await db.SaveChangesAsync(); }
            catch { storage.Delete(stored); throw; }

            // notifications: assigned analyst gets the new submission; customer users get quota warnings
            if (customer.AnalystId is { } analystId)
                await notify.NotifyUserAsync(analystId, "Submission", "New dataset submitted", $"{customer.Name} submitted '{d.OriginalName}' ({d.RowCount} rows).", $"dataset:{d.Id}");
            var used = sub.UsedSubmissions + 1;
            if (used >= max) await notify.NotifyCustomerUsersAsync(customerId, "Subscription", "Submission quota fully used", $"You have used all {max} submissions in your {plan.Name} plan. Contact the administrator to renew or upgrade.", $"quota100:{sub.Id}:{sub.StartUtc:yyyyMMdd}");
            else if (used * 5 >= max * 4) await notify.NotifyCustomerUsersAsync(customerId, "Subscription", "Submission quota almost used", $"You have used {used} of {max} submissions in your {plan.Name} plan.", $"quota80:{sub.Id}:{sub.StartUtc:yyyyMMdd}");
            return Results.Created($"/api/datasets/{d.Id}", new { d.Id, d.OriginalName, d.RowCount, columns = info.Columns, submissionId = d.Id, pii });
        }).DisableAntiforgery();

        ds.MapPost("/{id:guid}/mask", async (Guid id, MaskRequest req, ClaimsPrincipal user, AppDbContext db, StorageService storage, AuditLogger audit, IOptions<RetentionOptions> retention) =>
        {
            var me = await Me(user, db);
            var src = await VisibleDatasets(db, me).FirstOrDefaultAsync(d => d.Id == id);
            if (src is null) return Ctx.Error(404, "Dataset not found.");
            if (src.FileDeletedUtc is not null) return Ctx.Error(409, "The file for this dataset has been deleted.");
            var specs = (req.Columns ?? []).Where(c => !string.IsNullOrWhiteSpace(c.Column)).DistinctBy(c => c.Column).ToList();
            if (specs.Count == 0) return Ctx.Error(400, "Choose at least one column to mask.");
            var cols = JsonSerializer.Deserialize<string[]>(src.ColumnsJson)!;
            var unknown = specs.Where(c => !cols.Contains(c.Column)).Select(c => c.Column).ToList();
            if (unknown.Count > 0) return Ctx.Error(400, $"Column(s) not found: {string.Join(", ", unknown)}.");
            if (specs.Any(c => !Masker.Modes.Contains(c.Mode))) return Ctx.Error(400, "Mode must be redact, hash or drop.");
            if (specs.Count(c => c.Mode == "drop") > cols.Length - 2) return Ctx.Error(400, "At least two columns must remain.");

            CsvData data;
            try { data = CsvInspector.Parse(await File.ReadAllBytesAsync(Path.Combine(storage.Root, Path.GetFileName(src.StoredName)))); }
            catch (Exception ex) when (ex is CsvValidationException or IOException) { return Ctx.Error(409, "The original file could not be read."); }
            var maskedBytes = Masker.Mask(data.Header, data.Rows, specs, out var newHeader);
            var rescanned = CsvInspector.Parse(maskedBytes);
            var stored = await storage.SaveAsync(maskedBytes);
            var maskedName = "masked-" + src.OriginalName;
            var d = new Dataset
            {
                CustomerId = src.CustomerId, UploadedByUserId = me.Id, OriginalName = maskedName.Length > 260 ? maskedName[..260] : maskedName,
                StoredName = stored, SizeBytes = maskedBytes.Length, RowCount = rescanned.Rows.Count, ColumnsJson = JsonSerializer.Serialize(newHeader),
                PiiScanJson = JsonSerializer.Serialize(PiiScanner.Scan(rescanned.Header, rescanned.Rows), JsonCamel),
                ParentDatasetId = src.Id, IsMasked = true, ExpiresUtc = DateTime.UtcNow.AddDays(Math.Max(1, retention.Value.MaskedDays))
            };
            db.Datasets.Add(d);
            // Masked copies are derived: they do not use a submission, but they do count toward storage.
            var sub = await SubscriptionRules.Current(db, src.CustomerId);
            if (sub is not null) { var subId = sub.Id; var size = d.SizeBytes; await db.Subscriptions.Where(x => x.Id == subId).ExecuteUpdateAsync(x => x.SetProperty(p => p.UsedStorageBytes, p => p.UsedStorageBytes + size)); }
            audit.Log(user, "DatasetMasked", "Dataset", d.Id.ToString(), $"source={src.Id} columns={specs.Count} modes={string.Join("/", specs.Select(c => c.Mode).Distinct())}");
            await db.SaveChangesAsync();
            return Results.Created($"/api/datasets/{d.Id}", new { d.Id, d.OriginalName, d.RowCount, columns = newHeader, d.ExpiresUtc, parentDatasetId = src.Id });
        });

        ds.MapDelete("/{id:guid}/file", async (Guid id, ClaimsPrincipal user, AppDbContext db, RetentionCleaner cleaner) =>
        {
            var me = await Me(user, db);
            var d = await VisibleDatasets(db, me).FirstOrDefaultAsync(x => x.Id == id);
            if (d is null) return Ctx.Error(404, "Dataset not found.");
            if (d.FileDeletedUtc is not null) return Results.NoContent();
            await cleaner.DeleteFileAsync(d, "deleted by user", user); // results of completed audits are kept
            return Results.NoContent();
        });

        // =========================================================== audits (staff)
        var au = app.MapGroup("/api/audits").RequireAuthorization(p => p.RequireRole(Staff));

        au.MapGet("/", async (ClaimsPrincipal user, AppDbContext db) =>
        {
            var me = await Me(user, db);
            return Results.Ok(await VisibleAudits(db, me).AsNoTracking().OrderByDescending(a => a.CreatedUtc).Take(500)
                .Select(a => new
                {
                    a.Id, a.DatasetId, datasetName = a.Dataset!.OriginalName, a.CustomerId, customerName = a.Customer!.Name,
                    a.Status, a.Risk, a.CreatedUtc, a.PublishedUtc
                }).ToListAsync());
        });

        au.MapPost("/", async (RunAuditDto req, ClaimsPrincipal user, AppDbContext db, IAnalysisClient engine, AuditLogger auditLog, Notifier notify, HttpContext http, CancellationToken ct) =>
        {
            var me = await Me(user, db);
            var dataset = await VisibleDatasets(db, me).FirstOrDefaultAsync(d => d.Id == req.DatasetId, ct);
            if (dataset is null) return Ctx.Error(404, "Dataset not found.");
            if (dataset.FileDeletedUtc is not null) return Ctx.Error(409, "The file for this dataset has been deleted (retention policy or owner request), so it cannot be audited.");

            var cols = JsonSerializer.Deserialize<string[]>(dataset.ColumnsJson)!;
            if (string.IsNullOrWhiteSpace(req.YPred) || !cols.Contains(req.YPred)) return Ctx.Error(400, "The decision (prediction) column was not found in the dataset.");
            if (!string.IsNullOrWhiteSpace(req.YTrue) && !cols.Contains(req.YTrue)) return Ctx.Error(400, "The real-outcome column was not found in the dataset.");
            var attrs = (req.SensitiveAttributes ?? []).Where(a => !string.IsNullOrWhiteSpace(a)).Distinct().ToList();
            if (attrs.Count == 0) return Ctx.Error(400, "Select at least one protected attribute.");
            if (attrs.Count > 5) return Ctx.Error(400, "At most 5 protected attributes per audit.");
            var missing = attrs.Where(a => !cols.Contains(a)).ToList();
            if (missing.Count > 0) return Ctx.Error(400, $"Protected attribute column(s) not found: {string.Join(", ", missing)}.");
            if (attrs.Contains(req.YPred) || (req.YTrue is not null && attrs.Contains(req.YTrue))) return Ctx.Error(400, "A protected attribute cannot also be the outcome column.");
            var positive = string.IsNullOrWhiteSpace(req.PositiveLabel) ? "1" : req.PositiveLabel.Trim();
            var minGroup = Math.Clamp(req.MinGroupSize ?? 30, 1, 10_000);
            var yTrue = string.IsNullOrWhiteSpace(req.YTrue) ? null : req.YTrue;

            var config = new { yTrue, yPred = req.YPred, positiveLabel = positive, sensitiveAttributes = attrs, minGroupSize = minGroup,
                thresholds = new { diffPass = Policy.DiffPass, diffReview = Policy.DiffReview, ratioPass = Policy.RatioPass, ratioReview = Policy.RatioReview } };
            var a = new Audit
            {
                DatasetId = dataset.Id, CustomerId = dataset.CustomerId, RunByUserId = me.Id, ConfigJson = JsonSerializer.Serialize(config),
                PolicyVersion = Policy.Version
            };

            try
            {
                var cid = http.TraceIdentifier;
                var result = await engine.AnalyzeAsync(new EngineRequest(dataset.StoredName, yTrue, req.YPred, positive, attrs, minGroup), cid, ct);
                AuditBuilder.Populate(a, result);
                if (JsonSerializer.Deserialize<JsonElement>(string.IsNullOrWhiteSpace(dataset.PiiScanJson) ? "{}" : dataset.PiiScanJson) is { ValueKind: JsonValueKind.Object } pj && pj.TryGetProperty("columns", out var pcols)
                    && pcols.EnumerateArray().Any(c => c.GetProperty("confidence").GetString() == "High"))
                {
                    var cv = JsonSerializer.Deserialize<List<string>>(a.CaveatsJson)!;
                    cv.Add("The audited file appears to contain direct identifiers (such as emails or ID numbers). Detection is heuristic. Consider auditing a masked copy.");
                    a.CaveatsJson = JsonSerializer.Serialize(cv);
                }
                a.Status = AuditStatus.Draft;
            }
            catch (AnalysisException ex)
            {
                a.Status = AuditStatus.Failed; a.FailureReason = ex.Message;
            }
            db.Audits.Add(a);
            auditLog.Log(user, a.Status == AuditStatus.Failed ? "AuditFailed" : "AuditRun", "Audit", a.Id.ToString(), $"dataset={dataset.Id} risk={a.Risk}");
            await db.SaveChangesAsync(ct);
            await notify.NotifyUserAsync(me.Id, "Audit", a.Status == AuditStatus.Failed ? "Audit failed" : "Audit completed",
                a.Status == AuditStatus.Failed ? $"The audit of '{dataset.OriginalName}' failed. Open the audit for details." : $"The audit of '{dataset.OriginalName}' finished with overall risk {a.Risk}. Review and publish it when ready.", $"audit:{a.Id}");

            if (a.Status == AuditStatus.Failed) return Results.Json(new { id = a.Id, status = a.Status, error = a.FailureReason }, statusCode: 422);
            return Results.Created($"/api/audits/{a.Id}", new { a.Id, a.Status, a.Risk });
        });

        au.MapGet("/{id:guid}", async (Guid id, ClaimsPrincipal user, AppDbContext db) =>
        {
            var me = await Me(user, db);
            var a = await VisibleAudits(db, me).AsNoTracking().AsSplitQuery().Include(x => x.Metrics).Include(x => x.Groups).Include(x => x.Recommendations)
                .Include(x => x.Dataset).Include(x => x.Customer).FirstOrDefaultAsync(x => x.Id == id);
            return a is null ? Ctx.Error(404, "Audit not found.") : Results.Ok(ReportMapper.Map(a, internalView: true));
        });

        au.MapPut("/{id:guid}/notes", async (Guid id, NotesDto req, ClaimsPrincipal user, AppDbContext db, AuditLogger auditLog) =>
        {
            var me = await Me(user, db);
            var a = await VisibleAudits(db, me).FirstOrDefaultAsync(x => x.Id == id);
            if (a is null) return Ctx.Error(404, "Audit not found.");
            if ((req.Notes?.Length ?? 0) > 4000) return Ctx.Error(400, "Notes are limited to 4000 characters.");
            a.AnalystNotes = req.Notes;
            auditLog.Log(user, "AuditNotesUpdated", "Audit", id.ToString());
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        au.MapPost("/{id:guid}/publish", async (Guid id, ClaimsPrincipal user, AppDbContext db, AuditLogger auditLog, Notifier notify) =>
        {
            var me = await Me(user, db);
            var a = await VisibleAudits(db, me).FirstOrDefaultAsync(x => x.Id == id);
            if (a is null) return Ctx.Error(404, "Audit not found.");
            if (a.Status == AuditStatus.Failed) return Ctx.Error(409, "A failed audit cannot be published.");
            if (a.Status == AuditStatus.Published) return Ctx.Error(409, "This report is already published.");
            a.Status = AuditStatus.Published; a.PublishedUtc = DateTime.UtcNow;
            auditLog.Log(user, "ReportPublished", "Audit", id.ToString(), $"customer={a.CustomerId} risk={a.Risk}");
            await db.SaveChangesAsync();
            await notify.NotifyCustomerUsersAsync(a.CustomerId, "Report", "A new audit report is available", $"Your audit report is published (overall risk: {a.Risk}). Sign in to view or download it.", $"report:{a.Id}");
            return Results.NoContent();
        });

        // =========================================================== reports (all roles; customers see published only)
        var rp = app.MapGroup("/api/reports").RequireAuthorization();

        rp.MapGet("/", async (ClaimsPrincipal user, AppDbContext db) =>
        {
            var me = await Me(user, db);
            return Results.Ok(await VisibleAudits(db, me).AsNoTracking().Where(a => a.Status == AuditStatus.Published)
                .OrderByDescending(a => a.PublishedUtc).Take(500)
                .Select(a => new { a.Id, datasetName = a.Dataset!.OriginalName, customerName = a.Customer!.Name, a.Risk, a.PublishedUtc, a.CreatedUtc }).ToListAsync());
        });

        rp.MapGet("/{id:guid}", async (Guid id, ClaimsPrincipal user, AppDbContext db) =>
        {
            var me = await Me(user, db);
            var a = await VisibleAudits(db, me).AsNoTracking().AsSplitQuery().Include(x => x.Metrics).Include(x => x.Groups).Include(x => x.Recommendations)
                .Include(x => x.Dataset).Include(x => x.Customer).FirstOrDefaultAsync(x => x.Id == id && x.Status == AuditStatus.Published);
            return a is null ? Ctx.Error(404, "Report not found.") : Results.Ok(ReportMapper.Map(a, internalView: false));
        });

        rp.MapGet("/{id:guid}/csv", async (Guid id, ClaimsPrincipal user, AppDbContext db, AuditLogger auditLog) =>
        {
            var me = await Me(user, db);
            var a = await VisibleAudits(db, me).AsSplitQuery().Include(x => x.Metrics).Include(x => x.Groups).Include(x => x.Recommendations)
                .Include(x => x.Dataset).Include(x => x.Customer).FirstOrDefaultAsync(x => x.Id == id && x.Status == AuditStatus.Published);
            if (a is null) return Ctx.Error(404, "Report not found.");
            auditLog.Log(user, "ReportDownloaded", "Audit", id.ToString(), "csv");
            await db.SaveChangesAsync();
            return Results.File(Encoding.UTF8.GetBytes(ReportMapper.ToCsv(a)), "text/csv; charset=utf-8", $"fairaudit-report-{a.Id:N}.csv");
        });

        rp.MapGet("/{id:guid}/pdf", async (Guid id, ClaimsPrincipal user, AppDbContext db, AuditLogger auditLog) =>
        {
            var me = await Me(user, db);
            var a = await VisibleAudits(db, me).AsSplitQuery().Include(x => x.Metrics).Include(x => x.Groups).Include(x => x.Recommendations)
                .Include(x => x.Dataset).Include(x => x.Customer).FirstOrDefaultAsync(x => x.Id == id && x.Status == AuditStatus.Published);
            if (a is null) return Ctx.Error(404, "Report not found.");
            var pdf = ReportPdf.Build(a); // built from the stored audit only
            auditLog.Log(user, "ReportDownloaded", "Audit", id.ToString(), "pdf");
            await db.SaveChangesAsync();
            return Results.File(pdf, "application/pdf", $"fairaudit-report-{a.Id:N}.pdf");
        });

        // =========================================================== customer subscription
        var me2 = app.MapGroup("/api/me").RequireAuthorization(p => p.RequireRole(Roles.Customer));

        me2.MapGet("/subscription", async (ClaimsPrincipal user, AppDbContext db) =>
        {
            var me = await Me(user, db);
            var s = await SubscriptionRules.Current(db, me.CustomerId!.Value);
            var requests = await db.SubscriptionRequests.AsNoTracking().Where(r => r.CustomerId == me.CustomerId).OrderByDescending(r => r.CreatedUtc).Take(20)
                .Select(r => new { r.Id, r.Kind, r.Message, r.Status, r.CreatedUtc }).ToListAsync();
            var customer = await db.Customers.AsNoTracking().Include(c => c.Analyst).FirstAsync(c => c.Id == me.CustomerId);
            var contact = customer.Analyst?.DisplayName;
            if (s is null) return Results.Ok(new { subscription = (object?)null, requests, supportContact = contact });
            return Results.Ok(new
            {
                subscription = new
                {
                    s.Id, plan = PublicEndpoints.PlanDto(s.Plan!), status = SubscriptionRules.EffectiveStatus(s, DateTime.UtcNow),
                    s.StartUtc, s.ExpiryUtc, s.UsedSubmissions, maxSubmissions = s.Plan!.MaxSubmissions,
                    remainingSubmissions = Math.Max(0, s.Plan.MaxSubmissions - s.UsedSubmissions),
                    s.UsedStorageBytes, storageLimitBytes = s.Plan.StorageMb * 1024L * 1024L
                },
                requests, supportContact = contact
            });
        });

        me2.MapPost("/subscription-requests", async (SubscriptionRequestDto req, ClaimsPrincipal user, AppDbContext db, AuditLogger auditLog) =>
        {
            var me = await Me(user, db);
            if (req.Kind is not ("Renewal" or "Upgrade")) return Ctx.Error(400, "Kind must be Renewal or Upgrade.");
            if ((req.Message?.Length ?? 0) > 2000) return Ctx.Error(400, "Message is too long.");
            if (req.RequestedPlanId is not null && !await db.Plans.AnyAsync(p => p.Id == req.RequestedPlanId && p.IsActive)) return Ctx.Error(400, "Plan not found.");
            if (await db.SubscriptionRequests.CountAsync(r => r.CustomerId == me.CustomerId && r.Status == "Open") >= 5) return Ctx.Error(429, "You already have several open requests.");
            var r = new SubscriptionRequest
            {
                CustomerId = me.CustomerId!.Value, RequestedByUserId = me.Id, Kind = req.Kind, RequestedPlanId = req.RequestedPlanId,
                Message = (req.Message ?? "").Trim()
            };
            db.SubscriptionRequests.Add(r);
            auditLog.Log(user, "SubscriptionRequested", "SubscriptionRequest", r.Id.ToString(), req.Kind);
            await db.SaveChangesAsync();
            return Results.Accepted(value: new { r.Id, message = "Your request has been sent to the administrator. No payment has been taken." });
        });
    }
}
