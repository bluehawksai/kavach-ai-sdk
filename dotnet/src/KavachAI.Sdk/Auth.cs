using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json.Nodes;

namespace KavachAI.Sdk;

/// <summary>Supplies the bearer token for each request. <c>forceRefresh</c> is set once after a 401.</summary>
public interface ICredentialProvider
{
    ValueTask<string> GetTokenAsync(bool forceRefresh, CancellationToken ct);
}

/// <summary>The default: a fixed API key (<c>bsk_…</c>).</summary>
public sealed class ApiKeyCredential(string key) : ICredentialProvider
{
    public ValueTask<string> GetTokenAsync(bool forceRefresh, CancellationToken ct) => ValueTask.FromResult(key);
    public override string ToString() => "ApiKeyCredential(***)";
}

/// <summary>
/// OAuth 2.0 client credentials (client_secret_post). Caches the token and refreshes it before it
/// expires and after a 401. Errors never carry the secret or the token. Thread-safe.
/// </summary>
public sealed class ClientCredentialsProvider(string tokenUrl, string clientId, string clientSecret, string? scope = null,
    HttpClient? httpClient = null) : ICredentialProvider
{
    readonly HttpClient _http = httpClient ?? new HttpClient();
    readonly SemaphoreSlim _lock = new(1, 1);
    string? _token;
    DateTimeOffset _expiresAt;

    /// <summary>Refresh this long before expiry. Default 30 s.</summary>
    public TimeSpan RefreshMargin { get; init; } = TimeSpan.FromSeconds(30);

    public override string ToString() => $"ClientCredentialsProvider({tokenUrl}, {clientId})";

    public async ValueTask<string> GetTokenAsync(bool forceRefresh, CancellationToken ct)
    {
        await _lock.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            if (!forceRefresh && _token is not null && DateTimeOffset.UtcNow + RefreshMargin < _expiresAt) return _token;
            var form = new Dictionary<string, string>
            {
                ["grant_type"] = "client_credentials", ["client_id"] = clientId, ["client_secret"] = clientSecret,
            };
            if (!string.IsNullOrEmpty(scope)) form["scope"] = scope;
            using var req = new HttpRequestMessage(HttpMethod.Post, tokenUrl) { Content = new FormUrlEncodedContent(form) };
            req.Headers.Accept.ParseAdd("application/json");
            HttpResponseMessage res;
            try { res = await _http.SendAsync(req, ct).ConfigureAwait(false); }
            catch (HttpRequestException e)
            {
                // The secret travels in the body, never the URL, so the message is safe.
                throw new KavachConnectionException($"token request failed: {e.Message}", e);
            }
            using (res)
            {
                JsonNode? b = null;
                try { b = JsonNode.Parse(await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false)); } catch (System.Text.Json.JsonException) { }
                var token = KavachException.Str(b?["access_token"]);
                var rid = res.Headers.TryGetValues("x-request-id", out var ids) ? ids.FirstOrDefault() : null;
                if (!res.IsSuccessStatusCode || token is null)
                {
                    var code = KavachException.Str(b?["error"]) ?? "token_request_failed";
                    var status = (int)res.StatusCode;
                    throw new AuthenticationException($"OAuth token request failed ({status}): {code}", status, code, null, rid);
                }
                var ttl = b?["expires_in"]?.GetValue<double>() ?? 3600;
                _token = token;
                _expiresAt = DateTimeOffset.UtcNow.AddSeconds(ttl);
                return token;
            }
        }
        finally { _lock.Release(); }
    }
}

/// <summary>What the debug hook sees: never headers or bodies. <c>Status</c> is null when no response arrived.</summary>
public sealed record KavachRequestLog(string Method, string Path, int? Status, TimeSpan Duration, int Attempt);

public static class TraceContext
{
    /// <summary>The current Activity's W3C id when there is one, else a fresh sampled traceparent.</summary>
    public static string CurrentOrNew() =>
        Activity.Current is { IdFormat: ActivityIdFormat.W3C } a ? a.Id! : New();

    public static string New() =>
        $"00-{Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant()}-{Convert.ToHexString(RandomNumberGenerator.GetBytes(8)).ToLowerInvariant()}-01";
}
