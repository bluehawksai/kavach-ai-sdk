# Security policy

## Supported versions

The SDKs are a preview (0.x). Security fixes go into the latest 0.x release
only. Upgrade to get them.

## Reporting a vulnerability

**Do not open a public issue, pull request or discussion for a security
problem.**

Report it privately through:

GitHub private vulnerability reporting:
<https://github.com/bluehawksai/kavach-ai-sdk/security/advisories/new>

Please include:

- the SDK and version, or the API endpoint;
- what an attacker can do, and the steps to reproduce it;
- any `x-request-id` values from your requests (never your API key).

We aim to acknowledge a report within 3 working days and to tell you our
assessment within 10 working days. These are targets, not guarantees. We will credit you in the release notes
unless you ask us not to.

## Scope

In scope: the code in this repository (the SDKs, the spec tools, the conformance
mock) and the public API they call.

Out of scope: denial of service by volume, findings that need a stolen API
key, and issues in third-party dependencies that are already public (report
those upstream; tell us if an SDK needs an update).

## Handling API keys

API keys (`bsk_...`) are secrets. Keep them on a server, never in a browser,
a mobile app or a repository. If a key leaks, revoke it in the Kavach Studio
at once and create a new one.
