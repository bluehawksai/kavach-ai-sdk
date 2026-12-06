# Kavach SDK documentation

Kavach is a governed agent platform. These SDKs call its public API from
TypeScript, Python, Go, Rust, Java and .NET. All six behave the same way and
pass the same conformance suite.

**Preview (v0.2).** The API surface may change before 1.0. Pin exact versions.
Read [stability](stability.md).

## Start here

- [Getting started](getting-started.md): API keys, base URL, install, first run.

## Concepts

- [Runs and releases](concepts/runs-and-releases.md): what `agents.run` executes.
- [Approvals and governance outcomes](concepts/governance.md): 423, 403, waiting, deciding.
- [Idempotency and retries](concepts/idempotency-and-retries.md): what is retried, and why a retry never starts a second run.
- [Event streaming and resume](concepts/events.md): SSE, `Last-Event-ID`, cancellation.
- [Errors](concepts/errors.md): one error type, one subclass or predicate per status.
- [Lists, pagination and truncation](concepts/pagination.md): the list envelope.
- [Workflows](concepts/workflows.md): start, follow and cancel a workflow run.
- [Workflow authoring](concepts/workflow-authoring.md): create, validate, publish and activate versions.
- [MCP tools](concepts/mcp-tools.md): discover and call an approved MCP server's tools.
- [Creative engine](concepts/creative-engine.md): import a graph, execute it, download its assets.
- [Model factory](concepts/model-factory.md): models, adapters, gates, promotion and rollback.
- [Webhook deliveries and signatures](concepts/webhook-signatures.md): verifying `X-Kavach-Signature`.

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
