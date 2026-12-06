// Writes docs/reference/<family>.md from spec/openapi.json plus the call
// table below (each SDK's real method for each operation).
// Run: node docs/gen-reference.mjs
// The table must name every operation in openapi.json; the script fails otherwise.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const here = new URL(".", import.meta.url);
const spec = JSON.parse(readFileSync(new URL("../spec/openapi.json", here)));

// [TypeScript, Python, Go, Rust, Java, .NET]
const CALLS = {
  "health.health": ["k.health.get()", "k.health.get()", "c.Health.Get(ctx)", "k.health().await", "k.health().get()", "k.Health.GetAsync()"],
  "health.live": ["k.health.live()", "k.health.live()", "c.Health.Live(ctx)", "k.health_live().await", "k.health().live()", "k.Health.LiveAsync()"],
  "health.ready": ["k.health.ready()", "k.health.ready()", "c.Health.Ready(ctx)", "k.health_ready().await", "k.health().ready()", "k.Health.ReadyAsync()"],
  "capabilities.catalog": ["k.capabilities.catalog()", "k.capabilities.catalog()", "c.Capabilities.Catalog(ctx)", "k.capability_catalog().await", "k.capabilities().catalog()", "k.Capabilities.CatalogAsync()"],
  "capabilities.list": ["k.capabilities.list()", "k.capabilities.list()", "c.Capabilities.List(ctx)", "k.list_capabilities(&CursorPage::default()).await", "k.capabilities().list()", "k.Capabilities.ListAsync()"],
  "capabilities.get": ["k.capabilities.get(id)", "k.capabilities.get(id)", "c.Capabilities.Get(ctx, id)", "k.get_capability(id).await", "k.capabilities().get(id)", "k.Capabilities.GetAsync(id)"],
  "agents.list": ["k.agents.list({ project_id, runnable })", "k.agents.list(project_id=..., runnable=...)", "c.Agents.List(ctx, url.Values{...})", "k.list_agents(&[(\"runnable\", \"true\".into())]).await", "k.agents().list(Map.of(...))", "k.Agents.ListAsync(filters)"],
  "agents.get": ["k.agents.get(id)", "k.agents.get(id)", "c.Agents.Get(ctx, id)", "k.get_agent(id).await", "k.agents().get(id)", "k.Agents.GetAsync(id)"],
  "agents.versions": ["k.agents.versions(id)", "k.agents.versions(id)", "c.Agents.Versions(ctx, id)", "k.agent_versions(id, &CursorPage::default()).await", "k.agents().versions(id)", "k.Agents.VersionsAsync(id)"],
  "agents.activity": ["k.agents.activity(id)", "k.agents.activity(id)", "c.Agents.Activity(ctx, id)", "k.agent_activity(id, &CursorPage::default()).await", "k.agents().activity(id)", "k.Agents.ActivityAsync(id)"],
  "agents.stats": ["k.agents.stats(id)", "k.agents.stats(id)", "c.Agents.Stats(ctx, id)", "k.agent_stats(id).await", "k.agents().stats(id)", "k.Agents.StatsAsync(id)"],
  "agents.memory": ["k.agents.memory(id, { limit, skip })", "k.agents.memory(id, limit=5, skip=10)", "c.Agents.Memory(ctx, id, kavach.Page{Limit: 5, Offset: 10}, nil)", "k.agent_memory(id, Some(5), Some(10), &[]).await", "k.agents().memory(id, 5, 10)", "k.Agents.MemoryAsync(id, limit: 5, skip: 10)"],
  "agents.runtime_tools": ["k.agents.runtimeTools()", "k.agents.runtime_tools()", "c.Agents.RuntimeTools(ctx)", "k.runtime_tools().await", "k.agents().runtimeTools()", "k.Agents.RuntimeToolsAsync()"],
  "agents.run": ["k.agents.run(id, { task }, { idempotencyKey })", "k.agents.run(id, task, idempotency_key=...)", "c.Agents.Run(ctx, id, kavach.RunRequest{Task: task})", "k.run_agent(id, &RunRequest::new(task), None).await", "k.agents().run(id, Kavach.task(task), null)", "k.Agents.RunAsync(id, new RunRequest(task))"],
  "runs.list": ["k.runs.list({ limit, offset })", "k.runs.list(limit=5, offset=10)", "c.Runs.List(ctx, kavach.Page{Limit: 5, Offset: 10}, nil)", "k.list_runs(Some(5), Some(10), &[]).await", "k.runs().list(5, 10, null)", "k.Runs.ListAsync(limit: 5, offset: 10)"],
  "runs.get": ["k.runs.get(id)", "k.runs.get(id)", "c.Runs.Get(ctx, id)", "k.get_run(id).await", "k.runs().get(id)", "k.Runs.GetAsync(id)"],
  "runs.cancel": ["k.runs.cancel(id)", "k.runs.cancel(id)", "c.Runs.Cancel(ctx, id)", "k.cancel_run(id).await", "k.runs().cancel(id)", "k.Runs.CancelAsync(id)"],
  "runs.trace": ["k.runs.trace(id)", "k.runs.trace(id)", "c.Runs.Trace(ctx, id)", "k.run_trace(id).await", "k.runs().trace(id)", "k.Runs.TraceAsync(id)"],
  "runs.brain_context": ["k.runs.brainContext(id)", "k.runs.brain_context(id)", "c.Runs.BrainContext(ctx, id)", "k.run_brain_context(id).await", "k.runs().brainContext(id)", "k.Runs.BrainContextAsync(id)"],
  "runs.events": ["for await (const e of k.runs.events(id))", "for e in k.runs.events(id):", "c.Runs.Events(ctx, id, 0, fn)", "k.run_events(id, None).next().await", "k.runs().events(id, null, ev -> true)", "await foreach (var e in k.Runs.EventsAsync(id))"],
  "artifacts.list": ["k.artifacts.list({ run_id })", "k.artifacts.list(run_id=...)", "c.Artifacts.List(ctx, kavach.Page{}, url.Values{\"run_id\": {id}})", "k.list_artifacts(None, None, &[(\"run_id\", id.into())]).await", "k.artifacts().list(null, null, Map.of(\"run_id\", id))", "k.Artifacts.ListAsync(filters: ...)"],
  "artifacts.get": ["k.artifacts.get(id)", "k.artifacts.get(id)", "c.Artifacts.Get(ctx, id)", "k.get_artifact(id).await", "k.artifacts().get(id)", "k.Artifacts.GetAsync(id)"],
  "artifacts.content": ["k.artifacts.content(id) // Response", "k.artifacts.content(id)  # bytes", "c.Artifacts.Content(ctx, id) // io.ReadCloser", "k.artifact_content(id).await // Vec<u8>", "k.artifacts().content(id) // byte[]", "k.Artifacts.ContentAsync(id) // byte[]"],
  "projects.list": ["k.projects.list({ limit, cursor })", "k.projects.list(limit=..., cursor=...)", "c.Projects.List(ctx, kavach.CursorPage{Limit: 100, Cursor: next})", "k.list_projects(&CursorPage { limit: Some(100), cursor }).await", "k.projects().list(100, cursor)", "k.Projects.ListAsync(100, cursor)"],
  "projects.get": ["k.projects.get(id)", "k.projects.get(id)", "c.Projects.Get(ctx, id)", "k.get_project(id).await", "k.projects().get(id)", "k.Projects.GetAsync(id)"],
  "governance.approvals.list": ["k.governance.approvals.list()", "k.governance.approvals.list()", "c.Governance.Approvals.List(ctx)", "k.list_approvals(&CursorPage::default()).await", "k.governance().listApprovals()", "k.Governance.ListApprovalsAsync()"],
  "governance.approvals.get": ["k.governance.approvals.get(id)", "k.governance.approvals.get(id)", "c.Governance.Approvals.Get(ctx, id)", "k.get_approval(id).await", "k.governance().getApproval(id)", "k.Governance.GetApprovalAsync(id)"],
  "governance.approvals.decide": ["k.governance.approvals.decide(id, \"approved\", { reason })", "k.governance.approvals.decide(id, \"approved\", reason=...)", "c.Governance.Approvals.Decide(ctx, id, \"approved\", reason)", "k.decide_approval(id, \"approved\", Some(reason)).await", "k.governance().decide(id, \"approved\", reason)", "k.Governance.DecideAsync(id, \"approved\", reason)"],
  "governance.approvals.status": ["k.governance.approvals.status(id) / .wait(id)", "k.governance.approvals.status(id) / .wait(id)", "c.Governance.Approvals.Status(ctx, id) / .Wait(ctx, id, interval)", "k.approval_status(id).await / k.wait_for_approval(id, interval).await", "k.governance().approvalStatus(id) / .waitForApproval(id, interval, timeout)", "k.Governance.ApprovalStatusAsync(id) / .WaitForApprovalAsync(id)"],
  "governance.policies.list": ["k.governance.policies.list()", "k.governance.policies.list()", "c.Governance.Policies(ctx)", "k.list_policies(&CursorPage::default()).await", "k.governance().listPolicies()", "k.Governance.ListPoliciesAsync()"],
  "governance.approval_rules.list": ["k.governance.approvalRules.list()", "k.governance.approval_rules.list()", "c.Governance.ApprovalRules(ctx)", "k.list_approval_rules(&CursorPage::default()).await", "k.governance().listApprovalRules()", "k.Governance.ListApprovalRulesAsync()"],
  "governance.consents.me": ["k.governance.consents.me()", "k.governance.my_consents()", "c.Governance.MyConsents(ctx)", "k.my_consents().await", "k.governance().myConsents()", "k.Governance.MyConsentsAsync()"],
  "governance.compliance_report": ["k.governance.complianceReport()", "k.governance.compliance_report()", "c.Governance.ComplianceReport(ctx)", "k.compliance_report().await", "k.governance().complianceReport()", "k.Governance.ComplianceReportAsync()"],
  "org_memory.list": ["k.orgMemory.list()", "k.org_memory.list()", "c.OrgMemory.List(ctx)", "k.list_org_memory(&CursorPage::default()).await", "k.orgMemory().list()", "k.OrgMemory.ListAsync()"],
  "org_memory.propose": ["k.orgMemory.propose(body, { idempotencyKey })", "k.org_memory.propose(body, idempotency_key=...)", "c.OrgMemory.Propose(ctx, body, key)", "k.propose_org_memory(&body, Some(key)).await", "k.orgMemory().propose(body, key)", "k.OrgMemory.ProposeAsync(body, key)"],
  "org_memory.get": ["k.orgMemory.get(id)", "k.org_memory.get(id)", "c.OrgMemory.Get(ctx, id)", "k.get_org_memory(id).await", "k.orgMemory().get(id)", "k.OrgMemory.GetAsync(id)"],
  "org_memory.pending": ["k.orgMemory.pending()", "k.org_memory.pending()", "c.OrgMemory.Pending(ctx)", "k.pending_org_memory(&CursorPage::default()).await", "k.orgMemory().pending()", "k.OrgMemory.PendingAsync()"],
  "me.agent_memories.list": ["k.me.agentMemories.list()", "k.me.agent_memories.list()", "c.Me.AgentMemories.List(ctx, \"\")", "k.list_my_agent_memories(None, &CursorPage::default()).await", "k.myAgentMemories().list()", "k.MyAgentMemories.ListAsync()"],
  "me.agent_memories.forget": ["k.me.agentMemories.forget(id)", "k.me.agent_memories.forget(id)", "c.Me.AgentMemories.Forget(ctx, id, nil)", "k.forget_agent_memory(id).await", "k.myAgentMemories().forget(id)", "k.MyAgentMemories.ForgetAsync(id)"],
  "me.agent_memories.keep": ["k.me.agentMemories.keep(id)", "k.me.agent_memories.keep(id)", "c.Me.AgentMemories.Keep(ctx, id, nil)", "k.keep_agent_memory(id).await", "k.myAgentMemories().keep(id)", "k.MyAgentMemories.KeepAsync(id)"],
  "me.agent_memories.restore": ["k.me.agentMemories.restore(id)", "k.me.agent_memories.restore(id)", "c.Me.AgentMemories.Restore(ctx, id, nil)", "k.restore_agent_memory(id).await", "k.myAgentMemories().restore(id)", "k.MyAgentMemories.RestoreAsync(id)"],
  "mcp.servers.list": ["k.mcpServers.list(projectId)", "k.mcp_servers.list(project_id)", "c.MCPServers.List(ctx, projectID)", "k.list_mcp_servers(project_id).await", "k.listMcpServers(projectId)", "k.ListMcpServersAsync(projectId)"],
  "a2ui.catalog": ["k.a2ui.catalog()", "k.a2ui.catalog()", "c.A2UI.Catalog(ctx)", "k.a2ui_catalog().await", "k.a2ui().catalog()", "k.A2ui.CatalogAsync()"],
  "a2ui.interactions": ["k.a2ui.interact(body, { idempotencyKey })", "k.a2ui.interact(body, idempotency_key=...)", "c.A2UI.Interact(ctx, body, key)", "k.a2ui_interact(&body, Some(key)).await", "k.a2ui().interact(body, key)", "k.A2ui.InteractAsync(body, key)"],
  "webhooks.list": ["k.webhooks.list()", "k.webhooks.list()", "c.Webhooks.List(ctx)", "k.list_webhooks(&CursorPage::default()).await", "k.webhooks().list()", "k.Webhooks.ListAsync()"],
  "webhooks.create": ["k.webhooks.create(body, { idempotencyKey })", "k.webhooks.create(body, idempotency_key=...)", "c.Webhooks.Create(ctx, body, key)", "k.create_webhook(&body, Some(key)).await", "k.webhooks().create(body, key)", "k.Webhooks.CreateAsync(body, key)"],
  "webhooks.get": ["k.webhooks.get(id)", "k.webhooks.get(id)", "c.Webhooks.Get(ctx, id)", "k.get_webhook(id).await", "k.webhooks().get(id)", "k.Webhooks.GetAsync(id)"],
  "events.snapshot": ["k.events.snapshot()", "k.events.snapshot()", "c.Events.Snapshot(ctx)", "k.events_snapshot(&CursorPage::default()).await", "k.eventsSnapshot()", "k.EventsSnapshotAsync()"],
  "workflows.list": ["k.workflows.list({ project_id })", "k.workflows.list(project_id=...)", "c.Workflows.List(ctx, url.Values{\"project_id\": {id}})", "k.list_workflows(&[(\"project_id\", id.into())]).await", "k.workflows().list(Map.of(\"project_id\", id))", "k.Workflows.ListAsync(filters)"],
  "workflows.get": ["k.workflows.get(id)", "k.workflows.get(id)", "c.Workflows.Get(ctx, id)", "k.get_workflow(id).await", "k.workflows().get(id)", "k.Workflows.GetAsync(id)"],
  "workflows.run": ["k.workflows.run(id, { input }, { idempotencyKey })", "k.workflows.run(id, input=..., idempotency_key=...)", "c.Workflows.Run(ctx, id, kavach.WorkflowRunRequest{Input: in})", "k.run_workflow(id, &json!({\"input\": in}), None).await", "k.workflows().run(id, body, null)", "k.Workflows.RunAsync(id, new WorkflowRunRequest { Input = in })"],
  "workflow_runs.list": ["k.workflowRuns.list({ workflow_id, status, limit })", "k.workflow_runs.list(workflow_id=..., status=..., limit=5)", "c.WorkflowRuns.List(ctx, url.Values{...})", "k.list_workflow_runs(&[(\"workflow_id\", id.into())]).await", "k.workflowRuns().list(Map.of(...))", "k.WorkflowRuns.ListAsync(filters)"],
  "workflow_runs.get": ["k.workflowRuns.get(id)", "k.workflow_runs.get(id)", "c.WorkflowRuns.Get(ctx, id)", "k.get_workflow_run(id).await", "k.workflowRuns().get(id)", "k.WorkflowRuns.GetAsync(id)"],
  "workflow_runs.cancel": ["k.workflowRuns.cancel(id, { reason })", "k.workflow_runs.cancel(id, reason=...)", "c.WorkflowRuns.Cancel(ctx, id, reason)", "k.cancel_workflow_run(id, Some(reason)).await", "k.workflowRuns().cancel(id, reason)", "k.WorkflowRuns.CancelAsync(id, reason)"],
  "departments.list": ["k.departments.list({ include_archived, limit, cursor })", "k.departments.list(include_archived=True, limit=..., cursor=...)", "c.Departments.List(ctx, includeArchived, kavach.CursorPage{...})", "k.list_departments(include_archived, &page).await", "k.departments().list(includeArchived, limit, cursor)", "k.Departments.ListAsync(includeArchived, limit, cursor)"],
  "schedules.list": ["k.schedules.list({ project_id })", "k.schedules.list(project_id=...)", "c.Schedules.List(ctx, projectID)", "k.list_schedules(Some(project_id)).await", "k.schedules().list(projectId)", "k.Schedules.ListAsync(projectId)"],
  "schedules.create": ["k.schedules.create({ name, cron_expression, project_id })", "k.schedules.create({...})", "c.Schedules.Create(ctx, body, \"\")", "k.create_schedule(&body, None).await", "k.schedules().create(body, null)", "k.Schedules.CreateAsync(body)"],
  "schedules.get": ["k.schedules.get(id)", "k.schedules.get(job_id)", "c.Schedules.Get(ctx, id)", "k.get_schedule(id).await", "k.schedules().get(id)", "k.Schedules.GetAsync(id)"],
  "schedules.update": ["k.schedules.update(id, { is_active: false })", "k.schedules.update(job_id, {\"is_active\": False})", "c.Schedules.Update(ctx, id, body)", "k.update_schedule(id, &body).await", "k.schedules().update(id, body)", "k.Schedules.UpdateAsync(id, body)"],
  "schedules.delete": ["k.schedules.delete(id)", "k.schedules.delete(job_id)", "c.Schedules.Delete(ctx, id)", "k.delete_schedule(id).await", "k.schedules().delete(id)", "k.Schedules.DeleteAsync(id)"],
  "schedules.runs.list": ["k.schedules.runs.list(id)", "k.schedules.runs.list(job_id)", "c.Schedules.Runs(ctx, id)", "k.list_schedule_runs(id).await", "k.schedules().listRuns(id)", "k.Schedules.ListRunsAsync(id)"],
  "brain.context": ["k.brain.context({ project_id, q, purpose })", "k.brain.context(project_id=..., q=..., purpose=...)", "c.Brain.Context(ctx, url.Values{...})", "k.brain_context(&[(\"q\", q.into())]).await", "k.brain().context(Map.of(...))", "k.Brain.ContextAsync(filters)"],
  "webhooks.rotate_secret": ["k.webhooks.rotateSecret(id)", "k.webhooks.rotate_secret(id)", "c.Webhooks.RotateSecret(ctx, id)", "k.rotate_webhook_secret(id).await", "k.webhooks().rotateSecret(id)", "k.Webhooks.RotateSecretAsync(id)"],
  "webhooks.deliveries.list": ["k.webhooks.deliveries.list(id)", "k.webhooks.deliveries.list(id)", "c.Webhooks.Deliveries.List(ctx, id)", "k.list_webhook_deliveries(id).await", "k.webhooks().listDeliveries(id)", "k.Webhooks.ListDeliveriesAsync(id)"],
  "service_grants.list": ["k.serviceGrants.list({ service_user_id, project_id })", "k.service_grants.list(service_user_id=..., project_id=...)", "c.ServiceGrants.List(ctx, url.Values{...})", "k.list_service_grants(&[(\"project_id\", id.into())]).await", "k.serviceGrants().list(serviceUserId, projectId)", "k.ServiceGrants.ListAsync(serviceUserId, projectId)"],
  "service_grants.create": ["k.serviceGrants.create({ service_user_id, project_id, role, expires_at })", "k.service_grants.create(service_user_id=..., project_id=..., role=\"member\", expires_at=...)", "c.ServiceGrants.Create(ctx, kavach.ServiceGrantRequest{...})", "k.create_service_grant(&body, None).await", "k.serviceGrants().create(body, null)", "k.ServiceGrants.CreateAsync(body)"],
  "service_grants.revoke": ["k.serviceGrants.revoke(id)", "k.service_grants.revoke(id)", "c.ServiceGrants.Revoke(ctx, id)", "k.revoke_service_grant(id).await", "k.serviceGrants().revoke(id)", "k.ServiceGrants.RevokeAsync(id)"],
  "api_keys.list": ["k.apiKeys.list()", "k.api_keys.list()", "c.APIKeys.List(ctx)", "k.list_api_keys(&CursorPage::default()).await", "k.apiKeys().list()", "k.ApiKeys.ListAsync()"],
  "mcp.tools.discover": ["k.mcp.tools.discover(serverId, { project_id, offset })", "k.mcp.tools.discover(server_id, project_id=..., offset=...)", "c.MCP.Tools.Discover(ctx, serverID, url.Values{\"project_id\": {id}})", "k.discover_mcp_tools(server_id, &[(\"project_id\", id.into())]).await", "k.mcp().discoverTools(serverId, Map.of(\"project_id\", id))", "k.Mcp.DiscoverToolsAsync(serverId, filters)"],
  "mcp.tools.call": ["k.mcp.tools.call(serverId, { project_id, tool_name, schema_digest, arguments })", "k.mcp.tools.call(server_id, project_id=..., tool_name=..., schema_digest=..., arguments=...)", "c.MCP.Tools.Call(ctx, serverID, kavach.MCPToolCall{...})", "k.call_mcp_tool(server_id, &body).await", "k.mcp().callTool(serverId, body)", "k.Mcp.CallToolAsync(serverId, body)"],
  "workflows.create": ["k.workflows.create({ name, stages }, { idempotencyKey })", "k.workflows.create(name=..., stages=[...], idempotency_key=...)", "c.Workflows.Create(ctx, body, key)", "k.create_workflow(&body, None).await", "k.workflows().create(body, null)", "k.Workflows.CreateAsync(body)"],
  "workflows.update": ["k.workflows.update(id, body, { idempotencyKey })", "k.workflows.update(id, description=..., idempotency_key=...)", "c.Workflows.Update(ctx, id, body, key)", "k.update_workflow(id, &body, None).await", "k.workflows().update(id, body, null)", "k.Workflows.UpdateAsync(id, body)"],
  "workflows.validate": ["k.workflows.validate(id)", "k.workflows.validate(id)", "c.Workflows.Validate(ctx, id, nil)", "k.validate_workflow(id, &json!({})).await", "k.workflows().validate(id, null)", "k.Workflows.ValidateAsync(id)"],
  "workflows.versions.publish": ["k.workflows.versions.publish(id, { change_note })", "k.workflows.versions.publish(id, change_note=...)", "c.Workflows.Versions.Publish(ctx, id, body, key)", "k.publish_workflow_version(id, &body, None).await", "k.workflows().versions().publish(id, body, null)", "k.Workflows.Versions.PublishAsync(id, body)"],
  "workflows.versions.list": ["paginate((c) => k.workflows.versions.list(id, { cursor: c }), \"versions\")", "paginate(lambda c: k.workflows.versions.list(id, cursor=c), \"versions\")", "c.Workflows.Versions.List(ctx, id, kavach.CursorPage{Cursor: next})", "k.list_workflow_versions(id, &CursorPage::default()).await", "k.workflows().versions().list(id, 100, cursor)", "k.Workflows.Versions.ListAsync(id, 100, cursor)"],
  "workflows.versions.get": ["k.workflows.versions.get(id, versionId)", "k.workflows.versions.get(id, version_id)", "c.Workflows.Versions.Get(ctx, id, versionID)", "k.get_workflow_version(id, version_id).await", "k.workflows().versions().get(id, versionId)", "k.Workflows.Versions.GetAsync(id, versionId)"],
  "workflows.versions.activate": ["k.workflows.versions.activate(id, versionId, { reason })", "k.workflows.versions.activate(id, version_id, reason=...)", "c.Workflows.Versions.Activate(ctx, id, versionID, reason, key)", "k.activate_workflow_version(id, version_id, Some(reason), None).await", "k.workflows().versions().activate(id, versionId, reason, null)", "k.Workflows.Versions.ActivateAsync(id, versionId, reason)"],
  "models.list": ["k.models.list()", "k.models.list()", "c.Models.List(ctx)", "k.list_models(&CursorPage::default()).await", "k.listModels(null, null)", "k.ListModelsAsync()"],
  "model_factory.adapters.list": ["k.modelFactory.adapters.list()", "k.model_factory.adapters.list()", "c.ModelFactory.Adapters.List(ctx)", "k.list_adapters(&CursorPage::default()).await", "k.modelFactory().listAdapters(null, null)", "k.ModelFactory.ListAdaptersAsync()"],
  "model_factory.adapters.get": ["k.modelFactory.adapters.get(id)", "k.model_factory.adapters.get(id)", "c.ModelFactory.Adapters.Get(ctx, id)", "k.get_adapter(id).await", "k.modelFactory().getAdapter(id)", "k.ModelFactory.GetAdapterAsync(id)"],
  "model_factory.adapters.evaluations": ["k.modelFactory.adapters.evaluations(id)", "k.model_factory.adapters.evaluations(id)", "c.ModelFactory.Adapters.Evaluations(ctx, id)", "k.adapter_evaluations(id).await", "k.modelFactory().adapterEvaluations(id)", "k.ModelFactory.AdapterEvaluationsAsync(id)"],
  "model_factory.adapters.evaluation_status": ["k.modelFactory.adapters.evaluationStatus(id)", "k.model_factory.adapters.evaluation_status(id)", "c.ModelFactory.Adapters.EvaluationStatus(ctx, id)", "k.adapter_evaluation_status(id).await", "k.modelFactory().adapterEvaluationStatus(id)", "k.ModelFactory.AdapterEvaluationStatusAsync(id)"],
  "model_factory.adapters.gates": ["k.modelFactory.adapters.gates(id, { target })", "k.model_factory.adapters.gates(id, target=\"promoted\")", "c.ModelFactory.Adapters.Gates(ctx, id, \"promoted\")", "k.adapter_gates(id, Some(\"promoted\")).await", "k.modelFactory().adapterGates(id, \"promoted\")", "k.ModelFactory.AdapterGatesAsync(id, \"promoted\")"],
  "model_factory.adapters.promote": ["k.modelFactory.adapters.promote(id, { target })", "k.model_factory.adapters.promote(id, target=\"promoted\")", "c.ModelFactory.Adapters.Promote(ctx, id, \"promoted\")", "k.promote_adapter(id, Some(\"promoted\")).await", "k.modelFactory().promoteAdapter(id, \"promoted\")", "k.ModelFactory.PromoteAdapterAsync(id, \"promoted\")"],
  "model_factory.canaries.rollback": ["k.modelFactory.canaries.rollback(id, { reason })", "k.model_factory.canaries.rollback(id, reason=...)", "c.ModelFactory.Canaries.Rollback(ctx, id, reason)", "k.rollback_canary(id, Some(reason)).await", "k.modelFactory().rollbackCanary(id, reason)", "k.ModelFactory.RollbackCanaryAsync(id, reason)"],
  "model_factory.jobs.list": ["k.modelFactory.jobs.list()", "k.model_factory.jobs.list()", "c.ModelFactory.Jobs.List(ctx)", "k.list_training_jobs(&CursorPage::default()).await", "k.modelFactory().listJobs(null, null)", "k.ModelFactory.ListJobsAsync()"],
  "model_factory.jobs.get": ["k.modelFactory.jobs.get(id)", "k.model_factory.jobs.get(id)", "c.ModelFactory.Jobs.Get(ctx, id)", "k.get_training_job(id).await", "k.modelFactory().getJob(id)", "k.ModelFactory.GetJobAsync(id)"],
  "creative.nodes.list": ["k.creative.nodes.list()", "k.creative.nodes.list()", "c.Creative.Nodes.List(ctx)", "k.creative_nodes().await", "k.creative().nodes()", "k.Creative.NodesAsync()"],
  "creative.graphs.compile": ["k.creative.graphs.compile({ document })", "k.creative.graphs.compile(document)", "c.Creative.Graphs.Compile(ctx, kavach.M{\"document\": doc})", "k.compile_creative_graph(&json!({\"document\": doc})).await", "k.creative().compileGraph(body)", "k.Creative.CompileGraphAsync(body)"],
  "creative.graphs.import": ["k.creative.graphs.import({ project_id, name, document })", "k.creative.graphs.import_(project_id=..., name=..., document=...)", "c.Creative.Graphs.Import(ctx, body)", "k.import_creative_graph(&body).await", "k.creative().importGraph(body)", "k.Creative.ImportGraphAsync(body)"],
  "creative.graphs.list": ["k.creative.graphs.list({ project_id })", "k.creative.graphs.list(project_id=...)", "c.Creative.Graphs.List(ctx, projectID)", "k.list_creative_graphs(project_id, &CursorPage::default()).await", "k.creative().listGraphs(projectId, null, null)", "k.Creative.ListGraphsAsync(projectId)"],
  "creative.graphs.get": ["k.creative.graphs.get(id)", "k.creative.graphs.get(id)", "c.Creative.Graphs.Get(ctx, id)", "k.get_creative_graph(id).await", "k.creative().getGraph(id)", "k.Creative.GetGraphAsync(id)"],
  "creative.executions.submit": ["k.creative.executions.submit(graphId, body, { idempotencyKey })", "k.creative.executions.submit(graph_id, body, idempotency_key=...)", "c.Creative.Executions.Submit(ctx, graphID, body, \"\")", "k.submit_creative_execution(graph_id, &body, None).await", "k.creative().submitExecution(graphId, body, null)", "k.Creative.SubmitExecutionAsync(graphId, body)"],
  "creative.executions.list": ["k.creative.executions.list({ project_id, status })", "k.creative.executions.list(project_id=..., status=...)", "c.Creative.Executions.List(ctx, url.Values{\"project_id\": {id}})", "k.list_creative_executions(&[(\"project_id\", id.into())]).await", "k.creative().listExecutions(Map.of(\"project_id\", id))", "k.Creative.ListExecutionsAsync(filters)"],
  "creative.executions.get": ["k.creative.executions.get(id)", "k.creative.executions.get(id)", "c.Creative.Executions.Get(ctx, id)", "k.get_creative_execution(id).await", "k.creative().getExecution(id)", "k.Creative.GetExecutionAsync(id)"],
  "creative.executions.cancel": ["k.creative.executions.cancel(id)", "k.creative.executions.cancel(id)", "c.Creative.Executions.Cancel(ctx, id)", "k.cancel_creative_execution(id).await", "k.creative().cancelExecution(id)", "k.Creative.CancelExecutionAsync(id)"],
  "creative.assets.content": ["k.creative.assets.content(id) // Uint8Array", "k.creative.assets.content(id)  # bytes", "c.Creative.Assets.Content(ctx, id) // []byte", "k.creative_asset_content(id).await // Vec<u8>", "k.creative().assetContent(id) // byte[]", "k.Creative.AssetContentAsync(id) // byte[]"],
  "agents.create": ["k.agents.create({ name, project_id })", "k.agents.create(name=..., project_id=...)", "c.Agents.Create(ctx, body, \"\")", "k.create_agent(&body, None).await", "k.agents().create(body, null)", "k.Agents.CreateAsync(body)"],
  "agents.update": ["k.agents.update(id, body)", "k.agents.update(id, body)", "c.Agents.Update(ctx, id, body, \"\")", "k.update_agent(id, &body, None).await", "k.agents().update(id, body, null)", "k.Agents.UpdateAsync(id, body)"],
  "agents.publish": ["k.agents.publishAndWait(id) // latest composition; or { composition_version_id }", "k.agents.publish_and_wait(id)  # latest composition; or composition_version_id=...", "c.Agents.PublishAndWait(ctx, id, body, interval, timeout) // or .Publish", "k.publish_agent_and_wait(id, &body, interval, None).await // or publish_agent", "k.agents().publishAndWait(id, body, interval, timeout) // or publish", "k.Agents.PublishAndWaitAsync(id, body) // or PublishAsync"],
  "release_pipelines.get": ["k.releasePipelines.get(id)", "k.release_pipelines.get(id)", "c.ReleasePipelines.Get(ctx, id)", "k.get_release_pipeline(id).await", "k.releasePipelines().get(id)", "k.ReleasePipelines.GetAsync(id)"],
  "governance.actions.check": ["k.governance.checkAction({ tool, effect, arguments }) // or guard(tool, args, fn)", "k.governance.check_action(tool=..., effect=..., arguments=...)  # or guard(tool, args, fn)", "c.Governance.CheckAction(ctx, kavach.ActionCheckRequest{...}) // or Guard", "k.check_action(&body).await // or guard", "k.governance().checkAction(body) // or guard", "k.Governance.CheckActionAsync(body) // or GuardAsync"],
  "governance.actions.report_result": ["k.governance.reportResult(actionId, \"success\", durationMs)", "k.governance.report_result(action_id, \"success\", duration_ms)", "c.Governance.ReportResult(ctx, id, \"success\", d)", "k.report_action_result(id, \"success\", Some(d)).await", "k.governance().reportResult(id, \"success\", d)", "k.Governance.ReportResultAsync(id, \"success\", d)"],
  "agent_layers.list": ["k.agentLayers.list({ layer_kind: \"archetype\" })", "k.agent_layers.list(layer_kind=\"archetype\")", "c.AgentLayers.List(ctx, \"archetype\", true)", "k.list_agent_layers(&[(\"layer_kind\", \"archetype\".into())]).await", "k.agentLayers().list(\"archetype\", true)", "k.AgentLayers.ListAsync(\"archetype\")"],
  "agent_layers.create": ["k.agentLayers.create(body)", "k.agent_layers.create(layer_kind=..., layer_key=..., display_name=..., project_id=...)", "c.AgentLayers.Create(ctx, body)", "k.create_agent_layer(&body).await", "k.agentLayers().create(body)", "k.AgentLayers.CreateAsync(body)"],
  "agent_layers.versions.list": ["k.agentLayers.versions.list(layerId)", "k.agent_layers.versions.list(layer_id)", "c.AgentLayers.Versions(ctx, layerID)", "k.list_agent_layer_versions(layer_id).await", "k.agentLayers().versions(layerId)", "k.AgentLayers.VersionsAsync(layerId)"],
  "agent_layers.versions.create": ["k.agentLayers.versions.create(layerId, { semver, contributes })", "k.agent_layers.versions.create(layer_id, semver=..., contributes=...)", "c.AgentLayers.CreateVersion(ctx, layerID, body)", "k.create_agent_layer_version(layer_id, &body).await", "k.agentLayers().createVersion(layerId, body)", "k.AgentLayers.CreateVersionAsync(layerId, body)"],
  "agent_compositions.create": ["k.agents.compose(id, { archetype, instructions }) // or agentCompositions.create(body)", "k.agents.compose(id, archetype=..., instructions=...)  # or agent_compositions.create(...)", "c.Agents.Compose(ctx, id, kavach.ComposeOptions{...}) // or AgentCompositions.Create", "k.compose_agent(id, archetype, Some(instructions), None, None).await // or create_agent_composition", "k.agents().compose(id, archetype, instructions, null, null) // or agentCompositions().create", "k.Agents.ComposeAsync(id, archetype, instructions) // or AgentCompositions.CreateAsync"],
  "agent_compositions.list": ["k.agentCompositions.list({ project_id })", "k.agent_compositions.list(project_id=...)", "c.AgentCompositions.List(ctx, projectID)", "k.list_agent_compositions(&[(\"project_id\", p)]).await", "k.agentCompositions().list(projectId)", "k.AgentCompositions.ListAsync(projectId)"],
  "agent_compositions.get": ["k.agentCompositions.get(id)", "k.agent_compositions.get(id)", "c.AgentCompositions.Get(ctx, id)", "k.get_agent_composition(id).await", "k.agentCompositions().get(id)", "k.AgentCompositions.GetAsync(id)"],
};
const LANGS = ["TypeScript", "Python", "Go", "Rust", "Java", ".NET"];
const TITLES = { health: "Health", capabilities: "Capabilities", agents: "Agents", runs: "Runs", artifacts: "Artifacts", projects: "Projects", governance: "Governance", org_memory: "Organisation memory", me: "My agent memories", mcp: "MCP servers and tools", a2ui: "A2UI", webhooks: "Webhooks", events: "Domain events", workflows: "Workflows", workflow_runs: "Workflow runs", departments: "Departments", brain: "Brain context", api_keys: "API keys", service_grants: "Service grants", models: "Models", model_factory: "Model factory", creative: "Creative engine", release_pipelines: "Release pipelines", agent_layers: "Agent layers", agent_compositions: "Agent compositions", schedules: "Scheduled jobs" };

const schemaText = (s) => {
  if (!s) return "-";
  if (s.$ref) return "`" + s.$ref.split("/").pop() + "`";
  if (s.type === "array") return "array of " + schemaText(s.items);
  const props = Object.keys(s.properties ?? {});
  if (s.type === "object" && props.length)
    return "object: " + props.slice(0, 12).map((k) => "`" + k + "`").join(", ") + (props.length > 12 ? ", ..." : "");
  if (s.anyOf || s.oneOf) return (s.anyOf || s.oneOf).map(schemaText).join(" or ");
  return s.type ? "`" + [].concat(s.type).join(" | ") + "`" : "JSON";
};
const cell = (t) => t.replace(/\|/g, "\\|");

const families = {};
const seen = new Set();
for (const [path, ops] of Object.entries(spec.paths))
  for (const [method, op] of Object.entries(ops)) {
    if (!CALLS[op.operationId]) throw new Error(`no call table entry for ${op.operationId}`);
    seen.add(op.operationId);
    (families[op.tags[0]] ??= []).push({ path, method: method.toUpperCase(), op });
  }
for (const id of Object.keys(CALLS)) if (!seen.has(id)) throw new Error(`call table names unknown operation ${id}`);

mkdirSync(new URL("reference/", here), { recursive: true });
const banner = "Generated from `spec/openapi.json` by `docs/gen-reference.mjs`. Do not edit by hand.";
const index = ["# API reference", "", banner, "",
  "Base URL: `" + spec.servers[0].url + "`. Every operation needs `Authorization: Bearer <key>` except health.", "",
  "| Family | Operations |", "|---|---|"];
for (const [tag, list] of Object.entries(families)) {
  const out = [`# ${TITLES[tag] ?? tag}`, "", banner, ""];
  for (const { path, method, op } of list) {
    const ok = Object.entries(op.responses).find(([c]) => c.startsWith("2"));
    out.push(`## \`${op.operationId}\``, "", `\`${method} ${path}\``, "", op.summary, "");
    out.push(`- Stability: ${op["x-kavach-stability"] === "PUBLIC_STABLE" ? "stable within v0 (see [stability](../stability.md))" : "**experimental**: may change in any release"}`);
    out.push(`- Auth: ${tag === "health" ? "none" : "API key"}`);
    const params = (op.parameters ?? []).filter((p) => p.in !== "header" || p.name === "Idempotency-Key");
    if (params.length) out.push("- Parameters: " + params.map((p) => `\`${p.name}\` (${p.in}${p.required ? ", required" : ""})`).join(", "));
    const body = op.requestBody?.content?.["application/json"]?.schema;
    if (body) out.push("- Request body: " + schemaText(body));
    if (ok) out.push(`- Response ${ok[0]}: ` + (ok[1].content?.["text/event-stream"] ? "`text/event-stream` of `RunEvent`" : schemaText(ok[1].content?.["application/json"]?.schema)));
    out.push("- Errors: `Error` envelope (see [errors](../concepts/errors.md))", "", "| Language | Call |", "|---|---|");
    CALLS[op.operationId].forEach((c, i) => out.push(`| ${LANGS[i]} | \`${cell(c)}\` |`));
    out.push("");
  }
  writeFileSync(new URL(`reference/${tag}.md`, here), out.join("\n"));
  index.push(`| [${TITLES[tag] ?? tag}](${tag}.md) | ${list.map((x) => "`" + x.op.operationId + "`").join(", ")} |`);
}
index.push("", "## Shared schemas", "");
for (const [name, sc] of Object.entries(spec.components.schemas)) {
  index.push(`### ${name}`, "");
  if (sc.description) index.push(sc.description, "");
  index.push("| Field | Type | Notes |", "|---|---|---|");
  for (const [f, v] of Object.entries(sc.properties ?? {}))
    index.push(`| \`${f}\` | ${cell(schemaText(v))}${v.enum ? ": " + v.enum.map((e) => "`" + e + "`").join(", ") : ""} | ${(sc.required ?? []).includes(f) ? "required. " : ""}${v.description ?? ""} |`);
  index.push("");
}
writeFileSync(new URL("reference/README.md", here), index.join("\n") + "\n");
console.log(`wrote ${Object.keys(families).length} reference pages`);
