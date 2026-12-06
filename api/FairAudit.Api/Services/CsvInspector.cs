using System.Text;

namespace FairAudit.Api.Services;

public record CsvInfo(IReadOnlyList<string> Columns, int RowCount);
public record CsvData(List<string> Header, List<string[]> Rows);

public class CsvValidationException(string message) : Exception(message);

public static class CsvInspector
{
    public const int MinRows = 20;
    public const int MaxRows = 500_000;
    public const int MaxColumns = 200;

    /// <summary>Strictly validates UTF-8 text, reads the header and counts records (RFC 4180 quoting).</summary>
    public static CsvInfo Inspect(byte[] bytes)
    {
        var d = Parse(bytes);
        return new CsvInfo(d.Header, d.Rows.Count);
    }

    public static CsvData Parse(byte[] bytes)
    {
        if (bytes.Length == 0) throw new CsvValidationException("The file is empty.");
        string text;
        try { text = new UTF8Encoding(false, true).GetString(bytes); }
        catch (DecoderFallbackException) { throw new CsvValidationException("The file is not valid UTF-8 text."); }
        if (text.Contains('\0')) throw new CsvValidationException("The file contains binary data and is not a CSV.");
        if (text.Length > 0 && text[0] == '﻿') text = text[1..];

        var records = 0;
        var rows = new List<string[]>();
        List<string>? header = null;
        var field = new StringBuilder();
        var current = new List<string>();
        var inQuotes = false;

        void EndField() { current.Add(field.ToString()); field.Clear(); }
        void EndRecord()
        {
            EndField();
            if (current.Count == 1 && current[0].Length == 0) { current = []; return; } // blank line
            if (header is null) header = current;
            else
            {
                records++;
                rows.Add(current.ToArray());
                if (current.Count != header.Count)
                    throw new CsvValidationException($"Row {records + 1} has {current.Count} fields but the header has {header.Count}.");
            }
            current = [];
            if (records > MaxRows) throw new CsvValidationException($"The file has more than {MaxRows} rows.");
        }

        for (var i = 0; i < text.Length; i++)
        {
            var c = text[i];
            if (inQuotes)
            {
                if (c == '"')
                {
                    if (i + 1 < text.Length && text[i + 1] == '"') { field.Append('"'); i++; }
                    else inQuotes = false;
                }
                else field.Append(c);
            }
            else if (c == '"' && field.Length == 0) inQuotes = true;
            else if (c == ',') EndField();
            else if (c == '\r') { if (i + 1 < text.Length && text[i + 1] == '\n') i++; EndRecord(); }
            else if (c == '\n') EndRecord();
            else field.Append(c);
        }
        if (inQuotes) throw new CsvValidationException("The file has an unterminated quoted field.");
        if (field.Length > 0 || current.Count > 0) EndRecord();

        if (header is null) throw new CsvValidationException("The file has no header row.");
        var cols = header.Select(h => h.Trim()).ToList();
        if (cols.Count < 2) throw new CsvValidationException("The CSV needs at least two columns.");
        if (cols.Count > MaxColumns) throw new CsvValidationException($"The CSV has more than {MaxColumns} columns.");
        if (cols.Any(string.IsNullOrWhiteSpace)) throw new CsvValidationException("The header contains an empty column name.");
        if (cols.Distinct(StringComparer.OrdinalIgnoreCase).Count() != cols.Count)
            throw new CsvValidationException("The header contains duplicate column names.");
        if (records < MinRows) throw new CsvValidationException($"The CSV needs at least {MinRows} data rows (found {records}).");
        return new CsvData(cols, rows);
    }
}
