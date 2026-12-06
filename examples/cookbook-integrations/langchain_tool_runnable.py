"""A Kavach agent as a LangChain tool and as a Runnable in an LCEL chain.

pip install "kavach-ai-sdk[langchain]"
Usage: python langchain_tool_runnable.py AGENT_ID "question"
"""
import sys

from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import PromptTemplate
from langchain_core.runnables import RunnableLambda

from kavach_ai_sdk import Kavach
from kavach_ai_sdk.integrations.langchain import KavachAgentRunnable, KavachAgentTool


def main(agent_id: str, question: str) -> None:
    k = Kavach()

    # 1. As a tool: give it to any LangChain agent, or call it directly.
    research = KavachAgentTool(client=k, agent_id=agent_id, name="research",
                               description="Answers questions about our customers and contracts.")
    print("tool  :", research.invoke({"task": question}))

    # 2. As a Runnable: prompt -> Kavach agent -> your post-processing, in one chain.
    chain = (
        PromptTemplate.from_template("Answer for an executive, in two sentences: {question}")
        | RunnableLambda(lambda p: p.to_string())
        | KavachAgentRunnable(k, agent_id)
        | StrOutputParser()
        | RunnableLambda(str.strip)
    )
    print("chain :", chain.invoke({"question": question}))

    # batch() runs several questions; each is its own governed run.
    for answer in KavachAgentRunnable(k, agent_id).batch(["Top risk this week?", "Open P1 incidents?"]):
        print("batch :", answer)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit('usage: python langchain_tool_runnable.py AGENT_ID "question"')
    main(sys.argv[1], sys.argv[2])
