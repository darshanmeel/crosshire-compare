# tests/test_web_compare.py
"""Compare and Auto over HTTP: where the comparison stands, the settings it keeps, a run as a job,
stale or not, what a new side does to it, and a config that loads and compares."""
import json
import shutil
from pathlib import Path

import duckdb
import pandas as pd
import pytest
from fastapi import HTTPException

from tablecmp import comparing, results
from tablecmp.web import runs
from tests.webkit import (COLS, COUNTS, EX, FAKE_PW, W, auto_run, c, compare, load_pair,  # noqa: F401
                          newest, seed_table, state, wait, ws_of)


def test_before_anything_is_loaded(c):
    s = state(c)
    assert s["gate"] == "load" and s["run"] is None and s["busy"] is False
    assert s["strip"] == {"cells": {"Files": "0 of 2 loaded", "Columns": "-", "Key": "-", "Compare": "-",
                                    "Result": "-"}, "tones": {"Files": "warn"}}
    assert s["settings"] == {"display_rows": 1000, "auto_rerun": False, "out_fmt": "csv", "auto_profile": False, "simple": False}
    r = c.post("/api/compare", headers=W)
    assert r.status_code == 409 and r.json()["detail"] == "Load A and B in the sidebar first."
    assert c.post("/api/auto", headers=W).status_code == 409


def test_the_settings_are_kept_and_checked(c):
    r = c.put("/api/compare/settings", json={"display_rows": 500, "auto_rerun": True, "out_fmt": "parquet"}, headers=W)
    assert r.json() == {"display_rows": 500, "auto_rerun": True, "out_fmt": "parquet", "auto_profile": False, "simple": False}
    assert state(c)["settings"]["display_rows"] == 500
    assert ws_of(c).data["settings"]["display_rows"] == 500          # beside phase 3's switches
    assert c.put("/api/compare/settings", json={"display_rows": 50}, headers=W).status_code == 422
    assert c.put("/api/compare/settings", json={"out_fmt": "xlsx"}, headers=W).status_code == 422


def test_the_gates_before_a_run(c):
    load_pair(c)
    s = state(c)
    assert s["gate"] == "build"                                     # loaded, the table not built for them yet
    r = c.post("/api/compare", headers=W)
    assert r.status_code == 409 and r.json()["detail"] == runs.BUILDING
    c.get("/api/setup")
    assert state(c)["gate"] == ""                                   # the sample pairs by name
    ws = ws_of(c)
    ws.data["cmap"] = ws.data["cmap"].assign(**{"B column": ""})    # nothing paired
    assert state(c)["gate"] == "pair" and state(c)["strip"]["tones"]["Columns"] == "warn"
    seed_table(c, [COLS[0], {**COLS[1], "compare": False}])
    s = state(c)
    assert s["gate"] == "tick" and s["strip"]["cells"]["Compare"] == "none"
    r = c.post("/api/compare", headers=W)
    assert r.status_code == 409 and r.json()["detail"] == comparing.TICK_COMPARE
    seed_table(c)
    s = state(c)
    assert s["gate"] == "" and s["run"] is None and s["strip"]["cells"]["Result"] == "press Compare"
    assert s["names"] == ["Left", "Right"] and s["sig"]
    ws_of(c).data["names"] = {"A": "HR", "B": "Right"}                # the boxes, as the page PUTs them
    assert state(c)["names"] == ["HR", "Right"]


def test_auto_works_it_out_and_compare_runs_on_it(c):
    s = auto_run(c)
    run = s["run"]
    ws = ws_of(c)
    r = ws.data["result"]["result"]
    assert (r.matched_rows, r.only_left, r.only_right, r.diff_rows, r.cell_diffs) == tuple(
        int(COUNTS[k]) for k in ("matched", "only_left", "only_right", "diff_rows", "cells"))
    assert run["keys"] == [COUNTS["key"]] and run["pair"] == "Left_compare_Right" and run["stale"] is False
    assert s["strip"]["cells"]["Key"] == COUNTS["key"] and s["said"] == [] and s["busy"] is False
    words = "".join(x["text"] for x in run["verdict"]["segments"])
    assert f"rows matched on {COUNTS['key']}" in words and run["verdict"]["word"]
    log = c.get("/api/log").json()["entries"][::-1]                         # oldest first
    kinds = [e["kind"] for e in log]
    assert kinds.index("Auto") < kinds.index("Auto decisions") < kinds.index("Compare")
    auto = log[kinds.index("Auto")]
    assert auto["label"].startswith("Worked out in ") and auto["label"].endswith(f"key: {COUNTS['key']} - ready to compare")
    assert log[kinds.index("Compare")]["label"].startswith("Compared in ")
    assert ws.data["cmap_rev"] >= 1 and ws.data["auto_notes"]               # put_table: a new version of the table
    folder, pair = Path(ws.data["result"]["folder"]), run["pair"]
    assert not (folder / f"{pair}__report.html").exists()   # written on its first ask, not before the job is done
    assert c.get(f"/api/results/{run['id']}/report").status_code == 200
    for suffix in ("summary.json", "summary.csv", "columns.csv", "cell_diffs.csv", "left_only.csv",
                   "right_only.csv", "report.html", "diff.html", "config.json"):
        assert (folder / f"{pair}__{suffix}").exists(), suffix
    assert not (folder / f"{pair}__paired.csv").exists()     # written when asked for, not as the run goes
    conf = json.loads((folder / f"{pair}__config.json").read_text(encoding="utf-8"))
    assert conf["sides"]["A"]["name"] == "Left"
    blob = json.dumps([s, c.get("/api/log").json(), c.get("/api/sources").json()])
    blob += "".join(p.read_text(encoding="utf-8", errors="ignore") for p in folder.iterdir()
                    if p.suffix in (".csv", ".json", ".html"))
    assert FAKE_PW not in blob


def test_a_change_makes_the_run_stale_and_compare_brings_it_up_to_date(c):
    auto_run(c)
    ws = ws_of(c)
    first = ws.data["result"]
    con = first["con"]
    c.put("/api/compare/settings", json={"display_rows": 500, "out_fmt": "both"}, headers=W)
    assert state(c)["stale"] is False                                    # what is shown is not a setting
    ws.data.setdefault("settings", {})["tolerance"] = 0.5                # How values are read - phase 3's box
    s = state(c)
    assert s["stale"] is True and s["run"]["stale"] is True and s["strip"]["cells"]["Result"].endswith(" · stale")
    assert s["strip"]["tones"]["Result"] == "warn"
    e = compare(c)
    assert e["state"] == "done" and e["label"].startswith("Compared in ")
    s = state(c)
    assert s["stale"] is False and s["run"]["id"] != first["run_id"]
    assert not Path(first["folder"]).exists() and first["con"] is None
    with pytest.raises(duckdb.Error):                                    # closed, not left to the GC
        con.execute("SELECT 1")


def test_a_bad_filter_refuses_the_run_in_a_sentence(c):
    load_pair(c)
    seed_table(c)
    ws_of(c).data["filter_rows"] = pd.DataFrame([{"Apply to": "Both", "Column": "department",
                                                  "Operator": "between", "Value": "3000", "Type": "number"}])
    s = state(c)
    assert "between" in s["filter_error"]
    r = c.post("/api/compare", headers=W)
    assert r.status_code == 400 and r.json()["detail"] == s["filter_error"]
    assert ws_of(c).data.get("result") is None


def test_compare_twice_runs_once(c):
    load_pair(c)
    seed_table(c)
    ws = ws_of(c)
    with ws.lock:                        # holds the job back, as a long Profile would
        first = c.post("/api/compare", headers=W)
        again = c.post("/api/compare", headers=W)
        auto = c.post("/api/auto", headers=W)
    assert first.status_code == 200
    assert again.status_code == 409 and again.json()["detail"] == runs.BUSY and auto.status_code == 409
    assert wait(c, first.json())["state"] == "done"
    assert [e["kind"] for e in c.get("/api/log").json()["entries"]].count("Compare") == 1


def test_a_failed_run_keeps_the_last_one_and_says_why(c, monkeypatch):
    first = auto_run(c)["run"]["id"]

    def boom(*_a, **_k):
        raise RuntimeError("no such column x")
    monkeypatch.setattr(comparing, "run_comparison", boom)
    ws_of(c).data.setdefault("settings", {})["tolerance"] = 0.5
    e = compare(c)
    msg = "The comparison failed: no such column x - the previous result is still shown below."
    assert e["state"] == "error" and "could not finish" in e["label"] and e["lines"][-1] == msg
    s = state(c)
    assert s["run"]["id"] == first and s["said"] == [{"tone": "error", "text": msg}] and s["stale"] is True


def test_a_new_side_drops_the_run_and_closes_its_connection(c):
    auto_run(c)
    run = ws_of(c).data["result"]
    con = run["con"]
    r = c.post("/api/sources/B/load", json={"how": "path", "path": str(EX / "payroll_employees.csv"),
                                            "name": "Right"}, headers=W)
    assert r.status_code == 200
    assert "result" not in ws_of(c).data and state(c)["run"] is None
    with pytest.raises(duckdb.Error):
        con.execute("SELECT 1")


def test_a_replaced_or_swept_run_is_said_not_crashed(c, tmp_path):
    auto_run(c)
    ws = ws_of(c)
    run = ws.data["result"]
    with pytest.raises(HTTPException) as e:
        runs.run_of(ws, "19990101-000000")
    assert e.value.status_code == 404 and e.value.detail == runs.REPLACED
    assert runs.run_of(ws, run["run_id"]) is run
    with pytest.raises(HTTPException) as e:
        with runs.guard({"folder": str(tmp_path)}, "Summary"):
            raise ValueError("bad")
    assert e.value.status_code == 400 and e.value.detail == "Could not build the Summary view: bad"
    shutil.rmtree(run["folder"])
    with pytest.raises(HTTPException) as e:
        with runs.guard(run, "Summary"):
            raise OSError("gone")
    assert e.value.status_code == 410 and e.value.detail == results.GONE


def test_a_config_loads_both_sides_and_compares(c):
    conf = {"kind": "crosshire-compare config", "version": 1,
            "sides": {"A": {"name": "HR", "path": str(EX / "hr_employees.csv")},
                      "B": {"name": "PR", "path": str(EX / "payroll_employees.csv")}},
            "columns": COLS, "settings": {"trim": True}, "filters": []}
    e = wait(c, c.post("/api/sources/config", json={"text": json.dumps(conf)}, headers=W).json())
    assert e["state"] == "done"
    said = c.get("/api/sources").json()["config"]["said"]
    assert said == [{"tone": "success", "text": "Loaded - HR against PR, 2 pairs; comparing"}]
    assert wait(c, newest(c, "Compare"))["state"] == "done"
    s = state(c)
    assert s["names"] == ["HR", "PR"] and s["run"]["pair"] == "HR_compare_PR" and s["stale"] is False


# ---- Auto stops and says what it settled on --------------------------------------------------
def _auto(c):
    e = wait(c, c.post("/api/auto", headers=W).json())
    assert e["state"] == "done", e
    return state(c)


def test_auto_stops_before_comparing_and_says_what_it_settled_on(c):
    load_pair(c)
    seed_table(c)
    held = compare(c)
    assert held["state"] == "done"
    before = ws_of(c).data["result"]
    s = _auto(c)
    assert ws_of(c).data["result"] is before                              # the held result is unchanged
    assert [e["kind"] for e in c.get("/api/log").json()["entries"]].count("Compare") == 1
    a, setup = s["auto"], c.get("/api/setup").json()
    assert a["key"] == [COUNTS["key"]] and a["key_unique"] is True and a["duplicate_rows"] == 0
    sides = c.get("/api/sources").json()["sides"]
    assert (a["distinct_a"], a["distinct_b"]) == (sides["A"]["rows"], sides["B"]["rows"])
    assert (a["pairs"], a["only_a"], a["only_b"]) == (setup["pairs"], len(setup["only_a"]), len(setup["only_b"]))
    assert a["by_name"] + a["by_similar"] + a["by_data"] == a["pairs"]
    assert a["rev"] == setup["rev"] and a["seconds"] >= 0 and a["steps_added"] >= 0
    # hire_date reads as a date from the schema already; active is text there and Auto reads it as boolean
    assert a["types_changed"] == [{"column": "active", "from": "text", "to": "boolean"}]


def test_dismiss_a_new_load_and_a_compare_drop_what_auto_settled_on(c):
    load_pair(c)
    assert state(c)["auto"] is None
    assert _auto(c)["auto"] is not None
    r = c.delete("/api/auto", headers=W)
    assert r.status_code == 200 and r.json()["auto"] is None and state(c)["auto"] is None
    assert _auto(c)["auto"] is not None
    assert compare(c)["state"] == "done" and state(c)["auto"] is None
    assert _auto(c)["auto"] is not None
    r = c.post("/api/sources/B/load", json={"how": "path", "path": str(EX / "hr_employees.csv"), "name": "Right"}, headers=W)
    assert r.status_code == 200, r.text
    c.get("/api/setup")                                                   # the new pair's table is built on read
    assert state(c)["auto"] is None


def test_auto_on_a_key_that_repeats_says_how_many_rows_repeat(c, tmp_path):
    rows = "id,city\n1,Paris\n1,Paris\n2,Rome\n3,Oslo\n3,Oslo\n4,Lima\n"
    for tag, name in (("A", "left.csv"), ("B", "right.csv")):
        (tmp_path / name).write_text(rows, encoding="utf-8")
        r = c.post(f"/api/sources/{tag}/load", json={"how": "path", "path": str(tmp_path / name), "name": tag}, headers=W)
        assert r.status_code == 200, r.text
    a = _auto(c)["auto"]
    assert a["key"] and a["key_unique"] is False and a["duplicate_rows"] > 0


def test_auto_lists_its_candidates_and_one_can_be_used(c):
    load_pair(c)
    e = wait(c, c.post("/api/auto", headers=W).json())
    assert e["state"] == "done", e
    a = state(c)["auto"]
    assert a["key"] == ["emp_id"] and a["search_cut"] is False
    first = a["candidates"][0]
    assert first["columns"] == ["emp_id"] and first["unique_a"] and first["unique_b"] and first["duplicate_rows"] == 0
    assert 1 <= len(a["candidates"]) <= 5
    used = c.post("/api/setup/keys/use", json={"picks": [0]}, headers=W)          # Use on the Auto panel
    assert used.status_code == 200 and used.json()["keys"] == ["emp_id"]


def test_figured_out_in_counts_the_whole_auto_job(c, monkeypatch):
    """The panel's seconds cover the job, not only run_auto: the table put in place after it counts too."""
    import time as _time
    from tablecmp.web import setupws
    load_pair(c)
    put = setupws.put_table
    monkeypatch.setattr(runs.sw, "put_table", lambda *a, **k: (_time.sleep(0.6), put(*a, **k))[1])
    assert _auto(c)["auto"]["seconds"] >= 0.6
