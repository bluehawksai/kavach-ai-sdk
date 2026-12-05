# Idempotency and retries

## What the SDKs retry

An SDK retries a request only when repeating it cannot cause a second
effect:

- every `GET`;
- any request that carries an `Idempotency-Key` header.

It retries on network errors and on `429`, `502`, `503`, `504`, up to
`maxRetries` times (default 3). It honours `Retry-After`; otherwise it backs
off exponentially (0.5 s, 1 s, 2 s, ... capped at 8 s) with jitter.

A `POST` without a key, such as `runs.cancel` or `approvals.decide`, is never
retried. If it fails on the network you do not know whether it took effect;
read the state back before trying again.

## Runs always carry a key

`agents.run` always sends an `Idempotency-Key`. If you do not pass one, the
SDK generates a UUID once and reuses it for every retry of that call. So a
503 halfway through never starts a second run.

The server keys a request by requester, agent, resolved release and body:

| Server answer | Meaning | SDK behaviour |
|---|---|---|
| `200` with `idempotent_replay: true` | the same request already ran; this is its result | returned |
| `409 idempotency_key_in_progress` | the same request is still running | waited out and retried |
| `409 idempotency_key_conflict` | the key was used for a **different** request | raised as a conflict error, not retried |

## Pass your own key when the caller may repeat

The generated key protects one call. It does not protect your program from
running the same job twice, for example after a crash or a re-delivered queue
message. For that, derive the key from your own job identity and pass it:

**TypeScript**
```ts
await k.agents.run(agentId, { task }, { idempotencyKey: `invoice-${invoiceId}` });
```

**Python**
```python
k.agents.run(agent_id, task, idempotency_key=f"invoice-{invoice_id}")
```

**Go**
```go
c.Agents.Run(ctx, agentID, kavach.RunRequest{Task: task, IdempotencyKey: "invoice-" + invoiceID})
```

**Rust**
```rust
k.run_agent(agent_id, &RunRequest::new(task), Some(&format!("invoice-{invoice_id}"))).await?;
```

**Java**
```java
k.agents().run(agentId, Kavach.task(task), "invoice-" + invoiceId);
```

**.NET**
```csharp
await k.Agents.RunAsync(agentId, new RunRequest(task), idempotencyKey: $"invoice-{invoiceId}");
```

Keys are 1 to 255 characters. Use one key per distinct request: the same
key with a different task is a conflict. See the
[batch runner example](../../examples/dotnet-batch-runner).

`org_memory.propose`, `webhooks.create` and `a2ui.interact` also accept a
key. Pass one if you want those calls retried safely.

## After approval

A repeat after an approval is a new request. Let the SDK generate a new key,
or derive one that differs from the refused call's key.

## Configuring retries

| Language | Setting |
|---|---|
| TypeScript | `new Kavach({ maxRetries: 5, timeoutMs: 300_000 })` |
| Python | `Kavach(max_retries=5, timeout=300)` |
| Go | `kavach.New(kavach.WithMaxRetries(5))` |
| Rust | `let mut k = Kavach::from_env()?; k.max_retries = 5;` (timeout fixed at 120 s) |
| Java | `Kavach.builder().maxRetries(5).timeout(Duration.ofMinutes(5))` |
| .NET | `new KavachOptions { MaxRetries = 5, Timeout = TimeSpan.FromMinutes(5) }` |

A run executes synchronously, so the default request timeout is 120 s. Raise
it for long runs.
