# Versions and stability

## Where we are

Every SDK is version **0.1.0**, a preview. The API they call is v0
(`/api/v1`, `openapi.json` `info.version` 0.1.0). `GET /health` reports the
server's `api_version` and `public_contract_version`.

## The v0 preview policy

- **Breaking changes are possible in any 0.x release**, in the SDKs and in
  the API, until 1.0.
- A breaking SDK change bumps the minor version (0.1 to 0.2). A patch release
  (0.1.0 to 0.1.1) does not break code that compiles against it.
- Every breaking change is listed in [`CHANGELOG.md`](../CHANGELOG.md) with
  what to change.
- **Pin exact versions** (`kavach-ai-sdk==0.1.0`, `"kavach-ai-sdk": "0.1.0"`,
  `=0.1.0` in Cargo, a fixed Maven or NuGet version). Upgrade on purpose,
  after reading the changelog.
- All six SDKs move together. The same version number means the same
  operations and the same behaviour.

## Stability marks

Each operation in `openapi.json` carries `x-kavach-stability`:

| Mark | Meaning in v0 |
|---|---|
| `PUBLIC_STABLE` | we intend to keep its shape; a change still counts as breaking and is announced |
| `PUBLIC_EXPERIMENTAL` | may change or go away in any release |

Experimental today: `runs.events`, `runs.trace`, `runs.brain_context`.
The [reference](reference/README.md) shows the mark on every operation.

## What is likely to change before 1.0

- **Error bodies.** The server returns three shapes today. The SDKs hide
  this; a single server envelope is planned. Read `code`, not raw bodies.
- **Paging of capped lists.** Offset or cursor is undecided. Lists that
  only report `truncated` today may gain paging parameters.
- **Typed resources.** Runs, run events, lists, errors and the run request
  are typed. Other resources come back as JSON. They get types as their
  schemas are declared. In typed languages this changes return types.
- **Missing fields on typed requests.** Some SDKs do not yet expose every
  `RunRequest` field (see the [changelog](../CHANGELOG.md)).

## Upgrading between 0.x versions

1. Read the changelog entries between your version and the target.
2. Change the pinned version in one place.
3. Run your tests against the conformance mock
   (`node sdks/conformance/mock-server.mjs 4313`), then against a test
   organisation.
4. Look for code that reads raw JSON fields of untyped resources; those are
   the usual breakage when a resource becomes typed.

## After 1.0

Semantic versioning: no breaking change without a new major version, and a
deprecation period before anything is removed.
