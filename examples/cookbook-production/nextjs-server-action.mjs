"use server";
// A Next.js Server Action that runs a Kavach agent. Save as app/actions/ask.js (or .ts).
// The key stays on the server: Server Actions execute only there.
// Server env: KAVACH_API_KEY, KAVACH_AGENT_ID.
import { ApprovalRequiredError, Kavach, KavachError, PermissionDeniedError } from "kavach-ai-sdk";

const k = new Kavach({ timeoutMs: 120_000 });

/**
 * Call from a form: <form action={ask}> with fields `question` and a hidden `requestId`
 * (generate it once per form render, e.g. crypto.randomUUID(), so a double submit is one run).
 * Returns plain data the client component renders; never throws Kavach details to the browser.
 */
export async function ask(_prev, formData) {
  const question = String(formData.get("question") ?? "").trim();
  const requestId = String(formData.get("requestId") ?? "");
  if (!question || question.length > 4000 || !requestId) return { error: "Enter a question." };
  try {
    const r = await k.agents.run(process.env.KAVACH_AGENT_ID, { task: question }, { idempotencyKey: `ask-${requestId}` });
    if (r.stop_reason !== "completed") return { error: "The agent could not finish. Try a narrower question." };
    return { answer: r.answer ?? "", runId: r.run_id };
  } catch (e) {
    if (e instanceof ApprovalRequiredError) return { pending: true, approvalId: e.approvalId };
    if (e instanceof PermissionDeniedError) return { error: "This request is not allowed by policy." };
    if (e instanceof KavachError) {
      console.error("kavach", e.status, e.code, e.requestId); // log the request id, not the body
      return { error: "Something went wrong. Try again." };
    }
    throw e;
  }
}
