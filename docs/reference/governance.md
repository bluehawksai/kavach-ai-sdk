# Governance

Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.

## `governance.approvals.list`

`GET /governance/approvals`

The approvals waiting on a person.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `limit` (query), `cursor` (query)
- Response 200: object: `items`, `returned`, `limit`, `truncated`, `ordering`, `continuation`, `truncation`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.governance.approvals.list()` |
| Python | `k.governance.approvals.list()` |
| Go | `c.Governance.Approvals.List(ctx)` |
| Rust | `k.list_approvals(&CursorPage::default()).await` |
| Java | `k.governance().listApprovals()` |
| .NET | `k.Governance.ListApprovalsAsync()` |

## `governance.approvals.get`

`GET /governance/approvals/{approval_id}`

One approval's state.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `approval_id` (path, required)
- Response 200: object: `id`, `organization_id`, `agent_id`, `run_id`, `session_id`, `requested_by`, `action`, `tool_name`, `parameters`, `risk_level`, `reason`, `status`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.governance.approvals.get(id)` |
| Python | `k.governance.approvals.get(id)` |
| Go | `c.Governance.Approvals.Get(ctx, id)` |
| Rust | `k.get_approval(id).await` |
| Java | `k.governance().getApproval(id)` |
| .NET | `k.Governance.GetApprovalAsync(id)` |

## `governance.approvals.decide`

`POST /governance/approvals/{approval_id}`

An approver approves or denies a pending action.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `approval_id` (path, required)
- Request body: object: `decision`, `reason`
- Response 200: object: `id`, `organization_id`, `agent_id`, `run_id`, `session_id`, `requested_by`, `action`, `tool_name`, `parameters`, `risk_level`, `reason`, `status`, ...
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.governance.approvals.decide(id, "approved", { reason })` |
| Python | `k.governance.approvals.decide(id, "approved", reason=...)` |
| Go | `c.Governance.Approvals.Decide(ctx, id, "approved", reason)` |
| Rust | `k.decide_approval(id, "approved", Some(reason)).await` |
| Java | `k.governance().decide(id, "approved", reason)` |
| .NET | `k.Governance.DecideAsync(id, "approved", reason)` |

## `governance.approvals.status`

`GET /governance/approvals/{approval_id}/status`

The decision state of an approval, for the person who asked for it, so a client can wait for the decision without audit-read rights.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `approval_id` (path, required)
- Response 200: object: `id`, `status`, `decision_at`, `expires_at`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.governance.approvals.status(id) / .wait(id)` |
| Python | `k.governance.approvals.status(id) / .wait(id)` |
| Go | `c.Governance.Approvals.Status(ctx, id) / .Wait(ctx, id, interval)` |
| Rust | `k.approval_status(id).await / k.wait_for_approval(id, interval).await` |
| Java | `k.governance().approvalStatus(id) / .waitForApproval(id, interval, timeout)` |
| .NET | `k.Governance.ApprovalStatusAsync(id) / .WaitForApprovalAsync(id)` |

## `governance.policies.list`

`GET /governance/policies`

The governance policies in force.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `limit` (query), `cursor` (query)
- Response 200: object: `items`, `returned`, `limit`, `truncated`, `ordering`, `continuation`, `truncation`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.governance.policies.list()` |
| Python | `k.governance.policies.list()` |
| Go | `c.Governance.Policies(ctx)` |
| Rust | `k.list_policies(&CursorPage::default()).await` |
| Java | `k.governance().listPolicies()` |
| .NET | `k.Governance.ListPoliciesAsync()` |

## `governance.approval_rules.list`

`GET /governance/approval-rules`

Which actions require an approval.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `limit` (query), `cursor` (query)
- Response 200: object: `items`, `returned`, `limit`, `truncated`, `ordering`, `continuation`, `truncation`, `next_cursor`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.governance.approvalRules.list()` |
| Python | `k.governance.approval_rules.list()` |
| Go | `c.Governance.ApprovalRules(ctx)` |
| Rust | `k.list_approval_rules(&CursorPage::default()).await` |
| Java | `k.governance().listApprovalRules()` |
| .NET | `k.Governance.ListApprovalRulesAsync()` |

## `governance.consents.me`

`GET /governance/consents/me`

The caller's own consents.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Response 200: array of object: `id`, `organization_id`, `user_id`, `consent_type`, `version`, `jurisdiction`, `ip_address`, `user_agent`, `action`, `withdrawn_at`, `created_at`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.governance.consents.me()` |
| Python | `k.governance.my_consents()` |
| Go | `c.Governance.MyConsents(ctx)` |
| Rust | `k.my_consents().await` |
| Java | `k.governance().myConsents()` |
| .NET | `k.Governance.MyConsentsAsync()` |

## `governance.compliance_report`

`GET /governance/compliance-report`

The organisation's compliance report.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Response 200: array of object: `id`, `organization_id`, `report_type`, `scope_2_emissions_mtco2e`, `scope_3_emissions_mtco2e`, `total_emissions_mtco2e`, `period_start`, `period_end`, `generated_at`, `report_data` or object: `reports`, `total`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.governance.complianceReport()` |
| Python | `k.governance.compliance_report()` |
| Go | `c.Governance.ComplianceReport(ctx)` |
| Rust | `k.compliance_report().await` |
| Java | `k.governance().complianceReport()` |
| .NET | `k.Governance.ComplianceReportAsync()` |

## `governance.actions.check`

`POST /governance/actions/check`

Ask the canonical policy gate whether an external agent (LangGraph, CrewAI, ...) may make one tool call: allow, deny (rule_id) or approval_required (approval_id; wait, then repeat the identical check). Each check is a run with a trace and an audit row.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Request body: object: `tool`, `effect`, `arguments`, `arguments_digest`, `project_id`, `agent_name`, `framework`, `session_id`, `trace_id`
- Response 200: object: `action_id`, `run_id`, `trace_id`, `decision`, `rule_id`, `reason`, `approval_id`, `arguments_digest`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.governance.checkAction({ tool, effect, arguments }) // or guard(tool, args, fn)` |
| Python | `k.governance.check_action(tool=..., effect=..., arguments=...)  # or guard(tool, args, fn)` |
| Go | `c.Governance.CheckAction(ctx, kavach.ActionCheckRequest{...}) // or Guard` |
| Rust | `k.check_action(&body).await // or guard` |
| Java | `k.governance().checkAction(body) // or guard` |
| .NET | `k.Governance.CheckActionAsync(body) // or GuardAsync` |

## `governance.actions.report_result`

`POST /governance/actions/{action_id}/result`

Report how an allowed external tool call ended. Digests and counts only; never output.

- Stability: stable within v0 (see [stability](../stability.md))
- Auth: API key
- Parameters: `action_id` (path, required)
- Request body: object: `status`, `duration_ms`, `output_digest`, `output_bytes`, `error_code`
- Response 200: object: `action_id`, `run_id`, `status`
- Errors: `Error` envelope (see [errors](../concepts/errors.md))

| Language | Call |
|---|---|
| TypeScript | `k.governance.reportResult(actionId, "success", durationMs)` |
| Python | `k.governance.report_result(action_id, "success", duration_ms)` |
| Go | `c.Governance.ReportResult(ctx, id, "success", d)` |
| Rust | `k.report_action_result(id, "success", Some(d)).await` |
| Java | `k.governance().reportResult(id, "success", d)` |
| .NET | `k.Governance.ReportResultAsync(id, "success", d)` |
