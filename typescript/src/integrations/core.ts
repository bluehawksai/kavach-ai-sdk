// What every framework integration does: run a Kavach agent, and put Kavach governance in
// front of a local tool call (check -> wait for approval -> run -> report).
import { ApprovalRequiredError, KavachError } from "../errors.js";

export class GovernanceDenied extends KavachError {}
export class GovernanceUnavailable extends KavachError {}

export interface ActionDecision {
  decision: string; // "allow" | "deny" | "approval_required"; anything else fails closed
  rule_id?: string;
  approval_id?: string;
  action_id: string;
}

/** The parts of the Kavach client the integrations use (any `Kavach` instance fits). */
export interface KavachLike {
  agents: { run: (agentId: string, req: { task: string }, opts?: { idempotencyKey?: string }) => Promise<{ answer?: string | null }> };
  governance: {
    approvals: { wait: (approvalId: string, opts?: { timeoutMs?: number }) => Promise<{ status?: string }> };
    checkAction?: (req: {
      tool: string; arguments: Record<string, unknown>; effect?: string; project_id?: string;
      framework?: string; session_id?: string;
    }) => Promise<ActionDecision>;
    reportResult?: (actionId: string, status: "success" | "error", durationMs: number) => Promise<unknown>;
  };
}

export interface GovernOptions {
  effect?: string;
  projectId?: string;
  sessionId?: string;
  approvalTimeoutMs?: number;
}

export async function governedCall<T>(
  client: KavachLike, tool: string, args: Record<string, unknown>, call: () => Promise<T> | T,
  opts: GovernOptions & { framework?: string } = {},
): Promise<T> {
  const gov = client.governance;
  if (!gov.checkAction || !gov.reportResult)
    throw new GovernanceUnavailable("this kavach-ai-sdk has no governance.checkAction/reportResult; upgrade the SDK",
      undefined, "governance_unavailable", undefined);
  const check = () => gov.checkAction!({
    tool, arguments: args, effect: opts.effect, project_id: opts.projectId, framework: opts.framework, session_id: opts.sessionId,
  });
  let d = await check();
  if (d.decision === "approval_required") {
    const { status } = await gov.approvals.wait(d.approval_id!, { timeoutMs: opts.approvalTimeoutMs });
    if (status !== "approved") throw new GovernanceDenied(`tool ${tool} not approved (${status})`, undefined, "approval_not_granted", d);
    // The approval is consumed by repeating the identical check; that check's action is the one to report.
    d = await check();
  }
  if (d.decision !== "allow") { // deny, or anything unknown: fail closed
    throw new GovernanceDenied(`tool ${tool} denied by Kavach governance (rule ${d.rule_id})`, undefined, "policy_denied", d);
  }
  const started = Date.now();
  let status: "success" | "error" = "error";
  try {
    const out = await call();
    status = "success";
    return out;
  } finally {
    await gov.reportResult(d.action_id, status, Date.now() - started);
  }
}

/** Run a Kavach agent's live release and return its answer; waits for a run approval and repeats the call. */
export async function runAgent(client: KavachLike, agentId: string, task: string, opts: { approvalTimeoutMs?: number } = {}): Promise<string> {
  try {
    return (await client.agents.run(agentId, { task })).answer ?? "";
  } catch (e) {
    if (!(e instanceof ApprovalRequiredError)) throw e;
    const { status } = await client.governance.approvals.wait(e.approvalId, { timeoutMs: opts.approvalTimeoutMs });
    if (status !== "approved") throw new GovernanceDenied(`run of agent ${agentId} not approved (${status})`, undefined, "approval_not_granted", undefined);
    return (await client.agents.run(agentId, { task })).answer ?? "";
  }
}

/** A task from a string, `{task}`, or a message list (last message's content). */
export function taskOf(input: unknown): string {
  if (typeof input === "string") return input;
  const o = input as { task?: unknown; messages?: unknown } | unknown[];
  if (!Array.isArray(o) && o && typeof o === "object") {
    if (o.task !== undefined) return String(o.task);
    if (Array.isArray(o.messages)) return taskOf(o.messages);
  }
  if (Array.isArray(o) && o.length) {
    const last = o[o.length - 1] as { content?: unknown };
    return String(typeof last === "object" && last ? last.content : last);
  }
  throw new Error("expected a task string, {task}, or a message list");
}
