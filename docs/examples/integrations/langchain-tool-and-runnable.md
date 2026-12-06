# A Kavach agent as a LangChain tool and Runnable

Use a governed Kavach agent from LangChain in two ways: as a tool any LangChain agent can call, and as a `Runnable` step in an LCEL chain.

## What you'll build

A script that calls a Kavach agent as a tool, then runs it inside a chain (prompt → Kavach agent → output parser → post-processing), then batches two questions.

## Prerequisites

- `pip install "kavach-ai-sdk[langchain]"` or `npm i kavach-ai-sdk @langchain/core zod`.
- An agent with a live release.

## Code

**Python**
```python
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
```

**TypeScript**
```js
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { Kavach } from "kavach-ai-sdk";
import { governedTool, kavachAgentTool } from "kavach-ai-sdk/integrations/langchain";

const k = new Kavach();
const research = kavachAgentTool(k, process.env.AGENT_ID, {
  name: "research",
  description: "Answers questions about our customers and contracts.",
});
console.log(await research.invoke({ task: "Top three renewal risks?" }));

const sendEmail = tool(async ({ to }) => `sent to ${to}`, {
  name: "send_email", description: "Send an email.",
  schema: z.object({ to: z.string(), body: z.string() }),
});
// Same tool, every call admitted by Kavach first: deny throws, approval waits.
const safeSendEmail = governedTool(sendEmail, k, { effect: "external", projectId: process.env.PROJECT_ID });
```

## Run it

```bash
python langchain_tool_runnable.py AGENT_ID "Top three renewal risks?"
```

## Expected output

Against the conformance mock (agent `a3` echoes its task):

```
tool  : echo:Top three renewal risks?
chain : echo:Answer for an executive, in two sentences: Top three renewal risks?
batch : echo:Top risk this week?
batch : echo:Open P1 incidents?
```

## How it works

- `KavachAgentTool` is a `BaseTool` with one argument, `task`. Give it to any LangChain agent (`tools=[research]`); the model decides when to delegate.
- `KavachAgentRunnable` takes a string, `{"task": ...}` or a message list (it uses the last message) and returns the answer as a string, so it composes with `|`. `ainvoke`, `stream` and `batch` come from `Runnable`; the run is one request on the server, so `stream` yields the whole answer once.
- Each invocation is one governed run of the agent's live release. When a run needs approval, the tool waits and repeats the call; a denial raises `GovernanceDenied`.
- To govern a tool you own instead, wrap it: `governed_tool(my_tool, k, effect="external", project_id=...)` (Python) / `governedTool(tool, k, opts)` (TypeScript). When you cannot wrap a tool, pass `KavachGovernanceCallbackHandler(k)` in the callbacks.

## Related

- [LangChain tool example](../../../examples/langchain_kavach_tool.py)
- [Integration reference](../../framework-integrations.md)
