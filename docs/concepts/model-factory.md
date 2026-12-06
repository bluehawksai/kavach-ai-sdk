# Model factory

Read your organisation's models, the adapters trained for it, their evaluations and the
gates that decide promotion; an org admin can promote an adapter or roll back a canary.

```ts
const { items: models } = await k.models.list();
const { adapters } = await k.modelFactory.adapters.list();
const gates = await k.modelFactory.adapters.gates(adapters[0].id, { target: "promoted" });
if (gates.approved) await k.modelFactory.adapters.promote(adapters[0].id, { target: "promoted" });
```

- **Reads are for members**: `models.list`, `adapters.list/get`, `adapters.evaluations` (history),
  `adapters.evaluationStatus` (a running evaluation's progress), `adapters.gates`, `jobs.list/get`.
- **Promotion is checked by the platform.** `promote` runs the same gates; when one fails the
  answer says so (`approved: false`, `report`) and nothing changes. Promoting an adapter that is
  already promoted is 409, so a repeat cannot promote twice.
- **Rollback is safe to repeat**: only an active canary is ended, so a second call changes nothing.
- **Admin only.** `promote` and `canaries.rollback` need an org admin; others get 403.
- Neither sends an `Idempotency-Key` and neither is retried by the SDK.

Reference: [models](../reference/models.md), [model factory](../reference/model_factory.md).
