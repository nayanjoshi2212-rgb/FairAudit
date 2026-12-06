using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace FairAudit.Api.Services;

public record PiiColumn(string Column, string Type, string Confidence, int Matches, double MatchRatio, bool HeaderHint);
public record PiiScan(int RowsScanned, bool Sampled, List<PiiColumn> Columns, string Notice)
{
    public bool HasHighConfidence => Columns.Any(c => c.Confidence == "High");
}

/// <summary>
/// Heuristic detector for common direct identifiers. It reports only column names, pattern types,
/// confidence and counts — never the matched values. It is NOT exhaustive: absence of a finding
/// does not mean a file is free of personal data.
/// </summary>
public static partial class PiiScanner
{
    public const int MaxScanRows = 20_000;
    public const string Notice = "Heuristic detection only. It can miss identifiers (names, free text, unusual formats) and can flag harmless values. Review your file before relying on it.";

    [GeneratedRegex(@"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}$")] private static partial Regex Email();
    [GeneratedRegex(@"^(\+\d{1,3}[\s.\-]?)?(\(?\d{2,5}\)?[\s.\-]?){2,4}\d{2,4}$")] private static partial Regex Phone();
    [GeneratedRegex(@"^\d{3}-\d{2}-\d{4}$")] private static partial Regex UsSsn();
    [GeneratedRegex(@"^[A-Z]{5}[0-9]{4}[A-Z]$")] private static partial Regex Pan();
    [GeneratedRegex(@"^\d{4}\s?\d{4}\s?\d{4}$")] private static partial Regex Aadhaar();
    [GeneratedRegex(@"^(?:\d[ \-]?){13,19}$")] private static partial Regex CardLike();
    [GeneratedRegex(@"^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$")] private static partial Regex Ipv4();
    [GeneratedRegex(@"(^|[_\s\-])(name|email|e-mail|phone|mobile|tel|telephone|address|street|ssn|aadhaar|aadhar|pan|passport|dob|birth|license|licence)([_\s\-]|$)", RegexOptions.IgnoreCase)] private static partial Regex HeaderHints();

    public static PiiScan Scan(IReadOnlyList<string> header, IReadOnlyList<string[]> rows)
    {
        var n = Math.Min(rows.Count, MaxScanRows);
        var found = new List<PiiColumn>();
        for (var c = 0; c < header.Count; c++)
        {
            var counts = new Dictionary<string, int>();
            var nonEmpty = 0;
            for (var r = 0; r < n; r++)
            {
                var v = rows[r][c].Trim();
                if (v.Length == 0) continue;
                nonEmpty++;
                var type = Classify(v);
                if (type is not null) counts[type] = counts.GetValueOrDefault(type) + 1;
            }
            var hint = HeaderHints().IsMatch(header[c]);
            if (counts.Count == 0)
            {
                if (hint) found.Add(new PiiColumn(header[c], "HeaderHint", "Low", 0, 0, true));
                continue;
            }
            var top = counts.OrderByDescending(k => k.Value).First();
            var ratio = nonEmpty == 0 ? 0 : (double)top.Value / nonEmpty;
            var inherentlyStrong = top.Key is "Email" or "UsSsn" or "Pan" or "CreditCard" or "Aadhaar";
            var confidence = ratio >= 0.8 && inherentlyStrong ? "High"
                : ratio >= 0.8 && hint ? "High"
                : ratio >= 0.2 ? "Medium"
                : "Low";
            // Digit-only phone-like values (ids, amounts) are common: without a header hint they stay uncertain.
            if (top.Key == "Phone" && !hint && confidence == "High") confidence = "Medium";
            if (ratio < 0.02 && !hint) continue; // isolated coincidence
            found.Add(new PiiColumn(header[c], top.Key, confidence, top.Value, Math.Round(ratio, 3), hint));
        }
        return new PiiScan(n, rows.Count > n, found, Notice);
    }

    public static string? Classify(string v)
    {
        if (v.Length > 64) return null;
        if (Email().IsMatch(v)) return "Email";
        if (UsSsn().IsMatch(v)) return "UsSsn";
        if (Pan().IsMatch(v)) return "Pan";
        if (Aadhaar().IsMatch(v) && Verhoeff(Digits(v))) return "Aadhaar";
        if (CardLike().IsMatch(v) && Luhn(Digits(v))) return "CreditCard";
        if (Ipv4().IsMatch(v)) return "IpAddress";
        var digits = Digits(v);
        if (digits.Length is >= 10 and <= 15 && Phone().IsMatch(v)) return "Phone";
        return null;
    }

    private static string Digits(string s) => new(s.Where(char.IsDigit).ToArray());

    public static bool Luhn(string digits)
    {
        if (digits.Length is < 13 or > 19) return false;
        int sum = 0; bool dbl = false;
        for (var i = digits.Length - 1; i >= 0; i--)
        {
            var d = digits[i] - '0';
            if (dbl) { d *= 2; if (d > 9) d -= 9; }
            sum += d; dbl = !dbl;
        }
        return sum % 10 == 0;
    }

    private static readonly int[,] VD = {
        {0,1,2,3,4,5,6,7,8,9},{1,2,3,4,0,6,7,8,9,5},{2,3,4,0,1,7,8,9,5,6},{3,4,0,1,2,8,9,5,6,7},{4,0,1,2,3,9,5,6,7,8},
        {5,9,8,7,6,0,4,3,2,1},{6,5,9,8,7,1,0,4,3,2},{7,6,5,9,8,2,1,0,4,3},{8,7,6,5,9,3,2,1,0,4},{9,8,7,6,5,4,3,2,1,0}};
    private static readonly int[,] VP = {
        {0,1,2,3,4,5,6,7,8,9},{1,5,7,6,2,8,3,0,9,4},{5,8,0,3,7,9,6,1,4,2},{8,9,1,6,0,4,3,5,2,7},
        {9,4,5,3,1,2,6,8,7,0},{4,2,8,6,5,7,3,9,0,1},{2,7,9,3,8,0,6,4,1,5},{7,0,4,6,9,1,3,2,5,8}};

    public static bool Verhoeff(string digits)
    {
        if (digits.Length != 12) return false;
        var c = 0;
        var rev = digits.Reverse().ToArray();
        for (var i = 0; i < rev.Length; i++) c = VD[c, VP[i % 8, rev[i] - '0']];
        return c == 0;
    }
}

public record MaskSpec(string Column, string Mode);

/// <summary>Produces a NEW masked CSV. The original bytes are never modified.</summary>
public static class Masker
{
    public static readonly string[] Modes = ["redact", "hash", "drop"];
    public const string RedactedValue = "[REDACTED]";

    public static byte[] Mask(IReadOnlyList<string> header, IReadOnlyList<string[]> rows, IReadOnlyList<MaskSpec> specs, out List<string> newHeader)
    {
        var index = specs.ToDictionary(s => s.Column, s => Array.IndexOf(header.ToArray(), s.Column));
        var drop = specs.Where(s => s.Mode == "drop").Select(s => index[s.Column]).ToHashSet();
        var key = RandomNumberGenerator.GetBytes(32); // random per operation and discarded: pseudonyms are not reversible and not linkable across files
        var keep = Enumerable.Range(0, header.Count).Where(i => !drop.Contains(i)).ToList();
        newHeader = keep.Select(i => header[i]).ToList();
        var sb = new StringBuilder();
        sb.AppendLine(string.Join(",", newHeader.Select(Escape)));
        var modeByIndex = specs.Where(s => s.Mode != "drop").ToDictionary(s => index[s.Column], s => s.Mode);
        foreach (var row in rows)
        {
            sb.AppendLine(string.Join(",", keep.Select(i =>
            {
                var v = row[i];
                if (v.Length == 0 || !modeByIndex.TryGetValue(i, out var mode)) return Escape(v);
                return mode == "redact" ? RedactedValue : Escape("h_" + Convert.ToHexString(HMACSHA256.HashData(key, Encoding.UTF8.GetBytes(v)))[..12].ToLowerInvariant());
            })));
        }
        return new UTF8Encoding(false).GetBytes(sb.ToString());
    }

    private static string Escape(string v)
    {
        if (v.Length > 0 && "=+-@".Contains(v[0]) && !double.TryParse(v, out _)) v = "'" + v; // neutralise spreadsheet formulas
        return v.Contains(',') || v.Contains('"') || v.Contains('\n') || v.Contains('\r') ? "\"" + v.Replace("\"", "\"\"") + "\"" : v;
    }
}
