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
