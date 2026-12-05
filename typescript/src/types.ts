export type Json = Record<string, unknown>;

/** A list response. `truncated: true` means the server cap was hit and more rows may exist. */
export interface ListEnvelope<T = Json> {
  items: T[];
  returned?: number;
  limit?: number | null;
  total?: number;
  truncated?: boolean;
  ordering?: string;
  /** Pass as `cursor` to read the next page; null on the last page. */
  next_cursor?: string | null;
  [k: string]: unknown;
}

/** Cursor paging for list operations that support it. */
export type CursorQuery = {
  limit?: number;
  cursor?: string;
};

export interface RunRequest {
  task: string;
  /** Assertion only: must equal the model the release was evaluated on. */
  model?: string;
  max_steps?: number;
  run_id?: string;
  release_id?: string;
  deployment_id?: string;
  composition_version_id?: string;
  agent_version_id?: string;
  retry_of_run_id?: string;
}

export interface RunResult {
  run_id: string;
  trace_id: string;
  agent_id?: string;
  organization_id?: string;
  /** completed | max_steps_exhausted | budget_exhausted | model_failed */
  stop_reason: string;
  answer?: string | null;
  steps?: number;
  tools_offered?: string[];
  released_tools?: string[];
  execution_source?: string;
  model?: string;
  release_id?: string | null;
  idempotent_replay?: boolean;
  [k: string]: unknown;
}

export type RunEventType =
  | "run.created" | "run.started" | "run.progress" | "run.tool.started" | "run.tool.completed"
  | "run.approval.required" | "run.approval.granted" | "run.approval.rejected"
  | "run.completed" | "run.failed" | "run.cancelled";

export interface RunEvent {
  id: string;
  type: RunEventType;
  version: number;
  run_id: string;
  /** The SSE id. Pass as `lastEventId` to resume. */
  sequence: number;
  timestamp: string;
  correlation_id?: string;
  trace_id?: string;
  payload: Json;
}

