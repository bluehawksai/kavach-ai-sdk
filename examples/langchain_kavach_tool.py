"""Use a governed Kavach agent from LangChain: as a tool, and as a Runnable in a chain.

pip install "kavach-ai-sdk[langchain]"
Usage: python langchain_kavach_tool.py AGENT_ID "task"
Reads KAVACH_API_KEY and KAVACH_BASE_URL.
"""
import sys

from langchain_core.runnables import RunnableLambda

from kavach_ai_sdk import Kavach
from kavach_ai_sdk.integrations.langchain import KavachAgentRunnable, KavachAgentTool


def main() -> None:
    agent_id, task = sys.argv[1], sys.argv[2]
    with Kavach() as k:
        # As a tool: hand it to any LangChain agent (bind_tools / create_react_agent).
        research = KavachAgentTool(client=k, agent_id=agent_id, name="research",
                                   description="Researches a question with company knowledge.")
        print("tool:", research.invoke({"task": task}))

        # As a Runnable: compose it like any other step.
        chain = KavachAgentRunnable(k, agent_id) | RunnableLambda(lambda answer: answer.upper())
        print("chain:", chain.invoke(task))


if __name__ == "__main__":
    main()
