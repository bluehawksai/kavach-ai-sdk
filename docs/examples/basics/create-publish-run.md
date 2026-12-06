# Create, compose, publish and run an agent

Take one agent from nothing to an answer in a single script: create it, compose it from an archetype, publish a release and run it.

## What you'll build

A script that creates an "Incident summariser" agent in a project, gives it instructions, waits for its release pipeline to go live and asks it one question.

## Prerequisites

- The SDK installed and `KAVACH_API_KEY` set ([Getting started](../../getting-started.md)).
- An **org admin** key. A member's publish is a request an admin accepts.
- A project id (`projects.list()`) and an archetype key (`agentLayers.list({ layer_kind: "archetype" })`), for example `enterprise-research`.

## Code

**Python**
```python
"""Create, compose, publish and run an agent.

Usage: python quickstart.py PROJECT_ID [ARCHETYPE]
Reads KAVACH_API_KEY and KAVACH_BASE_URL. Composing and publishing need an org admin key.
"""
import sys

from kavach_ai_sdk import ApprovalRequiredError, Kavach


def main(project_id: str, archetype: str) -> None:
    k = Kavach()

    agent = k.agents.create(
        name="Incident summariser",
        project_id=project_id,
        description="Summarises yesterday's incidents",
    )
    print("created agent", agent["id"])

    composition = k.agents.compose(
        agent["id"],
        archetype=archetype,
        instructions="Summarise yesterday's incidents in five bullet points.",
    )
    print("composition", composition["id"], "version", composition["version_number"])

    try:
        release = k.agents.publish_and_wait(agent["id"], interval=1.0)
    except ApprovalRequiredError as e:
        # A person must approve the release. approval_id is the pipeline id.
        sys.exit(f"waiting for an admin to approve pipeline {e.approval_id}")
    print("release pipeline", release["id"], release["status"])

    result = k.agent(agent["id"]).invoke("Summarise yesterday's incidents")
    print(result["stop_reason"], result.get("answer"))


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("usage: python quickstart.py PROJECT_ID [ARCHETYPE]")
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "enterprise-research")
```

**TypeScript**
```js
// Create, compose, publish and run an agent.
// Usage: node quickstart.mjs PROJECT_ID [ARCHETYPE]
// Reads KAVACH_API_KEY and KAVACH_BASE_URL. Composing and publishing need an org admin key.
import { ApprovalRequiredError, Kavach } from "kavach-ai-sdk";

const [projectId, archetype = "enterprise-research"] = process.argv.slice(2);
if (!projectId) {
  console.error("usage: node quickstart.mjs PROJECT_ID [ARCHETYPE]");
  process.exit(2);
}
const k = new Kavach();

const agent = await k.agents.create({
  name: "Incident summariser",
  project_id: projectId,
  description: "Summarises yesterday's incidents",
});
console.log("created agent", agent.id);

const composition = await k.agents.compose(agent.id, {
  archetype,
  instructions: "Summarise yesterday's incidents in five bullet points.",
});
console.log("composition", composition.id, "version", composition.version_number);

let release;
try {
  release = await k.agents.publishAndWait(agent.id, {}, { intervalMs: 1000 });
} catch (e) {
  if (!(e instanceof ApprovalRequiredError)) throw e;
  // A person must approve the release. approvalId is the pipeline id.
  console.error(`waiting for an admin to approve pipeline ${e.approvalId}`);
  process.exit(1);
}
console.log("release pipeline", release.id, release.status);

const result = await k.agent(agent.id).invoke("Summarise yesterday's incidents");
console.log(result.stop_reason, result.answer);
```

**Go**
```go
func quickstart(ctx context.Context, c *kavach.Client, projectID string) error {
	agent, err := c.Agents.Create(ctx, kavach.M{
		"name":        "Incident summariser",
		"project_id":  projectID,
		"description": "Summarises yesterday's incidents",
	}, "")
	if err != nil {
		return err
	}
	fmt.Println("created agent", agent.ID)
	comp, err := c.Agents.Compose(ctx, agent.ID, kavach.ComposeOptions{
		Archetype:    "enterprise-research",
		Instructions: "Summarise yesterday's incidents in five bullet points.",
	})
	if err != nil {
		return err
	}
	fmt.Println("composition", comp.ID, "version", comp.VersionNumber)
	release, err := c.Agents.PublishAndWait(ctx, agent.ID, nil, time.Second, 30*time.Minute)
	if kavach.IsApprovalRequired(err) {
		var e *kavach.Error
		errors.As(err, &e)
		return fmt.Errorf("waiting for an admin to approve pipeline %s", e.ApprovalID())
	}
	if err != nil {
		return err
	}
	fmt.Println("release pipeline", release.ID, release.Status)
	res, err := c.Agent(agent.ID).Invoke(ctx, "Summarise yesterday's incidents")
	if err != nil {
		return err
	}
	fmt.Println(res.StopReason, deref(res.Answer))
	return nil
}```

**Rust**
```rust
use kavach_ai_sdk::Kavach;
use serde_json::json;
use std::time::Duration;

let k = Kavach::from_env()?;
let agent = k.create_agent(&json!({
    "name": "Incident summariser",
    "project_id": project_id,
    "description": "Summarises yesterday's incidents",
}), None).await?;
let agent_id = agent.id.expect("the server returns the new agent's id");
k.compose_agent(&agent_id, "enterprise-research",
    Some("Summarise yesterday's incidents in five bullet points."), None, None).await?;
match k.publish_agent_and_wait(&agent_id, &json!({}), Duration::from_secs(5), Some(Duration::from_secs(1800))).await {
    Err(e) if e.is_approval_required() => println!("waiting for an admin, pipeline {:?}", e.approval_id()),
    Err(e) => return Err(e),
    Ok(p) => {
        println!("release pipeline {:?} {:?}", p.id, p.status);
        let r = k.agent(&agent_id).invoke("Summarise yesterday's incidents").await?;
        println!("{} {:?}", r.stop_reason, r.answer);
    }
}
```

**Java**
```java
Kavach k = Kavach.builder().build();
Models.AgentSaved agent = k.agents().create(Map.of(
    "name", "Incident summariser",
    "project_id", projectId,
    "description", "Summarises yesterday's incidents"), null);
k.agents().compose(agent.id, "enterprise-research",
    "Summarise yesterday's incidents in five bullet points.", null, null);
try {
    Models.ReleasePipeline release = k.agents().publishAndWait(agent.id);
    System.out.println("release pipeline " + release.id + " " + release.status);
    Models.RunResult r = k.agent(agent.id).invoke("Summarise yesterday's incidents");
    System.out.println(r.stopReason + " " + r.answer);
} catch (KavachException.ApprovalRequired e) {
    System.out.println("waiting for an admin, pipeline " + e.approvalId());
}
```

**.NET**
```csharp
var k = new KavachClient();
var agent = await k.Agents.CreateAsync(new {
    name = "Incident summariser",
    project_id = projectId,
    description = "Summarises yesterday's incidents",
});
await k.Agents.ComposeAsync(agent.Id!, "enterprise-research",
    "Summarise yesterday's incidents in five bullet points.");
try
{
    var release = await k.Agents.PublishAndWaitAsync(agent.Id!);
    Console.WriteLine($"release pipeline {release.Id} {release.Status}");
    var r = await k.Agent(agent.Id!).InvokeAsync("Summarise yesterday's incidents");
    Console.WriteLine($"{r.StopReason} {r.Answer}");
}
catch (ApprovalRequiredException e) { Console.WriteLine($"waiting for an admin, pipeline {e.ApprovalId}"); }
```

## Run it

```bash
python quickstart.py PROJECT_ID enterprise-research
node quickstart.mjs PROJECT_ID enterprise-research
```

## Expected output

```
created agent 6f1c...
composition 9a2e... version 1
release pipeline 41d0... succeeded
completed - Two P1 incidents (payments, login) ...
```

Against the conformance mock the script reaches `release pipeline pl1 succeeded`, then the last call answers 404: the mock has no run route for a freshly created agent.

## How it works

- `agents.create` sends an `Idempotency-Key` for you, so a retried request never creates a second agent.
- `agents.compose` builds what the Studio's *Compose and evaluate* builds: the archetype under your organisation's layer, with the agent's identity and your instructions. Composing the same content again reuses the existing layer version.
- `agents.run` never runs a draft. It runs the agent's one live release, which only `publish` produces. That is why the script publishes before it runs.
- `publish_and_wait` / `publishAndWait` polls the release pipeline (check → quality → safety → package → approval → go live). It raises `ApprovalRequiredError` when a person must approve; its `approval_id` is the **pipeline** id. A failed check raises an error with code `publish_failed`.
- `client.agent(id).invoke(task)` is a shortcut for `agents.run` that returns when the run ends. Check `stop_reason`: only `completed` means the agent finished on its own terms.

## Related

- [Quickstart](../../quickstart.md) explains each step in more depth.
- [Handling ApprovalRequired](handle-approval.md)
- [Publish an agent from GitHub Actions](../production/github-actions-publish.md)
