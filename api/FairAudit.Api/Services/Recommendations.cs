using FairAudit.Api.Domain;

namespace FairAudit.Api.Services;

public static class RecommendationBuilder
{
    public static List<Recommendation> Build(IReadOnlyList<AuditMetric> metrics, IReadOnlyList<GroupStat> groups,
        bool hasTruth, int droppedRows)
    {
        var recs = new List<Recommendation>();

        foreach (var m in metrics.Where(m => m.Status is MetricStatus.Fail or MetricStatus.Review))
        {
            var fail = m.Status == MetricStatus.Fail;
            recs.Add(new Recommendation
            {
                Priority = fail ? "High" : "Medium",
                Trigger = $"{m.Label} on '{m.Attribute}' = {m.Value:0.####} ({m.Status})",
                Title = $"{(fail ? "Investigate" : "Monitor")} {m.Label.ToLowerInvariant()} for {m.Attribute}",
                Body = MetricAdvice(m.Key, fail) +
                       " This is a statistical indicator under the project policy thresholds; it is not proof of discrimination or a legal finding."
            });
        }

        foreach (var g in groups.Where(g => g.SmallSample))
        {
            recs.Add(new Recommendation
            {
                Priority = "Medium",
                Trigger = $"Group '{g.Group}' of '{g.Attribute}' has only {g.Count} rows",
                Title = $"Collect more data for group '{g.Group}'",
                Body = "Metrics involving very small groups are statistically unstable. Gather more records for this group before drawing conclusions."
            });
        }

        foreach (var m in metrics.Where(m => m.Status == MetricStatus.NotAvailable))
        {
            recs.Add(new Recommendation
            {
                Priority = "Medium",
                Trigger = $"{m.Label} on '{m.Attribute}' could not be computed",
                Title = $"Provide the data needed for {m.Label.ToLowerInvariant()}",
                Body = (m.Note ?? "The metric is undefined for this data.") + " It has NOT been treated as a pass."
            });
        }

        if (droppedRows > 0)
        {
            recs.Add(new Recommendation
            {
                Priority = "Low",
                Trigger = $"{droppedRows} rows had blank values in selected columns and were excluded",
                Title = "Review missing values",
                Body = "Rows with blanks in the selected columns were excluded. Check whether the missingness is concentrated in particular groups."
            });
        }

        if (recs.Count == 0)
        {
            recs.Add(new Recommendation
            {
                Priority = "Low",
                Trigger = "All computed metrics passed",
                Title = "Continue periodic monitoring",
                Body = "No computed metric exceeded the policy thresholds. Passing these metrics does not prove the model is fair; re-audit when the data or model changes."
            });
        }
        return recs.OrderBy(r => r.Priority switch { "High" => 0, "Medium" => 1, _ => 2 }).ToList();
    }

    private static string MetricAdvice(string key, bool fail) => key switch
    {
        MetricKeys.DemographicParity =>
            "Positive decision rates differ between groups. Consider reviewing features correlated with the protected attribute, reweighting or resampling training data, or adjusting decision thresholds per a documented policy.",
        MetricKeys.EqualOpportunity =>
            "Qualified individuals in different groups are not approved at similar rates (true-positive rates differ). Review label quality and model errors for the disadvantaged group.",
        MetricKeys.DisparateImpact =>
            "The lowest group's selection rate is a low fraction of the highest group's. " + (fail ? "This falls below the 0.70 policy floor. " : "This is below the 0.80 'four-fifths' guideline. ") +
            "Review the decision criteria and their effect on this group.",
        MetricKeys.EqualizedOdds =>
            "Both true-positive and false-positive rates differ between groups. Review error patterns per group and consider error-rate balancing techniques.",
        _ => "Review this metric with a domain expert."
    };
}
