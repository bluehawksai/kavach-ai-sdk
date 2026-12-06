# A Next.js server action

Call a Kavach agent from a Next.js Server Action, so a form can ask an agent without an API route and without the key ever reaching the browser.

## What you'll build

`app/actions/ask.js`, a Server Action used by a form with `useActionState`. It validates the input, runs the agent with a per-render idempotency key and returns plain data: an answer, a pending approval, or a safe error message.

## Prerequisites

- A Next.js App Router project with `npm i kavach-ai-sdk`.
- `KAVACH_API_KEY` and `KAVACH_AGENT_ID` in the server environment (not prefixed with `NEXT_PUBLIC_`).

## Code

**TypeScript**
```js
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
```

The form, a client component:
```jsx
"use client";
import { useActionState, useMemo } from "react";
import { ask } from "../actions/ask";

export default function AskForm() {
  const [state, formAction, pending] = useActionState(ask, {});
  const requestId = useMemo(() => crypto.randomUUID(), [state]); // a new id after each answer
  return (
    <form action={formAction}>
      <input type="hidden" name="requestId" value={requestId} />
      <textarea name="question" required maxLength={4000} />
      <button disabled={pending}>{pending ? "Asking..." : "Ask"}</button>
      {state.answer && <p>{state.answer}</p>}
      {state.pending && <p>Waiting for approval {state.approvalId}.</p>}
      {state.error && <p role="alert">{state.error}</p>}
    </form>
  );
}
```

Next.js is a JavaScript framework, so this recipe has no Python version.

## Run it

```bash
npm run dev    # open the page that renders <AskForm />
```

## Expected output

Submitting "What is our refund window?" renders the agent's answer under the form. Submitting twice with the same rendered form runs the agent once.

This recipe needs a Next.js app, so it was syntax-checked only.

## How it works

- **Server only.** `"use server"` makes `ask` run on the server; the client gets a reference, never the code or the environment. Keep the Kavach key in server env.
- **Idempotency from the form.** The hidden `requestId` is generated once per form render. A double submit sends the same id, the key is the same, and Kavach replays the first run.
- **Return data, not exceptions.** Server Action errors surface in the browser. The action catches Kavach errors, logs the `request_id`, and returns a message that is safe to show.
- **Approvals.** When the run needs a person, the action returns `{pending, approvalId}`. Poll `governance.approvals.status(approvalId)` from another action, or notify the user by webhook.
- **Time limits.** A run blocks the action until it ends. On Vercel, set `export const maxDuration` on the page or route segment to cover your agent's runs.

## Related

- [Vercel AI SDK chat route](../integrations/vercel-ai-chat-route.md)
- [Handle ApprovalRequired](../basics/handle-approval.md)
