"""List every project with cursor paging, then page through recent runs by offset.

Usage: python paging.py [--status COMPLETED] [--max-runs 200]
"""
import argparse

from kavach_ai_sdk import Kavach, paginate


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--status")
    ap.add_argument("--max-runs", type=int, default=200)
    a = ap.parse_args()
    k = Kavach()

    # Cursor lists: paginate() follows next_cursor until it is null, across empty pages.
    projects = list(paginate(lambda cursor: k.projects.list(limit=100, cursor=cursor)))
    print(f"{len(projects)} projects:", ", ".join(p["id"] for p in projects))

    # runs.list pages by offset; a short page is the last one.
    seen, offset, page_size = 0, 0, 50
    while seen < a.max_runs:
        page = k.runs.list(limit=page_size, offset=offset, status=a.status)
        for r in page["items"]:
            print(r.get("id"), r.get("status"), r.get("agent_id"))
        seen += len(page["items"])
        if len(page["items"]) < page_size:
            break
        offset += page_size
    print(f"{seen} runs")


if __name__ == "__main__":
    main()
