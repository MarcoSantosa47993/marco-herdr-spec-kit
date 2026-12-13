"""hsk report: one run as one versioned JSON object, for a control room that polls it every few seconds.

Read-only: it writes nothing, runs no git or other program and never touches the network. So it never
calls tf.obj() or anything else that runs git. Standard library only, Python 3.9+.
"""

import datetime
import os
import re

import ledger
import tasks
import watch

VERSION = 1
EVENTS = 50


def read_events(key):
    """Every readable line of the run's events.jsonl, oldest first."""
    return ledger.read_lines(os.path.join(ledger.run_dir(key), "events.jsonl"))


def changed_at(tf, events):
    if events and events[-1].get("time"):
        return events[-1]["time"]
    mtime = datetime.datetime.fromtimestamp(os.path.getmtime(tf.path), datetime.timezone.utc)
    return mtime.strftime(tasks.TIME_FMT)


def coordinator(key):
    """The newest coordinator terminal, one with an open window first."""
    windows = ledger.sessions(ledger.records(key))[1]
    opened = [w for w in windows if w.get("until") is None]
    with_term = [w["term"] for w in opened if w.get("term")] or [w["term"] for w in windows if w.get("term")]
    return {"term": with_term[-1] if with_term else None, "window_open": bool(opened)}


def run_info(tf, cfg, events):
    import driver

    key = tf.prefix
    return {"key": key, "title": tf.frontmatter("title"), "tasks_file": tf.path,
            "spec": tf.doc_path("specs", "-spec.md"), "paused": os.path.exists(driver.pause_path(tf)),
            "pause_why": None,
            "budget": {"cap": driver.run_cap(key, cfg), "spent": driver.run_spend(tf, cfg)},
            "cost": ledger.run_cost(key, cfg.billing())[0]["dollars"],
            "coordinator": coordinator(key), "live": False, "changed_at": changed_at(tf, events),
            "finished_at": None}


def pr_number(pr):
    m = re.search(r"(\d+)/?$", pr or "")
    return int(m.group(1)) if m else None


def pr_state(tf, t):
    if t.get("merged"):
        return "merged"
    return watch.read_sidecar(tf, t).get("stage")


def groups(tf):
    out, seen = [], set()
    for t in tf.tasks():
        worker = t.get("worker")
        if not worker or worker in seen:
            continue
        seen.add(worker)
        members = tf.group(t)
        holder = next((m for m in reversed(members) if m.get("pr")), None)
        pr = holder.get("pr") if holder else None
        out.append({"worker": worker, "worktree": tasks.worktree_of(tf, t), "branch": tf.branch_name(t),
                    "pr": pr, "pr_number": pr_number(pr), "pr_state": pr_state(tf, holder) if holder else None})
    return out


def read_text(path):
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            return f.read()
    except OSError:
        return None


def title(tf, t):
    text = read_text(tf.brief_path(t))
    return None if text is None else tasks.brief_title(text)


def last_handoff_line(tf, t):
    lines = [x.strip() for x in (read_text(tf.handoff_path(t)) or "").splitlines() if x.strip()]
    return lines[-1] if lines else None


def merge_policy(tf, t):
    try:
        return tasks.merge_settings(tf, t)[0]
    except tasks.Usage:
        return None


def needs(tf, t):
    return [{"id": i, "at": None if kind == "pr-ready" else kind, "met": tasks.edge_met(tf, i, kind)}
            for i, kind in t.needs()]


def attempt_lines(tf):
    """{(task id, attempt number): its last worker line in ledger.jsonl}."""
    spec = tasks.spec_info(tf)[0]
    return {(e.get("task"), e.get("attempt")): e for e in ledger.read_lines(tasks.ledger_path())
            if e.get("spec") == spec and e.get("role") in (None, "worker")}


def start_times(events):
    """{(task id, attempt number): when it was dispatched or handed over}."""
    return {(e.get("task"), e.get("attempt")): e.get("time") for e in events
            if e.get("event") in ("dispatched", "handover")}


def plus_minutes(started, minutes):
    begin = tasks.parse_iso(started) if started else None
    if begin is None or not isinstance(minutes, (int, float)):
        return None
    return (begin + datetime.timedelta(minutes=minutes)).strftime(tasks.TIME_FMT)


def attempts(tf, t, lines, starts):
    tokens = t.get("attempts").split(">") if t.get("attempts") else []
    out = []
    for i, token in enumerate(tokens, 1):
        tier, _, effort = token.partition(":")
        last = i == len(tokens)
        line = lines.get((t.id, i))
        entry = line or {}
        started = starts.get((t.id, i)) or (t.get("started") if last else None) or None
        result = entry.get("result") if line else ("running" if last and t.get("status") == "running" else None)
        out.append({"tier": tier or None, "effort": effort or None, "result": result, "cost": entry.get("dollars"),
                    "started": started, "ended": plus_minutes(started, entry.get("minutes")),
                    "triage": entry.get("triage")})
    return out


def task_list(tf, events):
    dollars, seen = tasks.ledger_dollars(tf)
    waits = tasks.waits(tf)
    lines, starts = attempt_lines(tf), start_times(events)
    out = []
    for t in tf.tasks():
        cost, pct = tasks.live_cost(tf, t, dollars, seen)
        out.append({"id": t.id, "title": title(tf, t), "tier": t.get("tier") or None,
                    "effort": t.get("effort") or None, "status": t.get("status") or "pending",
                    "worker": t.get("worker") or None, "needs": needs(tf, t), "pr": t.get("pr") or None,
                    "pr_number": pr_number(t.get("pr")), "pr_state": pr_state(tf, t), "merge": merge_policy(tf, t),
                    "merged": t.get("merged") or None, "verified": t.get("verified") or None,
                    "term": t.get("term") or None, "started": t.get("started") or None, "ctx_pct": pct,
                    "cost": cost, "waiting_on": waits.get(t.id), "triage": t.get("triage") or None,
                    "attempts": attempts(tf, t, lines, starts), "last_handoff_line": last_handoff_line(tf, t)})
    return out


def build(tf, cfg):
    events = read_events(tf.prefix)
    return {"v": VERSION, "run": run_info(tf, cfg, events), "groups": groups(tf), "tasks": task_list(tf, events),
            "needs_you": [], "events": events[-EVENTS:][::-1]}
