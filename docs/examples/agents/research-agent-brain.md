# A research agent with Brain context

Ground a research agent in your organisation's Brain, preview what it will know before it runs, and check afterwards which facts it actually used.

## What you'll build

A script that previews the Brain context for a question, runs a research agent on it, and lists the facts that grounded the run with their citations.

## Prerequisites

- A research agent whose composition has a **`brain` knowledge binding**. A release reads the Brain only through that binding; without it the agent runs without Brain context.
- A project the key can reach. Project facts are included only for people who reach the project.

## Code

**Python**
```python
"""A research agent grounded in the organisation's Brain.

Usage: python research.py AGENT_ID PROJECT_ID "question"

1. Preview what the Brain would give for the question (brain.context).
2. Run the agent; its release reads the Brain through its own knowledge binding.
3. Ask which facts actually grounded the run (runs.brain_context).
"""
import sys

from kavach_ai_sdk import Kavach, NotFoundError


def main(agent_id: str, project_id: str, question: str) -> None:
    k = Kavach()

    preview = k.brain.context(project_id=project_id, q=question, purpose="chat")
    meta = preview.get("metadata") or {}
    print(f"brain preview: {meta.get('kept', 0)} facts kept, scopes={preview.get('scopes')}, "
          f"withheld={preview.get('withheld_scopes')}")
    for c in (preview.get("contradictions") or [])[:3]:
        print("  contradiction:", c)

    r = k.agent(agent_id).invoke(question)
    print(f"\nrun {r['run_id']}: {r['stop_reason']}\n{r.get('answer')}\n")

    try:
        used = k.runs.brain_context(r["run_id"])
    except NotFoundError:
        print("no Brain context recorded for this run (the agent has no brain binding)")
        return
    for f in used.get("facts") or []:
        print(f"  fact {f['fact_id']} v{f.get('version')} visible={f['visible']} {f.get('citation') or ''}")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit('usage: python research.py AGENT_ID PROJECT_ID "question"')
    main(*sys.argv[1:])
```

**TypeScript**
```js
// A research agent grounded in the organisation's Brain.
// Usage: node research.mjs AGENT_ID PROJECT_ID "question"
import { Kavach, NotFoundError } from "kavach-ai-sdk";

const [agentId, projectId, question] = process.argv.slice(2);
if (!agentId || !projectId || !question) {
  console.error('usage: node research.mjs AGENT_ID PROJECT_ID "question"');
  process.exit(2);
}
const k = new Kavach();

const preview = await k.brain.context({ project_id: projectId, q: question, purpose: "chat" });
console.log(`brain preview: ${preview.metadata?.kept ?? 0} facts kept, scopes=${JSON.stringify(preview.scopes)}, withheld=${JSON.stringify(preview.withheld_scopes)}`);

const r = await k.agent(agentId).invoke(question);
console.log(`\nrun ${r.run_id}: ${r.stop_reason}\n${r.answer}\n`);

try {
  const used = await k.runs.brainContext(r.run_id);
  for (const f of used.facts ?? []) console.log(`  fact ${f.fact_id} v${f.version} visible=${f.visible} ${f.citation ?? ""}`);
} catch (e) {
  if (!(e instanceof NotFoundError)) throw e;
  console.log("no Brain context recorded for this run (the agent has no brain binding)");
}
```

**Go**
```go
preview, err := c.Brain.Context(ctx, url.Values{"project_id": {projectID}, "q": {question}, "purpose": {"chat"}})
if err != nil { return err }
fmt.Println(len(preview.Scopes), "scopes,", len(preview.WithheldScopes), "withheld")
res, err := c.Agent(agentID).Invoke(ctx, question)
if err != nil { return err }
used, err := c.Runs.BrainContext(ctx, res.RunID)
if err == nil { fmt.Println(len(used.Facts), "facts grounded the run") }
if kavach.IsNotFound(err) { fmt.Println("no Brain context recorded"); return nil }
```

## Run it

```bash
python research.py AGENT_ID PROJECT_ID "Which suppliers missed their SLA last quarter?"
node research.mjs AGENT_ID PROJECT_ID "Which suppliers missed their SLA last quarter?"
```

## Expected output

With a Brain-bound agent:

```
brain preview: 14 facts kept, scopes=['company', 'department:procurement', 'project:...'], withheld=[]

run 0c4f...: completed
Three suppliers missed the 48-hour SLA ...

  fact 2c1e... v3 visible=True contract:acme-2026 §4
  fact 7a90... v1 visible=True policy:supplier-sla
```

Against the conformance mock (empty Brain, agent `a3` without a binding):

```
brain preview: 0 facts kept, scopes=[], withheld=[]

run r5: completed
echo:Which suppliers missed SLA last quarter?

no Brain context recorded for this run (the agent has no brain binding)
```

## How it works

- `brain.context` runs the same resolver a release runs, for the caller (or, for an org admin, another person or agent). Use it to see what an agent would know: kept facts, scopes, scopes withheld by permission and open contradictions.
- Scopes a person's agent reads: company, the requester's department and its parents, their personas, and the project. Other departments' facts are not read.
- Precedence: the more specific scope wins for descriptive facts; the broader scope wins for policies and rules. Unresolved high-impact disputes never ground a tool-using run.
- `runs.brain_context(run_id)` answers "what did it know" for one run: fact ids, versions and citations, never the fact text in the run record.
- A Brain-bound run that cannot resolve its context is refused (503 `brain_context_unavailable`) rather than running without it.

## Related

- [Read a run's trace](../basics/read-run-trace.md)
- [brain reference](../../reference/brain.md)
