# Getting started

## 1. Get an API key

An org admin creates an API key in the Kavach Studio. Keys start with
`bsk_`. A key acts with the permissions of the identity it was issued to.

Keep the key on a server. Never ship it to a browser or a mobile app.

## 2. Set the environment

Every SDK reads two variables:

| Variable | Default | Meaning |
|---|---|---|
| `KAVACH_API_KEY` | none (required) | sent as `Authorization: Bearer <key>` |
| `KAVACH_BASE_URL` | `https://api.bluehawks.ai/api/v1` | API root, including `/api/v1` |

```bash
export KAVACH_API_KEY=bsk_...
```

You can also pass both in code (shown below).

## 3. Install

| Language | Install |
|---|---|
| TypeScript / JavaScript | `npm install kavach-ai-sdk` (Node 18+, Deno, Bun) |
| Python | `pip install kavach-ai-sdk` (3.9+), import `kavach_ai_sdk` |
| Go | `go get github.com/bluehawksai/kavach-ai-sdk/go` |
| Rust | `kavach-ai-sdk = "0.1"` in `Cargo.toml` (tokio) |
| Java | Maven `ai.bluehawks:kavach-ai-sdk:0.3.1` (Java 11+) |
| .NET | `dotnet add package KavachAI.Sdk` (.NET 8) |

Pin the exact version while the SDKs are in preview.

## 4. Create a client

**TypeScript**
```ts
import { Kavach } from "kavach-ai-sdk";
const k = new Kavach();                                  // from the environment
const k2 = new Kavach({ apiKey: "bsk_...", baseUrl: "https://api.bluehawks.ai/api/v1" });
```

**Python**
```python
from kavach_ai_sdk import Kavach, AsyncKavach
k = Kavach()                                             # from the environment
k2 = Kavach("bsk_...", base_url="https://api.bluehawks.ai/api/v1")
ak = AsyncKavach()                                       # same methods, awaitable
```

**Go**
```go
c, err := kavach.New()                                   // from the environment
c2, err := kavach.New(kavach.WithAPIKey("bsk_..."), kavach.WithBaseURL("https://api.bluehawks.ai/api/v1"))
```

**Rust**
```rust
let k = kavach_ai_sdk::Kavach::from_env()?;
let k2 = kavach_ai_sdk::Kavach::new("bsk_...", "https://api.bluehawks.ai/api/v1");
```

**Java**
```java
Kavach k = Kavach.builder().build();                     // from the environment
Kavach k2 = Kavach.builder().apiKey("bsk_...").baseUrl("https://api.bluehawks.ai/api/v1").build();
```

**.NET**
```csharp
var k = new KavachClient();                              // from the environment
var k2 = new KavachClient(new KavachOptions { ApiKey = "bsk_...", BaseUrl = "https://api.bluehawks.ai/api/v1" });
```

## 5. Check the connection

`health.get()` needs no key's permissions and returns `{status, api_version, ...}`.

| Language | Call |
|---|---|
| TypeScript | `await k.health.get()` |
| Python | `k.health.get()` |
| Go | `c.Health.Get(ctx)` |
| Rust | `k.health().await?` |
| Java | `k.health().get()` |
| .NET | `await k.Health.GetAsync()` |

## 6. Run an agent

List the agents you may run, then run one. The call returns when the run ends.

**TypeScript**
```ts
const agents = await k.agents.list({ runnable: true });
const result = await k.agents.run(agents.items[0].id as string, { task: "Summarise yesterday's incidents" });
console.log(result.stop_reason, result.answer);
```

**Python**
```python
agents = k.agents.list(runnable=True)
result = k.agents.run(agents["items"][0]["id"], "Summarise yesterday's incidents")
print(result["stop_reason"], result["answer"])
```

**Go**
```go
agents, _ := c.Agents.List(ctx, url.Values{"runnable": {"true"}})
res, err := c.Agents.Run(ctx, agents.Items[0]["id"].(string), kavach.RunRequest{Task: "Summarise yesterday's incidents"})
fmt.Println(res.StopReason, *res.Answer)
```

**Rust**
```rust
let agents = k.list_agents(&[("runnable", "true".into())]).await?;
let id = agents.items[0]["id"].as_str().unwrap();
let res = k.run_agent(id, &RunRequest::new("Summarise yesterday's incidents"), None).await?;
println!("{} {:?}", res.stop_reason, res.answer);
```

**Java**
```java
JsonNode agents = k.agents().list(Map.of("runnable", "true"));
JsonNode res = k.agents().run(agents.get("items").get(0).get("id").asText(), Kavach.task("Summarise yesterday's incidents"), null);
System.out.println(res.get("stop_reason").asText() + " " + res.path("answer").asText());
```

**.NET**
```csharp
var agents = await k.Agents.ListAsync(new Dictionary<string, object?> { ["runnable"] = "true" });
var res = await k.Agents.RunAsync(agents["items"]![0]!["id"]!.GetValue<string>(), new RunRequest("Summarise yesterday's incidents"));
Console.WriteLine($"{res["stop_reason"]} {res["answer"]}");
```

A run can also stop for governance reasons. Read
[approvals and governance outcomes](concepts/governance.md) before you ship.

No runnable agent yet? The [Quickstart](quickstart.md) creates one,
publishes it and runs it.

## Try it without a Kavach account

The conformance mock server answers a fixed set of calls:

```bash
node sdks/conformance/mock-server.mjs 4313
export KAVACH_API_KEY=bsk_test KAVACH_BASE_URL=http://127.0.0.1:4313/api/v1
```

It knows agents `a1` (succeeds after one 503), `locked` (423, approval `ap1`),
`denied` (403, rule `rule-7`) and `conflict` (409); runs `r1`, `r2`, `r3`
(event streams) and `done`. The [examples](../examples) use it.

## Calling an endpoint the SDK does not wrap

Each SDK has a raw request method that keeps auth, retries and error mapping:
`k.request(method, path, opts)` (TypeScript), `k.request(method, path, params=, json_body=)`
(Python), `c.Request(ctx, method, path, query, body, headers, &out)` (Go),
`k.request(method, path, query, body, idempotency_key)` (Rust),
`k.request(method, path, query, body, idempotencyKey)` (Java),
`k.RequestAsync(method, path, query, body, idempotencyKey)` (.NET).
