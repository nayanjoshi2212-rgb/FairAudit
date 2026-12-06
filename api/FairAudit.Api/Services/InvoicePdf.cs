using FairAudit.Api.Domain;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace FairAudit.Api.Services;

/// <summary>
/// Renders an issued invoice from its stored snapshot only. It is titled "Tax invoice" only when the seller has a GSTIN
/// and tax is charged; otherwise it is a plain invoice. Confirm legal invoice requirements with your accountant.
/// </summary>
public static class InvoicePdf
{
    static InvoicePdf() { QuestPDF.Settings.License = LicenseType.Community; }

    private static string Money(decimal v, string cur) => $"{cur} {v:N2}";

    public static byte[] Build(Invoice inv)
    {
        var taxInvoice = inv.TaxPercent > 0 && !string.IsNullOrWhiteSpace(inv.SellerGstin);
        return Document.Create(doc => doc.Page(page =>
        {
            page.Size(PageSizes.A4);
            page.Margin(40);
            page.DefaultTextStyle(t => t.FontSize(10));
            page.Content().Column(col =>
            {
                col.Spacing(10);
                col.Item().Row(r =>
                {
                    r.RelativeItem().Column(c =>
                    {
                        c.Item().Text(inv.SellerName).FontSize(16).Bold();
                        if (!string.IsNullOrWhiteSpace(inv.SellerAddress)) c.Item().Text(inv.SellerAddress).FontColor(Colors.Grey.Darken2);
                        if (!string.IsNullOrWhiteSpace(inv.SellerGstin)) c.Item().Text($"GSTIN: {inv.SellerGstin}").FontColor(Colors.Grey.Darken2);
                    });
                    r.RelativeItem().AlignRight().Column(c =>
                    {
                        c.Item().Text(taxInvoice ? "TAX INVOICE" : "INVOICE").FontSize(16).Bold();
                        c.Item().AlignRight().Text($"No. {inv.Number}");
                        c.Item().AlignRight().Text($"Date: {inv.IssuedUtc:yyyy-MM-dd}");
                    });
                });
                col.Item().LineHorizontal(1).LineColor(Colors.Grey.Lighten1);
                col.Item().Column(c =>
                {
                    c.Item().Text("Billed to").FontColor(Colors.Grey.Darken2);
                    c.Item().Text(inv.CustomerName).Bold();
                });
                col.Item().Table(t =>
                {
                    t.ColumnsDefinition(c => { c.RelativeColumn(4); c.RelativeColumn(3); c.RelativeColumn(2); });
                    t.Header(h =>
                    {
                        h.Cell().BorderBottom(1).PaddingVertical(4).Text("Description").Bold();
                        h.Cell().BorderBottom(1).PaddingVertical(4).Text("Period").Bold();
                        h.Cell().BorderBottom(1).PaddingVertical(4).AlignRight().Text("Amount").Bold();
                    });
                    t.Cell().PaddingVertical(4).Text($"FairAudit {inv.PlanName} plan ({inv.Interval.ToLowerInvariant()})");
                    t.Cell().PaddingVertical(4).Text($"{inv.PeriodStartUtc:yyyy-MM-dd} to {inv.PeriodEndUtc:yyyy-MM-dd}");
                    t.Cell().PaddingVertical(4).AlignRight().Text(Money(inv.Subtotal, inv.Currency));
                });
                col.Item().AlignRight().Column(c =>
                {
                    c.Item().AlignRight().Text($"Subtotal: {Money(inv.Subtotal, inv.Currency)}");
                    if (inv.TaxPercent > 0) c.Item().AlignRight().Text($"GST ({inv.TaxPercent:0.##}%): {Money(inv.TaxAmount, inv.Currency)}");
                    c.Item().AlignRight().Text($"Total paid: {Money(inv.Total, inv.Currency)}").FontSize(12).Bold();
                });
                col.Item().PaddingTop(20).Text("This invoice was generated automatically for a payment received through the payment gateway.").FontColor(Colors.Grey.Darken1).FontSize(8);
            });
        })).GeneratePdf();
    }
}
