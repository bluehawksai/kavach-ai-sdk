// Framework integrations against a fake client (no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { tool as lcTool } from "@langchain/core/tools";
import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { StateGraph, MessagesAnnotation, START, END } from "@langchain/langgraph";
import { tool as aiTool } from "ai";
import { ApprovalRequiredError } from "../dist/index.js";
import { governedTool, kavachAgentTool, GovernanceDenied, GovernanceUnavailable } from "../dist/integrations/langchain.js";
import { GovernedToolNode, kavachAgentNode } from "../dist/integrations/langgraph.js";
import * as aisdk from "../dist/integrations/ai-sdk.js";

function fake(decision = "allow", approval = "approved", runNeedsApproval = false) {
  const calls = [];
  let pending = runNeedsApproval;
  return {
    calls, kinds: () => calls.map((c) => c[0]),
    governance: {
      // Like the server: once the approval is granted, the identical check is allowed under a new action.
      checkAction: async (req) => (calls.push(["check", req]), calls.some(([k]) => k === "wait") && approval === "approved"
        ? { decision: "allow", action_id: "act2" }
        : { decision, rule_id: "r1", approval_id: "ap1", action_id: "act1" }),
      reportResult: async (...a) => calls.push(["report", ...a]),
      approvals: { wait: async (id) => (calls.push(["wait", id]), { status: approval }) },
    },
    agents: {
      run: async (id, { task }) => {
        calls.push(["run", id, task]);
        if (pending) { pending = false; throw new ApprovalRequiredError("x", 423, "approval_required", { approval_id: "ap9" }); }
        return { answer: `answer to ${task}` };
      },
    },
  };
}

const add = lcTool(({ a, b }) => a + b, { name: "add", description: "Add.", schema: z.object({ a: z.number(), b: z.number() }) });

test("allow runs and reports", async () => {
  const c = fake();
  assert.equal(await governedTool(add, c).invoke({ a: 1, b: 2 }), 3);
  assert.deepEqual(c.kinds(), ["check", "report"]);
  assert.equal(c.calls[0][1].framework, "langchain");
  assert.equal(c.calls[1][2], "success");
});

test("deny throws and never runs", async () => {
  const c = fake("deny");
  await assert.rejects(governedTool(add, c).invoke({ a: 1, b: 2 }), GovernanceDenied);
  assert.deepEqual(c.kinds(), ["check"]);
});

test("approval waits then runs; refused approval throws", async () => {
  const c = fake("approval_required");
  assert.equal(await governedTool(add, c).invoke({ a: 1, b: 1 }), 2);
  assert.deepEqual(c.kinds(), ["check", "wait", "check", "report"]);
  assert.equal(c.calls.at(-1)[1], "act2");
  await assert.rejects(governedTool(add, fake("approval_required", "denied")).invoke({ a: 1, b: 1 }), GovernanceDenied);
});

test("missing governance API is a clear error", async () => {
  const c = fake();
  delete c.governance.checkAction;
  await assert.rejects(governedTool(add, c).invoke({ a: 1, b: 1 }), GovernanceUnavailable);
});

test("agent tool waits for a run approval and repeats the call", async () => {
  const c = fake("allow", "approved", true);
  assert.equal(await kavachAgentTool(c, "a1").invoke({ task: "hi" }), "answer to hi");
  assert.deepEqual(c.kinds(), ["run", "wait", "run"]);
});

test("langgraph node and governed ToolNode", async () => {
  const c = fake();
  const out = await kavachAgentNode(c, "a1")({ messages: [new HumanMessage("hello")] });
  assert.equal(out.messages[0].content, "answer to hello");
  const graph = (client) => new StateGraph(MessagesAnnotation)
    .addNode("tools", new GovernedToolNode([add], { client }))
    .addEdge(START, "tools").addEdge("tools", END).compile();
  const call = new AIMessage({ content: "", tool_calls: [{ name: "add", args: { a: 2, b: 3 }, id: "c1" }] });
  const res = await graph(c).invoke({ messages: [call] });
  assert.equal(res.messages.at(-1).content, "5");
  await assert.rejects(graph(fake("deny")).invoke({ messages: [call] }), GovernanceDenied);
});

test("ai-sdk tools", async () => {
  const c = fake();
  const mul = aiTool({ description: "Multiply", inputSchema: z.object({ a: z.number(), b: z.number() }), execute: async ({ a, b }) => a * b });
  assert.equal(await aisdk.governedTool("mul", mul, c).execute({ a: 3, b: 4 }, { toolCallId: "t", messages: [] }), 12);
  assert.deepEqual(c.kinds(), ["check", "report"]);
  await assert.rejects(aisdk.governedTool("mul", mul, fake("deny")).execute({ a: 1, b: 1 }, {}), aisdk.GovernanceDenied);
  assert.equal(await aisdk.kavachAgentTool(c, "a1").execute({ task: "t" }, {}), "answer to t");
});
