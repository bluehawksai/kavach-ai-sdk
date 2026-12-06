"""Join Kavach's run trace to your own distributed trace with W3C traceparent.

Usage: python tracing.py AGENT_ID "task"

The client calls `traceparent()` before every request. Here it reads a context variable
your request handler sets; with OpenTelemetry you would return the current span's
traceparent instead (see the comment below). Without the option, the SDK sends a fresh one.
"""
import contextvars
import sys

from kavach_ai_sdk import Kavach, new_traceparent

current_traceparent: contextvars.ContextVar = contextvars.ContextVar("traceparent", default=None)

# With OpenTelemetry:
#   from opentelemetry.propagate import inject
#   def traceparent():
#       carrier = {}; inject(carrier); return carrier.get("traceparent")
k = Kavach(traceparent=lambda: current_traceparent.get())


def handle_request(incoming_traceparent: str, agent_id: str, task: str) -> None:
    token = current_traceparent.set(incoming_traceparent)  # e.g. from the inbound HTTP header
    try:
        r = k.agents.run(agent_id, task)
        trace_id = incoming_traceparent.split("-")[1]
        print(f"our trace {trace_id} -> kavach run {r['run_id']} (kavach trace {r['trace_id']})")
    finally:
        current_traceparent.reset(token)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit('usage: python tracing.py AGENT_ID "task"')
    handle_request(new_traceparent(), sys.argv[1], sys.argv[2])
