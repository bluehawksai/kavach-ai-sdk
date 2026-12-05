# Lists, pagination and truncation

## The envelope

Most lists return:

```json
{ "items": [...], "returned": 50, "limit": 200, "truncated": false, "ordering": "created_at DESC" }
```

| Field | Meaning |
|---|---|
| `items` | the rows |
| `returned` | how many rows are in `items` |
| `limit` | the server's cap for this list |
| `truncated` | `true` when the cap was hit: **more rows may exist** that you did not get |
| `ordering` | the order the server used |
| `total` | present only where the server counts the rows |

Treat `truncated: true` as "this is not everything". Narrow the query (a
`project_id`, a `status`) rather than assuming you saw all rows.

Some lists return `{items, total}` instead (runs, agent memory). Two
operations do not use the envelope at all:

- `mcp.servers.list(project_id)` returns `{servers: [...]}` and needs a project.
- `governance.consents.me()` returns a JSON array; `governance.compliance_report()`
  returns an array, or `{reports, total}`.

The [reference](../reference/README.md) lists each operation's shape.

## Paging

Only a few operations page today, and not all the same way:

| Operation | Parameters |
|---|---|
| `runs.list` | `limit`, `offset` (plus filters `project_id`, `type`, `status`) |
| `artifacts.list` | `limit`, `offset` (plus `project_id`, `run_id`) |
| `agents.memory` | `limit`, `skip` (not `offset`) |

The capped lists page with **cursors** (owner decision OD-110-6):
`capabilities.list`, `agents.list`, `agents.versions`, `agents.activity`,
`projects.list`, `governance.approvals.list`, `governance.policies.list`,
`governance.approval_rules.list`, `org_memory.list`, `org_memory.pending`,
`me.agent_memories.list`, `webhooks.list`, `events.snapshot`,
`workflows.list`, `workflow_runs.list` and `api_keys.list`.

- Send `limit` (1 to the list's cap; the cap is the default) and, after the
  first page, `cursor`.
- Read `next_cursor`. `null` means there is nothing more; otherwise send it
  back as `cursor` with the same filters.
- A cursor is opaque. It is signed and bound to the operation and your
  organisation: an altered one, or one from another list, answers
  `400 invalid_cursor`. Start again from the first page.
- Cursors do not expire. A row created or changed while you page may be seen
  or missed once; ordering is by the list's time column, then `id`.
- `projects.list`, `workflows.list` and `workflow_runs.list` filter by your
  project reach after paging, so a page can be short (even empty) while
  `next_cursor` is set. Keep going until it is `null`.

Existing fields (`truncated`, `total`, ...) are unchanged.

## Reading every page

Each SDK has one auto-pager. It takes a function from a cursor (none for the
first page) to one page, follows `next_cursor` until it is null and does not
stop at an empty page. `workflows.list` and `workflow_runs.list` name their
array (`workflows`, `runs`); the others use `items`.

**TypeScript**
```ts
import { paginate } from "kavach-ai-sdk";
for await (const p of paginate((cursor) => k.projects.list({ limit: 100, cursor }))) console.log(p.id);
for await (const w of paginate((cursor) => k.workflows.list({ cursor }), "workflows")) console.log(w.name);
```

**Python**
```python
from kavach_ai_sdk import paginate, apaginate
for p in paginate(lambda c: k.projects.list(limit=100, cursor=c)):
    print(p["id"])
async for p in apaginate(lambda c: ak.projects.list(limit=100, cursor=c)):  # AsyncKavach
    print(p["id"])
```

**Go** (an `iter.Seq2`-shaped function; `range` over it with Go 1.23+)
```go
for p, err := range kavach.Paginate[kavach.Project](ctx, 100, c.Projects.List) {
	if err != nil { return err }
	fmt.Println(p.ID)
}
```

**Rust** (a `Stream`)
```rust
use futures_util::StreamExt;
use kavach_ai_sdk::{paginate, CursorPage};
let mut all = Box::pin(paginate(|cursor| { let k = k.clone(); async move { k.list_projects(&CursorPage { limit: Some(100), cursor }).await } }));
while let Some(p) = all.next().await { println!("{:?}", p?.id); }
```

**Java** (an `Iterable`; pages are fetched as you iterate)
```java
for (Models.Project p : Kavach.paginate(c -> k.projects().list(100, c))) System.out.println(p.id);
```

**.NET** (an `IAsyncEnumerable`)
```csharp
await foreach (var p in Kavach.PaginateAsync(c => k.Projects.ListAsync(100, c))) Console.WriteLine(p.Id);
```

## Paging through runs

**TypeScript**
```ts
for (let offset = 0; ; offset += 50) {
  const page = await k.runs.list({ limit: 50, offset });
  for (const r of page.items) console.log(r.id);
  if (page.items.length < 50) break;
}
```

**Python**
```python
offset = 0
while True:
    page = k.runs.list(limit=50, offset=offset)
    for r in page["items"]:
        print(r["id"])
    if len(page["items"]) < 50:
        break
    offset += 50
```

**Go**
```go
for offset := 0; ; offset += 50 {
	page, err := c.Runs.List(ctx, kavach.Page{Limit: 50, Offset: offset}, nil)
	if err != nil { return err }
	for _, r := range page.Items { fmt.Println(r["id"]) }
	if len(page.Items) < 50 { break }
}
```

**Rust**
```rust
let mut offset = 0;
loop {
    let page = k.list_runs(Some(50), Some(offset), &[]).await?;
    for r in &page.items { println!("{}", r["id"]); }
    if page.items.len() < 50 { break; }
    offset += 50;
}
```

**Java**
```java
for (int offset = 0; ; offset += 50) {
    JsonNode page = k.runs().list(50, offset, null);
    page.get("items").forEach(r -> System.out.println(r.get("id").asText()));
    if (page.get("items").size() < 50) break;
}
```

**.NET**
```csharp
for (var offset = 0; ; offset += 50)
{
    var page = await k.Runs.ListAsync(limit: 50, offset: offset);
    var items = page["items"]!.AsArray();
    foreach (var r in items) Console.WriteLine(r!["id"]);
    if (items.Count < 50) break;
}
```

In Go, `agents.Memory` takes a `Page` and sends `Offset` as `skip`.
