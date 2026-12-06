# Examples

Complete, copy-pasteable recipes for the Kavach SDKs, from a first run to production patterns. Each recipe says what you will build, what you need, the full code, the output to expect and how it works.

## How the recipes are organised

| Level | What it covers |
|---|---|
| **Basics** | create and publish an agent, stream, batch, approvals, retries, errors, paging, traces |
| **Agents and workflows** | triage and research agents, workflows and schedules, MCP tools, memory, the creative engine, the model factory |
| **Integrations** | LangGraph, LangChain, CrewAI, the OpenAI Agents SDK, the Vercel AI SDK, and migrating a LangGraph app |
| **Production** | webhooks, service identities, backends, Next.js, CI publishing, tracing, cancellation, testing |

Every recipe has Python and TypeScript. Recipes built from core calls also show Go, Rust, Java and .NET.

## Run them without an account

The full programs live in [`sdks/examples`](../../examples) (`cookbook-basics`, `cookbook-agents`, `cookbook-integrations`, `cookbook-production`). Most of them run against the conformance mock server:

```bash
node sdks/conformance/mock-server.mjs 4313
export KAVACH_API_KEY=bsk_test KAVACH_BASE_URL=http://127.0.0.1:4313/api/v1
python sdks/examples/cookbook-basics/stream.py a3 "Draft the weekly report"
```

Each recipe's "Expected output" says what the mock prints and what a real organisation prints. Recipes that need a model or a framework server (CrewAI, the OpenAI Agents SDK, Next.js) say so.

The Python, TypeScript and Go programs in `sdks/examples` are the tested versions. The Rust, Java and .NET snippets on these pages are excerpts written against each SDK's reference; check them against your SDK version.

## Against your organisation

Leave `KAVACH_BASE_URL` unset and use your own `bsk_` key. Runs execute your agents' live, evaluated releases and pass your organisation's governance policy, so a recipe may stop at an approval that a person decides in the Studio.
