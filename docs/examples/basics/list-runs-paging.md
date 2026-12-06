# List runs and page with cursors

Read every row of a list: follow `next_cursor` on cursor-paged lists, and step `offset` on the few lists that page by offset.

## What you'll build

A script that lists every project the key can reach (cursor paging, with the SDK's auto-pager) and then the caller's recent runs (offset paging), optionally filtered by status.

## Prerequisites

- Any key. A list only returns what the key can reach.
- Go 1.23 or later for the Go pager loop (`range` over a function).

## Code

**Python**
```python
"""List every project with cursor paging, then page through recent runs by offset.

Usage: python paging.py [--status COMPLETED] [--max-runs 200]
"""
import argparse

from kavach_ai_sdk import Kavach, paginate


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--status")
    ap.add_argument("--max-runs", type=int, default=200)
    a = ap.parse_args()
    k = Kavach()

    # Cursor lists: paginate() follows next_cursor until it is null, across empty pages.
    projects = list(paginate(lambda cursor: k.projects.list(limit=100, cursor=cursor)))
    print(f"{len(projects)} projects:", ", ".join(p["id"] for p in projects))

    # runs.list pages by offset; a short page is the last one.
    seen, offset, page_size = 0, 0, 50
    while seen < a.max_runs:
        page = k.runs.list(limit=page_size, offset=offset, status=a.status)
        for r in page["items"]:
            print(r.get("id"), r.get("status"), r.get("agent_id"))
        seen += len(page["items"])
        if len(page["items"]) < page_size:
            break
        offset += page_size
    print(f"{seen} runs")


if __name__ == "__main__":
    main()
```

**TypeScript**
```js
// List every project with cursor paging, then page through recent runs by offset.
// Usage: node paging.mjs [STATUS] [MAX_RUNS]
import { Kavach, paginate } from "kavach-ai-sdk";

const [status, maxRuns = "200"] = process.argv.slice(2);
const k = new Kavach();

// Cursor lists: paginate() follows next_cursor until it is null, across empty pages.
const projects = [];
for await (const p of paginate((cursor) => k.projects.list({ limit: 100, cursor }))) projects.push(p);
console.log(`${projects.length} projects:`, projects.map((p) => p.id).join(", "));

// runs.list pages by offset; a short page is the last one.
const pageSize = 50;
let seen = 0;
for (let offset = 0; seen < Number(maxRuns); offset += pageSize) {
  const page = await k.runs.list({ limit: pageSize, offset, status });
  for (const r of page.items) console.log(r.id, r.status, r.agent_id);
  seen += page.items.length;
  if (page.items.length < pageSize) break;
}
console.log(`${seen} runs`);
```

**Go**
```go
func paging(ctx context.Context, c *kavach.Client) error {
	n := 0
	for p, err := range kavach.Paginate[kavach.Project](ctx, 100, c.Projects.List) {
		if err != nil {
			return err
		}
		n++
		fmt.Println("project", p.ID)
	}
	fmt.Println(n, "projects")
	seen := 0
	for offset := 0; ; offset += 50 {
		page, err := c.Runs.List(ctx, kavach.Page{Limit: 50, Offset: offset}, nil)
		if err != nil {
			return err
		}
		for _, r := range page.Items {
			fmt.Println(r.ID, deref(r.Status))
		}
		seen += len(page.Items)
		if len(page.Items) < 50 {
			break
		}
	}
	fmt.Println(seen, "runs")
	return nil
}```

**Rust**
```rust
use futures_util::StreamExt;
use kavach_ai_sdk::{paginate, CursorPage};

let mut projects = Box::pin(paginate(|cursor| {
    let k = k.clone();
    async move { k.list_projects(&CursorPage { limit: Some(100), cursor }).await }
}));
while let Some(p) = projects.next().await { println!("project {:?}", p?.id); }

let mut offset = 0;
loop {
    let page = k.list_runs(Some(50), Some(offset), &[]).await?;
    for r in &page.items { println!("{:?} {:?}", r.id, r.status); }
    if page.items.len() < 50 { break; }
    offset += 50;
}
```

**Java**
```java
for (Models.Project p : Kavach.paginate(c -> k.projects().list(100, c))) System.out.println("project " + p.id);
for (int offset = 0; ; offset += 50) {
    var page = k.runs().list(50, offset, null);
    page.items.forEach(r -> System.out.println(r.id + " " + r.status));
    if (page.items.size() < 50) break;
}
```

**.NET**
```csharp
await foreach (var p in Kavach.PaginateAsync(c => k.Projects.ListAsync(100, c))) Console.WriteLine($"project {p.Id}");
for (var offset = 0; ; offset += 50)
{
    var page = await k.Runs.ListAsync(limit: 50, offset: offset);
    foreach (var r in page.Items!) Console.WriteLine($"{r.Id} {r.Status}");
    if (page.Items!.Count < 50) break;
}
```

## Run it

```bash
python paging.py --status COMPLETED --max-runs 200
node paging.mjs COMPLETED 200
```

## Expected output

Against the conformance mock, whose project list has an empty middle page:

```
2 projects: p1, p3
0 runs
```

## How it works

- **Cursor lists** (`projects`, `agents`, `workflows`, `workflow_runs`, `governance.approvals`, `webhooks`, `api_keys`, `org_memory`, ...): send `limit` and, after the first page, `cursor`; read `next_cursor`; stop when it is `null`. The auto-pager (`paginate`) does this.
- **A page can be empty while more pages exist.** `projects.list`, `workflows.list` and `workflow_runs.list` filter by your project reach after paging. The pager keeps going until `next_cursor` is null; do not stop at an empty page.
- **Name the array** for lists that do not use `items`: `paginate(fn, "workflows")`, `"runs"` or `"versions"`.
- **Offset lists**: `runs.list` and `artifacts.list` take `limit` and `offset`; `agents.memory` takes `limit` and `skip`. A short page is the last one.
- A cursor is signed and bound to the operation and your organisation; a changed one answers `400 invalid_cursor`. Cursors do not expire.
- `truncated: true` on a capped list means more rows exist than you received. Narrow the query rather than assuming you saw everything.

## Related

- [Lists, pagination and truncation](../../concepts/pagination.md)
