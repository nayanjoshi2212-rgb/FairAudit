using System.Text;
using System.Text.Json;
using FairAudit.Api.Domain;

namespace FairAudit.Api.Services;

public static class AuditBuilder
{
    /// <summary>Turns the engine's raw numbers into persisted metrics, classification, risk, caveats and recommendations.</summary>
    public static void Populate(Audit a, EngineResponse r)
    {
        a.EngineVersion = r.Engine;
        a.TotalRows = r.Dataset.TotalRows;
        a.UsedRows = r.Dataset.UsedRows;

        foreach (var attr in r.Attributes)
        {
            foreach (var g in attr.Groups)
                a.Groups.Add(new GroupStat { Attribute = attr.Attribute, Group = g.Group, Count = g.Count, SelectionRate = g.SelectionRate,
                    TruePositiveRate = g.TruePositiveRate, FalsePositiveRate = g.FalsePositiveRate, SmallSample = g.SmallSample });
            foreach (var m in attr.Metrics)
            {
                var value = m.Computed ? m.Value : null;
                a.Metrics.Add(new AuditMetric { Attribute = attr.Attribute, Key = m.Key, Label = m.Label, Value = value,
                    Status = Policy.Classify(m.Key, value), Note = m.Note });
            }
        }

        a.Risk = Policy.OverallRisk(a.Metrics.Select(m => m.Status));
        var caveats = new List<string>
        {
            "Thresholds are project-policy defaults, not universal definitions of fairness or legal compliance.",
            "Passing these metrics does not prove a model is fair. Results describe statistical disparities in this dataset only."
        };
        if (!r.Dataset.HasGroundTruth) caveats.Add("No real-outcome column was supplied, so Equal Opportunity and Equalized Odds could not be computed. They are marked Not Available and were not counted as passes.");
        if (a.Metrics.Any(m => m.Status == MetricStatus.NotAvailable) && r.Dataset.HasGroundTruth) caveats.Add("Some metrics were undefined for this data and are marked Not Available; they were not counted as passes.");
        if (a.Risk == RiskLevel.Undetermined) caveats.Add("No metric could be computed, so the overall risk is Undetermined.");
        if (r.Dataset.DroppedRows > 0) caveats.Add($"{r.Dataset.DroppedRows} of {r.Dataset.TotalRows} rows were excluded because of blank values in the selected columns.");
        if (a.Groups.Any(g => g.SmallSample)) caveats.Add("One or more groups are small; their metrics may be statistically unstable.");
        a.CaveatsJson = JsonSerializer.Serialize(caveats);

        foreach (var rec in RecommendationBuilder.Build(a.Metrics, a.Groups, r.Dataset.HasGroundTruth, r.Dataset.DroppedRows))
            a.Recommendations.Add(rec);
    }
}

public static class ReportMapper
{
    /// <summary>internalView = true for staff. Customers never receive analyst notes or failure diagnostics.</summary>
    public static object Map(Audit a, bool internalView)
    {
        var o = new Dictionary<string, object?>
        {
            ["id"] = a.Id,
            ["submissionId"] = a.DatasetId,
            ["datasetName"] = a.Dataset?.OriginalName,
            ["customerName"] = a.Customer?.Name,
            ["status"] = a.Status,
            ["risk"] = a.Risk,
            ["createdUtc"] = a.CreatedUtc,
            ["publishedUtc"] = a.PublishedUtc,
            ["policyVersion"] = a.PolicyVersion,
            ["engineVersion"] = a.EngineVersion,
            ["totalRows"] = a.TotalRows,
            ["usedRows"] = a.UsedRows,
            ["config"] = JsonSerializer.Deserialize<JsonElement>(a.ConfigJson),
            ["caveats"] = JsonSerializer.Deserialize<string[]>(a.CaveatsJson),
            ["metrics"] = a.Metrics.OrderBy(m => m.Attribute).ThenBy(m => Array.IndexOf(MetricKeys.All, m.Key))
                .Select(m => new { m.Attribute, m.Key, m.Label, m.Value, m.Status, m.Note }),
            ["groups"] = a.Groups.OrderBy(g => g.Attribute).ThenByDescending(g => g.SelectionRate)
                .Select(g => new { g.Attribute, g.Group, g.Count, g.SelectionRate, g.TruePositiveRate, g.FalsePositiveRate, g.SmallSample }),
            ["recommendations"] = a.Recommendations.OrderBy(r => r.Priority == "High" ? 0 : r.Priority == "Medium" ? 1 : 2)
                .Select(r => new { r.Priority, r.Trigger, r.Title, r.Body }),
        };
        if (internalView)
        {
            o["analystNotes"] = a.AnalystNotes;
            o["failureReason"] = a.FailureReason;
        }
        return o;
    }

    private static string Esc(object? v)
    {
        var s = v?.ToString() ?? "";
        if (s.Length > 0 && "=+-@\t\r".Contains(s[0]) && !double.TryParse(s, out _)) s = "'" + s; // neutralise spreadsheet formulas
        return s.Contains(',') || s.Contains('"') || s.Contains('\n') ? "\"" + s.Replace("\"", "\"\"") + "\"" : s;
    }

    public static string ToCsv(Audit a)
    {
        var sb = new StringBuilder();
        void Row(params object?[] cells) => sb.AppendLine(string.Join(",", cells.Select(Esc)));
        Row("FairAudit report"); Row("Report ID", a.Id); Row("Customer", a.Customer?.Name); Row("Dataset", a.Dataset?.OriginalName);
        Row("Published (UTC)", a.PublishedUtc?.ToString("u")); Row("Overall risk", a.Risk); Row("Policy version", a.PolicyVersion);
        sb.AppendLine(); Row("Metrics"); Row("Attribute", "Metric", "Value", "Status", "Note");
        foreach (var m in a.Metrics) Row(m.Attribute, m.Label, m.Value?.ToString("0.####"), m.Status, m.Note);
        sb.AppendLine(); Row("Group statistics"); Row("Attribute", "Group", "Count", "Selection rate", "True positive rate", "False positive rate", "Small sample");
        foreach (var g in a.Groups) Row(g.Attribute, g.Group, g.Count, g.SelectionRate.ToString("0.####"), g.TruePositiveRate?.ToString("0.####"), g.FalsePositiveRate?.ToString("0.####"), g.SmallSample);
        sb.AppendLine(); Row("Recommendations"); Row("Priority", "Title", "Trigger", "Explanation");
        foreach (var r in a.Recommendations) Row(r.Priority, r.Title, r.Trigger, r.Body);
        sb.AppendLine(); Row("Caveats");
        foreach (var c in JsonSerializer.Deserialize<string[]>(a.CaveatsJson)!) Row(c);
        return sb.ToString();
    }
}
