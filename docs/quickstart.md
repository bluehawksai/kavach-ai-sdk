# Quickstart: create, compose, publish and run an agent

This page takes one agent from nothing to an answer:

1. **Create** the agent in a project.
2. **Compose** it: pick an archetype and give it instructions.
3. **Publish** it, so Kavach checks, evaluates and releases it.
4. **Run** it and read the answer.

It assumes you finished [Getting started](getting-started.md): the SDK is
installed and `KAVACH_API_KEY` is set.

## Why publish comes before run

`agents.run` never runs your draft. It runs the agent's **one live
release**: a fixed prompt, model and tool set that passed the release
pipeline (check → quality → safety → package → approval → go live). A
freshly created agent has no release, so running it is refused with `409`.

`publish` starts that pipeline. `publishAndWait` / `publish_and_wait` also
polls it until the release is live. Two things can stop it on the way:

- **A person must approve.** An org admin approves a release before it goes
  live. When you are not an org admin, your publish is a *request* that an
  admin accepts. The wait then raises `ApprovalRequiredError`. Its
  `approval_id` is the **pipeline id**; an admin approves it in the Studio
  (Agent → Publish).
- **A check fails.** The wait raises an error with code `publish_failed`
  and the pipeline's `failure_reason`.

A run is evaluated, approved and traceable. That is the guarantee the extra
step buys.

## What you need

| Value | Where it comes from |
|---|---|
| `PROJECT_ID` | `projects.list()`, or the Studio's project switcher |
| `ARCHETYPE` | the base type the agent is built on, a `layer_key` from `agentLayers.list({ layer_kind: "archetype" })` / `agent_layers.list(layer_kind="archetype")`, e.g. `enterprise-research`. It sets the most the agent may do (which tools it can be given). |

Composing and publishing need an **org admin** key. A member's publish is a request an admin accepts.

## 1. Create the agent

**TypeScript**
```ts
import { Kavach } from "kavach-ai-sdk";
const k = new Kavach();

const agent = await k.agents.create({
  name: "Incident summariser",
  project_id: PROJECT_ID,
  description: "Summarises yesterday's incidents",
});
```

**Python**
```python
from kavach_ai_sdk import Kavach
k = Kavach()

agent = k.agents.create(
    name="Incident summariser",
    project_id=PROJECT_ID,
    description="Summarises yesterday's incidents",
)
```

**Go**
```go
c, _ := kavach.New()
agent, err := c.Agents.Create(ctx, kavach.M{
	"name":        "Incident summariser",
	"project_id":  projectID,
	"description": "Summarises yesterday's incidents",
}, "")
```

**Rust**
```rust
let k = Kavach::from_env()?;
let agent = k.create_agent(&json!({
    "name": "Incident summariser",
    "project_id": project_id,
    "description": "Summarises yesterday's incidents",
}), None).await?;
```

**Java**
```java
Kavach k = Kavach.builder().build();
Models.AgentSaved agent = k.agents().create(Map.of(
    "name", "Incident summariser",
    "project_id", projectId,
    "description", "Summarises yesterday's incidents"), null);
```

**.NET**
```csharp
var k = new KavachClient();
var agent = await k.Agents.CreateAsync(new {
    name = "Incident summariser",
    project_id = projectId,
    description = "Summarises yesterday's incidents",
});
```

`create` sends an `Idempotency-Key` for you, so a retried request never
creates a second agent. Later changes go through `agents.update`; the live
release stays as it is until the next publish.

## 2. Compose it

`compose` builds what the Studio's *Compose and evaluate* builds: the archetype
under your organisation's layer (`org:<org id>`), whose new version carries the
agent's name and your instructions. The composition is keyed `agent-<agent id>`,
so `publish` finds it without being given its id. Composing the same content
again reuses the existing layer version. `tools` (optional) narrows the
archetype's tools; `model` (optional) is recorded as the agent's model. The
release pipeline evaluates on your organisation's configured model.

**TypeScript**
```ts
await k.agents.compose(agent.id, {
  archetype: "enterprise-research",
  instructions: "Summarise yesterday's incidents in five bullet points.",
});
```

**Python**
```python
k.agents.compose(agent["id"], archetype="enterprise-research",
                 instructions="Summarise yesterday's incidents in five bullet points.")
```

**Go**
```go
_, err = c.Agents.Compose(ctx, agent.ID, kavach.ComposeOptions{
	Archetype:    "enterprise-research",
	Instructions: "Summarise yesterday's incidents in five bullet points.",
})
```

**Rust**
```rust
k.compose_agent(&agent_id, "enterprise-research",
    Some("Summarise yesterday's incidents in five bullet points."), None, None).await?;
```

**Java**
```java
k.agents().compose(agent.id, "enterprise-research",
    "Summarise yesterday's incidents in five bullet points.", null, null);
```

**.NET**
```csharp
await k.Agents.ComposeAsync(agent.Id!, "enterprise-research",
    "Summarise yesterday's incidents in five bullet points.");
```

The lower-level calls are there when you need them: `agentLayers` (list,
create, versions) and `agentCompositions` (create, list, get).

## 3. Publish it

**TypeScript**
```ts
import { ApprovalRequiredError } from "kavach-ai-sdk";
try {
  const release = await k.agents.publishAndWait(agent.id);
  console.log("live:", release.status); // "succeeded"
} catch (e) {
  if (e instanceof ApprovalRequiredError) console.log("waiting for an admin, pipeline", e.approvalId);
  else throw e;
}
```

**Python**
```python
from kavach_ai_sdk import ApprovalRequiredError
try:
    release = k.agents.publish_and_wait(agent["id"])
    print("live:", release["status"])  # "succeeded"
except ApprovalRequiredError as e:
    print("waiting for an admin, pipeline", e.approval_id)
```

**Go**
```go
release, err := c.Agents.PublishAndWait(ctx, agent.ID, nil, 5*time.Second, 30*time.Minute)
if kavach.IsApprovalRequired(err) {
	log.Println("waiting for an admin") // approve in the Studio, then poll c.ReleasePipelines.Get
}
```

**Rust**
```rust
let release = k.publish_agent_and_wait(
    &agent_id,
    &json!({}),
    Duration::from_secs(5),
    Some(Duration::from_secs(1800)),
).await?;
```

**Java**
```java
Models.ReleasePipeline release = k.agents().publishAndWait(agent.id);
```

**.NET**
```csharp
var release = await k.Agents.PublishAndWaitAsync(agent.Id!);
```

With no `composition_version_id`, publish releases the agent's latest composition. Prefer to return straight away? Call `agents.publish` (it answers with the
`pipeline`) and check it later with `releasePipelines.get(pipelineId)` /
`release_pipelines.get(pipeline_id)`.

## 4. Run it and read the answer

`client.agent(id)` is a handle with `invoke`, `stream` and `batch`.
`invoke` runs the live release and returns when the run ends.

**TypeScript**
```ts
const result = await k.agent(agent.id).invoke("Summarise yesterday's incidents");
console.log(result.stop_reason, result.answer);
```

**Python**
```python
result = k.agent(agent["id"]).invoke("Summarise yesterday's incidents")
print(result["stop_reason"], result["answer"])
```

**Go**
```go
res, err := c.Agent(agent.ID).Invoke(ctx, "Summarise yesterday's incidents")
fmt.Println(res.StopReason, *res.Answer)
```

**Rust**
```rust
let res = k.agent(&agent_id).invoke("Summarise yesterday's incidents").await?;
println!("{} {:?}", res.stop_reason, res.answer);
```

**Java**
```java
Models.RunResult res = k.agent(agent.id).invoke("Summarise yesterday's incidents");
System.out.println(res.answer);
```

**.NET**
```csharp
var res = await k.Agent(agent.Id!).InvokeAsync("Summarise yesterday's incidents");
Console.WriteLine($"{res.StopReason} {res.Answer}");
```

The result carries `run_id`, `trace_id`, `stop_reason` and `answer`. Keep
`run_id`: it opens the run's events and trace ([Runs and traces](concepts/runs-and-releases.md)).

## When the run itself needs an approval

Policy can also ask a person to approve a **run** (`423`,
`approval_required`). Wait for it, then repeat the same task:

**TypeScript**
```ts
try {
  return await k.agent(id).invoke(task);
} catch (e) {
  if (!(e instanceof ApprovalRequiredError)) throw e;
  await k.governance.approvals.wait(e.approvalId);
  return await k.agent(id).invoke(task);
}
```

**Python**
```python
try:
    return k.agent(agent_id).invoke(task)
except ApprovalRequiredError as e:
    k.governance.approvals.wait(e.approval_id)
    return k.agent(agent_id).invoke(task)
```

More in [Approvals](concepts/governance.md).

## Next

- [Run, stream and batch](basics/run-and-stream.md)
- [Handling errors](concepts/errors.md)
- [Coming from LangGraph](integrations/coming-from-langgraph.md)
