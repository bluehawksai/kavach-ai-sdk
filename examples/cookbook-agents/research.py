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
