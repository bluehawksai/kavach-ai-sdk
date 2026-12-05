using System.Text.Json.Nodes;

namespace KavachAI.Sdk;

/// <summary>Every non-2xx response, and every transport failure.</summary>
public class KavachException : Exception
{
    public int? Status { get; }
    public string? Code { get; }
    public JsonNode? Body { get; }
    public string? RequestId { get; }

    public KavachException(string message, int? status, string? code, JsonNode? body, string? requestId = null, Exception? inner = null)
        : base(message, inner) { Status = status; Code = code; Body = body; RequestId = requestId; }

    internal static string? Str(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

    /// <summary>The server has three error shapes; read whichever is present.</summary>
    internal static KavachException From(int status, JsonNode? b, string? requestId)
    {
        var e = b?["error"];
        var nested = e as JsonObject;
        var code = Str(nested?["code"]) ?? Str(e) ?? Str(b?["code"]);
        var msg = Str(nested?["message"]) ?? Str(b?["message"]) ?? Str(b?["detail"]) ?? $"HTTP {status}";
        return status switch
        {
            400 or 422 => new BadRequestException(msg, status, code, b, requestId),
            401 => new AuthenticationException(msg, status, code, b, requestId),
            403 => new PermissionDeniedException(msg, status, code, b, requestId),
            404 => new NotFoundException(msg, status, code, b, requestId),
            409 => new ConflictException(msg, status, code, b, requestId),
            423 => new ApprovalRequiredException(msg, status, code, b, requestId),
            429 => new RateLimitException(msg, status, code, b, requestId),
            >= 500 => new ServerException(msg, status, code, b, requestId),
            _ => new KavachException(msg, status, code, b, requestId),
        };
    }
}

public class KavachConnectionException(string m, Exception? inner = null) : KavachException(m, null, "connection_error", null, null, inner);
public class BadRequestException(string m, int? s, string? c, JsonNode? b, string? r) : KavachException(m, s, c, b, r);
public class AuthenticationException(string m, int? s, string? c, JsonNode? b, string? r) : KavachException(m, s, c, b, r);
public class NotFoundException(string m, int? s, string? c, JsonNode? b, string? r) : KavachException(m, s, c, b, r);
public class ConflictException(string m, int? s, string? c, JsonNode? b, string? r) : KavachException(m, s, c, b, r);
public class RateLimitException(string m, int? s, string? c, JsonNode? b, string? r) : KavachException(m, s, c, b, r);
public class ServerException(string m, int? s, string? c, JsonNode? b, string? r) : KavachException(m, s, c, b, r);

/// <summary>403, including a governance <c>policy_denied</c> (see <see cref="RuleId"/>).</summary>
public class PermissionDeniedException(string m, int? s, string? c, JsonNode? b, string? r) : KavachException(m, s, c, b, r)
{
    public string? RuleId => Str(Body?["rule_id"]);
}

/// <summary>423: a person must approve. Wait for <see cref="ApprovalId"/>, then repeat the call.</summary>
public class ApprovalRequiredException(string m, int? s, string? c, JsonNode? b, string? r) : KavachException(m, s, c, b, r)
{
    public string? ApprovalId => Str(Body?["approval_id"]);
}
