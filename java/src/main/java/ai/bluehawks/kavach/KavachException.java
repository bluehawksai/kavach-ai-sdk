package ai.bluehawks.kavach;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.NullNode;

/** Every non-2xx response, and every transport failure. Subclasses name the common cases. */
public class KavachException extends RuntimeException {
    private final Integer status;
    private final String code;
    private final JsonNode body;
    private final String requestId;

    public KavachException(String message, Integer status, String code, JsonNode body, String requestId) {
        super(message);
        this.status = status;
        this.code = code;
        this.body = body == null ? NullNode.getInstance() : body;
        this.requestId = requestId;
    }

    /** {@code null} for a transport failure. */
    public Integer status() { return status; }
    public String code() { return code; }
    public JsonNode body() { return body; }
    public String requestId() { return requestId; }

    public static class Connection extends KavachException { Connection(String m) { super(m, null, "connection_error", null, null); } }
    public static class BadRequest extends KavachException { BadRequest(String m, Integer s, String c, JsonNode b, String r) { super(m, s, c, b, r); } }
    public static class Authentication extends KavachException { Authentication(String m, Integer s, String c, JsonNode b, String r) { super(m, s, c, b, r); } }
    public static class NotFound extends KavachException { NotFound(String m, Integer s, String c, JsonNode b, String r) { super(m, s, c, b, r); } }
    public static class Conflict extends KavachException { Conflict(String m, Integer s, String c, JsonNode b, String r) { super(m, s, c, b, r); } }
    public static class RateLimit extends KavachException { RateLimit(String m, Integer s, String c, JsonNode b, String r) { super(m, s, c, b, r); } }
    public static class Server extends KavachException { Server(String m, Integer s, String c, JsonNode b, String r) { super(m, s, c, b, r); } }

    /** 403, including a governance {@code policy_denied} (see {@link #ruleId()}). */
    public static class PermissionDenied extends KavachException {
        PermissionDenied(String m, Integer s, String c, JsonNode b, String r) { super(m, s, c, b, r); }
        public String ruleId() { return body().path("rule_id").asText(null); }
    }

    /** 423: a person must approve. Wait for {@link #approvalId()}, then repeat the call. */
    public static class ApprovalRequired extends KavachException {
        ApprovalRequired(String m, Integer s, String c, JsonNode b, String r) { super(m, s, c, b, r); }
        public String approvalId() { return body().path("approval_id").asText(null); }
    }

    /** The server has three error shapes; read whichever is present. */
    static KavachException from(int status, JsonNode b, String requestId) {
        JsonNode e = b.path("error");
        String code = e.isObject() ? text(e, "code") : e.isTextual() ? e.asText() : null;
        if (code == null) code = text(b, "code");
        String msg = e.isObject() ? text(e, "message") : null;
        if (msg == null) msg = text(b, "message");
        if (msg == null) msg = text(b, "detail");
        if (msg == null) msg = "HTTP " + status;
        switch (status) {
            case 400: case 422: return new BadRequest(msg, status, code, b, requestId);
            case 401: return new Authentication(msg, status, code, b, requestId);
            case 403: return new PermissionDenied(msg, status, code, b, requestId);
            case 404: return new NotFound(msg, status, code, b, requestId);
            case 409: return new Conflict(msg, status, code, b, requestId);
            case 423: return new ApprovalRequired(msg, status, code, b, requestId);
            case 429: return new RateLimit(msg, status, code, b, requestId);
            default: return status >= 500 ? new Server(msg, status, code, b, requestId) : new KavachException(msg, status, code, b, requestId);
        }
    }

    private static String text(JsonNode n, String k) {
        JsonNode v = n.path(k);
        return v.isTextual() ? v.asText() : null;
    }
}
