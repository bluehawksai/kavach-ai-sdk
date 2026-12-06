// Give a CI service identity access to one project, then revoke it.
// Usage:
//   node service-identity.mjs grant SERVICE_USER_ID PROJECT_ID [DAYS]   (org admin key)
//   node service-identity.mjs revoke GRANT_ID                           (org admin key)
import { Kavach } from "kavach-ai-sdk";

const [cmd, a, b, days = "90"] = process.argv.slice(2);
const k = new Kavach();

if (cmd === "grant" && a && b) {
  const expires = new Date(Date.now() + Number(days) * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const grant = await k.serviceGrants.create(
    { service_user_id: a, project_id: b, role: "member", expires_at: expires },
    // One key per (service, project, expiry day): re-running the setup makes no second grant.
    { idempotencyKey: `grant-${a}-${b}-${expires.slice(0, 10)}` },
  );
  console.log(`grant ${grant.id}: ${grant.role} in ${grant.project_id} until ${grant.expires_at} (${grant.status})`);
  for (const g of (await k.serviceGrants.list({ service_user_id: a })).items) console.log(`  ${g.id} ${g.project_id} ${g.role} ${g.status}`);
} else if (cmd === "revoke" && a) {
  const g = await k.serviceGrants.revoke(a); // idempotent
  console.log(`grant ${g.id}: ${g.status}`);
} else {
  console.error("usage: grant SERVICE_USER_ID PROJECT_ID [DAYS] | revoke GRANT_ID");
  process.exit(2);
}
