# Framework integrations

Kavach works with the agent framework you already use, in both directions:

- **Use a Kavach agent in your framework.** A released Kavach agent becomes
  a tool, a node or a Runnable. It runs the agent's live, evaluated release
  (`agents.run`); when policy asks for an approval it waits for the person
  and repeats the same call.
- **Govern your own tools with Kavach.** Wrap a tool you already have.
  Before each call the wrapper asks the policy gate
  (`governance.check_action` / `checkAction`):

  | Decision | What happens |
  |---|---|
  | `allow` | the tool runs; the outcome goes back through `report_result` (digests and counts, never output) |
  | `deny` | `GovernanceDenied` is raised; the tool never runs |
  | `approval_required` | the wrapper waits for a person (`governance.approvals.wait`), then checks again |
  | anything else | treated as a deny |

  If the client cannot reach the gate the wrapper raises
  `GovernanceUnavailable`. It never runs the tool ungoverned.

| Framework | Language | Install / import | Kavach agent as… | Govern your tool |
|---|---|---|---|---|
| LangChain | Python | `pip install "kavach-ai-sdk[langchain]"`, `kavach_ai_sdk.integrations.langchain` | `KavachAgentTool`, `KavachAgentRunnable` | `governed_tool`, `KavachGovernanceCallbackHandler` |
| LangGraph | Python | `pip install "kavach-ai-sdk[langgraph]"`, `kavach_ai_sdk.integrations.langgraph` | `kavach_agent_node` | `GovernedToolNode` |
| CrewAI | Python | `pip install "kavach-ai-sdk[crewai]"`, `kavach_ai_sdk.integrations.crewai` | `KavachCrewTool` | `governed_tool` |
| OpenAI Agents SDK | Python | `pip install "kavach-ai-sdk[openai-agents]"`, `kavach_ai_sdk.integrations.openai_agents` | `kavach_agent_tool` | `governed_function_tool` |
| LangChain.js | TypeScript | `kavach-ai-sdk/integrations/langchain` | `kavachAgentTool` | `governedTool` |
| LangGraph.js | TypeScript | `kavach-ai-sdk/integrations/langgraph` | `kavachAgentNode` | `GovernedToolNode` |
| Vercel AI SDK | TypeScript | `kavach-ai-sdk/integrations/ai-sdk` | `kavachAgentTool` | `governedTool(name, tool, client)` |

In TypeScript the frameworks are optional peer dependencies: install only
the one you use. LangGraph has its own page:
[Coming from LangGraph](coming-from-langgraph.md).

## LangChain

**Python**
```python
from kavach_ai_sdk import Kavach
from kavach_ai_sdk.integrations.langchain import (
    KavachAgentTool, KavachAgentRunnable, governed_tool, KavachGovernanceCallbackHandler,
)

k = Kavach()
research = KavachAgentTool(client=k, agent_id=AGENT_ID, name="research",
                           description="Researches a question with company knowledge.")
chain = KavachAgentRunnable(k, AGENT_ID) | parser          # invoke / ainvoke / stream / batch
safe_refund = governed_tool(refund_order, k, effect="external", project_id=PROJECT_ID)

# When you cannot wrap the tool, govern it with a callback instead:
refund_order.invoke(args, config={"callbacks": [KavachGovernanceCallbackHandler(k)]})
```

**TypeScript**
```ts
import { Kavach } from "kavach-ai-sdk";
import { kavachAgentTool, governedTool } from "kavach-ai-sdk/integrations/langchain";

const k = new Kavach();
const research = kavachAgentTool(k, AGENT_ID, { name: "research" });
const safeRefund = governedTool(refundOrder, k, { effect: "external", projectId: PROJECT_ID });
```

## CrewAI

**Python**
```python
from crewai import Agent
from kavach_ai_sdk.integrations.crewai import KavachCrewTool, governed_tool

analyst = Agent(
    role="Analyst", goal="...", backstory="...",
    tools=[KavachCrewTool(client=k, agent_id=AGENT_ID), governed_tool(my_tool, k)],
)
```

## OpenAI Agents SDK

**Python**
```python
from agents import Agent
from kavach_ai_sdk.integrations.openai_agents import kavach_agent_tool, governed_function_tool

assistant = Agent(
    name="Assistant",
    tools=[kavach_agent_tool(k, AGENT_ID), governed_function_tool(my_function_tool, k)],
)
```

## Vercel AI SDK

**TypeScript**
```ts
import { generateText, tool, stepCountIs } from "ai";
import { openai } from "@ai-sdk/openai";
import { kavachAgentTool, governedTool } from "kavach-ai-sdk/integrations/ai-sdk";

const { text } = await generateText({
  model: openai("gpt-4o-mini"),
  stopWhen: stepCountIs(5),
  tools: {
    research: kavachAgentTool(k, AGENT_ID),
    send_email: governedTool("send_email", sendEmail, k, { effect: "external" }),
  },
  prompt: question,
});
```

## Without a framework

The wrappers are thin. With any other framework, call the gate yourself, or
let `guard` do check → wait → run → report in one call:

**TypeScript**
```ts
const result = await k.governance.guard("refund_order", { orderId, amount }, () => refund(orderId, amount), {
  effect: "external", project_id: PROJECT_ID,
});
```

**Python**
```python
result = k.governance.guard("refund_order", {"order_id": order_id, "amount": amount},
                            lambda: refund(order_id, amount), effect="external", project_id=PROJECT_ID)
```

**Go**
```go
err := c.Governance.Guard(ctx, kavach.ActionCheckRequest{Tool: "refund_order", Effect: "external"},
	5*time.Second, 15*time.Minute, func() error { return refund(orderID, amount) })
```

**Rust**
```rust
// Outer `?`: Kavach refused or failed. The inner Result is your function's own.
let refunded = k.guard(&json!({ "tool": "refund_order", "effect": "external", "arguments": args }),
    Duration::from_secs(5), Some(Duration::from_secs(900)), || refund(order_id, amount)).await?;
```

**Java**
```java
String refunded = k.governance().guard(check, Duration.ofSeconds(5), Duration.ofMinutes(15), () -> refund(orderId, amount));
```

**.NET**
```csharp
var refunded = await k.Governance.GuardAsync(check, () => RefundAsync(orderId, amount));
```

A denial raises `PermissionDeniedError` with code `policy_denied` (and the
`rule_id`); the function never runs. The lower-level calls are
`governance.checkAction` / `check_action` and `reportResult` /
`report_result`: see the [governance reference](../reference/governance.md).

Runnable examples: `examples/langchain_kavach_tool.py`,
`examples/langgraph_governed_agent.py`, `examples/langgraph-governed-agent.mjs`,
`examples/ai-sdk-kavach-tool.mjs`.
