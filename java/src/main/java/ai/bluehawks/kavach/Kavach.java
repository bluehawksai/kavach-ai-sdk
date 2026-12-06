package ai.bluehawks.kavach;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.Consumer;
import java.util.function.Predicate;
import java.util.function.Supplier;

/**
 * Client for the Kavach public API (preview). Thread-safe.
 *
 * <pre>{@code
 * Kavach k = Kavach.builder().build(); // reads KAVACH_API_KEY
 * JsonNode run = k.agents().run(agentId, Kavach.task("Summarise yesterday's incidents"), null);
 * k.runs().events(run.get("run_id").asText(), null, ev -> { System.out.println(ev.get("type")); return true; });
 * }</pre>
 */
public final class Kavach {
    public static final String VERSION = "0.2.0";
    public static final String DEFAULT_BASE_URL = "https://api.bluehawks.ai/api/v1";
    static final ObjectMapper JSON = new ObjectMapper();
    private static final Set<Integer> RETRY_STATUS = Set.of(429, 502, 503, 504);
    private static final Set<String> STREAM_END = Set.of("run.completed", "run.failed", "run.cancelled", "run.approval.required");

    private final String baseUrl;
    private final CredentialProvider credentials;
    private final int maxRetries;
    private final Duration timeout;
    private final HttpClient http;
    private final Supplier<String> traceparent;
    private final Consumer<RequestLog> logger;

    private Kavach(Builder b) {
        this.baseUrl = b.baseUrl.replaceAll("/+$", "");
        this.credentials = b.credentials != null ? b.credentials : CredentialProvider.apiKey(b.apiKey);
        this.maxRetries = b.maxRetries;
        this.timeout = b.timeout;
        this.http = b.http != null ? b.http : HttpClient.newBuilder().connectTimeout(b.connectTimeout).build();
        this.traceparent = b.traceparent;
        this.logger = b.logger;
    }

    /** What the debug hook sees: never headers or bodies. {@code status} is 0 when no response arrived. */
    public static final class RequestLog {
        public final String method, path;
        public final int status, attempt;
        public final Duration duration;
        RequestLog(String method, String path, int status, Duration duration, int attempt) {
            this.method = method; this.path = path; this.status = status; this.duration = duration; this.attempt = attempt;
        }
        @Override public String toString() { return method + " " + path + " -> " + status + " in " + duration.toMillis() + "ms"; }
    }

    /** A fresh W3C traceparent: version 00, random trace and span ids, sampled. */
    public static String newTraceparent() {
        ThreadLocalRandom r = ThreadLocalRandom.current();
        return String.format("00-%016x%016x-%016x-01", r.nextLong() | 1, r.nextLong(), r.nextLong() | 1);
    }

    public static Builder builder() { return new Builder(); }

    public static final class Builder {
        private String apiKey = System.getenv("KAVACH_API_KEY");
        private String baseUrl = System.getenv("KAVACH_BASE_URL") != null ? System.getenv("KAVACH_BASE_URL") : DEFAULT_BASE_URL;
        private int maxRetries = 3;
        private Duration timeout = Duration.ofSeconds(120);
        private HttpClient http;
        private Duration connectTimeout = Duration.ofSeconds(30);
        private CredentialProvider credentials;
        private Supplier<String> traceparent;
        private Consumer<RequestLog> logger;

        public Builder apiKey(String k) { this.apiKey = k; return this; }
        /** Replaces the API key, e.g. with {@link ClientCredentials}. */
        public Builder credentials(CredentialProvider p) { this.credentials = p; return this; }
        /** Connect timeout of the default HTTP client (default 30 s). */
        public Builder connectTimeout(Duration d) { this.connectTimeout = d; return this; }
        /** Returns the W3C traceparent per request; null sends a fresh one. */
        public Builder traceparent(Supplier<String> s) { this.traceparent = s; return this; }
        /** Debug hook: method, path, status and duration of each attempt. Never headers or bodies. */
        public Builder logger(Consumer<RequestLog> l) { this.logger = l; return this; }
        public Builder baseUrl(String u) { this.baseUrl = u; return this; }
        public Builder maxRetries(int n) { this.maxRetries = n; return this; }
        /** Per-request timeout. A run executes synchronously, so keep it generous. */
        public Builder timeout(Duration d) { this.timeout = d; return this; }
        /** Your own client: proxy, TLS (SSLContext) and connect timeout live there. */
        public Builder httpClient(HttpClient h) { this.http = h; return this; }

        public Kavach build() {
            if (credentials == null && (apiKey == null || apiKey.isEmpty()))
                throw new KavachException("no API key: call apiKey() or set KAVACH_API_KEY", null, "missing_api_key", null, null);
            return new Kavach(this);
        }
    }

    /** A run body with just a task. Add model, max_steps, retry_of_run_id… with {@code .put}. */
    public static ObjectNode task(String task) { return JSON.createObjectNode().put("task", task); }

    /**
     * Every item of a cursor-paged list, following {@code nextCursor} until it is null; an empty page
     * is not the end. {@code page} fetches one page for a cursor (null first):
     * {@code Kavach.paginate(c -> k.projects().list(100, c))}. Pages are fetched as the iterator advances.
     */
    public static <T> Iterable<T> paginate(java.util.function.Function<String, Models.ListEnvelope<T>> page) {
        return paginate(page, p -> p.items, p -> p.nextCursor);
    }

    /** {@link #paginate(java.util.function.Function)} for any page shape, e.g. {@code WorkflowList} (items {@code p -> p.workflows}). */
    public static <P, T> Iterable<T> paginate(java.util.function.Function<String, P> page, java.util.function.Function<P, List<T>> items,
                                              java.util.function.Function<P, String> next) {
        return () -> new java.util.Iterator<T>() {
            private java.util.Iterator<T> cur = java.util.Collections.emptyIterator();
            private String cursor;
            private boolean last;

            @Override public boolean hasNext() {
                while (!cur.hasNext() && !last) {
                    P p = page.apply(cursor);
                    List<T> got = items.apply(p);
                    cur = got == null ? java.util.Collections.emptyIterator() : got.iterator();
                    cursor = next.apply(p);
                    last = cursor == null || cursor.isEmpty();
                }
                return cur.hasNext();
            }

            @Override public T next() {
                if (!hasNext()) throw new java.util.NoSuchElementException();
                return cur.next();
            }
        };
    }

    /** {@link #verifyWebhookSignature(String, String, byte[], Duration, Instant)} with a 300 s tolerance and the clock. */
    public static void verifyWebhookSignature(String secret, String header, byte[] rawBody) {
        verifyWebhookSignature(secret, header, rawBody, Duration.ofSeconds(300), Instant.now());
    }

    /**
     * Verifies {@code X-Kavach-Signature: t=<unix>,v1=<hex>[,v1=<hex>...]}: HMAC-SHA256 of
     * {@code "<t>." + rawBody} under the webhook's secret, compared in constant time; any v1 may match.
     * {@code t} must be within {@code tolerance} of {@code now}. Pass the body exactly as received.
     * Throws {@link KavachException} with code {@code invalid_signature_header},
     * {@code timestamp_out_of_tolerance} or {@code signature_mismatch}.
     */
    public static void verifyWebhookSignature(String secret, String header, byte[] rawBody, Duration tolerance, Instant now) {
        Long t = null;
        List<String> sigs = new java.util.ArrayList<>();
        for (String part : header.split(",")) {
            String[] kv = part.trim().split("=", 2);
            if (kv.length < 2) continue;
            if (kv[0].equals("t") && kv[1].matches("\\d{1,18}")) t = Long.parseLong(kv[1]);
            else if (kv[0].equals("v1")) sigs.add(kv[1]);
        }
        if (t == null || sigs.isEmpty()) throw new KavachException("malformed X-Kavach-Signature header", null, "invalid_signature_header", null, null);
        if (Math.abs(now.getEpochSecond() - t) > tolerance.getSeconds())
            throw new KavachException("webhook timestamp outside the tolerance", null, "timestamp_out_of_tolerance", null, null);
        byte[] want;
        try {
            javax.crypto.Mac mac = javax.crypto.Mac.getInstance("HmacSHA256");
            mac.init(new javax.crypto.spec.SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            mac.update((t + ".").getBytes(StandardCharsets.UTF_8));
            want = mac.doFinal(rawBody);
        } catch (java.security.GeneralSecurityException e) {
            throw new IllegalStateException("HmacSHA256 unavailable", e);
        }
        for (String s : sigs) {
            if (s.length() != 64 || !s.matches("[0-9a-fA-F]+")) continue;
            byte[] got = new byte[32];
            for (int i = 0; i < 32; i++) got[i] = (byte) Integer.parseInt(s.substring(2 * i, 2 * i + 2), 16);
            if (java.security.MessageDigest.isEqual(got, want)) return;
        }
        throw new KavachException("no webhook signature matched", null, "signature_mismatch", null, null);
    }

    // ── transport ──────────────────────────────────────────────────────────

    /** Call any endpoint and return parsed JSON. Use for operations not wrapped yet. */
    public JsonNode request(String method, String path, Map<String, ?> query, Object body, String idempotencyKey) {
        HttpResponse<InputStream> res = send(method, path, query, body, idempotencyKey == null ? Map.of() : Map.of("Idempotency-Key", idempotencyKey), false);
        try (InputStream in = res.body()) {
            byte[] raw = in.readAllBytes();
            return raw.length == 0 ? JSON.createObjectNode() : JSON.readTree(raw);
        } catch (IOException e) {
            throw new KavachException.Connection("reading the response failed: " + e.getMessage());
        }
    }

    private HttpResponse<InputStream> send(String method, String path, Map<String, ?> query, Object body, Map<String, String> headers, boolean stream) {
        StringBuilder url = new StringBuilder(baseUrl).append(path);
        if (query != null && !query.isEmpty()) {
            String sep = "?";
            for (Map.Entry<String, ?> e : query.entrySet()) {
                if (e.getValue() == null) continue;
                url.append(sep).append(enc(e.getKey())).append('=').append(enc(String.valueOf(e.getValue())));
                sep = "&";
            }
        }
        byte[] payload;
        try {
            payload = body == null ? null : JSON.writeValueAsBytes(body);
        } catch (IOException e) {
            throw new IllegalArgumentException("body is not serialisable", e);
        }
        // Retrying is safe only when a repeat cannot cause a second effect.
        boolean retryable = method.equals("GET") || headers.containsKey("Idempotency-Key");
        String tp = traceparent != null ? traceparent.get() : null;
        if (tp == null || tp.isEmpty()) tp = newTraceparent();
        String token = credentials.token(false);
        boolean refreshed = false;
        for (int attempt = 0; ; attempt++) {
            HttpRequest.Builder rb = HttpRequest.newBuilder(URI.create(url.toString()))
                    .header("Authorization", "Bearer " + token)
                    .header("traceparent", tp)
                    .header("Accept", "application/json")
                    .header("User-Agent", "kavach-sdk-java/" + VERSION)
                    .method(method, payload == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofByteArray(payload));
            if (!stream) rb.timeout(timeout);
            if (payload != null) rb.header("Content-Type", "application/json");
            headers.forEach(rb::header);
            HttpResponse<InputStream> res;
            long started = System.nanoTime();
            try {
                res = http.send(rb.build(), HttpResponse.BodyHandlers.ofInputStream());
                log(method, path, res.statusCode(), started, attempt);
            } catch (IOException e) {
                log(method, path, 0, started, attempt);
                if (retryable && attempt < maxRetries) { sleep(backoff(attempt)); continue; }
                throw new KavachException.Connection("request failed: " + e.getMessage());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new KavachException.Connection("interrupted");
            }
            int status = res.statusCode();
            if (status < 300) return res;
            // A 401 executed nothing: refresh the credential once and repeat.
            if (status == 401 && !refreshed) {
                refreshed = true;
                String fresh = credentials.token(true);
                if (!fresh.equals(token)) {
                    try { res.body().close(); } catch (IOException ignored) { }
                    token = fresh; attempt--; continue;
                }
            }
            JsonNode errBody;
            try (InputStream in = res.body()) {
                byte[] raw = in.readAllBytes();
                errBody = raw.length == 0 ? JSON.createObjectNode() : JSON.readTree(raw);
            } catch (IOException e) {
                errBody = JSON.createObjectNode();
            }
            KavachException err = KavachException.from(status, errBody, res.headers().firstValue("x-request-id").orElse(null));
            boolean inProgress = status == 409 && "idempotency_key_in_progress".equals(err.code());
            if (retryable && attempt < maxRetries && (RETRY_STATUS.contains(status) || inProgress)) {
                long wait = res.headers().firstValue("retry-after").map(Kavach::parseLong).orElse(-1L);
                sleep(wait >= 0 ? wait * 1000 : backoff(attempt));
                continue;
            }
            throw err;
        }
    }

    private void log(String method, String path, int status, long started, int attempt) {
        if (logger != null) logger.accept(new RequestLog(method, path, status, Duration.ofNanos(System.nanoTime() - started), attempt));
    }

    private static long parseLong(String s) { try { return Long.parseLong(s.trim()); } catch (NumberFormatException e) { return -1; } }
    private static long backoff(int attempt) { return (long) (Math.min(8000, 500 * Math.pow(2, attempt)) * (0.5 + ThreadLocalRandom.current().nextDouble() / 2)); }
    private static void sleep(long ms) {
        try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new KavachException.Connection("interrupted"); }
    }
    static String enc(String s) { return URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20"); }

    JsonNode get(String path) { return request("GET", path, null, null, null); }
    JsonNode get(String path, Map<String, ?> q) { return request("GET", path, q, null, null); }
    JsonNode post(String path, Object body, String key) { return request("POST", path, null, body == null ? JSON.createObjectNode() : body, key); }

    static Map<String, Object> cursor(Integer limit, String cursor) {
        Map<String, Object> q = new LinkedHashMap<>();
        q.put("limit", limit);
        q.put("cursor", cursor);
        return q;
    }

    static Map<String, Object> page(Integer limit, Integer offset) {
        Map<String, Object> q = new LinkedHashMap<>();
        q.put("limit", limit);
        q.put("offset", offset);
        return q;
    }

    // ── resources ─────────────────────────────────────────────────────────

    public Health health() { return new Health(); }
    public Capabilities capabilities() { return new Capabilities(); }
    public Agents agents() { return new Agents(); }
    public Runs runs() { return new Runs(); }
    public Artifacts artifacts() { return new Artifacts(); }
    public Projects projects() { return new Projects(); }
    public Governance governance() { return new Governance(); }
    public OrgMemory orgMemory() { return new OrgMemory(); }
    public MyAgentMemories myAgentMemories() { return new MyAgentMemories(); }
    /** {@code {"servers": [...]}} for one project (MCP servers belong to a project). */
    public Models.McpServerList listMcpServers(String projectId) { return Models.as(get("/mcp-servers", Map.of("project_id", projectId)), Models.McpServerList.class); }
    public A2ui a2ui() { return new A2ui(); }
    public Webhooks webhooks() { return new Webhooks(); }
    public Models.ListEnvelope<Models.DomainEvent> eventsSnapshot() { return Models.list(Kavach.this.get("/events/stream"), Models.DomainEvent.class); }
    public Models.ListEnvelope<Models.DomainEvent> eventsSnapshot(Integer limit, String cursor) { return Models.list(Kavach.this.get("/events/stream", cursor(limit, cursor)), Models.DomainEvent.class); }

    public final class Health {
        public Models.Health get() { return Models.as(Kavach.this.get("/health"), Models.Health.class); }
        public Models.HealthLive live() { return Models.as(Kavach.this.get("/health/live"), Models.HealthLive.class); }
        public Models.HealthReady ready() { return Models.as(Kavach.this.get("/health/ready"), Models.HealthReady.class); }
    }

    public final class Capabilities {
        public Models.CapabilityCatalog catalog() { return Models.as(Kavach.this.get("/capability-catalog"), Models.CapabilityCatalog.class); }
        public Models.ListEnvelope<Models.Capability> list() { return Models.list(Kavach.this.get("/capabilities"), Models.Capability.class); }
        /** One page: {@code cursor} is the previous page's {@code nextCursor} (null for the first). */
        public Models.ListEnvelope<Models.Capability> list(Integer limit, String cursor) { return Models.list(Kavach.this.get("/capabilities", cursor(limit, cursor)), Models.Capability.class); }
        public Models.Capability get(String id) { return Models.as(Kavach.this.get("/capabilities/" + enc(id)), Models.Capability.class); }
    }

    public final class Agents {
        public Models.ListEnvelope<Models.Agent> list() { return Models.list(Kavach.this.get("/agents"), Models.Agent.class); }
        /** Filters: project_id, runnable. */
        public Models.ListEnvelope<Models.Agent> list(Map<String, ?> filters) { return Models.list(Kavach.this.get("/agents", filters), Models.Agent.class); }
        public Models.Agent get(String id) { return Models.as(Kavach.this.get("/agents/" + enc(id)), Models.Agent.class); }
        public Models.ListEnvelope<Models.AgentVersion> versions(String id) { return Models.list(Kavach.this.get("/agents/" + enc(id) + "/versions"), Models.AgentVersion.class); }
        public Models.ListEnvelope<Models.AgentVersion> versions(String id, Integer limit, String cursor) { return Models.list(Kavach.this.get("/agents/" + enc(id) + "/versions", cursor(limit, cursor)), Models.AgentVersion.class); }
        public Models.ListEnvelope<JsonNode> activity(String id) { return Models.list(Kavach.this.get("/agents/" + enc(id) + "/activity"), JsonNode.class); }
        public Models.ListEnvelope<JsonNode> activity(String id, Integer limit, String cursor) { return Models.list(Kavach.this.get("/agents/" + enc(id) + "/activity", cursor(limit, cursor)), JsonNode.class); }
        public Models.AgentStats stats(String id) { return Models.as(Kavach.this.get("/agents/" + enc(id) + "/stats"), Models.AgentStats.class); }
        /** Pages with limit and skip. */
        public Models.ListEnvelope<Models.AgentMemory> memory(String id, Integer limit, Integer skip) { return memory(id, limit, skip, null); }
        /** Pages with limit and skip. Filters (may be null): aspect, memory_type, project_id. */
        public Models.ListEnvelope<Models.AgentMemory> memory(String id, Integer limit, Integer skip, Map<String, ?> filters) {
            Map<String, Object> q = new LinkedHashMap<>();
            if (filters != null) q.putAll(filters);
            q.put("limit", limit);
            q.put("skip", skip);
            return Models.list(Kavach.this.get("/agents/" + enc(id) + "/memory", q), Models.AgentMemory.class);
        }
        public Models.ListEnvelope<Models.RuntimeTool> runtimeTools() { return Models.list(Kavach.this.get("/agents/runtime-tools"), Models.RuntimeTool.class); }

        /**
         * Run the agent's live, evaluated release; blocks until the run ends. Retries reuse one
         * Idempotency-Key (generated when {@code null}), so they never start a second run.
         * Throws {@link KavachException.ApprovalRequired} when policy needs a person: wait with
         * {@code governance().waitForApproval(e.approvalId(), …)} and call again with the same task.
         */
        public Models.RunResult run(String agentId, ObjectNode body, String idempotencyKey) {
            return Models.as(post("/agents/" + enc(agentId) + "/run", body, idempotencyKey != null ? idempotencyKey : UUID.randomUUID().toString()), Models.RunResult.class);
        }
    }

    public final class Runs {
        /** {@code filters} are extra query parameters the server accepts (may be null). */
        public Models.ListEnvelope<Models.RunSummary> list(Integer limit, Integer offset, Map<String, ?> filters) {
            Map<String, Object> q = page(limit, offset);
            if (filters != null) q.putAll(filters);
            return Models.list(Kavach.this.get("/runs", q), Models.RunSummary.class);
        }
        public Models.Run get(String id) { return Models.as(Kavach.this.get("/runs/" + enc(id)), Models.Run.class); }
        public Models.RunTrace trace(String id) { return Models.as(Kavach.this.get("/agent-ops/operations/runs/" + enc(id) + "/trace"), Models.RunTrace.class); }
        /** Ask an executing run to stop; {@code run.cancelled} on the event stream confirms it. */
        public Models.CancelResult cancel(String id) { return Models.as(post("/runs/" + enc(id) + "/cancel", null, null), Models.CancelResult.class); }
        public Models.BrainContext brainContext(String id) { return Models.as(Kavach.this.get("/runs/" + enc(id) + "/brain-context"), Models.BrainContext.class); }

        /**
         * Stream a run's events into {@code onEvent} (return false to stop). Reconnects with
         * Last-Event-ID after a dropped connection and returns after a terminal event
         * (completed, failed, cancelled) or {@code run.approval.required}.
         */
        private boolean runFinished(String runId) {
            try {
                String st = Kavach.this.get("/runs/" + enc(runId)).path("status").asText("").toUpperCase(java.util.Locale.ROOT);
                return st.equals("COMPLETED") || st.equals("FAILED") || st.equals("ABORTED") || st.equals("GOVERNANCE_FAILED");
            } catch (KavachException e) {
                return false;
            }
        }

        public void events(String runId, Long lastEventId, Predicate<Models.RunEvent> onEvent) {
            String last = lastEventId == null ? null : lastEventId.toString();
            int failures = 0;
            while (true) {
                Map<String, String> h = new LinkedHashMap<>();
                h.put("Accept", "text/event-stream");
                if (last != null) h.put("Last-Event-ID", last);
                HttpResponse<InputStream> res;
                try {
                    res = send("GET", "/runs/" + enc(runId) + "/events", null, null, h, true);
                } catch (KavachException.Connection e) {
                    if (failures++ < maxRetries) { sleep(backoff(failures)); continue; }
                    throw e;
                }
                try (BufferedReader r = new BufferedReader(new InputStreamReader(res.body(), StandardCharsets.UTF_8))) {
                    String line, id = null, event = null;
                    StringBuilder data = null;
                    read:
                    while ((line = r.readLine()) != null) {
                        if (line.isEmpty()) {
                            if (data != null && "error".equals(event)) {
                                JsonNode f = JSON.readTree(data.toString());
                                if (!f.path("retryable").asBoolean(false))
                                    throw new KavachException(f.path("message").asText("event stream error"), null, f.path("code").asText(null), f, null);
                                break read; // reconnect from the last event
                            }
                            if (data != null) {
                                JsonNode ev = JSON.readTree(data.toString());
                                if (id != null) last = id;
                                failures = 0;
                                if (!onEvent.test(Models.as(ev, Models.RunEvent.class)) || STREAM_END.contains(ev.path("type").asText())) return;
                            }
                            id = null;
                            event = null;
                            data = null;
                        } else if (!line.startsWith(":")) {
                            int i = line.indexOf(':');
                            String field = i < 0 ? line : line.substring(0, i);
                            String val = i < 0 ? "" : line.substring(i + 1);
                            if (val.startsWith(" ")) val = val.substring(1);
                            if (field.equals("data")) data = data == null ? new StringBuilder(val) : data.append('\n').append(val);
                            else if (field.equals("id")) id = val;
                            else if (field.equals("event")) event = val;
                        }
                    }
                    // Ended without a terminal event: a run that finished before emitting one never will.
                    if (runFinished(runId)) return;
                } catch (IOException e) {
                    if (failures++ >= maxRetries) throw new KavachException.Connection("event stream failed: " + e.getMessage());
                }
                // The server ends an idle stream after a while; reconnect from the last event.
                sleep(backoff(failures));
            }
        }
    }

    public final class Artifacts {
        public Models.ListEnvelope<Models.ArtifactSummary> list(Integer limit, Integer offset) { return Models.list(Kavach.this.get("/artifacts", page(limit, offset)), Models.ArtifactSummary.class); }
        /** Filters: project_id, run_id. */
        public Models.ListEnvelope<Models.ArtifactSummary> list(Integer limit, Integer offset, Map<String, ?> filters) {
            Map<String, Object> q = page(limit, offset);
            q.putAll(filters);
            return Models.list(Kavach.this.get("/artifacts", q), Models.ArtifactSummary.class);
        }
        public Models.Artifact get(String id) { return Models.as(Kavach.this.get("/artifacts/" + enc(id)), Models.Artifact.class); }
        public byte[] content(String id) {
            try (InputStream in = send("GET", "/artifacts/" + enc(id) + "/content", null, null, Map.of(), false).body()) {
                return in.readAllBytes();
            } catch (IOException e) {
                throw new KavachException.Connection("reading the artifact failed: " + e.getMessage());
            }
        }
    }

    public final class Projects {
        public Models.ListEnvelope<Models.Project> list() { return Models.list(Kavach.this.get("/projects"), Models.Project.class); }
        public Models.ListEnvelope<Models.Project> list(Integer limit, String cursor) { return Models.list(Kavach.this.get("/projects", cursor(limit, cursor)), Models.Project.class); }
        public Models.Project get(String id) { return Models.as(Kavach.this.get("/projects/" + enc(id)), Models.Project.class); }
    }

    public final class Governance {
        public Models.ListEnvelope<Models.Approval> listApprovals() { return Models.list(Kavach.this.get("/governance/approvals"), Models.Approval.class); }
        public Models.ListEnvelope<Models.Approval> listApprovals(Integer limit, String cursor) { return Models.list(Kavach.this.get("/governance/approvals", cursor(limit, cursor)), Models.Approval.class); }
        public Models.ApprovalDetail getApproval(String id) { return Models.as(Kavach.this.get("/governance/approvals/" + enc(id)), Models.ApprovalDetail.class); }
        /** Just the decision state. Readable by the person who asked, or an auditor. */
        public Models.ApprovalStatus approvalStatus(String id) { return Models.as(Kavach.this.get("/governance/approvals/" + enc(id) + "/status"), Models.ApprovalStatus.class); }
        /** Approve or deny ({@code "approved"} / {@code "denied"}). Needs an approver's role. */
        public Models.Approval decide(String id, String decision, String reason) {
            ObjectNode b = JSON.createObjectNode().put("decision", decision);
            if (reason != null) b.put("reason", reason);
            return Models.as(post("/governance/approvals/" + enc(id), b, null), Models.Approval.class);
        }
        /** Poll the approval's status until it leaves {@code pending}. */
        public Models.ApprovalStatus waitForApproval(String id, Duration interval, Duration timeout) {
            Instant deadline = Instant.now().plus(timeout);
            while (true) {
                Models.ApprovalStatus a = approvalStatus(id);
                if (!"pending".equals(a.status)) return a;
                if (Instant.now().isAfter(deadline)) throw new KavachException("timed out waiting for approval", null, "approval_wait_timeout", Models.MAPPER.valueToTree(a), null);
                sleep(interval.toMillis());
            }
        }
        public Models.ListEnvelope<Models.Policy> listPolicies() { return Models.list(Kavach.this.get("/governance/policies"), Models.Policy.class); }
        public Models.ListEnvelope<Models.Policy> listPolicies(Integer limit, String cursor) { return Models.list(Kavach.this.get("/governance/policies", cursor(limit, cursor)), Models.Policy.class); }
        public Models.ListEnvelope<Models.ApprovalRule> listApprovalRules() { return Models.list(Kavach.this.get("/governance/approval-rules"), Models.ApprovalRule.class); }
        public Models.ListEnvelope<Models.ApprovalRule> listApprovalRules(Integer limit, String cursor) { return Models.list(Kavach.this.get("/governance/approval-rules", cursor(limit, cursor)), Models.ApprovalRule.class); }
        public List<Models.Consent> myConsents() { return Models.array(Kavach.this.get("/governance/consents/me"), Models.Consent.class); }
        public JsonNode complianceReport() { return Kavach.this.get("/governance/compliance-report"); }
    }

    public final class OrgMemory {
        public Models.ListEnvelope<Models.OrgMemoryEntry> list() { return Models.list(Kavach.this.get("/org-memory"), Models.OrgMemoryEntry.class); }
        public Models.ListEnvelope<Models.OrgMemoryEntry> list(Integer limit, String cursor) { return Models.list(Kavach.this.get("/org-memory", cursor(limit, cursor)), Models.OrgMemoryEntry.class); }
        public Models.OrgMemoryEntry get(String id) { return Models.as(Kavach.this.get("/org-memory/" + enc(id)), Models.OrgMemoryEntry.class); }
        public Models.ListEnvelope<Models.OrgMemoryEntry> pending() { return Models.list(Kavach.this.get("/org-memory/pending"), Models.OrgMemoryEntry.class); }
        public Models.ListEnvelope<Models.OrgMemoryEntry> pending(Integer limit, String cursor) { return Models.list(Kavach.this.get("/org-memory/pending", cursor(limit, cursor)), Models.OrgMemoryEntry.class); }
        /** Propose an entry; an org admin decides. */
        public Models.OrgMemoryEntry propose(Object body, String idempotencyKey) { return Models.as(post("/org-memory", body, idempotencyKey), Models.OrgMemoryEntry.class); }
    }

    public final class MyAgentMemories {
        public Models.ListEnvelope<Models.MyAgentMemory> list() { return Models.list(Kavach.this.get("/me/agent-memories"), Models.MyAgentMemory.class); }
        /** {@code status} may be null. */
        public Models.ListEnvelope<Models.MyAgentMemory> list(String status, Integer limit, String cursor) {
            Map<String, Object> q = cursor(limit, cursor);
            q.put("status", status);
            return Models.list(Kavach.this.get("/me/agent-memories", q), Models.MyAgentMemory.class);
        }
        public Models.MemoryActionResult forget(String id) { return Models.as(post("/me/agent-memories/" + enc(id) + "/forget", null, null), Models.MemoryActionResult.class); }
        public Models.MemoryActionResult keep(String id) { return Models.as(post("/me/agent-memories/" + enc(id) + "/keep", null, null), Models.MemoryActionResult.class); }
        public Models.MemoryActionResult restore(String id) { return Models.as(post("/me/agent-memories/" + enc(id) + "/restore", null, null), Models.MemoryActionResult.class); }
    }

    public final class A2ui {
        public Models.A2uiCatalog catalog() { return Models.as(Kavach.this.get("/a2ui/catalog"), Models.A2uiCatalog.class); }
        public JsonNode interact(Object body, String idempotencyKey) { return post("/a2ui/interactions", body, idempotencyKey); }
    }

    public final class Webhooks {
        public Models.ListEnvelope<Models.Webhook> list() { return Models.list(Kavach.this.get("/webhooks"), Models.Webhook.class); }
        public Models.ListEnvelope<Models.Webhook> list(Integer limit, String cursor) { return Models.list(Kavach.this.get("/webhooks", cursor(limit, cursor)), Models.Webhook.class); }
        public Models.Webhook get(String id) { return Models.as(Kavach.this.get("/webhooks/" + enc(id)), Models.Webhook.class); }
        /** Create an inbound trigger webhook. Its secret is returned once, in this response. */
        public Models.WebhookCreated create(Object body, String idempotencyKey) { return Models.as(post("/webhooks", body, idempotencyKey), Models.WebhookCreated.class); }
        /** Issue a new signing secret, returned once. Not retried: a repeat would rotate again. */
        public Models.WebhookSecret rotateSecret(String id) { return Models.as(post("/webhooks/" + enc(id) + "/rotate-secret", null, null), Models.WebhookSecret.class); }
        public Models.ListEnvelope<Models.WebhookDelivery> listDeliveries(String id) { return Models.list(Kavach.this.get("/webhooks/" + enc(id) + "/deliveries"), Models.WebhookDelivery.class); }
    }

    public Workflows workflows() { return new Workflows(); }
    public WorkflowRuns workflowRuns() { return new WorkflowRuns(); }
    public Departments departments() { return new Departments(); }
    public Brain brain() { return new Brain(); }
    public ApiKeys apiKeys() { return new ApiKeys(); }
    public ServiceGrants serviceGrants() { return new ServiceGrants(); }
    public Mcp mcp() { return new Mcp(); }
    /** The organisation's configured models. */
    public Models.ListEnvelope<Models.ModelConfig> listModels(Integer limit, String cursor) { return Models.list(get("/llm-configs", cursor(limit, cursor)), Models.ModelConfig.class); }
    public ModelFactory modelFactory() { return new ModelFactory(); }
    public Creative creative() { return new Creative(); }

    private static String orKey(String key) { return key != null ? key : UUID.randomUUID().toString(); }

    private byte[] bytes(String path) {
        try (InputStream in = send("GET", path, null, null, Map.of(), false).body()) {
            return in.readAllBytes();
        } catch (IOException e) {
            throw new KavachException.Connection("reading the response failed: " + e.getMessage());
        }
    }

    /** Tools of an approved MCP server, through Kavach's governed gateway. */
    public final class Mcp {
        /** A page of the server's tools. Filters: project_id, query, tool_name, offset (the previous page's next_offset). */
        public Models.McpToolDiscovery discoverTools(String serverId, Map<String, ?> filters) {
            return Models.as(Kavach.this.get("/mcp-servers/" + enc(serverId) + "/tools", filters), Models.McpToolDiscovery.class);
        }
        /**
         * Call one tool (body: project_id, tool_name, schema_digest from discovery, arguments?). Never retried:
         * a repeat could act twice. Throws {@link KavachException.ApprovalRequired} when policy needs a person.
         */
        public Models.McpToolCallResult callTool(String serverId, Object body) {
            return Models.as(post("/mcp-servers/" + enc(serverId) + "/tools/call", body, null), Models.McpToolCallResult.class);
        }
    }

    /** Trained adapters, their evaluations and promotion gates, and training jobs. */
    public final class ModelFactory {
        public Models.AdapterList listAdapters(Integer limit, String cursor) { return Models.as(Kavach.this.get("/keel/factory/adapters", cursor(limit, cursor)), Models.AdapterList.class); }
        public Models.Adapter getAdapter(String id) { return Models.as(Kavach.this.get("/keel/factory/adapters/" + enc(id)), Models.Adapter.class); }
        public Models.ListEnvelope<Models.AdapterEvaluation> adapterEvaluations(String id) { return Models.list(Kavach.this.get("/keel/factory/adapters/" + enc(id) + "/history"), Models.AdapterEvaluation.class); }
        public Models.AdapterEvaluationStatus adapterEvaluationStatus(String id) { return Models.as(Kavach.this.get("/keel/factory/adapters/" + enc(id) + "/eval"), Models.AdapterEvaluationStatus.class); }
        /** The promotion gates for {@code target} (candidate or promoted; null means promoted). */
        public Models.AdapterGates adapterGates(String id, String target) {
            Map<String, Object> q = new LinkedHashMap<>();
            q.put("target", target);
            return Models.as(Kavach.this.get("/keel/factory/adapters/" + enc(id) + "/gates", q), Models.AdapterGates.class);
        }
        /** Org admin. Promotes when the gates pass; promoting a promoted adapter is 409. Not retried. */
        public Models.AdapterPromotion promoteAdapter(String id, String target) {
            ObjectNode body = JSON.createObjectNode();
            if (target != null) body.put("target", target);
            return Models.as(post("/keel/factory/adapters/" + enc(id) + "/promote", body, null), Models.AdapterPromotion.class);
        }
        /** Org admin. Ends an active canary; a repeat changes nothing. {@code reason} may be null. */
        public Models.CanaryRollback rollbackCanary(String id, String reason) {
            ObjectNode body = JSON.createObjectNode();
            if (reason != null) body.put("reason", reason);
            return Models.as(post("/keel/canaries/" + enc(id) + "/rollback", body, null), Models.CanaryRollback.class);
        }
        public Models.ListEnvelope<Models.TrainingJob> listJobs(Integer limit, String cursor) { return Models.list(Kavach.this.get("/keel/factory/jobs", cursor(limit, cursor)), Models.TrainingJob.class); }
        public Models.TrainingJob getJob(String id) { return Models.as(Kavach.this.get("/keel/factory/jobs/" + enc(id)), Models.TrainingJob.class); }
    }

    /** Creative graphs, their governed executions and output assets. */
    public final class Creative {
        public Models.CreativeNodeCatalog nodes() { return Models.as(Kavach.this.get("/creative/nodes"), Models.CreativeNodeCatalog.class); }
        /** Compile a document (body: document, e.g. a ComfyUI export) without saving it. */
        public Models.CreativeGraphCompiled compileGraph(Object body) { return Models.as(post("/creative/graphs/compile", body, null), Models.CreativeGraphCompiled.class); }
        /** Save a document as a graph (body: project_id, name, document). */
        public Models.CreativeGraphImported importGraph(Object body) { return Models.as(post("/creative/graphs", body, null), Models.CreativeGraphImported.class); }
        public Models.ListEnvelope<Models.CreativeGraphSummary> listGraphs(String projectId, Integer limit, String cursor) {
            Map<String, Object> q = cursor(limit, cursor);
            q.put("project_id", projectId);
            return Models.list(Kavach.this.get("/creative/graphs", q), Models.CreativeGraphSummary.class);
        }
        public Models.CreativeGraph getGraph(String id) { return Models.as(Kavach.this.get("/creative/graphs/" + enc(id)), Models.CreativeGraph.class); }
        /**
         * Queue an execution of the graph ({@code body} may be null). Retries reuse one Idempotency-Key (generated
         * when null). Throws {@link KavachException.ApprovalRequired} (423) or a 403 {@code policy_denied}, as {@code agents().run} does.
         */
        public Models.CreativeExecutionSubmitted submitExecution(String graphId, Object body, String idempotencyKey) {
            return Models.as(post("/creative/graphs/" + enc(graphId) + "/executions", body, orKey(idempotencyKey)), Models.CreativeExecutionSubmitted.class);
        }
        /** Filters: project_id (required), graph_id, status, limit, cursor. */
        public Models.ListEnvelope<Models.CreativeExecutionSummary> listExecutions(Map<String, ?> filters) {
            return Models.list(Kavach.this.get("/creative/executions", filters), Models.CreativeExecutionSummary.class);
        }
        public Models.CreativeExecution getExecution(String id) { return Models.as(Kavach.this.get("/creative/executions/" + enc(id)), Models.CreativeExecution.class); }
        public Models.CreativeExecutionCancelResult cancelExecution(String id) {
            return Models.as(post("/creative/executions/" + enc(id) + "/cancel", null, null), Models.CreativeExecutionCancelResult.class);
        }
        /** The asset's bytes (image, audio or video, at most 16 MiB). */
        public byte[] assetContent(String id) { return bytes("/creative/assets/" + enc(id) + "/content"); }
    }

    /** Project-scoped grants for service identities (org admin). */
    public final class ServiceGrants {
        /** Filters: service_user_id, project_id (either may be null). */
        public Models.ListEnvelope<Models.ServiceGrant> list(String serviceUserId, String projectId) {
            Map<String, Object> q = new LinkedHashMap<>();
            q.put("service_user_id", serviceUserId);
            q.put("project_id", projectId);
            return Models.list(Kavach.this.get("/service-grants", q), Models.ServiceGrant.class);
        }
        /** Body: service_user_id, project_id, role (viewer|member), max_authority?, expires_at. A key is generated when null. */
        public Models.ServiceGrant create(Object body, String idempotencyKey) {
            return Models.as(post("/service-grants", body, idempotencyKey != null ? idempotencyKey : UUID.randomUUID().toString()), Models.ServiceGrant.class);
        }
        /** Idempotent: revoking a revoked grant answers its current state. */
        public Models.ServiceGrant revoke(String id) { return Models.as(post("/service-grants/" + enc(id) + "/revoke", null, null), Models.ServiceGrant.class); }
    }

    public final class Workflows {
        /** Workflow definitions you can reach, a page at a time. Filters: project_id, limit, cursor. */
        public Models.WorkflowList list(Map<String, ?> filters) { return Models.as(Kavach.this.get("/workflow_definitions", filters), Models.WorkflowList.class); }
        public Models.WorkflowDefinition get(String id) { return Models.as(Kavach.this.get("/workflow_definitions/" + enc(id)), Models.WorkflowDefinition.class); }
        /**
         * Start a run of the workflow's active version ({@code body}: task and/or input); returns its run id.
         * Retries reuse one Idempotency-Key (generated when {@code null}). Throws
         * {@link KavachException.ApprovalRequired} when policy needs a person, as {@code agents().run} does.
         */
        public Models.WorkflowRunStarted run(String id, Object body, String idempotencyKey) {
            return Models.as(post("/workflow_definitions/" + enc(id) + "/run", body, idempotencyKey != null ? idempotencyKey : UUID.randomUUID().toString()), Models.WorkflowRunStarted.class);
        }
        /** Create a workflow definition (body: name, stages, description?), a draft until a version is published. A key is generated when null. */
        public Models.WorkflowCreated create(Object body, String idempotencyKey) {
            return Models.as(post("/workflow_definitions", body, orKey(idempotencyKey)), Models.WorkflowCreated.class);
        }
        /** Replace the fields given. A key is generated when null. */
        public Models.WorkflowUpdated update(String id, Object body, String idempotencyKey) {
            return Models.as(request("PUT", "/workflow_definitions/" + enc(id), null, body, orKey(idempotencyKey)), Models.WorkflowUpdated.class);
        }
        /** Run the publish checks without publishing; a body with {@code stages} checks a draft (null checks the saved one). */
        public Models.WorkflowValidation validate(String id, Object body) {
            return Models.as(post("/workflow_definitions/" + enc(id) + "/validate", body, null), Models.WorkflowValidation.class);
        }
        public WorkflowVersions versions() { return new WorkflowVersions(); }
    }

    /** Immutable versions of a workflow definition. */
    public final class WorkflowVersions {
        /** Publish the saved definition (body: activate?, change_note?; null for defaults). A key is generated when null. */
        public Models.WorkflowVersionPublished publish(String workflowId, Object body, String idempotencyKey) {
            return Models.as(post("/workflow_definitions/" + enc(workflowId) + "/versions", body, orKey(idempotencyKey)), Models.WorkflowVersionPublished.class);
        }
        /** Versions, newest first; walk them with {@code Kavach.paginate(c -> versions().list(id, 100, c), p -> p.versions, p -> p.nextCursor)}. */
        public Models.WorkflowVersionList list(String workflowId, Integer limit, String cursor) {
            return Models.as(Kavach.this.get("/workflow_definitions/" + enc(workflowId) + "/versions", cursor(limit, cursor)), Models.WorkflowVersionList.class);
        }
        public Models.WorkflowVersion get(String workflowId, String versionId) {
            return Models.as(Kavach.this.get("/workflow_definitions/" + enc(workflowId) + "/versions/" + enc(versionId)), Models.WorkflowVersion.class);
        }
        /** Make a published version the one runs execute; {@code reason} may be null. A key is generated when null. */
        public Models.WorkflowVersionActivated activate(String workflowId, String versionId, String reason, String idempotencyKey) {
            ObjectNode body = JSON.createObjectNode();
            if (reason != null) body.put("reason", reason);
            return Models.as(post("/workflow_definitions/" + enc(workflowId) + "/versions/" + enc(versionId) + "/activate", body, orKey(idempotencyKey)), Models.WorkflowVersionActivated.class);
        }
    }

    public final class WorkflowRuns {
        /** Workflow runs, newest first, a page at a time. Filters: limit, cursor, workflow_id, status, project_id. */
        public Models.WorkflowRunList list(Map<String, ?> filters) { return Models.as(Kavach.this.get("/workflow_runs", filters), Models.WorkflowRunList.class); }
        public Models.WorkflowRun get(String id) { return Models.as(Kavach.this.get("/workflow_runs/" + enc(id)), Models.WorkflowRun.class); }
        /** Cancel a workflow run; {@code reason} may be null. */
        public Models.WorkflowRunCancelResult cancel(String id, String reason) {
            ObjectNode body = JSON.createObjectNode();
            if (reason != null) body.put("reason", reason);
            return Models.as(post("/workflow_runs/" + enc(id) + "/cancel", body, null), Models.WorkflowRunCancelResult.class);
        }
    }

    public final class Departments {
        public List<Models.Department> list(boolean includeArchived) {
            return Models.array(Kavach.this.get("/departments", includeArchived ? Map.of("include_archived", "true") : Map.of()), Models.Department.class);
        }
    }

    public final class Brain {
        /** The Brain context the resolver would give. Filters: user_id, project_id, agent_id, q, purpose. */
        public Models.BrainContextResolution context(Map<String, ?> filters) { return Models.as(Kavach.this.get("/brain-context", filters), Models.BrainContextResolution.class); }
    }

    public final class ApiKeys {
        /** Your organisation's API keys: metadata and status, never the secret. */
        public Models.ListEnvelope<Models.ApiKeySummary> list() { return Models.list(Kavach.this.get("/api-keys"), Models.ApiKeySummary.class); }
        public Models.ListEnvelope<Models.ApiKeySummary> list(Integer limit, String cursor) { return Models.list(Kavach.this.get("/api-keys", cursor(limit, cursor)), Models.ApiKeySummary.class); }
    }
}
