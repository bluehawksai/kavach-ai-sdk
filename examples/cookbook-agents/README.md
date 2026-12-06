# Cookbook: agents and workflows (Python, TypeScript)

The runnable programs behind the [agents and workflows recipes](../../docs/examples/README.md).

| Recipe | Python | TypeScript |
|---|---|---|
| [A support-triage agent](../../docs/examples/agents/support-triage-agent.md) | `triage.py` | `triage.mjs` |
| [A research agent with Brain context](../../docs/examples/agents/research-agent-brain.md) | `research.py` | `research.mjs` |
| [Author and run a workflow](../../docs/examples/agents/author-and-run-workflow.md) | `workflow.py` | `workflow.mjs` |
| [Run a workflow on a schedule](../../docs/examples/agents/schedule-workflow-runs.md) | `scheduled_workflow.py` | |
| [Discover and call MCP tools](../../docs/examples/agents/mcp-discover-and-call.md) | `mcp_tools.py` | `mcp-tools.mjs` |
| [Propose and recall memory](../../docs/examples/agents/memory-propose-and-recall.md) | `memory.py` | `memory.mjs` |
| [A creative-engine job with cancel](../../docs/examples/agents/creative-job-with-cancel.md) | `creative_job.py` | `creative-job.mjs` |
| [Promote an adapter, roll back a canary](../../docs/examples/agents/model-factory-promote-rollback.md) | `model_factory.py` | `model-factory.mjs` |

## Run against the mock

```bash
node sdks/conformance/mock-server.mjs 4313 &
export KAVACH_API_KEY=bsk_test KAVACH_BASE_URL=http://127.0.0.1:4313/api/v1
cd sdks/examples/cookbook-agents
python workflow.py author "Ticket intake"
python workflow.py run w1 --wait 5
python mcp_tools.py p1 search
python creative_job.py g1 --cancel
python model_factory.py promote ad1
```

Every program here runs against the mock except `memory.py` / `memory.mjs` (the mock has no organisation-memory routes). `triage` and `research` run, but the mock's agent echoes its task, so they take their fallback paths.
