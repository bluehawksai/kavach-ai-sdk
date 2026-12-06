# Kavach SDK documentation

Kavach is a governed agent platform. These SDKs call its public API from
TypeScript, Python, Go, Rust, Java and .NET. All six behave the same way and
pass the same conformance suite.

**Preview (v0.3).** The API surface may change before 1.0. Pin exact versions.
Read [stability](stability.md).

The pages go from basic to advanced. If you read only one, read the
[Quickstart](quickstart.md).

## Getting started

- [Getting started](getting-started.md): install, API key, first call.
- [Quickstart](quickstart.md): create an agent, publish it, run it, read the answer.

## Basics

- [Run, stream and batch](basics/run-and-stream.md): `invoke`, `stream`, `batch`.
- [Runs and traces](concepts/runs-and-releases.md): what a run executes, and reading it afterwards.
- [Streaming events](concepts/events.md): SSE, `Last-Event-ID`, cancellation.
- [Handling errors](concepts/errors.md): one error type, one subclass or predicate per status.
- [Approvals](concepts/governance.md): 423, 403, waiting, deciding.

## Guides

- [Projects](guides/projects.md): where agents live, and scoping calls.
- [Workflows](concepts/workflows.md): start, follow and cancel a workflow run.
- [Workflow authoring](concepts/workflow-authoring.md): create, validate, publish and activate versions.
- [MCP tools](concepts/mcp-tools.md): discover and call an approved MCP server's tools.
- [Memory](guides/memory.md): your agent memories and organisation memory.
- [Creative engine](concepts/creative-engine.md): import a graph, execute it, download its assets.
- [Model factory](concepts/model-factory.md): models, adapters, gates, promotion and rollback.

## Integrations

- [Coming from LangGraph](integrations/coming-from-langgraph.md): concepts side by side.
- [Framework integrations](integrations/frameworks.md): LangChain, LangGraph, CrewAI, OpenAI Agents, Vercel AI SDK.

## Advanced

- [Authentication and service identities](advanced/authentication.md)
- [Idempotency and retries](concepts/idempotency-and-retries.md): what is retried, and why a retry never starts a second run.
- [Pagination](concepts/pagination.md): the list envelope.
- [Webhooks and signatures](concepts/webhook-signatures.md): verifying `X-Kavach-Signature`.
- [Timeouts, async clients and tracing](advanced/clients.md)

## Reference

- [API reference](reference/README.md): every operation, with the call in each language.
  Generated from `spec/openapi.json` by `gen-reference.mjs`.

## Examples

Runnable programs in [`../examples`](../examples). Each runs against the
conformance mock server.

| Example | Language | Shows |
|---|---|---|
| [research-agent](../examples/python-research-agent) | Python | run, approval, events, artifacts |
| [approvals-bot](../examples/typescript-approvals-bot) | TypeScript | list and decide approvals |
| [run-and-stream](../examples/go-run-and-stream) | Go | run, stream, cancel on Ctrl-C |
| [batch-runner](../examples/dotnet-batch-runner) | .NET | batch runs with stable idempotency keys |

## Conventions in these pages

Examples use a client called `k` (`c` in Go). IDs such as `AGENT_ID` are
placeholders. Go and Rust snippets omit error plumbing where it adds nothing.
