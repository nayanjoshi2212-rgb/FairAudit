using System.Text;
using FairAudit.Api.Domain;
using FairAudit.Api.Services;

namespace FairAudit.Tests;

public class PolicyTests
{
    [Theory]
    [InlineData(0.0, "Pass")]
    [InlineData(0.05, "Pass")]        // boundary: <= 0.05 passes
    [InlineData(-0.05, "Pass")]       // absolute gap
    [InlineData(0.0501, "Review")]
    [InlineData(0.10, "Review")]      // boundary: <= 0.10 is Review
    [InlineData(-0.10, "Review")]
    [InlineData(0.1001, "Fail")]
    [InlineData(-0.3, "Fail")]
    public void Difference_metrics_use_absolute_gap(double v, string expected)
    {
        foreach (var key in new[] { MetricKeys.DemographicParity, MetricKeys.EqualOpportunity, MetricKeys.EqualizedOdds })
            Assert.Equal(expected, Policy.Classify(key, v));
    }

    [Theory]
    [InlineData(1.0, "Pass")]
    [InlineData(0.80, "Pass")]        // boundary: >= 0.80 passes
    [InlineData(0.7999, "Review")]
    [InlineData(0.70, "Review")]      // boundary: >= 0.70 is Review
    [InlineData(0.6999, "Fail")]
    [InlineData(0.0, "Fail")]
    public void Disparate_impact_ratio_thresholds(double v, string expected) =>
        Assert.Equal(expected, Policy.Classify(MetricKeys.DisparateImpact, v));

    [Theory]
    [InlineData(null)]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    public void Undefined_values_are_never_a_pass(double? v)
    {
        foreach (var key in MetricKeys.All) Assert.Equal(MetricStatus.NotAvailable, Policy.Classify(key, v));
    }

    [Theory]
    [InlineData("Pass,Pass,Pass,Pass", "Low")]
    [InlineData("Pass,Review,Pass,Pass", "Low")]            // a single Review is Low
    [InlineData("Review,Review,Pass,Pass", "Medium")]       // two Reviews
    [InlineData("Fail,Pass,Pass,Pass", "Medium")]           // one Fail
    [InlineData("Fail,Review,Review,Pass", "Medium")]       // still one Fail
    [InlineData("Fail,Fail,Pass,Pass", "High")]             // two Fails
    [InlineData("Fail,Fail,Fail,Fail", "High")]
    [InlineData("Pass,NotAvailable,Pass,NotAvailable", "Low")]
    [InlineData("NotAvailable,NotAvailable", "Undetermined")] // never silently Low
    public void Overall_risk_rules(string statuses, string expected) =>
        Assert.Equal(expected, Policy.OverallRisk(statuses.Split(',')));

    [Fact]
    public void Empty_metric_list_is_undetermined() => Assert.Equal(RiskLevel.Undetermined, Policy.OverallRisk([]));
}

public class RecommendationTests
{
    [Fact]
    public void Failing_metric_creates_high_priority_recommendation_with_trigger()
    {
        var m = new AuditMetric { Attribute = "gender", Key = MetricKeys.DemographicParity, Label = "Demographic parity difference", Value = 0.2, Status = MetricStatus.Fail };
        var recs = RecommendationBuilder.Build([m], [], true, 0);
        var r = Assert.Single(recs);
        Assert.Equal("High", r.Priority);
        Assert.Contains("0.2", r.Trigger);
    }

    [Fact]
    public void Not_available_metric_is_called_out_and_not_called_a_pass()
    {
        var m = new AuditMetric { Attribute = "gender", Key = MetricKeys.EqualOpportunity, Label = "Equal opportunity difference", Status = MetricStatus.NotAvailable, Note = "Needs outcome" };
        var recs = RecommendationBuilder.Build([m], [], false, 0);
        Assert.Contains(recs, r => r.Body.Contains("NOT been treated as a pass"));
    }

    [Fact]
    public void Small_groups_and_dropped_rows_are_reported()
    {
        var g = new GroupStat { Attribute = "gender", Group = "X", Count = 3, SmallSample = true };
        var recs = RecommendationBuilder.Build([], [g], true, 5);
        Assert.Contains(recs, r => r.Title.Contains("more data"));
        Assert.Contains(recs, r => r.Title.Contains("missing values"));
    }
}

public class CsvInspectorTests
{
    private static byte[] B(string s) => Encoding.UTF8.GetBytes(s);
    private static string Rows(int n) => string.Concat(Enumerable.Range(0, n).Select(i => $"{i},{i % 2}\n"));

    [Fact]
    public void Valid_csv_is_parsed() { var i = CsvInspector.Inspect(B("a,b\n" + Rows(25))); Assert.Equal(25, i.RowCount); Assert.Equal(["a", "b"], i.Columns); }

    [Fact]
    public void Quoted_fields_with_commas_and_newlines_are_one_record() =>
        Assert.Equal(20, CsvInspector.Inspect(B("a,b\n" + Rows(19) + "\"x,y\nz\",1\n")).RowCount);

    [Theory]
    [InlineData("")]
    [InlineData("a,b\n1,2\n")]                  // too few rows
    [InlineData("onlyone\n1\n2\n")]             // one column
    [InlineData("a,a\n1,2\n")]                  // duplicate header
    [InlineData("a,\n1,2\n")]                   // blank header name
    public void Invalid_structure_is_rejected(string csv) => Assert.Throws<CsvValidationException>(() => CsvInspector.Inspect(B(csv)));

    [Fact]
    public void Ragged_rows_rejected() => Assert.Throws<CsvValidationException>(() => CsvInspector.Inspect(B("a,b\n" + Rows(25) + "1,2,3\n")));

    [Fact]
    public void Binary_and_non_utf8_rejected()
    {
        Assert.Throws<CsvValidationException>(() => CsvInspector.Inspect([0x89, 0x50, 0x4E, 0x47, 0, 0, 0]));
        Assert.Throws<CsvValidationException>(() => CsvInspector.Inspect([0xFF, 0xFE, 0xFD, 0x61, 0x2C, 0x62]));
    }
}
