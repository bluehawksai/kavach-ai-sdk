// Generates every SDK's typed response models from openapi.json (built from
// the Kavach public contract). Run: node spec/gen-models.mjs
// Models tolerate unknown fields and nulls, and keep what they do not name:
// TypeScript/Python models are the parsed JSON itself, Go keeps `Raw`, Rust,
// Java and .NET keep unknown fields in `extra` / `Extra`.
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const spec = JSON.parse(readFileSync(root + "spec/openapi.json"));

// Result model name per operation. For a list envelope it names the item.
const NAMES = {
  "health.health": "Health", "health.live": "HealthLive", "health.ready": "HealthReady",
  "capabilities.catalog": "CapabilityCatalog", "capabilities.list": "Capability", "capabilities.get": "Capability",
  "agents.list": "Agent", "agents.get": "Agent", "agents.versions": "AgentVersion", "agents.activity": "AgentActivity",
  "agents.stats": "AgentStats", "agents.memory": "AgentMemory", "agents.runtime_tools": "RuntimeTool",
  "agents.run": "RunResult", "runs.list": "RunSummary", "runs.get": "Run", "runs.cancel": "CancelResult",
  "runs.trace": "RunTrace", "runs.brain_context": "BrainContext", "runs.events": "RunEvent",
  "artifacts.list": "ArtifactSummary", "artifacts.get": "Artifact", "artifacts.content": "ArtifactContent",
  "projects.list": "Project", "projects.get": "Project",
  "governance.approvals.list": "Approval", "governance.approvals.get": "ApprovalDetail",
  "governance.approvals.status": "ApprovalStatus", "governance.approvals.decide": "Approval",
  "governance.policies.list": "Policy", "governance.approval_rules.list": "ApprovalRule",
  "governance.consents.me": "Consent", "governance.compliance_report": "ComplianceReport",
  "org_memory.list": "OrgMemoryEntry", "org_memory.get": "OrgMemoryEntry", "org_memory.pending": "OrgMemoryEntry",
  "org_memory.propose": "OrgMemoryEntry", "me.agent_memories.list": "MyAgentMemory",
  "me.agent_memories.forget": "MemoryActionResult", "me.agent_memories.keep": "MemoryActionResult",
  "me.agent_memories.restore": "MemoryActionResult", "mcp.servers.list": "McpServerList",
  "a2ui.catalog": "A2uiCatalog", "a2ui.interactions": "A2uiInteractionResult",
  "webhooks.list": "Webhook", "webhooks.get": "Webhook", "webhooks.create": "WebhookCreated",
  "events.snapshot": "DomainEvent",
  "workflows.list": "WorkflowList", "workflows.get": "WorkflowDefinition", "workflows.run": "WorkflowRunStarted",
  "workflow_runs.list": "WorkflowRunList", "workflow_runs.get": "WorkflowRun", "workflow_runs.cancel": "WorkflowRunCancelResult",
  "departments.list": "Department", "brain.context": "BrainContextResolution", "api_keys.list": "ApiKeySummary",
  "webhooks.rotate_secret": "WebhookSecret", "webhooks.deliveries.list": "WebhookDelivery",
  "service_grants.list": "ServiceGrant", "service_grants.create": "ServiceGrant", "service_grants.revoke": "ServiceGrant",
  "mcp.tools.discover": "McpToolDiscovery", "mcp.tools.call": "McpToolCallResult",
  "workflows.create": "WorkflowCreated", "workflows.update": "WorkflowUpdated", "workflows.validate": "WorkflowValidation",
  "workflows.versions.publish": "WorkflowVersionPublished", "workflows.versions.list": "WorkflowVersionList",
  "workflows.versions.get": "WorkflowVersion", "workflows.versions.activate": "WorkflowVersionActivated",
  "models.list": "ModelConfig", "model_factory.adapters.list": "AdapterList", "model_factory.adapters.get": "Adapter",
  "model_factory.adapters.evaluations": "AdapterEvaluation", "model_factory.adapters.evaluation_status": "AdapterEvaluationStatus",
  "model_factory.adapters.gates": "AdapterGates", "model_factory.adapters.promote": "AdapterPromotion",
  "model_factory.canaries.rollback": "CanaryRollback", "model_factory.jobs.list": "TrainingJob", "model_factory.jobs.get": "TrainingJob",
  "creative.nodes.list": "CreativeNodeCatalog", "creative.graphs.compile": "CreativeGraphCompiled", "creative.graphs.import": "CreativeGraphImported",
  "creative.graphs.list": "CreativeGraphSummary", "creative.graphs.get": "CreativeGraph", "creative.executions.submit": "CreativeExecutionSubmitted",
  "creative.executions.list": "CreativeExecutionSummary", "creative.executions.get": "CreativeExecution",
  "creative.executions.cancel": "CreativeExecutionCancelResult", "creative.assets.content": "CreativeAssetContent",
  "agents.create": "AgentSaved", "agents.update": "AgentSaved", "agents.publish": "PublishStarted", "release_pipelines.get": "ReleasePipeline",
  "governance.actions.check": "ActionCheck", "governance.actions.report_result": "ActionResult",
  "agent_layers.list": "AgentLayer", "agent_layers.create": "AgentLayer", "agent_layers.versions.list": "AgentLayerVersion",
  "agent_layers.versions.create": "AgentLayerVersion", "agent_compositions.create": "AgentComposition",
  "agent_compositions.list": "AgentComposition", "agent_compositions.get": "AgentComposition",
  "schedules.list": "ScheduledJobSummary", "schedules.get": "ScheduledJob", "schedules.create": "ScheduledJobCreated",
  "schedules.update": "ScheduledJob", "schedules.delete": "ScheduledJobDeleted", "schedules.runs.list": "ScheduledJobRun",
};
const NESTED = { McpServerListServer: "McpServer", HealthReadyCheck: "HealthCheck", WorkflowListWorkflow: "Workflow", WorkflowRunListRun: "WorkflowRunSummary", BrainContextResolutionEntrie: "BrainContextEntry",
  CreativeNodeCatalogNode: "CreativeNode", WorkflowVersionListVersion: "WorkflowVersionSummary", WorkflowVersionListActivation: "WorkflowActivation", PublishStartedPipeline: "ReleasePipeline",
  McpToolDiscoveryTool: "McpTool", AdapterListAdapter: "AdapterSummary", AdapterGatesGate: "AdapterGate", ScheduledJobCreatedJob: "ScheduledJob" };
const ENVELOPE = new Set(["items", "total", "returned", "limit", "truncated", "ordering", "continuation", "truncation", "next_cursor"]);

const pascal = (s) => s.replace(/(^|[_\-.\s])(\w)/g, (_, __, c) => c.toUpperCase());
const strip = (s) => JSON.stringify(s, (k, v) => (k === "description" ? undefined : v));
const resolve = (s) => (s?.$ref ? spec.components.schemas[s.$ref.split("/").pop()] : s);

const models = []; // {name, desc, fields:[{json, t, required}]} in dependency order
const byKey = new Map();
const byName = new Map();

// IR types: {k:"string"|"int"|"float"|"bool"|"any"|"object"} | {k:"list", of} | {k:"model", name}
function typeOf(s, hint) {
  s = resolve(s);
  if (!s || typeof s !== "object") return { k: "any" };
  if (s.anyOf) {
    const nn = s.anyOf.filter((x) => x.type !== "null");
    return nn.length === 1 ? typeOf(nn[0], hint) : { k: "any" };
  }
  if (Array.isArray(s.type)) return { k: "any" };
  switch (s.type) {
    case "string": return { k: "string" };
    case "integer": return { k: "int" };
    case "number": return { k: "float" };
    case "boolean": return { k: "bool" };
    case "array": return { k: "list", of: typeOf(s.items, hint.replace(/s$/, "")) };
    case "object":
      return Object.keys(s.properties ?? {}).length ? { k: "model", name: model(s, hint) } : { k: "object" };
  }
  return { k: "any" };
}

function model(s, name) {
  name = NESTED[name] ?? name;
  const key = strip(s);
  if (byKey.has(key)) return byKey.get(key);
  while (byName.has(name)) name += "Detail";
  byName.set(name, true);
  byKey.set(key, name);
  const req = new Set(s.required ?? []);
  const fields = Object.entries(s.properties).map(([json, p]) => ({ json, t: typeOf(p, name + pascal(json)), required: req.has(json) }));
  models.push({ name, desc: s.description, fields });
  return name;
}

// Each operation's result: {kind:"model"|"list"|"array"|"raw", name}
const results = {};
for (const ops of Object.values(spec.paths)) for (const op of Object.values(ops)) {
  const id = op.operationId, name = NAMES[id];
  if (!name) throw new Error(`no model name for ${id}`);
  const s = resolve(Object.values(op.responses).find((r) => r.content)?.content && Object.values(Object.values(op.responses)[0].content)[0].schema);
  const props = Object.keys(s?.properties ?? {});
  if (s?.type === "object" && s.properties?.items?.type === "array" && props.every((p) => ENVELOPE.has(p))) {
    const t = typeOf(s.properties.items.items, name);
    results[id] = { kind: "list", name: t.k === "model" ? t.name : null };
  } else if (s?.type === "array") {
    results[id] = { kind: "array", name: typeOf(s.items, name).name };
  } else if (s?.anyOf) {
    // One documented union (compliance-report): the SDKs return raw JSON and export the row model.
    const arr = s.anyOf.find((x) => x.type === "array");
    if (arr) typeOf(arr.items, name);
    results[id] = { kind: "raw" };
  } else if (props.length) {
    results[id] = { kind: "model", name: model(s, name) };
  } else results[id] = { kind: "raw" };
}

const HEADER = (c) => `${c} Code generated by sdks/spec/gen-models.mjs from sdks/spec/openapi.json. DO NOT EDIT.\n`;
const doc = (m) => (m.desc ? m.desc.replace(/\s+/g, " ").replace(/\*\//g, "* /") : `${m.name} (see openapi.json)`);
const out = (path, text) => writeFileSync(root + path, text);

// ── TypeScript ─────────────────────────────────────────────────────────
{
  const SKIP = new Set(["RunResult", "RunEvent"]); // hand-written in types.ts
  const t = (x) => ({ string: "string", int: "number", float: "number", bool: "boolean", any: "unknown", object: "Json" }[x.k] ?? (x.k === "list" ? `${t(x.of)}[]` : x.name));
  let s = HEADER("//") + `import type { Json } from "./types.js";\n`;
  for (const m of models) {
    if (SKIP.has(m.name)) continue;
    s += `\n/** ${doc(m)} */\nexport interface ${m.name} {\n`;
    for (const f of m.fields) s += `  ${/^\w+$/.test(f.json) ? f.json : JSON.stringify(f.json)}${f.required ? "" : "?"}: ${t(f.t)}${f.required ? "" : " | null"};\n`;
    s += `  [k: string]: unknown;\n}\n`;
  }
  out("typescript/src/models.ts", s);
}

// ── Python (TypedDict: the result is still the parsed dict) ─────────────
{
  const t = (x) => ({ string: "str", int: "int", float: "float", bool: "bool", any: "Any", object: "Dict[str, Any]" }[x.k] ?? (x.k === "list" ? `List[${t(x.of)}]` : x.name));
  let s = HEADER("#") + `"""Typed response models. Every model is a TypedDict over the parsed JSON, so unknown\nfields are kept and nothing is validated at runtime."""\nfrom typing import Any, Dict, List, Optional, TypedDict\n\n`;
  const all = [];
  for (const m of models) {
    all.push(m.name);
    s += `# ${doc(m)}\n${m.name} = TypedDict("${m.name}", {\n`;
    for (const f of m.fields) s += `    "${f.json}": ${f.required ? t(f.t) : `Optional[${t(f.t)}]`},\n`;
    s += `}, total=False)\n\n`;
  }
  const lists = [...new Set(Object.values(results).filter((r) => r.kind === "list").map((r) => r.name ?? "Json"))];
  for (const n of lists) {
    const item = n === "Json" ? "Dict[str, Any]" : n;
    const ln = n === "Json" ? "JsonList" : `${n}List`;
    all.push(ln);
    s += `${ln} = TypedDict("${ln}", {"items": List[${item}], "returned": int, "limit": Optional[int], "total": int, "truncated": bool, "ordering": str, "continuation": str, "next_cursor": Optional[str]}, total=False)\n`;
  }
  s += `\n__all__ = [${all.map((n) => `"${n}"`).join(", ")}]\n`;
  out("python/src/kavach_ai_sdk/models.py", s);
}

// ── Go ─────────────────────────────────────────────────────────────────
{
  const SKIP = new Set(["RunResult", "RunEvent"]); // hand-written in resources.go
  const goName = (j) => pascal(j).replace(/Id$/, "ID").replace(/Id(?=[A-Z])/g, "ID").replace(/Url$/, "URL").replace(/Mcp/, "MCP").replace(/Ip(?=[A-Z]|$)/, "IP").replace(/Sha256/, "SHA256");
  const base = (x) => ({ string: "string", int: "int64", float: "float64", bool: "bool", any: "any", object: "M" }[x.k] ?? (x.k === "list" ? `[]${base(x.of)}` : x.name));
  const t = (f) => (["any", "object", "list"].includes(f.t.k) || (f.required && f.t.k !== "model") ? base(f.t) : `*${base(f.t)}`);
  let s = HEADER("//") + `\npackage kavach\n\nimport "encoding/json"\n`;
  for (const m of models) {
    if (SKIP.has(m.name)) continue;
    s += `\n// ${m.name}: ${doc(m)}\n// Raw holds every field the server sent.\ntype ${m.name} struct {\n`;
    // Aligned the way gofmt aligns a struct block.
    const rows = [...m.fields.map((f) => [goName(f.json), t(f), `\`json:"${f.json}"\``]), ["Raw", "M", '`json:"-"`']];
    const w0 = Math.max(...rows.map((r) => r[0].length)), w1 = Math.max(...rows.map((r) => r[1].length));
    for (const [n, ty, tag] of rows) s += `\t${n.padEnd(w0)} ${ty.padEnd(w1)} ${tag}\n`;
    s += `}\n\nfunc (m *${m.name}) UnmarshalJSON(b []byte) error {\n\ttype plain ${m.name}\n\tif err := json.Unmarshal(b, (*plain)(m)); err != nil {\n\t\treturn err\n\t}\n\treturn json.Unmarshal(b, &m.Raw)\n}\n`;
  }
  out("go/models.go", s);
}

// ── Rust ───────────────────────────────────────────────────────────────
{
  const SKIP = new Set(["RunResult", "RunEvent"]); // hand-written in lib.rs
  const KW = new Set(["type", "ref", "move", "match", "fn", "mod", "use", "self", "loop", "where", "impl", "struct", "enum", "trait", "async", "await", "dyn", "box", "in", "for", "if", "else", "let", "mut", "pub", "crate", "super", "static", "const", "return", "true", "false", "as", "break", "continue", "extern", "unsafe", "while"]);
  const base = (x) => ({ string: "String", int: "i64", float: "f64", bool: "bool", any: "Value", object: "Value" }[x.k] ?? (x.k === "list" ? `Vec<${base(x.of)}>` : x.name));
  const t = (x) => (x.k === "any" || x.k === "object" ? "Value" : `Option<${base(x)}>`);
  let s = HEADER("//") + `//! Typed response models. Every field is optional, so a missing or null field never fails\n//! deserialisation; fields the model does not name are kept in \`extra\`.\nuse serde::{Deserialize, Serialize};\nuse serde_json::{Map, Value};\n`;
  for (const m of models) {
    if (SKIP.has(m.name)) continue;
    s += `\n/// ${doc(m)}\n#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize)]\n#[serde(default)]\npub struct ${m.name} {\n`;
    for (const f of m.fields) s += `${f.json !== f.json.toLowerCase() ? `    #[serde(rename = "${f.json}")]\n` : ""}    pub ${KW.has(f.json) ? "r#" + f.json : f.json}: ${t(f.t)},\n`;
    s += `    /// Fields the server sent that this model does not name.\n    #[serde(flatten)]\n    pub extra: Map<String, Value>,\n}\n`;
  }
  out("rust/src/models.rs", s);
}

// ── Java ───────────────────────────────────────────────────────────────
{
  const KW = new Set(["default", "class", "public", "private", "static", "final", "new", "package", "import", "interface", "enum", "return", "switch", "case", "this", "super", "native", "abstract", "assert", "boolean", "byte", "char", "short", "int", "long", "float", "double", "void", "do", "while", "for", "if", "else", "try", "catch", "throw", "throws", "goto", "const", "volatile", "transient", "synchronized", "strictfp", "instanceof", "extends", "implements", "break", "continue", "finally", "protected"]);
  const camel = (j) => { const c = pascal(j); const n = c[0].toLowerCase() + c.slice(1); return KW.has(n) ? n + "_" : n; };
  const t = (x) => ({ string: "String", int: "Long", float: "Double", bool: "Boolean", any: "JsonNode", object: "JsonNode" }[x.k] ?? (x.k === "list" ? `List<${t(x.of)}>` : x.name));
  let s = HEADER("//") + `package ai.bluehawks.kavach;

import com.fasterxml.jackson.annotation.JsonAnyGetter;
import com.fasterxml.jackson.annotation.JsonAnySetter;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Typed response models. Fields are nullable boxed types, so a missing or null field never fails;
 * fields a model does not name are kept in {@code extra()}.
 */
public final class Models {
    private Models() {}

    static final ObjectMapper MAPPER = new ObjectMapper().configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

    /** Converts a parsed response to a model. */
    public static <T> T as(JsonNode node, Class<T> type) { return MAPPER.convertValue(node, type); }
    /** Converts a list envelope whose items are {@code type}. */
    public static <T> ListEnvelope<T> list(JsonNode node, Class<T> type) {
        return MAPPER.convertValue(node, MAPPER.getTypeFactory().constructParametricType(ListEnvelope.class, type));
    }
    /** Converts a JSON array. */
    public static <T> List<T> array(JsonNode node, Class<T> type) {
        return MAPPER.convertValue(node, MAPPER.getTypeFactory().constructCollectionType(List.class, type));
    }

    /** Base of every model: keeps the fields a model does not name. */
    public abstract static class Model {
        private final Map<String, Object> extra = new LinkedHashMap<>();
        @JsonAnySetter void putExtra(String k, Object v) { extra.put(k, v); }
        @JsonAnyGetter public Map<String, Object> extra() { return extra; }
    }

    /** A list response. {@code truncated} means the server cap was hit and more rows may exist. */
    public static class ListEnvelope<T> extends Model {
        @JsonProperty("items") public List<T> items;
        @JsonProperty("returned") public Long returned;
        @JsonProperty("limit") public Long limit;
        @JsonProperty("total") public Long total;
        @JsonProperty("truncated") public Boolean truncated;
        @JsonProperty("ordering") public String ordering;
        @JsonProperty("continuation") public String continuation;
        @JsonProperty("next_cursor") public String nextCursor;
    }
`;
  for (const m of models) {
    s += `\n    /** ${doc(m)} */\n    public static class ${m.name} extends Model {\n`;
    for (const f of m.fields) s += `        @JsonProperty("${f.json}") public ${t(f.t)} ${camel(f.json)};\n`;
    s += `    }\n`;
  }
  out("java/src/main/java/ai/bluehawks/kavach/Models.java", s + "}\n");
}

// ── .NET ───────────────────────────────────────────────────────────────
{
  const t = (x) => ({ string: "string", int: "long", float: "double", bool: "bool", any: "JsonElement", object: "JsonElement" }[x.k] ?? (x.k === "list" ? `List<${t(x.of)}>` : x.name));
  let s = HEADER("//") + `#nullable enable
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace KavachAI.Sdk;

/// <summary>Converts parsed responses to models.</summary>
public static class ModelJson
{
    /// <summary>Tolerant options: numbers may arrive as strings.</summary>
    public static readonly JsonSerializerOptions Options = new() { NumberHandling = JsonNumberHandling.AllowReadingFromString };
    /// <summary>Deserialises a parsed response into <typeparamref name="T"/>.</summary>
    public static T To<T>(this JsonNode? node) => node.Deserialize<T>(Options)!;
    /// <summary>Awaits a response and deserialises it into <typeparamref name="T"/>.</summary>
    public static async Task<T> As<T>(this Task<JsonNode> response) => (await response.ConfigureAwait(false)).To<T>();
}

/// <summary>A list response. <c>Truncated</c> means the server cap was hit and more rows may exist.</summary>
public sealed class ListEnvelope<T>
{
    [JsonPropertyName("items")] public List<T>? Items { get; set; }
    [JsonPropertyName("returned")] public long? Returned { get; set; }
    [JsonPropertyName("limit")] public long? Limit { get; set; }
    [JsonPropertyName("total")] public long? Total { get; set; }
    [JsonPropertyName("truncated")] public bool? Truncated { get; set; }
    [JsonPropertyName("ordering")] public string? Ordering { get; set; }
    [JsonPropertyName("continuation")] public string? Continuation { get; set; }
    [JsonPropertyName("next_cursor")] public string? NextCursor { get; set; }
    /// <summary>Fields the server sent that this model does not name.</summary>
    [JsonExtensionData] public Dictionary<string, JsonElement>? Extra { get; set; }
}
`;
  for (const m of models) {
    s += `\n/// <summary>${doc(m).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</summary>\npublic sealed class ${m.name}\n{\n`;
    for (const f of m.fields) {
      let p = pascal(f.json);
      if (p === m.name || p === "Extra") p += "Value";
      s += `    [JsonPropertyName("${f.json}")] public ${t(f.t)}? ${p} { get; set; }\n`;
    }
    s += `    /// <summary>Fields the server sent that this model does not name.</summary>\n    [JsonExtensionData] public Dictionary<string, JsonElement>? Extra { get; set; }\n}\n`;
  }
  out("dotnet/src/KavachAI.Sdk/Models.cs", s);
}

// The result map the resource methods follow (printed, not written).
if (process.argv.includes("--results")) for (const [id, r] of Object.entries(results)) console.log(id.padEnd(32), r.kind, r.name ?? "");
console.log(`models: ${models.length} types for ${Object.keys(results).length} operations`);
