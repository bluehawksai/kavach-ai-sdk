from __future__ import annotations

import json
import logging
import os
import random
import time
import uuid
from typing import Any, Callable, Dict, Generic, Iterator, List, Optional, TypeVar
from urllib.parse import quote

import httpx

from . import models as m
from .auth import ApiKeyCredential, CredentialProvider, new_traceparent
from .errors import ApprovalRequiredError, ConnectionError, KavachError, NotFoundError, PermissionDeniedError, error_from

VERSION = "0.4.0"
DEFAULT_BASE_URL = "https://api.bluehawks.ai/api/v1"
_RETRY_STATUS = {429, 502, 503, 504}
_STREAM_END = {"run.completed", "run.failed", "run.cancelled", "run.approval.required"}
Json = Dict[str, Any]
T = TypeVar("T")
# Debug log of each attempt: method, path, status, duration. Never headers or bodies.
logger = logging.getLogger("kavach_ai_sdk")


def _q(s: str) -> str:
    return quote(s, safe="")


class Kavach:
    """Client for the Kavach public API.

    ``Kavach()`` reads ``KAVACH_API_KEY`` and ``KAVACH_BASE_URL`` from the environment.

    ``credentials`` replaces the API key with a provider (e.g. ``ClientCredentials``).
    ``traceparent`` returns the W3C traceparent per request; one is generated otherwise.
    ``http_client`` carries proxy and TLS settings; ``connect_timeout`` bounds connecting
    separately from ``timeout``.
    """

    def __init__(self, api_key: Optional[str] = None, *, base_url: Optional[str] = None,
                 max_retries: int = 3, timeout: float = 120.0, connect_timeout: Optional[float] = None,
                 http_client: Optional[httpx.Client] = None, credentials: Optional[CredentialProvider] = None,
                 traceparent: Optional[Callable[[], Optional[str]]] = None):
        key = api_key or os.environ.get("KAVACH_API_KEY")
        if credentials is None and not key:
            raise KavachError("no API key: pass api_key or set KAVACH_API_KEY", code="missing_api_key")
        self.base_url = (base_url or os.environ.get("KAVACH_BASE_URL") or DEFAULT_BASE_URL).rstrip("/")
        self.max_retries = max_retries
        self._http = http_client or httpx.Client(timeout=_timeout(timeout, connect_timeout))
        self._credentials: CredentialProvider = credentials or ApiKeyCredential(key)  # type: ignore[arg-type]
        self._traceparent = traceparent
        self._headers = {"Accept": "application/json", "User-Agent": f"kavach-sdk-python/{VERSION}"}
        self.health = _Health(self)
        self.capabilities = _Capabilities(self)
        self.agents = _Agents(self)
        self.release_pipelines = _ReleasePipelines(self)
        self.agent_layers = _AgentLayers(self)
        self.agent_compositions = _AgentCompositions(self)
        self.runs = _Runs(self)
        self.artifacts = _Artifacts(self)
        self.projects = _Projects(self)
        self.governance = _Governance(self)
        self.org_memory = _OrgMemory(self)
        self.me = _Me(self)
        self.mcp_servers = _McpServers(self)
        self.mcp = _Mcp(self)
        self.models = _Models(self)
        self.model_factory = _ModelFactory(self)
        self.creative = _Creative(self)
        self.a2ui = _A2ui(self)
        self.webhooks = _Webhooks(self)
        self.events = _Events(self)
        self.workflows = _Workflows(self)
        self.workflow_runs = _WorkflowRuns(self)
        self.departments = _Departments(self)
        self.schedules = _Schedules(self)
        self.brain = _Brain(self)
        self.api_keys = _ApiKeys(self)
        self.service_grants = _ServiceGrants(self)

    def agent(self, agent_id: str) -> "AgentHandle":
        """A LangChain-style handle: ``invoke``, ``stream``, ``batch`` (+ ``ainvoke``, ``astream``, ``abatch``)."""
        return AgentHandle(self, agent_id)

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> "Kavach":
        return self

    def __exit__(self, *_: Any) -> None:
        self.close()

    def request(self, method: str, path: str, *, params: Optional[Json] = None, json_body: Any = None,
                headers: Optional[Dict[str, str]] = None) -> Any:
        """Call any endpoint and return parsed JSON. Use for operations not wrapped yet."""
        r = self._send(method, path, params=params, json_body=json_body, headers=headers)
        return r.json() if r.content else {}

    def _send(self, method: str, path: str, *, params: Optional[Json] = None, json_body: Any = None,
              headers: Optional[Dict[str, str]] = None, stream: bool = False) -> httpx.Response:
        h = self._base_headers(headers)
        # Retrying is safe only when a repeat cannot cause a second effect.
        retryable = method == "GET" or "Idempotency-Key" in h
        params = {k: v for k, v in (params or {}).items() if v is not None}
        attempt = 0
        token = self._credentials.get_token()
        refreshed = False
        while True:
            h["Authorization"] = f"Bearer {token}"
            started = time.monotonic()
            try:
                req = self._http.build_request(method, self.base_url + path, params=params, json=json_body, headers=h)
                r = self._http.send(req, stream=stream)
            except httpx.TransportError as e:
                _log(method, path, None, started, attempt)
                if retryable and attempt < self.max_retries:
                    time.sleep(_backoff(attempt)); attempt += 1; continue
                raise ConnectionError(f"request failed: {e}", code="connection_error") from e
            _log(method, path, r.status_code, started, attempt)
            if r.is_success:
                return r
            if stream:
                r.read()
            # A 401 executed nothing: refresh the credential once and repeat.
            if r.status_code == 401 and not refreshed:
                refreshed = True
                fresh = self._credentials.get_token(True)
                if fresh != token:
                    token = fresh
                    continue
            wait, err = _decide(r, retryable, attempt, self.max_retries)
            if err:
                raise err
            time.sleep(wait)
            attempt += 1

    def _base_headers(self, headers: Optional[Dict[str, str]]) -> Dict[str, str]:
        tp = self._traceparent() if self._traceparent else None
        return {**self._headers, "traceparent": tp or new_traceparent(), **(headers or {})}

    def _get(self, path: str, **params: Any) -> Any:
        return self.request("GET", path, params=params)

    def _post(self, path: str, body: Any, idempotency_key: Optional[str] = None) -> Any:
        h = {"Idempotency-Key": idempotency_key} if idempotency_key else None
        return self.request("POST", path, json_body=body, headers=h)

    def _put(self, path: str, body: Any, idempotency_key: Optional[str] = None) -> Any:
        h = {"Idempotency-Key": idempotency_key} if idempotency_key else None
        return self.request("PUT", path, json_body=body, headers=h)


def _timeout(total: float, connect: Optional[float]) -> httpx.Timeout:
    return httpx.Timeout(total, connect=connect if connect is not None else total)


def _log(method: str, path: str, status: Optional[int], started: float, attempt: int) -> None:
    if logger.isEnabledFor(logging.DEBUG):
        logger.debug("%s %s -> %s in %.1fms (attempt %d)", method, path, status if status is not None else "error",
                     (time.monotonic() - started) * 1000, attempt)


def _decide(r: httpx.Response, retryable: bool, attempt: int, max_retries: int):
    """(seconds to wait, None) to retry, or (0, error) to raise."""
    err = error_from(r.status_code, _body(r), r.headers.get("x-request-id"))
    in_progress = r.status_code == 409 and err.code == "idempotency_key_in_progress"
    if retryable and attempt < max_retries and (r.status_code in _RETRY_STATUS or in_progress):
        ra = _retry_after(r)
        return (ra if ra is not None else _backoff(attempt)), None
    return 0, err


def _body(r: httpx.Response) -> Any:
    try:
        return r.json()
    except ValueError:
        return r.text


def _backoff(attempt: int) -> float:
    return min(8.0, 0.5 * 2 ** attempt) * (0.5 + random.random() / 2)


def _retry_after(r: httpx.Response) -> Optional[float]:
    v = r.headers.get("retry-after")
    try:
        return float(v) if v is not None else None
    except ValueError:
        return None


class _Res:
    def __init__(self, c: Kavach):
        self._c = c


class _Simple(_Res, Generic[T]):
    def __init__(self, c: Kavach, path: str):
        super().__init__(c); self._path = path

    def list(self, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> T:
        return self._c._get(self._path, limit=limit, cursor=cursor)


class _McpServers(_Res):
    def list(self, project_id: str) -> m.McpServerList:
        """MCP servers belong to a project. Returns ``{"servers": [...]}``."""
        return self._c._get("/mcp-servers", project_id=project_id)


class _McpTools(_Res):
    def discover(self, server_id: str, *, project_id: Optional[str] = None, query: Optional[str] = None,
                 tool_name: Optional[str] = None, offset: Optional[int] = None) -> m.McpToolDiscovery:
        """A page of the server's tools; pass ``next_offset`` back as ``offset`` until it is None."""
        return self._c._get(f"/mcp-servers/{_q(server_id)}/tools", project_id=project_id, query=query,
                            tool_name=tool_name, offset=offset)

    def call(self, server_id: str, *, project_id: str, tool_name: str, schema_digest: str,
             arguments: Optional[Json] = None) -> m.McpToolCallResult:
        """Call one tool (``schema_digest`` from discovery). Never retried: a repeat could act twice.
        Raises ApprovalRequiredError (423) when policy needs a person; call again once approved."""
        body: Json = {"project_id": project_id, "tool_name": tool_name, "schema_digest": schema_digest}
        if arguments is not None:
            body["arguments"] = arguments
        return self._c._post(f"/mcp-servers/{_q(server_id)}/tools/call", body)


class _Mcp(_Res):
    """Tools of an approved MCP server, through Kavach's governed gateway."""

    def __init__(self, c: Kavach):
        super().__init__(c)
        self.tools = _McpTools(c)


class _Models(_Res):
    def list(self, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.ModelConfigList:
        """The organisation's configured models."""
        return self._c._get("/llm-configs", limit=limit, cursor=cursor)


class _Adapters(_Res):
    def list(self, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.AdapterList:
        return self._c._get("/keel/factory/adapters", limit=limit, cursor=cursor)
    def get(self, adapter_id: str) -> m.Adapter: return self._c._get(f"/keel/factory/adapters/{_q(adapter_id)}")
    def evaluations(self, adapter_id: str) -> m.AdapterEvaluationList: return self._c._get(f"/keel/factory/adapters/{_q(adapter_id)}/history")
    def evaluation_status(self, adapter_id: str) -> m.AdapterEvaluationStatus: return self._c._get(f"/keel/factory/adapters/{_q(adapter_id)}/eval")

    def gates(self, adapter_id: str, *, target: Optional[str] = None) -> m.AdapterGates:
        """The promotion gates for ``target`` (``candidate`` / ``promoted``, default promoted)."""
        return self._c._get(f"/keel/factory/adapters/{_q(adapter_id)}/gates", target=target)

    def promote(self, adapter_id: str, *, target: Optional[str] = None) -> m.AdapterPromotion:
        """Org admin. Promotes when the gates pass; promoting a promoted adapter is 409. Not retried."""
        return self._c._post(f"/keel/factory/adapters/{_q(adapter_id)}/promote", {"target": target} if target else {})


class _Canaries(_Res):
    def rollback(self, canary_id: str, *, reason: Optional[str] = None) -> m.CanaryRollback:
        """Org admin. Ends an active canary; a repeat changes nothing."""
        return self._c._post(f"/keel/canaries/{_q(canary_id)}/rollback", {"reason": reason} if reason else {})


class _TrainingJobs(_Res):
    def list(self, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.TrainingJobList:
        return self._c._get("/keel/factory/jobs", limit=limit, cursor=cursor)
    def get(self, job_id: str) -> m.TrainingJob: return self._c._get(f"/keel/factory/jobs/{_q(job_id)}")


class _ModelFactory(_Res):
    """Trained adapters, their evaluations and promotion gates, and training jobs."""

    def __init__(self, c: Kavach):
        super().__init__(c)
        self.adapters = _Adapters(c)
        self.canaries = _Canaries(c)
        self.jobs = _TrainingJobs(c)


class _CreativeNodes(_Res):
    def list(self) -> m.CreativeNodeCatalog: return self._c._get("/creative/nodes")


class _CreativeGraphs(_Res):
    def compile(self, document: Json, **fields: Any) -> m.CreativeGraphCompiled:
        """Compile a document (e.g. a ComfyUI export) without saving it."""
        return self._c._post("/creative/graphs/compile", {"document": document, **fields})

    def import_(self, *, project_id: str, name: str, document: Json, **fields: Any) -> m.CreativeGraphImported:
        """Save a document as a graph in the project (``import`` is a Python keyword)."""
        return self._c._post("/creative/graphs", {"project_id": project_id, "name": name, "document": document, **fields})

    def list(self, *, project_id: str, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.CreativeGraphSummaryList:
        return self._c._get("/creative/graphs", project_id=project_id, limit=limit, cursor=cursor)

    def get(self, graph_id: str) -> m.CreativeGraph: return self._c._get(f"/creative/graphs/{_q(graph_id)}")


class _CreativeExecutions(_Res):
    def submit(self, graph_id: str, body: Optional[Json] = None, *, idempotency_key: Optional[str] = None) -> m.CreativeExecutionSubmitted:
        """Queue an execution of the graph. An Idempotency-Key is generated when not given, so
        retries never queue a second one. Raises ApprovalRequiredError (423) or
        PermissionDeniedError (403 ``policy_denied``) as ``agents.run`` does."""
        return self._c._post(f"/creative/graphs/{_q(graph_id)}/executions", body or {}, idempotency_key or str(uuid.uuid4()))

    def list(self, *, project_id: str, graph_id: Optional[str] = None, status: Optional[str] = None,
             limit: Optional[int] = None, cursor: Optional[str] = None) -> m.CreativeExecutionSummaryList:
        return self._c._get("/creative/executions", project_id=project_id, graph_id=graph_id, status=status, limit=limit, cursor=cursor)

    def get(self, execution_id: str) -> m.CreativeExecution: return self._c._get(f"/creative/executions/{_q(execution_id)}")
    def cancel(self, execution_id: str) -> m.CreativeExecutionCancelResult: return self._c._post(f"/creative/executions/{_q(execution_id)}/cancel", {})


class _CreativeAssets(_Res):
    def content(self, asset_id: str) -> bytes:
        """The asset's bytes (image, audio or video, at most 16 MiB)."""
        return self._c._send("GET", f"/creative/assets/{_q(asset_id)}/content").content


class _Creative(_Res):
    """Creative graphs, their governed executions and output assets."""

    def __init__(self, c: Kavach):
        super().__init__(c)
        self.nodes = _CreativeNodes(c)
        self.graphs = _CreativeGraphs(c)
        self.executions = _CreativeExecutions(c)
        self.assets = _CreativeAssets(c)


class _Health(_Res):
    def get(self) -> m.Health: return self._c._get("/health")
    def live(self) -> m.HealthLive: return self._c._get("/health/live")
    def ready(self) -> m.HealthReady: return self._c._get("/health/ready")


class _Capabilities(_Res):
    def catalog(self) -> m.CapabilityCatalog: return self._c._get("/capability-catalog")
    def list(self, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.CapabilityList: return self._c._get("/capabilities", limit=limit, cursor=cursor)
    def get(self, capability_id: str) -> m.Capability: return self._c._get(f"/capabilities/{_q(capability_id)}")


class _Agents(_Res):
    def list(self, *, project_id: Optional[str] = None, runnable: Optional[bool] = None,
             limit: Optional[int] = None, cursor: Optional[str] = None) -> m.AgentList:
        return self._c._get("/agents", project_id=project_id, runnable=None if runnable is None else str(runnable).lower(),
                            limit=limit, cursor=cursor)
    def get(self, agent_id: str) -> m.Agent: return self._c._get(f"/agents/{_q(agent_id)}")
    def versions(self, agent_id: str, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.AgentVersionList: return self._c._get(f"/agents/{_q(agent_id)}/versions", limit=limit, cursor=cursor)
    def activity(self, agent_id: str, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.JsonList: return self._c._get(f"/agents/{_q(agent_id)}/activity", limit=limit, cursor=cursor)
    def stats(self, agent_id: str) -> m.AgentStats: return self._c._get(f"/agents/{_q(agent_id)}/stats")
    def runtime_tools(self) -> m.RuntimeToolList: return self._c._get("/agents/runtime-tools")

    def memory(self, agent_id: str, *, limit: Optional[int] = None, skip: Optional[int] = None, **filters: Any) -> m.AgentMemoryList:
        """Filters: aspect, memory_type, project_id."""
        return self._c._get(f"/agents/{_q(agent_id)}/memory", limit=limit, skip=skip, **filters)

    def run(self, agent_id: str, task: str, *, idempotency_key: Optional[str] = None, **fields: Any) -> m.RunResult:
        """Run the agent's live, evaluated release. Blocks until the run ends.

        An Idempotency-Key is generated when not given, so retries never start a second run.
        Raises ApprovalRequiredError (423) when policy needs a person: wait with
        ``governance.approvals.wait(err.approval_id)`` and call again with the same task.
        Extra fields: model, max_steps, retry_of_run_id, release_id, ...
        """
        return self._c._post(f"/agents/{_q(agent_id)}/run", {"task": task, **fields},
                             idempotency_key or str(uuid.uuid4()))

    def create(self, *, name: str, project_id: str, idempotency_key: Optional[str] = None, **fields: Any) -> m.AgentSaved:
        """Create an agent in a project. It runs only after a release is published (``publish``)."""
        return self._c._post("/agents", {"name": name, "project_id": project_id, **fields}, idempotency_key or str(uuid.uuid4()))

    def update(self, agent_id: str, body: Json, *, idempotency_key: Optional[str] = None) -> m.AgentSaved:
        """Change the draft configuration; the live release is unchanged until the next publish."""
        return self._c._put(f"/agents/{_q(agent_id)}", body, idempotency_key or str(uuid.uuid4()))

    def publish(self, agent_id: str, *, composition_version_id: Optional[str] = None, idempotency_key: Optional[str] = None,
                **fields: Any) -> m.PublishStarted:
        """Start the release pipeline: the only way an agent becomes runnable. A member's publish
        is a request an org admin accepts. Fields: governance_policy_id, redteam_suite_id."""
        return self._c._post(f"/agents/{_q(agent_id)}/release-pipelines",
                             {k: v for k, v in {"composition_version_id": composition_version_id, **fields}.items() if v is not None}, idempotency_key or str(uuid.uuid4()))

    def publish_and_wait(self, agent_id: str, *, composition_version_id: Optional[str] = None, timeout: float = 1800.0,
                         interval: float = 5.0, **fields: Any) -> m.ReleasePipeline:
        """``publish``, then poll until live. Raises ApprovalRequiredError when the pipeline waits for a
        person (``approval_id`` is the PIPELINE id: approve at /release-pipelines/{id}/approve), and
        KavachError code ``publish_failed`` when it fails."""
        p = self.publish(agent_id, composition_version_id=composition_version_id, **fields)
        deadline = time.monotonic() + timeout
        while True:
            r = self._c.release_pipelines.get(str((p.get("pipeline") or {}).get("id")))
            if _pipeline_done(r):
                return r
            if time.monotonic() > deadline:
                raise KavachError("timed out waiting for the publish", code="publish_wait_timeout", body=r)
            time.sleep(interval)

    def compose(self, agent_id: str, *, archetype: str, instructions: Optional[str] = None,
                model: Optional[str] = None, tools: Optional[List[str]] = None) -> m.AgentComposition:
        """Build the agent's composition as the Studio's "Compose and evaluate" does: the archetype
        (``agent_layers.list(layer_kind="archetype")``) under the organisation layer ``org:<project id>``, whose
        version carries the agent's identity, ``instructions`` and ``tools`` (narrowing the
        archetype's; none means no tools, as in the Studio). Keyed ``agent-<id>``, so ``publish`` finds it. ``model`` is recorded as the agent's
        model_name. Org admin."""
        agent = self.get(agent_id)
        if model:
            self.update(agent_id, {"model_name": model})
        arch = next((l for l in self._c.agent_layers.list(layer_kind="archetype")["items"] if l.get("layer_key") == archetype), None)
        arch_v = _published(self._c.agent_layers.versions.list(arch["id"])["items"] if arch else [], archetype)
        key = f"org:{agent['project_id']}"
        layer = next((l for l in self._c.agent_layers.list(layer_kind="organization", include_factory=False)["items"]
                      if l.get("layer_key") == key), None) or self._c.agent_layers.create(**_org_layer(key, agent))
        want = _contributes(agent, instructions, tools, arch_v)
        versions = self._c.agent_layers.versions.list(layer["id"])["items"]
        semver = next((v["semver"] for v in versions if _same_contribution(v.get("contributes"), want)), None)
        if semver is None:
            semver = f"1.0.{len(versions)}"
            self._c.agent_layers.versions.create(layer["id"], semver=semver, contributes=want)
        return self._c.agent_compositions.create(**_composition(agent_id, agent, archetype, arch_v["semver"], key, semver))


def _org_layer(key: str, agent: Any) -> Json:
    return {"layer_kind": "organization", "layer_key": key, "display_name": "Organisation overlay",
            "description": "Organisation-owned configuration layer; each agent composition pins one version",
            "project_id": agent.get("project_id")}


def _published(versions: List[Any], archetype: str) -> Any:
    """The archetype's latest published version (versions are listed newest first)."""
    v = next((v for v in versions if v.get("status") == "published"), None)
    if v is None:
        raise KavachError(f"no published archetype {archetype!r}", code="unknown_archetype")
    return v


def _contributes(agent: Any, instructions: Optional[str], tools: Optional[List[str]], arch_v: Any) -> Json:
    sections = [{"name": "identity", "content": f"You are {agent.get('name')}."}]
    if instructions and instructions.strip():
        sections.append({"name": "instructions", "content": instructions.strip()})
    # As the Studio: allow narrows the archetype's tools; no tools needs deny, since an empty allow narrows nothing.
    arch_tools = ((arch_v.get("contributes") or {}).get("tools") or {}).get("allow") or []
    slot = {"allow": list(tools)} if tools else {"deny": list(arch_tools)} if arch_tools else None
    return {"prompt_sections": sections, **({"tools": slot} if slot else {})}


def _same_contribution(have: Any, want: Json) -> bool:
    """Same prompt sections, same tool narrowing and no other slot: that version can be pinned again."""
    def norm(x: Any) -> Any:
        t = x.get("tools") or {}
        return ([[s.get("name"), s.get("content")] for s in x.get("prompt_sections") or []],
                sorted(t.get("allow") or []), sorted(t.get("deny") or []),
                sorted(k for k in x if k not in ("prompt_sections", "tools")))
    return isinstance(have, dict) and norm(have) == norm(want)


def _composition(agent_id: str, agent: Any, archetype: str, arch_semver: str, key: str, semver: str) -> Json:
    return {"composition_key": f"agent-{agent_id}", "project_id": agent.get("project_id"),
            "layers": [{"layer_kind": "archetype", "layer_key": archetype, "semver": arch_semver},
                       {"layer_kind": "organization", "layer_key": key, "semver": semver}]}


class _AgentLayerVersions(_Res):
    def list(self, layer_id: str) -> m.AgentLayerVersionList:
        return self._c._get(f"/agent-layers/{_q(layer_id)}/versions")

    def create(self, layer_id: str, *, semver: str, contributes: Json, requires: Optional[Json] = None) -> m.AgentLayerVersion:
        """An immutable version (org admin). Identical content is a 409."""
        body = {"semver": semver, "contributes": contributes, **({"requires": requires} if requires is not None else {})}
        return self._c._post(f"/agent-layers/{_q(layer_id)}/versions", body)


class _AgentLayers(_Res):
    """The layers an agent is composed from: platform archetypes and the organisation's own layers."""
    def __init__(self, c: Kavach):
        super().__init__(c); self.versions = _AgentLayerVersions(c)

    def list(self, *, layer_kind: Optional[str] = None, include_factory: Optional[bool] = None) -> m.AgentLayerList:
        return self._c._get("/agent-layers", layer_kind=layer_kind,
                            include_factory=None if include_factory is None else str(include_factory).lower())

    def create(self, *, layer_kind: str, layer_key: str, display_name: str, **fields: Any) -> m.AgentLayer:
        """A tenant layer (org admin), e.g. the organisation overlay ``org:<org id>``. Fields: description, project_id, ..."""
        return self._c._post("/agent-layers", {"layer_kind": layer_kind, "layer_key": layer_key, "display_name": display_name,
                                               **{k: v for k, v in fields.items() if v is not None}})


class _AgentCompositions(_Res):
    """Composition versions: what ``agents.publish`` evaluates and releases."""
    def create(self, *, composition_key: str, project_id: str, layers: List[Json]) -> m.AgentComposition:
        """Resolve a layer stack (org admin). Use ``agent-<agent id>`` for an agent. Idempotent (``reused``)."""
        return self._c._post("/agent-compositions", {"composition_key": composition_key, "project_id": project_id, "layers": layers})

    def list(self, *, project_id: Optional[str] = None) -> m.AgentCompositionList:
        return self._c._get("/agent-compositions", project_id=project_id)

    def get(self, composition_id: str) -> m.AgentComposition:
        return self._c._get(f"/agent-compositions/{_q(composition_id)}")


def _pipeline_done(p: Any) -> bool:
    """True when live; raises when failed or waiting for a person; False while running."""
    s = p.get("status")
    if s == "succeeded":
        return True
    if s in ("failed", "cancelled"):
        raise KavachError(str(p.get("failure_reason") or f"publish {s}"), code="publish_failed", body=p)
    if s in ("awaiting_approval", "requested"):
        raise ApprovalRequiredError(f"publish {s}", 423, "approval_required", {**p, "approval_id": p.get("id"), "pipeline_id": p.get("id")})
    return False


class _ReleasePipelines(_Res):
    def get(self, pipeline_id: str) -> m.ReleasePipeline:
        """A publish's state and stages."""
        return self._c._get(f"/release-pipelines/{_q(pipeline_id)}")


class AgentHandle:
    """LangChain-style handle on one agent: ``invoke``, ``stream``, ``batch`` and their async
    twins ``ainvoke``, ``astream``, ``abatch`` (run in a worker thread)."""

    def __init__(self, c: "Kavach", agent_id: str):
        self._c, self.id = c, agent_id

    def invoke(self, input: Any, **fields: Any) -> m.RunResult:
        task, extra = _task(input, fields)
        return self._c.agents.run(self.id, task, **extra)

    def batch(self, inputs: List[Any], **fields: Any) -> List[m.RunResult]:
        return [self.invoke(i, **fields) for i in inputs]

    def stream(self, input: Any, **fields: Any) -> Iterator[m.RunEvent]:
        """Start the run with a client-chosen id and yield its events while it executes."""
        import threading
        task, extra = _task(input, fields)
        run_id = extra.setdefault("run_id", str(uuid.uuid4()))
        out: Dict[str, Any] = {}
        def go() -> None:
            try:
                out["r"] = self._c.agents.run(self.id, task, **extra)
            except BaseException as e:  # re-raised below
                out["e"] = e
        t = threading.Thread(target=go, daemon=True); t.start()
        for i in range(41):
            try:
                yield from self._c.runs.events(run_id)
                break
            except NotFoundError:  # the stream is 404 until the run row exists
                if i == 40:
                    raise
                time.sleep(0.25)
        t.join()
        if "e" in out:
            raise out["e"]

    async def ainvoke(self, input: Any, **fields: Any) -> m.RunResult:
        import asyncio
        return await asyncio.to_thread(self.invoke, input, **fields)

    async def abatch(self, inputs: List[Any], **fields: Any) -> List[m.RunResult]:
        import asyncio
        return list(await asyncio.gather(*(self.ainvoke(i, **fields) for i in inputs)))

    async def astream(self, input: Any, **fields: Any):
        import asyncio
        it = self.stream(input, **fields)
        end = object()
        while True:
            ev = await asyncio.to_thread(next, it, end)
            if ev is end:
                return
            yield ev


def _task(input: Any, fields: Json):
    """``"text"`` or ``{"task": ..., ...}`` -> (task, other fields)."""
    if isinstance(input, dict):
        d = {**input, **fields}
        return d.pop("task"), d
    return input, dict(fields)


class _Runs(_Res):
    def list(self, *, limit: Optional[int] = None, offset: Optional[int] = None, **filters: Any) -> m.RunSummaryList:
        return self._c._get("/runs", limit=limit, offset=offset, **filters)

    def get(self, run_id: str) -> m.Run: return self._c._get(f"/runs/{_q(run_id)}")
    def trace(self, run_id: str) -> m.RunTrace: return self._c._get(f"/agent-ops/operations/runs/{_q(run_id)}/trace")
    def cancel(self, run_id: str) -> m.CancelResult:
        """Ask an executing run to stop; ``run.cancelled`` on the event stream confirms it."""
        return self._c._post(f"/runs/{_q(run_id)}/cancel", {})

    def brain_context(self, run_id: str) -> m.BrainContext: return self._c._get(f"/runs/{_q(run_id)}/brain-context")

    def events(self, run_id: str, *, last_event_id: Optional[int] = None) -> Iterator[m.RunEvent]:
        """Yield the run's events. Reconnects with Last-Event-ID after a dropped connection and
        stops after a terminal event (completed, failed, cancelled) or ``run.approval.required``."""
        last = None if last_event_id is None else str(last_event_id)
        failures = 0
        while True:
            h = {"Accept": "text/event-stream"}
            if last is not None:
                h["Last-Event-ID"] = last
            try:
                r = self._c._send("GET", f"/runs/{_q(run_id)}/events", headers=h, stream=True)
                try:
                    for msg_id, data, event in _parse_sse(r.iter_lines()):
                        if event == "error" and _stream_error(data):
                            break
                        ev = json.loads(data)
                        if msg_id:
                            last = msg_id
                        failures = 0
                        yield ev
                        if ev.get("type") in _STREAM_END:
                            return
                finally:
                    r.close()
                # Ended without a terminal event: a run that finished before emitting one never will.
                try:
                    if _run_finished(self.get(run_id)):
                        return
                except Exception:
                    pass
            except (httpx.TransportError, ConnectionError) as e:
                failures += 1
                if failures > self._c.max_retries:
                    raise ConnectionError(f"event stream failed: {e}", code="connection_error") from e
            # The server ends an idle stream after a while; reconnect from the last event.
            time.sleep(_backoff(failures))


_TERMINAL_STATUS = {"COMPLETED", "FAILED", "ABORTED", "GOVERNANCE_FAILED"}


def _run_finished(run: Any) -> bool:
    return str((run or {}).get("status") or "").upper() in _TERMINAL_STATUS


def _parse_sse(lines: Iterator[str]) -> Iterator[tuple]:
    """Yields (id, data, event)."""
    msg_id, data, event = None, [], None
    for line in lines:
        if line == "":
            if data:
                yield msg_id, "\n".join(data), event
            msg_id, data, event = None, [], None
            continue
        if line.startswith(":"):
            continue
        field, _, val = line.partition(":")
        val = val[1:] if val.startswith(" ") else val
        if field == "data":
            data.append(val)
        elif field == "id":
            msg_id = val
        elif field == "event":
            event = val


def _stream_error(data: str) -> bool:
    """An `event: error` frame: True to reconnect, else raises."""
    f = json.loads(data)
    if f.get("retryable"):
        return True
    raise KavachError(f.get("message") or "event stream error", code=f.get("code"), body=f)


class _Artifacts(_Res):
    def list(self, *, limit: Optional[int] = None, offset: Optional[int] = None,
             project_id: Optional[str] = None, run_id: Optional[str] = None) -> m.ArtifactSummaryList:
        return self._c._get("/artifacts", limit=limit, offset=offset, project_id=project_id, run_id=run_id)

    def get(self, artifact_id: str) -> m.Artifact: return self._c._get(f"/artifacts/{_q(artifact_id)}")

    def content(self, artifact_id: str) -> bytes:
        return self._c._send("GET", f"/artifacts/{_q(artifact_id)}/content").content


class _Projects(_Res):
    def list(self, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.ProjectList: return self._c._get("/projects", limit=limit, cursor=cursor)
    def get(self, project_id: str) -> m.Project: return self._c._get(f"/projects/{_q(project_id)}")


class _Approvals(_Res):
    def list(self, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.ApprovalList: return self._c._get("/governance/approvals", limit=limit, cursor=cursor)
    def get(self, approval_id: str) -> m.ApprovalDetail: return self._c._get(f"/governance/approvals/{_q(approval_id)}")

    def status(self, approval_id: str) -> m.ApprovalStatus:
        """Just the decision state. Readable by the person who asked, or an auditor."""
        return self._c._get(f"/governance/approvals/{_q(approval_id)}/status")

    def decide(self, approval_id: str, decision: str, *, reason: Optional[str] = None) -> m.Approval:
        """Approve or deny (``"approved"`` / ``"denied"``). Needs an approver's role."""
        body: Json = {"decision": decision}
        if reason:
            body["reason"] = reason
        return self._c._post(f"/governance/approvals/{_q(approval_id)}", body)

    def wait(self, approval_id: str, *, timeout: float = 900.0, interval: float = 5.0) -> m.ApprovalStatus:
        """Poll the approval's status until it leaves ``pending``."""
        deadline = time.monotonic() + timeout
        while True:
            a = self.status(approval_id)
            if a.get("status") != "pending":
                return a
            if time.monotonic() > deadline:
                raise KavachError("timed out waiting for approval", code="approval_wait_timeout", body=a)
            time.sleep(interval)


class _Governance(_Res):
    def __init__(self, c: Kavach):
        super().__init__(c)
        self.approvals = _Approvals(c)
        self.policies: _Simple[m.PolicyList] = _Simple(c, "/governance/policies")
        self.approval_rules: _Simple[m.ApprovalRuleList] = _Simple(c, "/governance/approval-rules")

    def check_action(self, *, tool: str, effect: str = "external", arguments: Optional[Json] = None,
                     arguments_digest: Optional[str] = None, project_id: Optional[str] = None,
                     agent_name: Optional[str] = None, framework: Optional[str] = None,
                     session_id: Optional[str] = None, trace_id: Optional[str] = None) -> m.ActionCheck:
        """Ask the policy gate whether an EXTERNAL agent may make one tool call. ``decision`` is
        allow | deny (``rule_id``) | approval_required (``approval_id``: wait with ``approvals.wait``,
        then repeat the identical check). Arguments are hashed, never stored."""
        body = {"tool": tool, "effect": effect, "arguments": arguments, "arguments_digest": arguments_digest,
                "project_id": project_id, "agent_name": agent_name, "framework": framework,
                "session_id": session_id, "trace_id": trace_id}
        return self._c._post("/governance/actions/check", {k: v for k, v in body.items() if v is not None})

    def report_result(self, action_id: str, status: str, duration_ms: Optional[int] = None, *,
                      output_digest: Optional[str] = None, output_bytes: Optional[int] = None,
                      error_code: Optional[str] = None) -> m.ActionResult:
        """Report how an allowed action ended (``success`` / ``error``). Digests and counts only."""
        body = {"status": status, "duration_ms": None if duration_ms is None else max(0, int(duration_ms)),
                "output_digest": output_digest, "output_bytes": output_bytes, "error_code": error_code}
        return self._c._post(f"/governance/actions/{_q(action_id)}/result", {k: v for k, v in body.items() if v is not None})

    def guard(self, tool: str, args: Json, fn: Callable[[], T], *, effect: str = "external",
              timeout: float = 900.0, interval: float = 5.0, **context: Any) -> T:
        """Check, wait for an approval when needed, run ``fn``, report the result. A denial raises
        PermissionDeniedError (code ``policy_denied``) and ``fn`` never runs. Context: project_id,
        agent_name, framework, session_id, trace_id."""
        c = self._approved(tool, args, effect, timeout, interval, context)
        t0 = time.monotonic()
        try:
            out = fn()
        except BaseException as e:
            try:
                self.report_result(c["action_id"], "error", int((time.monotonic() - t0) * 1000), error_code=type(e).__name__[:100])
            except KavachError:
                pass
            raise
        self.report_result(c["action_id"], "success", int((time.monotonic() - t0) * 1000))
        return out

    def _approved(self, tool: str, args: Json, effect: str, timeout: float, interval: float, context: Json) -> Json:
        c = self.check_action(tool=tool, effect=effect, arguments=args, **context)
        if c.get("decision") == "approval_required":
            a = self.approvals.wait(c["approval_id"], timeout=timeout, interval=interval)
            if a.get("status") != "approved":
                raise PermissionDeniedError(f"approval {a.get('status')}", 403, "approval_denied", a)
            c = self.check_action(tool=tool, effect=effect, arguments=args, **context)
        if c.get("decision") != "allow":
            raise PermissionDeniedError(str(c.get("reason") or "blocked by policy"), 403, "policy_denied", c)
        return c

    def my_consents(self) -> List[m.Consent]: return self._c._get("/governance/consents/me")
    def compliance_report(self) -> Any: return self._c._get("/governance/compliance-report")


class _OrgMemory(_Res):
    def list(self, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.OrgMemoryEntryList: return self._c._get("/org-memory", limit=limit, cursor=cursor)
    def get(self, entry_id: str) -> m.OrgMemoryEntry: return self._c._get(f"/org-memory/{_q(entry_id)}")
    def pending(self, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.OrgMemoryEntryList: return self._c._get("/org-memory/pending", limit=limit, cursor=cursor)

    def propose(self, body: Json, *, idempotency_key: Optional[str] = None) -> m.OrgMemoryEntry:
        """Propose an entry; an org admin decides."""
        return self._c._post("/org-memory", body, idempotency_key)


class _AgentMemories(_Res):
    def list(self, *, status: Optional[str] = None, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.MyAgentMemoryList:
        return self._c._get("/me/agent-memories", status=status, limit=limit, cursor=cursor)
    def forget(self, memory_id: str, body: Optional[Json] = None) -> m.MemoryActionResult:
        return self._c._post(f"/me/agent-memories/{_q(memory_id)}/forget", body or {})
    def keep(self, memory_id: str, body: Optional[Json] = None) -> m.MemoryActionResult:
        return self._c._post(f"/me/agent-memories/{_q(memory_id)}/keep", body or {})
    def restore(self, memory_id: str, body: Optional[Json] = None) -> m.MemoryActionResult:
        return self._c._post(f"/me/agent-memories/{_q(memory_id)}/restore", body or {})


class _Me(_Res):
    def __init__(self, c: Kavach):
        super().__init__(c)
        self.agent_memories = _AgentMemories(c)


class _A2ui(_Res):
    def catalog(self) -> m.A2uiCatalog: return self._c._get("/a2ui/catalog")
    def interact(self, body: Json, *, idempotency_key: Optional[str] = None) -> Json:
        return self._c._post("/a2ui/interactions", body, idempotency_key)


class _Webhooks(_Res):
    def __init__(self, c: Kavach):
        super().__init__(c)
        self.deliveries = _WebhookDeliveries(c)

    def list(self, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.WebhookList: return self._c._get("/webhooks", limit=limit, cursor=cursor)
    def get(self, webhook_id: str) -> m.Webhook: return self._c._get(f"/webhooks/{_q(webhook_id)}")

    def create(self, body: Json, *, idempotency_key: Optional[str] = None) -> m.WebhookCreated:
        """Create an inbound trigger webhook. Its secret is returned once, in this response."""
        return self._c._post("/webhooks", body, idempotency_key)

    def rotate_secret(self, webhook_id: str) -> m.WebhookSecret:
        """Issue a new signing secret, returned once. Not retried: a repeat would rotate again."""
        return self._c._post(f"/webhooks/{_q(webhook_id)}/rotate-secret", {})


class _Events(_Res):
    def snapshot(self, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.DomainEventList: return self._c._get("/events/stream", limit=limit, cursor=cursor)


class _Workflows(_Res):
    def __init__(self, c: Kavach):
        super().__init__(c)
        self.versions = _WorkflowVersions(c)

    def list(self, *, project_id: Optional[str] = None, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.WorkflowList:
        """Workflow definitions you can reach, a page at a time (``next_cursor``)."""
        return self._c._get("/workflow_definitions", project_id=project_id, limit=limit, cursor=cursor)

    def get(self, workflow_id: str) -> m.WorkflowDefinition: return self._c._get(f"/workflow_definitions/{_q(workflow_id)}")

    def run(self, workflow_id: str, *, task: Optional[str] = None, input: Any = None,
            idempotency_key: Optional[str] = None) -> m.WorkflowRunStarted:
        """Start a run of the workflow's active version; returns its run id (the run continues).

        An Idempotency-Key is generated when not given; ``idempotent_replay`` says a key was reused.
        Raises ApprovalRequiredError (423) when policy needs a person, as ``agents.run`` does.
        """
        body = {k: v for k, v in {"task": task, "input": input}.items() if v is not None}
        return self._c._post(f"/workflow_definitions/{_q(workflow_id)}/run", body, idempotency_key or str(uuid.uuid4()))


    def create(self, *, name: str, stages: List[Json], description: Optional[str] = None,
               idempotency_key: Optional[str] = None, **fields: Any) -> m.WorkflowCreated:
        """Create a workflow definition (a draft until a version is published)."""
        body: Json = {"name": name, "stages": stages, **fields}
        if description is not None:
            body["description"] = description
        return self._c._post("/workflow_definitions", body, idempotency_key or str(uuid.uuid4()))

    def update(self, workflow_id: str, *, idempotency_key: Optional[str] = None, **fields: Any) -> m.WorkflowUpdated:
        """Replace the fields given (name, description, stages, nodes, edges, settings, ...)."""
        return self._c._put(f"/workflow_definitions/{_q(workflow_id)}", fields, idempotency_key or str(uuid.uuid4()))

    def validate(self, workflow_id: str, *, stages: Optional[List[Json]] = None, **fields: Any) -> m.WorkflowValidation:
        """Run the publish checks without publishing; ``stages`` checks a draft other than the saved one."""
        body = {k: v for k, v in {"stages": stages, **fields}.items() if v is not None}
        return self._c._post(f"/workflow_definitions/{_q(workflow_id)}/validate", body)


class _WorkflowVersions(_Res):
    def publish(self, workflow_id: str, *, activate: Optional[bool] = None, change_note: Optional[str] = None,
                idempotency_key: Optional[str] = None) -> m.WorkflowVersionPublished:
        """Publish the saved definition as an immutable version (active unless ``activate=False``)."""
        body = {k: v for k, v in {"activate": activate, "change_note": change_note}.items() if v is not None}
        return self._c._post(f"/workflow_definitions/{_q(workflow_id)}/versions", body, idempotency_key or str(uuid.uuid4()))

    def list(self, workflow_id: str, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.WorkflowVersionList:
        """Versions, newest first; walk with ``paginate(lambda c: ..., "versions")``."""
        return self._c._get(f"/workflow_definitions/{_q(workflow_id)}/versions", limit=limit, cursor=cursor)

    def get(self, workflow_id: str, version_id: str) -> m.WorkflowVersion:
        return self._c._get(f"/workflow_definitions/{_q(workflow_id)}/versions/{_q(version_id)}")

    def activate(self, workflow_id: str, version_id: str, *, reason: Optional[str] = None,
                 idempotency_key: Optional[str] = None) -> m.WorkflowVersionActivated:
        """Make a published version the one runs execute."""
        return self._c._post(f"/workflow_definitions/{_q(workflow_id)}/versions/{_q(version_id)}/activate",
                             {"reason": reason} if reason else {}, idempotency_key or str(uuid.uuid4()))


class _WorkflowRuns(_Res):
    def list(self, *, limit: Optional[int] = None, workflow_id: Optional[str] = None, status: Optional[str] = None,
             project_id: Optional[str] = None, cursor: Optional[str] = None) -> m.WorkflowRunList:
        """Workflow runs, newest first, a page at a time (``next_cursor``)."""
        return self._c._get("/workflow_runs", limit=limit, workflow_id=workflow_id, status=status, project_id=project_id, cursor=cursor)

    def get(self, run_id: str) -> m.WorkflowRun: return self._c._get(f"/workflow_runs/{_q(run_id)}")

    def cancel(self, run_id: str, *, reason: Optional[str] = None) -> m.WorkflowRunCancelResult:
        return self._c._post(f"/workflow_runs/{_q(run_id)}/cancel", {"reason": reason} if reason else {})


class _Departments(_Res):
    def list(self, *, include_archived: Optional[bool] = None, limit: Optional[int] = None,
             cursor: Optional[str] = None) -> m.DepartmentList:
        """The organisation's departments, a page at a time (``next_cursor``)."""
        return self._c._get("/departments", include_archived=None if include_archived is None else str(include_archived).lower(),
                            limit=limit, cursor=cursor)


class _ScheduleRuns(_Res):
    def list(self, job_id: str) -> m.ScheduledJobRunList:
        return self._c._get(f"/schedules/{_q(job_id)}/runs")


class _Schedules(_Res):
    """Scheduled jobs: cron triggers for an agent or a workflow. Writes are org admin."""
    def __init__(self, c: Kavach):
        super().__init__(c)
        self.runs = _ScheduleRuns(c)

    def list(self, *, project_id: Optional[str] = None) -> m.ScheduledJobSummaryList:
        return self._c._get("/schedules", project_id=project_id)

    def get(self, job_id: str) -> m.ScheduledJob: return self._c._get(f"/schedules/{_q(job_id)}")

    def create(self, body: Json, *, idempotency_key: Optional[str] = None) -> m.ScheduledJobCreated:
        return self._c._post("/schedules", body, idempotency_key)

    def update(self, job_id: str, body: Json) -> m.ScheduledJob:
        """Change ``name``, ``cron_expression`` or ``is_active``."""
        return self._c.request("PATCH", f"/schedules/{_q(job_id)}", json_body=body)

    def delete(self, job_id: str) -> Any:
        return self._c.request("DELETE", f"/schedules/{_q(job_id)}")


class _Brain(_Res):
    def context(self, *, user_id: Optional[str] = None, project_id: Optional[str] = None, agent_id: Optional[str] = None,
                q: Optional[str] = None, purpose: Optional[str] = None) -> m.BrainContextResolution:
        """The Brain context the resolver would give: the caller's, or (admin) another person's or agent's."""
        return self._c._get("/brain-context", user_id=user_id, project_id=project_id, agent_id=agent_id, q=q, purpose=purpose)


class _ApiKeys(_Res):
    def list(self, *, limit: Optional[int] = None, cursor: Optional[str] = None) -> m.ApiKeySummaryList:
        """Your organisation's API keys: metadata and status, never the secret."""
        return self._c._get("/api-keys", limit=limit, cursor=cursor)


class _WebhookDeliveries(_Res):
    def list(self, webhook_id: str) -> m.WebhookDeliveryList:
        return self._c._get(f"/webhooks/{_q(webhook_id)}/deliveries")


class _ServiceGrants(_Res):
    """Project-scoped grants for service identities (org admin)."""

    def list(self, *, service_user_id: Optional[str] = None, project_id: Optional[str] = None) -> m.ServiceGrantList:
        return self._c._get("/service-grants", service_user_id=service_user_id, project_id=project_id)

    def create(self, *, service_user_id: str, project_id: str, role: str, expires_at: str,
               max_authority: Optional[str] = None, idempotency_key: Optional[str] = None) -> m.ServiceGrant:
        """Grant a service identity a role (``viewer``/``member``) in one project until ``expires_at``."""
        body = {"service_user_id": service_user_id, "project_id": project_id, "role": role, "expires_at": expires_at}
        if max_authority is not None:
            body["max_authority"] = max_authority
        return self._c._post("/service-grants", body, idempotency_key or str(uuid.uuid4()))

    def revoke(self, grant_id: str) -> m.ServiceGrant:
        """Idempotent: revoking a revoked grant answers its current state."""
        return self._c._post(f"/service-grants/{_q(grant_id)}/revoke", {})
