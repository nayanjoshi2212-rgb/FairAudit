using System.Text.Json;
using FairAudit.Api.Domain;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace FairAudit.Api.Services;

/// <summary>
/// Builds the report PDF from the persisted audit only (never from client-supplied numbers).
/// QuestPDF lays out text directly, so untrusted strings cannot inject markup or templates.
/// Licence: QuestPDF Community licence (free below the revenue threshold in QuestPDF's terms) - confirm eligibility before commercial use.
/// </summary>
public static class ReportPdf
{
    static ReportPdf() { QuestPDF.Settings.License = LicenseType.Community; }

    private static readonly Dictionary<string, string> Explain = new()
    {
        [MetricKeys.DemographicParity] = "Gap between the highest and lowest favourable-decision rates across groups.",
        [MetricKeys.EqualOpportunity] = "Gap in true-positive rates across groups.",
        [MetricKeys.DisparateImpact] = "Lowest group selection rate divided by the highest.",
        [MetricKeys.EqualizedOdds] = "Largest gap across true-positive and false-positive rates.",
    };

    private static string Thresholds(string key) => key == MetricKeys.DisparateImpact
        ? "Pass >= 0.80, Review >= 0.70, Fail < 0.70" : "Pass <= 0.05, Review <= 0.10, Fail > 0.10 (absolute gap)";

    private static string StatusText(string s) => s == MetricStatus.NotAvailable ? "NOT AVAILABLE" : s.ToUpperInvariant();
    private static string StatusColor(string s) => s switch { MetricStatus.Pass => Colors.Green.Darken2, MetricStatus.Review => Colors.Orange.Darken3, MetricStatus.Fail => Colors.Red.Darken2, _ => Colors.Grey.Darken2 };
    private static string N(double? v, string fmt = "0.####") => v is null ? "n/a" : v.Value.ToString(fmt, System.Globalization.CultureInfo.InvariantCulture);

    public static byte[] Build(Audit a)
    {
        var caveats = JsonSerializer.Deserialize<string[]>(a.CaveatsJson) ?? [];
        var cfg = JsonSerializer.Deserialize<JsonElement>(a.ConfigJson);
        string Cfg(string name) => cfg.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
        var attrs = a.Metrics.Select(m => m.Attribute).Distinct().OrderBy(x => x).ToList();

        return Document.Create(doc => doc.Page(page =>
        {
            page.Size(PageSizes.A4);
            page.Margin(36);
            page.DefaultTextStyle(t => t.FontSize(10));
            page.Header().Column(h =>
            {
                h.Item().Text("FairAudit - Fairness Audit Report").FontSize(18).Bold();
                h.Item().Text($"{a.Customer?.Name}  |  Dataset: {a.Dataset?.OriginalName}").FontColor(Colors.Grey.Darken2);
            });
            page.Content().PaddingVertical(10).Column(col =>
            {
                col.Spacing(8);
                col.Item().Background(Colors.Grey.Lighten4).Padding(8).Column(m =>
                {
                    m.Item().Text($"Report ID: {a.Id}");
                    m.Item().Text($"Submission ID: {a.DatasetId}");
                    m.Item().Text($"Audit date (UTC): {a.CreatedUtc:yyyy-MM-dd HH:mm}   Published (UTC): {(a.PublishedUtc is null ? "not published" : a.PublishedUtc.Value.ToString("yyyy-MM-dd HH:mm"))}");
                    m.Item().Text($"Policy version: {a.PolicyVersion}   Engine: {a.EngineVersion}");
                    m.Item().Text($"Rows used: {a.UsedRows} of {a.TotalRows}");
                    m.Item().Text($"Decision column: {Cfg("yPred")}   Outcome column: {(string.IsNullOrEmpty(Cfg("yTrue")) ? "not supplied" : Cfg("yTrue"))}   Favourable value: {Cfg("positiveLabel")}");
                });
                col.Item().Text(t => { t.Span("Overall risk: ").Bold().FontSize(13); t.Span((a.Risk ?? "Undetermined").ToUpperInvariant()).Bold().FontSize(13)
                    .FontColor(a.Risk == RiskLevel.High ? Colors.Red.Darken2 : a.Risk == RiskLevel.Medium ? Colors.Orange.Darken3 : a.Risk == RiskLevel.Low ? Colors.Green.Darken2 : Colors.Grey.Darken2); });

                if (caveats.Length > 0)
                    col.Item().Border(1).BorderColor(Colors.Orange.Medium).Padding(8).Column(c =>
                    {
                        c.Item().Text("Read before relying on this report").Bold();
                        foreach (var cv in caveats) c.Item().Text("- " + cv);
                    });

                foreach (var attr in attrs)
                {
                    col.Item().PaddingTop(6).Text($"Protected attribute: {attr}").FontSize(13).Bold();
                    col.Item().Table(t =>
                    {
                        t.ColumnsDefinition(c => { c.RelativeColumn(3); c.RelativeColumn(1.2f); c.RelativeColumn(1.5f); c.RelativeColumn(4); });
                        t.Header(h => { foreach (var x in new[] { "Metric", "Value", "Status", "Definition / thresholds" }) h.Cell().Background(Colors.Grey.Lighten3).Padding(4).Text(x).Bold(); });
                        foreach (var m in a.Metrics.Where(m => m.Attribute == attr).OrderBy(m => Array.IndexOf(MetricKeys.All, m.Key)))
                        {
                            t.Cell().Padding(4).Text(m.Label);
                            t.Cell().Padding(4).Text(N(m.Value));
                            t.Cell().Padding(4).Text(StatusText(m.Status)).Bold().FontColor(StatusColor(m.Status));
                            t.Cell().Padding(4).Column(c =>
                            {
                                c.Item().Text(Explain.GetValueOrDefault(m.Key, "")).FontSize(8);
                                c.Item().Text(Thresholds(m.Key)).FontSize(8).FontColor(Colors.Grey.Darken1);
                                if (m.Status == MetricStatus.NotAvailable) c.Item().Text(m.Note ?? "Undefined for this data. Not counted as a pass.").FontSize(8).Italic();
                            });
                        }
                    });
                    col.Item().Table(t =>
                    {
                        t.ColumnsDefinition(c => { c.RelativeColumn(3); c.RelativeColumn(1); c.RelativeColumn(1.5f); c.RelativeColumn(1.5f); c.RelativeColumn(1.5f); });
                        t.Header(h => { foreach (var x in new[] { "Group", "Rows", "Selection rate", "True-positive rate", "False-positive rate" }) h.Cell().Background(Colors.Grey.Lighten3).Padding(4).Text(x).Bold(); });
                        foreach (var g in a.Groups.Where(g => g.Attribute == attr).OrderByDescending(g => g.SelectionRate))
                        {
                            t.Cell().Padding(4).Text(g.Group + (g.SmallSample ? " (small sample)" : ""));
                            t.Cell().Padding(4).Text(g.Count.ToString());
                            t.Cell().Padding(4).Text(N(g.SelectionRate, "0.000"));
                            t.Cell().Padding(4).Text(N(g.TruePositiveRate, "0.000"));
                            t.Cell().Padding(4).Text(N(g.FalsePositiveRate, "0.000"));
                        }
                    });
                }

                col.Item().PaddingTop(8).Text("Recommendations").FontSize(13).Bold();
                foreach (var r in a.Recommendations.OrderBy(r => r.Priority == "High" ? 0 : r.Priority == "Medium" ? 1 : 2))
                    col.Item().Column(c =>
                    {
                        c.Item().Text($"[{r.Priority}] {r.Title}").Bold();
                        c.Item().Text($"Triggered by: {r.Trigger}").FontSize(8).FontColor(Colors.Grey.Darken1);
                        c.Item().Text(r.Body);
                    });

                col.Item().PaddingTop(8).Text("Methodology and limitations").FontSize(13).Bold();
                col.Item().Text("Metrics are computed with Fairlearn on the submitted data. Thresholds are project-policy defaults and are not universal definitions of fairness or legal compliance. " +
                                "Passing these metrics does not prove a model is fair, and failing them does not prove discrimination. Metrics that could not be computed are marked NOT AVAILABLE and are never treated as passes.");
            });
            page.Footer().AlignCenter().Text(t => { t.Span("FairAudit report ").FontSize(8); t.Span(a.Id.ToString("N")[..8]).FontSize(8); t.Span(" - page ").FontSize(8); t.CurrentPageNumber().FontSize(8); t.Span(" of ").FontSize(8); t.TotalPages().FontSize(8); });
        })).GeneratePdf();
    }
}
