"""Stop: a job's DuckDB statements are interrupted, it ends "stopped", the lock and its spill
folders are freed - and a job that finished first ends "done". Compare keeps the previous run;
Auto keeps the pairs and types it had before the key search."""
import threading
import time

from tablecmp import auto as auto_mod
from tablecmp import comparing
from tablecmp.sql import scratch
from tablecmp.web import jobs
from tests.conftest import ws_of
from tests.webflow import EX, auto, boot, load_path, wait

SLOW = "SELECT count(*) FROM range(1000000000) a, range(1000) b"


def until(test, seconds: float = 30) -> None:
    t0 = time.time()
    while not test():
        assert time.time() - t0 < seconds
        time.sleep(0.02)


def test_a_slow_query_stops_in_time_and_frees_the_lock_and_its_folders(c):
    ws = ws_of(c)
    temps = []

    def work(ctx):
        con = scratch()
        temps.append(ctx.cons[-1][1])
        temps[-1].mkdir(parents=True, exist_ok=True)        # as a spill would leave it
        con.execute(SLOW).fetchone()

    e = jobs.start(ws, "Compare", "Comparing…", work)
    until(lambda: temps)
    time.sleep(0.2)
    t0 = time.time()
    r = c.post(f"/api/jobs/{e['id']}/stop", headers={"X-Compare": "1"})
    assert r.status_code == 200 and r.json()["stopping"] is True
    until(lambda: e["state"] != "running", 2)
    assert time.time() - t0 < 2
    assert e["state"] == "stopped" and e["label"] == "Comparing - stopped"
    assert e["lines"][-1].startswith("Stopped after ") and e["lines"][-1].endswith("s - nothing from it was kept.")
    assert ws.lock.acquire(blocking=False)
    ws.lock.release()
    assert not temps[0].exists()
    assert c.post(f"/api/jobs/{e['id']}/stop", headers={"X-Compare": "1"}).status_code == 409
    assert c.post("/api/jobs/nope/stop", headers={"X-Compare": "1"}).status_code == 404


def test_a_kind_outside_stoppable_cannot_be_stopped_and_a_finished_job_stays_done(c):
    ws = ws_of(c)
    go = threading.Event()
    fetch = jobs.start(ws, "Fetch", "Fetching…", lambda ctx: go.wait(10))
    assert fetch["stoppable"] is False
    r = c.post(f"/api/jobs/{fetch['id']}/stop", headers={"X-Compare": "1"})
    assert r.status_code == 400 and r.json()["detail"] == jobs.CANNOT
    go.set()
    until(lambda: fetch["state"] != "running")

    go2 = threading.Event()
    e = jobs.start(ws, "Profile", "Profiling…", lambda ctx: go2.wait(10) and 7, page="Profiling")
    assert c.get(f"/api/jobs/{e['id']}").json()["stoppable"] is True
    assert c.post(f"/api/jobs/{e['id']}/stop", headers={"X-Compare": "1"}).status_code == 200
    go2.set()                                    # it returns without saying anything more
    until(lambda: e["state"] != "running")
    assert e["state"] == "done" and e["result"] == 7 and e["stoppable"] is False


def _pair(monkeypatch, tmp_path):
    f = boot(monkeypatch, tmp_path)
    load_path(f, "A", EX / "hr_employees.csv")
    load_path(f, "B", EX / "payroll_employees.csv")
    return f


def test_a_stopped_compare_keeps_the_previous_run(monkeypatch, tmp_path):
    f = _pair(monkeypatch, tmp_path)
    before = auto(f)
    started, asked = threading.Event(), threading.Event()
    real = comparing.run_comparison

    def slow(*a, progress, **kw):
        def say(line):
            started.set()
            asked.wait(30)
            progress(line)                       # raises Stopped once Stop was asked
        return real(*a, progress=say, **kw)

    monkeypatch.setattr(comparing, "run_comparison", slow)
    e = f.call("compare").json()
    assert started.wait(30)
    assert f.send("POST", f"/api/jobs/{e['id']}/stop").status_code == 200
    asked.set()
    assert wait(f, e)["state"] == "stopped"
    st = f.call("state").json()
    assert st["run"]["id"] == before["body"]["id"] and before["folder"].exists()
    assert st["said"] == [{"tone": "info", "text": "Compare stopped - nothing from it was kept; "
                                                   "the previous result is still shown."}]
    assert st["stopped"] is True


def test_auto_stopped_in_the_key_search_keeps_the_pairs_without_a_key(monkeypatch, tmp_path):
    f = _pair(monkeypatch, tmp_path)
    monkeypatch.setattr(auto_mod, "suggest_keys", lambda *a, **kw: scratch().execute(SLOW).fetchone())
    e = f.call("auto").json()
    until(lambda: any("Finding the key" in x for x in f.get(f"/api/jobs/{e['id']}").json()["lines"]))
    time.sleep(0.2)
    assert f.send("POST", f"/api/jobs/{e['id']}/stop").status_code == 200
    done = wait(f, e, 5)
    assert done["state"] == "stopped" and "no key was chosen" in done["lines"][-1]
    a = f.call("state").json()["auto"]
    assert a["stopped"] is True and a["key"] == [] and a["pairs"] > 0
    rows = f.call("columns").json()["rows"]
    assert not any(r["Key"] for r in rows) and any(r["A column"] and r["B column"] for r in rows)
