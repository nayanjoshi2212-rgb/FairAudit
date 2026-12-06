using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace FairAudit.Api.Services;

public record EngineRequest(string CsvPath, string? YTrue, string YPred, string PositiveLabel,
    List<string> SensitiveAttributes, int MinGroupSize);

public class EngineGroup
{
    public string Group { get; set; } = "";
    public int Count { get; set; }
    public double SelectionRate { get; set; }
    public double? TruePositiveRate { get; set; }
    public double? FalsePositiveRate { get; set; }
    public bool SmallSample { get; set; }
}
public class EngineMetric
{
    public string Key { get; set; } = "";
    public string Label { get; set; } = "";
    public double? Value { get; set; }
    public bool NeedsTruth { get; set; }
    public bool Computed { get; set; }
    public string? Note { get; set; }
}
public class EngineAttribute
{
    public string Attribute { get; set; } = "";
    public List<EngineGroup> Groups { get; set; } = [];
    public List<EngineMetric> Metrics { get; set; } = [];
}
public class EngineDataset
{
    public int TotalRows { get; set; }
    public int UsedRows { get; set; }
    public int DroppedRows { get; set; }
    public bool HasGroundTruth { get; set; }
}
public class EngineResponse
{
    public EngineDataset Dataset { get; set; } = new();
    public List<EngineAttribute> Attributes { get; set; } = [];
    public string Engine { get; set; } = "";
}

/// <summary>Raised with a message that is safe to show to the Analyst.</summary>
public class AnalysisException(string message, bool isValidation) : Exception(message)
{
    public bool IsValidation { get; } = isValidation;
}

public interface IAnalysisClient
{
    Task<EngineResponse> AnalyzeAsync(EngineRequest request, string correlationId, CancellationToken ct);
}

public class HttpAnalysisClient(HttpClient http, ILogger<HttpAnalysisClient> log) : IAnalysisClient
{
    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        PropertyNameCaseInsensitive = true,
    };

    public async Task<EngineResponse> AnalyzeAsync(EngineRequest request, string correlationId, CancellationToken ct)
    {
        using var msg = new HttpRequestMessage(HttpMethod.Post, "analyze")
        {
            Content = JsonContent.Create(request, options: Json)
        };
        msg.Headers.Add("X-Correlation-ID", correlationId);
        HttpResponseMessage resp;
        try { resp = await http.SendAsync(msg, ct); }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            log.LogError(ex, "Analysis engine unreachable. correlation={Cid}", correlationId);
            throw new AnalysisException("The analysis service is currently unavailable. Please try again later.", false);
        }

        using (resp)
        {
            if (resp.IsSuccessStatusCode)
            {
                var body = await resp.Content.ReadFromJsonAsync<EngineResponse>(Json, ct);
                return body ?? throw new AnalysisException("The analysis service returned an empty response.", false);
            }
            if (resp.StatusCode == HttpStatusCode.BadRequest)
            {
                var detail = await ReadDetail(resp, ct);
                throw new AnalysisException(detail ?? "The dataset could not be analysed.", true);
            }
            log.LogError("Engine returned {Status}. correlation={Cid}", (int)resp.StatusCode, correlationId);
            throw new AnalysisException("The analysis failed unexpectedly. Please contact support.", false);
        }
    }

    private static async Task<string?> ReadDetail(HttpResponseMessage resp, CancellationToken ct)
    {
        try
        {
            using var doc = await JsonDocument.ParseAsync(await resp.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            return doc.RootElement.TryGetProperty("detail", out var d) && d.ValueKind == JsonValueKind.String ? d.GetString() : null;
        }
        catch { return null; }
    }
}
