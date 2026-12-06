# A CrewAI crew with a Kavach tool

Give a CrewAI crew a governed Kavach agent as a research tool, and put Kavach governance in front of the crew's own side-effecting tool.

## What you'll build

A two-agent crew: an analyst that researches through a Kavach agent (`KavachCrewTool`), and a writer that posts the summary through a tool Kavach must admit (`governed_tool`).

## Prerequisites

- `pip install "kavach-ai-sdk[crewai]"` and the model key CrewAI uses (`OPENAI_API_KEY` by default).
- A Kavach agent with a live release, and a project id for the governed tool.

## Code

**Python**
```python
"""A CrewAI crew that delegates research to a Kavach agent and posts through a governed tool.

pip install "kavach-ai-sdk[crewai]"
Usage: python crewai_crew.py AGENT_ID PROJECT_ID "topic"
Reads KAVACH_API_KEY, KAVACH_BASE_URL and the model key CrewAI uses (OPENAI_API_KEY by default).
"""
import sys

from crewai import Agent, Crew, Task
from crewai.tools import BaseTool

from kavach_ai_sdk import Kavach
from kavach_ai_sdk.integrations import GovernanceDenied
from kavach_ai_sdk.integrations.crewai import KavachCrewTool, governed_tool


class PostToChannel(BaseTool):
    name: str = "post_to_channel"
    description: str = "Post a message to the team channel."

    def _run(self, message: str) -> str:
        return f"posted {len(message)} characters"  # your real integration goes here


def main(agent_id: str, project_id: str, topic: str) -> None:
    k = Kavach()
    research = KavachCrewTool(client=k, agent_id=agent_id, name="kavach_research",
                              description="Researches a topic with the organisation's governed research agent.")
    post = governed_tool(PostToChannel(), k, effect="external", project_id=project_id)

    analyst = Agent(role="Analyst", goal="Find the facts that matter", backstory="Careful and brief.",
                    tools=[research])
    writer = Agent(role="Writer", goal="Tell the team in five lines", backstory="Plain English only.",
                   tools=[post])
    crew = Crew(agents=[analyst, writer], tasks=[
        Task(description=f"Research: {topic}", expected_output="Key facts with sources", agent=analyst),
        Task(description="Summarise the research and post it to the channel", expected_output="The posted text",
             agent=writer),
    ])
    try:
        print(crew.kickoff())
    except GovernanceDenied as e:
        sys.exit(f"Kavach refused a tool call: {e}")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit('usage: python crewai_crew.py AGENT_ID PROJECT_ID "topic"')
    main(*sys.argv[1:])
```

CrewAI is Python-only, so this recipe has no TypeScript version. In TypeScript, use the [LangChain](langchain-tool-and-runnable.md) or [Vercel AI SDK](vercel-ai-chat-route.md) integrations.

## Run it

```bash
python crewai_crew.py AGENT_ID PROJECT_ID "Why did renewals drop in Q3?"
```

## Expected output

The crew's final output, for example:

```
Renewals dropped 8% in Q3, mostly in the mid-market segment after the price change ...
```

If policy denies `post_to_channel`, the run stops with `Kavach refused a tool call: tool 'post_to_channel' denied by Kavach governance (rule ...)`.

This recipe needs a model, so it was not run against the conformance mock.

## How it works

- `KavachCrewTool(client=k, agent_id=...)` is a CrewAI `BaseTool` with one input, `task`. When the analyst uses it, Kavach runs the agent's live release and returns the answer. A run that needs approval is waited for and repeated.
- `governed_tool(tool, k, effect=..., project_id=...)` returns a tool with the same name, description and arguments whose `_run` first asks Kavach. `deny` raises `GovernanceDenied`; `approval_required` waits for a person; the outcome is reported back with the duration.
- Kavach sees each crew tool call with `framework="crewai"`, so the audit trail separates crew actions from Kavach's own agents.

## Related

- [Integration reference](../../framework-integrations.md)
- [Handle ApprovalRequired](../basics/handle-approval.md)
