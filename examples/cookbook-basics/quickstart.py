"""Create, compose, publish and run an agent.

Usage: python quickstart.py PROJECT_ID [ARCHETYPE]
Reads KAVACH_API_KEY and KAVACH_BASE_URL. Composing and publishing need an org admin key.
"""
import sys

from kavach_ai_sdk import ApprovalRequiredError, Kavach


def main(project_id: str, archetype: str) -> None:
    k = Kavach()

    agent = k.agents.create(
        name="Incident summariser",
        project_id=project_id,
        description="Summarises yesterday's incidents",
    )
    print("created agent", agent["id"])

    composition = k.agents.compose(
        agent["id"],
        archetype=archetype,
        instructions="Summarise yesterday's incidents in five bullet points.",
    )
    print("composition", composition["id"], "version", composition["version_number"])

    try:
        release = k.agents.publish_and_wait(agent["id"], interval=1.0)
    except ApprovalRequiredError as e:
        # A person must approve the release. approval_id is the pipeline id.
        sys.exit(f"waiting for an admin to approve pipeline {e.approval_id}")
    print("release pipeline", release["id"], release["status"])

    result = k.agent(agent["id"]).invoke("Summarise yesterday's incidents")
    print(result["stop_reason"], result.get("answer"))


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("usage: python quickstart.py PROJECT_ID [ARCHETYPE]")
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "enterprise-research")
