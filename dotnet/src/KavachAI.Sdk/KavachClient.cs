using System.Net;
using System.Net.Http.Headers;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace KavachAI.Sdk;

public sealed class KavachOptions
{
    /// <summary>Defaults to the KAVACH_API_KEY environment variable.</summary>
    public string? ApiKey { get; set; }
    /// <summary>Defaults to KAVACH_BASE_URL, else https://api.bluehawks.ai/api/v1</summary>
    public string? BaseUrl { get; set; }
    public int MaxRetries { get; set; } = 3;
    /// <summary>Per-request timeout. A run executes synchronously, so keep it generous.</summary>
    public TimeSpan Timeout { get; set; } = TimeSpan.FromSeconds(120);
    /// <summary>Connect timeout of the default handler. Ignored when <see cref="HttpClient"/> is set.</summary>
    public TimeSpan? ConnectTimeout { get; set; }
    /// <summary>Your own client: proxy and TLS settings live on its handler.</summary>
    public HttpClient? HttpClient { get; set; }
    /// <summary>Replaces the API key, e.g. with <see cref="ClientCredentialsProvider"/>.</summary>
    public ICredentialProvider? Credentials { get; set; }
    /// <summary>Returns the W3C traceparent per request. Default: the current Activity, else a fresh one.</summary>
    public Func<string?>? Traceparent { get; set; }
    /// <summary>Debug hook: method, path, status and duration of each attempt. Never headers or bodies.</summary>
    public Action<KavachRequestLog>? Logger { get; set; }
}

/// <summary>Client for the Kavach public API (preview). Thread-safe.</summary>
public sealed partial class KavachClient
{
    public const string Version = "0.3.1";
    public const string DefaultBaseUrl = "https://api.bluehawks.ai/api/v1";
    static readonly HashSet<int> RetryStatus = [429, 502, 503, 504];
    static readonly HashSet<string> StreamEnd = ["run.completed", "run.failed", "run.cancelled", "run.approval.required"];

    readonly string _baseUrl;
    readonly ICredentialProvider _credentials;
    readonly Func<string?>? _traceparent;
    readonly Action<KavachRequestLog>? _logger;
    readonly HttpClient _http;
    readonly TimeSpan _timeout;
    public int MaxRetries { get; }

    public KavachClient(KavachOptions? options = null)
    {
        options ??= new KavachOptions();
        _credentials = options.Credentials ?? new ApiKeyCredential(options.ApiKey ?? Environment.GetEnvironmentVariable("KAVACH_API_KEY")
            ?? throw new KavachException("no API key: set ApiKey or KAVACH_API_KEY", null, "missing_api_key", null));
        _traceparent = options.Traceparent;
        _logger = options.Logger;
        _baseUrl = (options.BaseUrl ?? Environment.GetEnvironmentVariable("KAVACH_BASE_URL") ?? DefaultBaseUrl).TrimEnd('/');
        MaxRetries = options.MaxRetries;
        _timeout = options.Timeout;
        _http = options.HttpClient ?? new HttpClient(new SocketsHttpHandler { ConnectTimeout = options.ConnectTimeout ?? System.Threading.Timeout.InfiniteTimeSpan })
            { Timeout = System.Threading.Timeout.InfiniteTimeSpan };
    }

    /// <summary>Call any endpoint and return parsed JSON. Use for operations not wrapped yet.</summary>
    public async Task<JsonNode> RequestAsync(HttpMethod method, string path, IDictionary<string, object?>? query = null,
        object? body = null, string? idempotencyKey = null, CancellationToken ct = default)
    {
        var headers = idempotencyKey is null ? null : new Dictionary<string, string> { ["Idempotency-Key"] = idempotencyKey };
        using var res = await SendAsync(method, path, query, body, headers, stream: false, ct).ConfigureAwait(false);
        var text = await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
        return text.Length == 0 ? new JsonObject() : JsonNode.Parse(text)!;
    }

    async Task<HttpResponseMessage> SendAsync(HttpMethod method, string path, IDictionary<string, object?>? query, object? body,
        IDictionary<string, string>? headers, bool stream, CancellationToken ct)
    {
        var url = new StringBuilder(_baseUrl).Append(path);
        var sep = '?';
        foreach (var (k, v) in query ?? new Dictionary<string, object?>())
        {
            if (v is null) continue;
            url.Append(sep).Append(Uri.EscapeDataString(k)).Append('=').Append(Uri.EscapeDataString(Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture)!));
            sep = '&';
        }
        var payload = body is null ? null : JsonSerializer.Serialize(body);
        // Retrying is safe only when a repeat cannot cause a second effect.
        var retryable = method == HttpMethod.Get || (headers?.ContainsKey("Idempotency-Key") ?? false);
        var traceparent = _traceparent?.Invoke() is { Length: > 0 } tp ? tp : TraceContext.CurrentOrNew();
        var token = await _credentials.GetTokenAsync(false, ct).ConfigureAwait(false);
        var refreshed = false;
        for (var attempt = 0; ; attempt++)
        {
            using var req = new HttpRequestMessage(method, url.ToString());
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            req.Headers.TryAddWithoutValidation("traceparent", traceparent);
            req.Headers.Accept.ParseAdd("application/json");
            req.Headers.UserAgent.ParseAdd($"kavach-sdk-dotnet/{Version}");
            foreach (var (k, v) in headers ?? new Dictionary<string, string>()) { req.Headers.Remove(k); req.Headers.TryAddWithoutValidation(k, v); }
            if (payload is not null) req.Content = new StringContent(payload, Encoding.UTF8, "application/json");

            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            if (!stream) cts.CancelAfter(_timeout);
            HttpResponseMessage res;
            var started = System.Diagnostics.Stopwatch.StartNew();
            try
            {
                res = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, cts.Token).ConfigureAwait(false);
                _logger?.Invoke(new KavachRequestLog(method.Method, path, (int)res.StatusCode, started.Elapsed, attempt));
            }
            catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !ct.IsCancellationRequested))
            {
                _logger?.Invoke(new KavachRequestLog(method.Method, path, null, started.Elapsed, attempt));
                if (retryable && attempt < MaxRetries) { await Task.Delay(Backoff(attempt), ct).ConfigureAwait(false); continue; }
                throw new KavachConnectionException($"request failed: {e.Message}", e);
            }
            if (res.IsSuccessStatusCode) return res;
            var status = (int)res.StatusCode;
            // A 401 executed nothing: refresh the credential once and repeat.
            if (status == 401 && !refreshed)
            {
                refreshed = true;
                var fresh = await _credentials.GetTokenAsync(true, ct).ConfigureAwait(false);
                if (fresh != token) { res.Dispose(); token = fresh; attempt--; continue; }
            }
            var text = await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
            JsonNode? errBody;
            try { errBody = text.Length == 0 ? null : JsonNode.Parse(text); } catch (JsonException) { errBody = JsonValue.Create(text); }
            var rid = res.Headers.TryGetValues("x-request-id", out var ids) ? ids.FirstOrDefault() : null;
            var err = KavachException.From(status, errBody, rid);
            var retryAfter = res.Headers.RetryAfter?.Delta;
            res.Dispose();
            var inProgress = status == 409 && err.Code == "idempotency_key_in_progress";
            if (retryable && attempt < MaxRetries && (RetryStatus.Contains(status) || inProgress))
            {
                await Task.Delay(retryAfter ?? Backoff(attempt), ct).ConfigureAwait(false);
                continue;
            }
            throw err;
        }
    }

    static TimeSpan Backoff(int attempt) =>
        TimeSpan.FromMilliseconds(Math.Min(8000, 500 * Math.Pow(2, attempt)) * (0.5 + Random.Shared.NextDouble() / 2));

    internal static string E(string s) => Uri.EscapeDataString(s);

    internal Task<JsonNode> GetAsync(string path, CancellationToken ct, IDictionary<string, object?>? q = null) =>
        RequestAsync(HttpMethod.Get, path, q, null, null, ct);

    internal Task<JsonNode> PostAsync(string path, object? body, string? key, CancellationToken ct) =>
        RequestAsync(HttpMethod.Post, path, null, body ?? new JsonObject(), key, ct);

    internal static Dictionary<string, object?> Page(int? limit, int? offset) => new() { ["limit"] = limit, ["offset"] = offset };
    internal static Dictionary<string, object?> Cursor(int? limit, string? cursor) => new() { ["limit"] = limit, ["cursor"] = cursor };

    /// <summary>
    /// Stream a run's events. Reconnects with Last-Event-ID after a dropped connection and ends after a
    /// terminal event (completed, failed, cancelled) or <c>run.approval.required</c>.
    /// </summary>
    internal async IAsyncEnumerable<JsonNode> RunEventsAsync(string runId, long? lastEventId, [EnumeratorCancellation] CancellationToken ct)
    {
        var last = lastEventId?.ToString(System.Globalization.CultureInfo.InvariantCulture);
        var failures = 0;
        while (true)
        {
            var h = new Dictionary<string, string> { ["Accept"] = "text/event-stream" };
            if (last is not null) h["Last-Event-ID"] = last;
            HttpResponseMessage? res = null;
            try { res = await SendAsync(HttpMethod.Get, $"/runs/{E(runId)}/events", null, null, h, stream: true, ct).ConfigureAwait(false); }
            catch (KavachConnectionException) when (failures < MaxRetries) { failures++; }
            if (res is not null)
            {
                using (res)
                using (var reader = new StreamReader(await res.Content.ReadAsStreamAsync(ct).ConfigureAwait(false), Encoding.UTF8))
                {
                    string? id = null, evName = null;
                    StringBuilder? data = null;
                    var clean = false;
                    while (true)
                    {
                        string? line;
                        try { line = await reader.ReadLineAsync(ct).ConfigureAwait(false); }
                        catch (IOException) when (!ct.IsCancellationRequested)
                        {
                            if (++failures > MaxRetries) throw new KavachConnectionException("event stream failed");
                            break;
                        }
                        if (line is null) { clean = true; break; }
                        if (line.Length == 0)
                        {
                            if (data is not null && evName == "error")
                            {
                                var f = JsonNode.Parse(data.ToString());
                                if (f?["retryable"]?.GetValue<bool>() != true)
                                    throw new KavachException(KavachException.Str(f?["message"]) ?? "event stream error", null, KavachException.Str(f?["code"]), f);
                                clean = true;
                                break; // reconnect from the last event
                            }
                            if (data is not null)
                            {
                                var ev = JsonNode.Parse(data.ToString())!;
                                if (id is not null) last = id;
                                failures = 0;
                                yield return ev;
                                if (StreamEnd.Contains(KavachException.Str(ev["type"]) ?? "")) yield break;
                            }
                            id = null; evName = null; data = null;
                            continue;
                        }
                        if (line.StartsWith(':')) continue;
                        var i = line.IndexOf(':');
                        var field = i < 0 ? line : line[..i];
                        var val = i < 0 ? "" : line[(i + 1)..];
                        if (val.StartsWith(' ')) val = val[1..];
                        if (field == "data") data = data is null ? new StringBuilder(val) : data.Append('\n').Append(val);
                        else if (field == "id") id = val;
                        else if (field == "event") evName = val;
                    }
                    // Ended without a terminal event: a run that finished before emitting one never will.
                    if (clean && await RunFinishedAsync(runId, ct).ConfigureAwait(false)) yield break;
                }
            }
            // The server ends an idle stream after a while; reconnect from the last event.
            await Task.Delay(Backoff(failures), ct).ConfigureAwait(false);
        }
    }

    private async Task<bool> RunFinishedAsync(string runId, CancellationToken ct)
    {
        try
        {
            var run = await GetAsync($"/runs/{E(runId)}", ct).ConfigureAwait(false);
            var st = (KavachException.Str(run?["status"]) ?? "").ToUpperInvariant();
            return st is "COMPLETED" or "FAILED" or "ABORTED" or "GOVERNANCE_FAILED";
        }
        catch (KavachException) { return false; }
    }

    internal async Task<byte[]> BytesAsync(string path, CancellationToken ct)
    {
        using var res = await SendAsync(HttpMethod.Get, path, null, null, null, false, ct).ConfigureAwait(false);
        return await res.Content.ReadAsByteArrayAsync(ct).ConfigureAwait(false);
    }
}
