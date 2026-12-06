# Projects

Everything an agent does happens inside a **project**: its agents, runs,
workflows, documents and MCP servers belong to one. A caller sees only the
projects it reaches. A project it cannot reach answers `404`, never an
empty list.

## List and read projects

**TypeScript**
```ts
const page = await k.projects.list({ limit: 100 });
const project = await k.projects.get(page.items[0].id as string);
```

**Python**
```python
page = k.projects.list(limit=100)
project = k.projects.get(page["items"][0]["id"])
```

**Go**
```go
page, err := c.Projects.List(ctx, kavach.CursorPage{Limit: 100})
```

**Rust**
```rust
let page = k.list_projects(&CursorPage { limit: Some(100), cursor: None }).await?;
```

**Java**
```java
var page = k.projects().list(100, null);
```

**.NET**
```csharp
var page = await k.Projects.ListAsync(100, null);
```

Lists are cursor-paged: see [Pagination](../concepts/pagination.md).

## Scope your calls to a project

Pass `project_id` where an operation takes it:

| Call | Why |
|---|---|
| `agents.create({ name, project_id })` | an agent lives in exactly one project |
| `agents.list({ project_id })` | only that project's agents |
| `mcp.tools.discover(serverId, { project_id })` | MCP servers are approved per project |
| `governance.checkAction({ ..., project_id })` | policy can differ per project |
| `serviceGrants.create({ service_user_id, project_id, role })` | a service identity is granted per project |

A `project_id` in a request is a filter, never authority: the server still
checks that the caller reaches the project.
