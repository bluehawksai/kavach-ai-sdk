# Contributing to the Kavach SDKs

Thank you for helping. This file covers this repository: six SDKs, one
spec, one conformance suite.

## Ground rules

- All six SDKs behave the same way. A behaviour change lands in every SDK in
  the same pull request, with a conformance scenario that proves it.
- `spec/openapi.json` is the public API. It is maintained with the Kavach
  server and updated here on each release; open an issue to propose an API
  change rather than editing it.
- No new runtime dependencies without discussion. TypeScript, Go and .NET
  have none; Python has `httpx`; Java has Jackson; Rust has `reqwest`, `serde`,
  `tokio` and a few small crates (see `rust/Cargo.toml`).
- Plain, short sentences in docs and comments.

## What you need

Node 18+ (the mock and the spec tools), Python 3.9+, a Rust toolchain, and
Docker (Go, Java and .NET run in the images `golang:1.23`,
`maven:3.9-eclipse-temurin-17` and `mcr.microsoft.com/dotnet/sdk:8.0`).

One-time setup:

```bash
cd sdks
(cd typescript && npm ci)
(cd python && python3 -m venv .venv && .venv/bin/pip install -e '.[test]')
```

## Run the conformance suite

```bash
conformance/run.sh                  # all six SDKs
conformance/run.sh python go        # some of them
```

It starts `conformance/mock-server.mjs` on port 4313 and runs each SDK's
own test suite against it. The scenarios are listed in
[`conformance/SCENARIOS.md`](conformance/SCENARIOS.md). Every SDK must pass
every scenario.

## Run the coverage check

```bash
node spec/check-coverage.mjs   # every SDK reaches every path
```

`check-coverage.mjs` fails when an SDK's sources do not contain the literal
segments of a path in `openapi.json`. CI also fails if the generated models
or reference docs differ from what is committed.

## Add an operation

1. **Spec.** API changes start in the Kavach server's public contract; the
   updated `spec/openapi.json` lands here with the release. To propose one,
   open an issue. The contract records each operation's method, path,
   stability, permissions and real request and response schemas, read from
   the server handler. This needs maintainer approval (see above).
2. **Models.** `node spec/gen-models.mjs`; commit the regenerated models.
3. **Every SDK.** Add the method, following each SDK's naming:

   | SDK | Style | Example (`runs.cancel`) |
   |---|---|---|
   | TypeScript | resource object, camelCase | `k.runs.cancel(id)` |
   | Python | resource object, snake_case; add it to `AsyncKavach` if it streams, polls or returns bytes | `k.runs.cancel(id)` |
   | Go | service field, PascalCase, `ctx` first | `c.Runs.Cancel(ctx, id)` |
   | Rust | flat method on `Kavach`, snake_case | `k.cancel_run(id)` |
   | Java | resource accessor, camelCase | `k.runs().cancel(id)` |
   | .NET | resource property, `Async` suffix, `CancellationToken` last | `k.Runs.CancelAsync(id)` |

   Path segments are URL-encoded. A `POST` gets an optional idempotency key
   if repeating it could cause a second effect.
4. **Coverage.** `node spec/check-coverage.mjs` must pass.
5. **Conformance.** If the operation has behaviour beyond a plain request
   (a new error shape, paging, polling, streaming), add a mock route to
   `conformance/mock-server.mjs`, a row to `SCENARIOS.md`, and a test in all
   six suites. Then `conformance/run.sh`.
6. **Docs.** Add the operation to the call table in `docs/gen-reference.mjs`
   and run `node docs/gen-reference.mjs` (it fails if an operation is missing
   from the table). Update a concept page if the behaviour is new.
7. **Changelog.** Add a line under the unreleased version in `CHANGELOG.md`.

## Examples

Examples under `examples/` must run against the mock. If you change one,
run it and update the output in its README.

## Pull requests

- One topic per pull request.
- Say which commands you ran and their result. A test that did not run is
  reported as not run.
- By contributing you agree that your contribution is licensed under
  Apache-2.0 (see [LICENSE](LICENSE)).

## Reporting security issues

Do not open a public issue. See [SECURITY.md](SECURITY.md).

## Code of conduct

See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
