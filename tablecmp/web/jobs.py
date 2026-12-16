"""Long work as a job: a thread runs it under the workspace's lock (the engine's DuckDB
connections are not shared between threads), its progress lines are kept on its Log entry, and
the page polls GET /api/jobs/{id}. The same entry shape the Streamlit Log used:
{at, kind, label, state: running|done|error|stopped, seconds, lines}. A job of a STOPPABLE kind
can be stopped: its DuckDB statements are interrupted and it ends "stopped"."""
from __future__ import annotations

import re
import secrets
import shutil
import threading
import time
from typing import Any, Callable

from fastapi import HTTPException

from ..connections import known_secrets, redact
from .. import sql
from ..sql import space_error
from .workspace import Workspace

LOG_MAX = 50
_HAS_TIME = re.compile(r" in \d+(\.\d+)?s\b")    # a time said as " in 3.2s" - a key named q2s is not one
_starting = threading.Lock()
BUSY = "That is running already - wait for it to finish."
STOPPABLE = {"Compare", "Auto", "Profile", "Key search", "Excel"}
STOPPED = "Stopped after {s}s - nothing from it was kept."
FINISHED = "That job has finished already."
CANNOT = "This job cannot be stopped."
_ctxs: dict[str, "JobCtx"] = {}                    # running job id -> its ctx, for stop()


class Stopped(Exception):
    """Raised by JobCtx.say once Stop has been asked for."""


def _secrets(ws: Workspace | None) -> list[str]:
    """Every secret value the workspace holds or the store saves, to blank out of any line."""
    return known_secrets(ws.passwords.values() if ws else ())


class JobCtx:
    def __init__(self, entry: dict, ws: Workspace | None = None) -> None:
        self._entry = entry
        self._ws = ws
        self.label = entry["label"]
        self.stop_line = ""                        # the job's own line when stopped; "{s}" is the seconds
        self.cons: list = []                       # (weak ref, temp folder) of each connection it opened

    @property
    def stop_requested(self) -> bool:
        return bool(self._entry.get("stopping"))

    def say(self, line: str) -> None:
        if self.stop_requested:
            raise Stopped("Stopped")
        self._entry["lines"].append(redact(str(line), _secrets(self._ws)))


def _add(ws: Workspace, entry: dict) -> dict:
    ws.log.append(entry)
    over = len(ws.log) - LOG_MAX
    if over > 0:                                   # the oldest finished entries go; a running one stays
        drop = {id(e) for e in [e for e in ws.log if e["state"] != "running"][:over]}
        ws.log[:] = [e for e in ws.log if id(e) not in drop]
    return entry


def _entry(kind: str, label: str, state: str, page: str = "", slot: str = "") -> dict:
    return {"id": secrets.token_hex(6), "at": time.strftime("%H:%M:%S"), "kind": kind, "label": label,
            "state": state, "seconds": None, "lines": [], "page": page, "slot": slot, "result": None,
            "stoppable": state == "running" and kind in STOPPABLE, "stopping": False}


def start(ws: Workspace, kind: str, label: str, fn: Callable[[JobCtx], Any], page: str = "Compare",
          wait: bool = False, slot: str = "") -> dict:
    with _starting:                                # a second job of this kind on this page waits for the first
        if any((e["kind"], e["page"], e["slot"]) == (kind, page, slot) for e in list(ws.running.values())):
            raise HTTPException(409, BUSY)
        entry = _add(ws, _entry(kind, label, "running", page, slot))
        ws.running[entry["id"]] = entry
        ws.last_run[page] = entry
    ctx = _ctxs[entry["id"]] = JobCtx(entry, ws)

    def run() -> None:
        t0 = time.perf_counter()
        try:
            with sql.watching(ctx.cons), ws.lock:
                entry["result"] = fn(ctx)
            ws.running.pop(entry["id"], None)       # out of the running set before it says done
            entry["stoppable"] = False
            entry["seconds"] = round(time.perf_counter() - t0, 1)
            label_now = ctx.label
            entry["label"] = label_now if _HAS_TIME.search(label_now) else f"{label_now.rstrip('…')} in {entry['seconds']}s"
            entry["state"] = "done"
        except Exception as exc:                   # the job's own failure, said on its entry
            ws.running.pop(entry["id"], None)
            entry["stoppable"] = False
            entry["seconds"] = round(time.perf_counter() - t0, 1)
            if ctx.stop_requested:                 # whatever it raised, it was asked to stop
                _clear(ctx.cons)
                entry["lines"].append((ctx.stop_line or STOPPED).replace("{s}", str(entry["seconds"])))
                entry["label"] = f"{ctx.label.rstrip('…')} - stopped"
                entry["state"] = "stopped"
                return
            said = space_error(exc) or str(exc).strip() or type(exc).__name__
            entry["lines"].append(redact(said, _secrets(ws)))
            entry["label"] = f"{ctx.label.rstrip('…')} - could not finish"
            entry["state"] = "error"
        finally:                                   # a BaseException must not leave the entry "running"
            if entry["state"] == "running":
                entry["seconds"] = round(time.perf_counter() - t0, 1)
                entry["lines"].append("The job was stopped before it finished.")
                entry["label"] = f"{ctx.label.rstrip('…')} - could not finish"
                entry["state"] = "error"
            entry["stoppable"] = False
            ws.running.pop(entry["id"], None)
            _ctxs.pop(entry["id"], None)

    t = threading.Thread(target=run, daemon=True, name=f"job-{kind}")
    t.start()
    if wait:
        t.join()
    return entry


def _clear(cons: list) -> None:
    """A stopped job's connections closed and their spill folders removed."""
    for ref, temp in cons:
        con = ref()
        if con is not None:
            con.close()
        shutil.rmtree(temp, ignore_errors=True)


def stop(ws: Workspace, job_id: str) -> dict:
    """Ask a running job to stop: every DuckDB statement it runs is interrupted, and its next
    progress line raises Stopped. The job ends "stopped" - or "done" if it finished meanwhile."""
    e = find(ws, job_id)
    if e is None:
        raise HTTPException(404, "No such job in this workspace.")
    if e["state"] != "running":
        raise HTTPException(409, FINISHED)
    if not e.get("stoppable"):
        raise HTTPException(400, CANNOT)
    e["stopping"] = True
    ctx = _ctxs.get(job_id)
    for ref, _ in list(ctx.cons if ctx else ()):
        con = ref()
        if con is not None:
            con.interrupt()
    return public(e)


def note(ws: Workspace, kind: str, label: str, lines: list[str]) -> dict:
    e = _entry(kind, label, "done")
    e["lines"] = [redact(str(x), _secrets(ws)) for x in lines]
    return _add(ws, e)


def public(entry: dict) -> dict:
    out = dict(entry)                              # one copy; the job thread may still be writing the entry
    out.pop("result", None)
    return out


def find(ws: Workspace, job_id: str) -> dict | None:
    return ws.running.get(job_id) or next((e for e in reversed(ws.log) if e["id"] == job_id), None)
