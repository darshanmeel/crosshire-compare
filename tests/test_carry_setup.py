# tests/test_carry_setup.py
"""A side loaded again keeps the setup: the same columns keep the table as it is, other columns
keep every pair whose two columns are still there and pair the rest as a fresh table would."""
import csv
import shutil

import pytest

from tests.conftest import EX, W, ws_of

HR, PR = EX / "hr_employees.csv", EX / "payroll_employees.csv"
FINANCE = {"Apply to": "HR", "Column": "department", "Operator": "=", "Value": "Finance", "Type": "auto"}


def load(c, tag, path, name):
    r = c.post(f"/api/sources/{tag}/load", json={"how": "path", "path": str(path), "name": name}, headers=W)
    assert r.status_code == 200, r.text


@pytest.fixture
def setup(c):
    """HR against PR with a key, a step, a Type and a filter on side HR."""
    load(c, "A", HR, "HR")
    load(c, "B", PR, "PR")
    v = c.get("/api/setup").json()
    assert c.post("/api/setup/cell", json={"rev": v["rev"], "row": 0, "column": "Key", "value": True}, headers=W).status_code == 200
    step = {"op": "remove thousands separators", "params": {}}
    assert c.post("/api/setup/steps", json={"canon": "salary", "which": "B", "action": "add", "step": step}, headers=W).status_code == 200
    assert c.post("/api/setup/type", json={"canon": "active", "kind": "boolean"}, headers=W).status_code == 200
    assert c.put("/api/setup/filters", json={"rows": [FINANCE]}, headers=W).status_code == 200
    return c


def kept(v):
    return v["keys"], {s["canon"]: (s["kind"], s["b_steps"]) for s in v["specs"] if s["canon"] in ("salary", "active")}


def test_the_same_columns_keep_the_table_as_it_is(setup, tmp_path):
    c = setup
    before = c.get("/api/setup").json()
    ws_of(c).data.update(auto_summary={"x": 1}, result={"run_id": "r"})
    day2 = tmp_path / "hr_employees_day2.csv"
    shutil.copyfile(HR, day2)
    load(c, "A", day2, "HR day 2")
    ws = ws_of(c)
    assert "result" not in ws.data and "auto_summary" not in ws.data
    v = c.get("/api/setup").json()
    assert v["rev"] == before["rev"] and kept(v) == kept(before) and v["keys"] == ["emp_id"]
    assert v["carried"] == {"from": {"A": "hr_employees.csv", "B": "payroll_employees.csv"}, "same": True,
                            "added": [], "gone": []}
    rows = c.get("/api/setup/filters").json()["rows"]
    assert rows == [{**FINANCE, "Apply to": "HR day 2"}]            # the side's new name


def test_other_columns_keep_the_pairs_still_there(setup, tmp_path):
    c = setup
    before = c.get("/api/setup").json()
    other = tmp_path / "hr_other.csv"
    with open(HR, newline="", encoding="utf-8") as f, open(other, "w", newline="", encoding="utf-8") as g:
        w = csv.writer(g)
        for r in csv.DictReader(f):
            if w.writerow and not g.tell():
                w.writerow(["emp_id", "first_name", "last_name", "department", "salary", "active", "Dept"])
            w.writerow([r["emp_id"], r["first_name"], r["last_name"], r["department"], r["salary"], r["active"], r["department"]])
    load(c, "A", other, "HR")
    v = c.get("/api/setup").json()
    assert v["rev"] != before["rev"] and kept(v) == kept(before)
    assert v["carried"]["same"] is False and v["carried"]["from"]["A"] == "hr_employees.csv"
    assert (v["carried"]["added"], v["carried"]["gone"]) == (["A:Dept"], ["A:hire_date"])
    pairs = {(s["a_src"], s["b_src"]) for s in v["specs"]}
    assert ("Dept", "Dept") in pairs and ("hire_date", "HireDate") not in pairs     # the new column paired by name
    assert "HireDate" in v["only_b"]
    assert c.get("/api/setup/filters").json()["rows"][0]["Column"] == ""               # the paired columns changed: filters start afresh
    assert c.post("/api/setup/reset", headers=W).json()["keys"] == []                 # Reset still starts afresh
