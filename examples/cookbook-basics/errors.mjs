// Map every Kavach error to an action: retry later, ask a person, fix input, or stop.
// Usage: node errors.mjs AGENT_ID "task"
import {
  ApprovalRequiredError, AuthenticationError, BadRequestError, ConflictError, ConnectionError,
  Kavach, KavachError, NotFoundError, PermissionDeniedError, RateLimitError, ServerError,
} from "kavach-ai-sdk";

function classify(e) {
  // Order matters: the specific types extend KavachError.
  if (e instanceof BadRequestError) return [2, `fix the request: ${e.message}`];
  if (e instanceof AuthenticationError) return [3, "the API key is missing, revoked or wrong"];
  if (e instanceof PermissionDeniedError) return [4, `refused (rule ${e.ruleId ?? "-"}, code ${e.code}); do not retry`];
  if (e instanceof ApprovalRequiredError) return [5, `a person must approve ${e.approvalId}; wait, then repeat the call`];
  if (e instanceof NotFoundError) return [6, "not found, or not visible to this key"];
  if (e instanceof ConflictError) return [7, `conflict (${e.code}); read the current state before retrying`];
  if (e instanceof RateLimitError || e instanceof ServerError || e instanceof ConnectionError)
    return [8, `temporary (${e.status ?? "network"}); the SDK already retried, try again later`];
  return [1, `unexpected ${e.status} ${e.code}`];
}

const [agentId, task] = process.argv.slice(2);
if (!agentId || !task) {
  console.error('usage: node errors.mjs AGENT_ID "task"');
  process.exit(2);
}
const k = new Kavach();
try {
  const r = await k.agents.run(agentId, { task });
  console.log(r.stop_reason, r.answer);
} catch (e) {
  if (!(e instanceof KavachError)) throw e;
  const [code, what] = classify(e);
  console.error(`error: ${what} [status=${e.status} code=${e.code} request_id=${e.requestId}]`);
  process.exit(code);
}
