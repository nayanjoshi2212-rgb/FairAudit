namespace FairAudit.Api.Services;

public static class MetricKeys
{
    public const string DemographicParity = "demographic_parity_difference";
    public const string EqualOpportunity = "equal_opportunity_difference";
    public const string DisparateImpact = "disparate_impact_ratio";
    public const string EqualizedOdds = "equalized_odds_difference";
    public static readonly string[] All = [DemographicParity, EqualOpportunity, DisparateImpact, EqualizedOdds];
}

public static class MetricStatus
{
    public const string Pass = "Pass";
    public const string Review = "Review";
    public const string Fail = "Fail";
    public const string NotAvailable = "NotAvailable";
}

public static class RiskLevel
{
    public const string High = "High";
    public const string Medium = "Medium";
    public const string Low = "Low";
    /// <summary>No metric could be computed. Never reported as Low.</summary>
    public const string Undetermined = "Undetermined";
}

/// <summary>
/// Project-policy default thresholds (policy v1). These are project defaults, not universal
/// definitions of fairness or legal compliance.
/// Difference metrics use the ABSOLUTE gap.
/// </summary>
public static class Policy
{
    public const string Version = "v1";
    public const double DiffPass = 0.05;
    public const double DiffReview = 0.10;
    public const double RatioPass = 0.80;
    public const double RatioReview = 0.70;

    public static string Classify(string key, double? value)
    {
        if (value is null || double.IsNaN(value.Value) || double.IsInfinity(value.Value))
            return MetricStatus.NotAvailable;
        var v = value.Value;
        if (key == MetricKeys.DisparateImpact)
        {
            if (v >= RatioPass) return MetricStatus.Pass;
            if (v >= RatioReview) return MetricStatus.Review;
            return MetricStatus.Fail;
        }
        var gap = Math.Abs(v);
        if (gap <= DiffPass) return MetricStatus.Pass;
        if (gap <= DiffReview) return MetricStatus.Review;
        return MetricStatus.Fail;
    }

    /// <summary>
    /// High: at least two Fail. Medium: one Fail, or at least two Review. Low otherwise.
    /// NotAvailable results never count as Pass: if nothing could be computed the risk is
    /// Undetermined, and the report carries a caveat when only some metrics were available.
    /// </summary>
    public static string OverallRisk(IEnumerable<string> statuses)
    {
        var list = statuses.ToList();
        if (list.Count == 0 || list.All(s => s == MetricStatus.NotAvailable)) return RiskLevel.Undetermined;
        var fails = list.Count(s => s == MetricStatus.Fail);
        var reviews = list.Count(s => s == MetricStatus.Review);
        if (fails >= 2) return RiskLevel.High;
        if (fails == 1 || reviews >= 2) return RiskLevel.Medium;
        return RiskLevel.Low;
    }
}
