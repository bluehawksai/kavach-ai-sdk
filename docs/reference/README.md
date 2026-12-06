# API reference

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

Base URL: `https://api.bluehawks.ai/api/v1`. Every operation needs `Authorization: Bearer <key>` except health.

| Family | Operations |
|---|---|
| [Health](health.md) | `health.health`, `health.live`, `health.ready` |
| [Capabilities](capabilities.md) | `capabilities.catalog`, `capabilities.list`, `capabilities.get` |
| [Agents](agents.md) | `agents.list`, `agents.create`, `agents.get`, `agents.update`, `agents.versions`, `agents.activity`, `agents.stats`, `agents.memory`, `agents.runtime_tools`, `agents.run`, `agents.publish` |
| [Runs](runs.md) | `runs.list`, `runs.get`, `runs.cancel`, `runs.trace`, `runs.brain_context`, `runs.events` |
| [Artifacts](artifacts.md) | `artifacts.list`, `artifacts.get`, `artifacts.content` |
| [Projects](projects.md) | `projects.list`, `projects.get` |
| [Governance](governance.md) | `governance.approvals.list`, `governance.approvals.get`, `governance.approvals.decide`, `governance.approvals.status`, `governance.policies.list`, `governance.approval_rules.list`, `governance.consents.me`, `governance.compliance_report`, `governance.actions.check`, `governance.actions.report_result` |
| [Organisation memory](org_memory.md) | `org_memory.list`, `org_memory.propose`, `org_memory.get`, `org_memory.pending` |
| [My agent memories](me.md) | `me.agent_memories.list`, `me.agent_memories.forget`, `me.agent_memories.keep`, `me.agent_memories.restore` |
| [MCP servers and tools](mcp.md) | `mcp.servers.list`, `mcp.tools.discover`, `mcp.tools.call` |
| [A2UI](a2ui.md) | `a2ui.catalog`, `a2ui.interactions` |
| [Webhooks](webhooks.md) | `webhooks.list`, `webhooks.create`, `webhooks.get`, `webhooks.rotate_secret`, `webhooks.deliveries.list` |
| [Domain events](events.md) | `events.snapshot` |
| [Workflows](workflows.md) | `workflows.list`, `workflows.create`, `workflows.get`, `workflows.update`, `workflows.run`, `workflows.validate`, `workflows.versions.publish`, `workflows.versions.list`, `workflows.versions.get`, `workflows.versions.activate` |
| [Workflow runs](workflow_runs.md) | `workflow_runs.list`, `workflow_runs.get`, `workflow_runs.cancel` |
| [Departments](departments.md) | `departments.list` |
| [Scheduled jobs](schedules.md) | `schedules.list`, `schedules.create`, `schedules.get`, `schedules.update`, `schedules.delete`, `schedules.runs.list` |
| [Brain context](brain.md) | `brain.context` |
| [API keys](api_keys.md) | `api_keys.list` |
| [Service grants](service_grants.md) | `service_grants.list`, `service_grants.create`, `service_grants.revoke` |
| [Creative engine](creative.md) | `creative.nodes.list`, `creative.graphs.compile`, `creative.graphs.import`, `creative.graphs.list`, `creative.graphs.get`, `creative.executions.submit`, `creative.executions.list`, `creative.executions.get`, `creative.executions.cancel`, `creative.assets.content` |
| [Model factory](model_factory.md) | `model_factory.adapters.promote`, `model_factory.canaries.rollback`, `model_factory.adapters.list`, `model_factory.adapters.get`, `model_factory.adapters.evaluations`, `model_factory.adapters.evaluation_status`, `model_factory.adapters.gates`, `model_factory.jobs.list`, `model_factory.jobs.get` |
| [Models](models.md) | `models.list` |
| [Release pipelines](release_pipelines.md) | `release_pipelines.get` |
| [Agent layers](agent_layers.md) | `agent_layers.list`, `agent_layers.create`, `agent_layers.versions.list`, `agent_layers.versions.create` |
| [Agent compositions](agent_compositions.md) | `agent_compositions.create`, `agent_compositions.list`, `agent_compositions.get` |

## Shared schemas

### Error

Errors have three shapes: {error:{code,message}}, {error:code,message} and {detail,code}. SDKs read code from error.code | error | code, and the message from error.message | message | detail.

| Field | Type | Notes |
|---|---|---|
| `error` | `string` or object: `code`, `message` |  |
| `code` | `string` |  |
| `message` | `string` |  |
| `detail` | `string` |  |
| `approval_id` | `string` |  |
| `rule_id` | `string` |  |
| `run_id` | `string` |  |
| `retry_after_seconds` | `integer` |  |

### RunRequest

| Field | Type | Notes |
|---|---|---|
| `task` | `string` | required.  |
| `model` | `string` | assertion: must equal the released model |
| `max_steps` | `integer` |  |
| `run_id` | `string` |  |
| `release_id` | `string` |  |
| `deployment_id` | `string` |  |
| `composition_version_id` | `string` |  |
| `agent_version_id` | `string` |  |
| `retry_of_run_id` | `string` |  |

### RunResult

| Field | Type | Notes |
|---|---|---|
| `run_id` | `string` | required.  |
| `trace_id` | `string` | required.  |
| `agent_id` | `string` |  |
| `organization_id` | `string` |  |
| `stop_reason` | `string` | required. completed | max_steps_exhausted | budget_exhausted | model_failed |
| `answer` | `string` or `null` |  |
| `steps` | `integer` |  |
| `tools_offered` | array of `string` |  |
| `released_tools` | array of `string` |  |
| `execution_source` | `string` |  |
| `model` | `string` |  |
| `release_id` | `string` or `null` |  |
| `deployment_id` | `string` or `null` |  |
| `agent_version_id` | `string` or `null` |  |
| `composition_version_id` | `string` or `null` |  |
| `evaluation_report_id` | `string` or `null` |  |
| `system_prompt_sha256` | `string` |  |
| `runtime_release_fingerprint` | `string` |  |
| `citations` | `object \| null` |  |
| `interaction` | `object` |  |
| `idempotent_replay` | `boolean` |  |

### RunEvent

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | required.  |
| `run_id` | `string` | required.  |
| `sequence` | `integer` | required. SSE id; resume with Last-Event-ID |
| `type` | `string`: `run.created`, `run.started`, `run.progress`, `run.tool.started`, `run.tool.completed`, `run.approval.required`, `run.approval.granted`, `run.approval.rejected`, `run.completed`, `run.failed`, `run.cancelled` | required.  |
| `version` | `integer` |  |
| `timestamp` | `string` | required.  |
| `correlation_id` | `string` |  |
| `trace_id` | `string` |  |
| `payload` | `object` | required.  |

