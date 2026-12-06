# Cookbook: production patterns (Python, TypeScript, Go)

The runnable programs behind the [production recipes](../../docs/examples/README.md).

| Recipe | Files |
|---|---|
| [A webhook receiver with signature verification](../../docs/examples/production/webhook-receiver.md) | `webhook_fastapi.py`, `webhook-express.mjs`, `go-webhook/main.go` |
| [A service identity with project grants](../../docs/examples/production/service-identity-ci.md) | `service_identity.py`, `service-identity.mjs` |
| [A FastAPI backend with the async client](../../docs/examples/production/fastapi-async-backend.md) | `fastapi_backend.py` |
| [A Next.js server action](../../docs/examples/production/nextjs-server-action.md) | `nextjs-server-action.mjs` |
| [Publish an agent from GitHub Actions](../../docs/examples/production/github-actions-publish.md) | `publish_agent.py`, `publish-agent.yml` |
| [Tracing with traceparent](../../docs/examples/production/tracing-traceparent.md) | `tracing.py`, `tracing.mjs` |
| [Timeouts and cancellation](../../docs/examples/production/timeout-and-cancel.md) | `timeout_cancel.py`, `timeout-cancel.mjs` |
| [Test your code against the mock server](../../docs/examples/production/testing-with-mock-server.md) | `test_with_mock.py`, `mock.test.mjs` |

## Run against the mock

```bash
node sdks/conformance/mock-server.mjs 4313 &
export KAVACH_API_KEY=bsk_test KAVACH_BASE_URL=http://127.0.0.1:4313/api/v1
cd sdks/examples/cookbook-production
python service_identity.py grant su1 p1
python tracing.py a3 "Draft the weekly report"
python timeout_cancel.py a3 "Draft the weekly report" --deadline 10
python publish_agent.py a2 enterprise-research ../../docs/README.md
pytest test_with_mock.py          # starts its own mock
npm install && npm test           # node --test mock.test.mjs
```

The webhook receivers do not call Kavach; send them a signed request (see the [test vector](../../docs/concepts/webhook-signatures.md)). `fastapi_backend.py` and `nextjs-server-action.mjs` need their frameworks.
