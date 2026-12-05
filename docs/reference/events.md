# Domain events

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `events.snapshot`

`GET /events/stream`

A snapshot of the organisation's domain events. This is **not** the execution stream: it is a refresh signal, not a per-run event feed. Use runs/{run_id}/events for that.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `limit` (query), `cursor` (query)
- Response 200: object: `items`, `total`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.events.snapshot()` |
| Python | `k.events.snapshot()` |
| Go | `c.Events.Snapshot(ctx)` |
| Rust | `k.events_snapshot(&CursorPage::default()).await` |
| Java | `k.eventsSnapshot()` |
| .NET | `k.EventsSnapshotAsync()` |
