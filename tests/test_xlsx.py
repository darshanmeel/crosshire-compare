# tests/test_xlsx.py
"""The Excel workbook: five sheets, a cap per sheet said on its first row, numbers as numbers on
number columns only, and text that looks like a formula kept as text."""
import json
from pathlib import Path

from openpyxl import load_workbook

from tablecmp import outputs as out
from tablecmp.compare import run_comparison
from tablecmp.sources import Side, file_stamp, source_schema
from tablecmp.values import ColSpec, ReadOptions

HERE = Path(__file__).resolve().parent.parent / "examples"


def _side(path, name, text=None):
    if text is not None:
        path.write_text(text, encoding="utf-8", newline="\n")
    s = Side(name=name, label=path.name, csv_path=str(path))
    s.schema = source_schema(s.csv_path, "csv", ",", True, file_stamp(s.csv_path))
    s.source_columns = list(s.schema)
    return s


def _cfg(specs, keys, compare):
    return {"name": "hr_compare_payroll", "mode": "key", "keys": keys, "specs": [s.__dict__ for s in specs],
            "compare_columns": compare, "only_a": [], "only_b": [], "trim": True, "empty_as_null": True,
            "ignore_case": False, "tolerance": 0.0, "filters": {}, "left_filters": {}, "right_filters": {},
            "column_rules": {s.canon: {"type": "number"} if s.kind == "number" else {"type": "string", "tolerance": 0.0}
                             for s in specs if s.canon in compare},
            "display_rows": 100, "null_tokens": ["NULL"], "table_formats": ["csv"], "matched_by": {}}


def _sample(tmp_path, monkeypatch):
    monkeypatch.setenv("COMPARE_WORK_DIR", str(tmp_path / "work"))
    A = _side(HERE / "hr_employees.csv", "hr")
    B = _side(HERE / "payroll_employees.csv", "payroll")
    specs = [ColSpec(canon="emp_id", a_src="emp_id", b_src="EmployeeId"),
             ColSpec(canon="department", a_src="department", b_src="Dept"),
             ColSpec(canon="active", a_src="active", b_src="IsActive", kind="boolean")]
    cfg = _cfg(specs, ["emp_id"], ["department", "active"])
    run = run_comparison(A, B, cfg, ReadOptions(tokens=("NULL", ""), trim=True), "sig")
    out.write_summary(run, A, B, "hr", "payroll")
    return run


def test_the_workbook_on_the_sample_pair(tmp_path, monkeypatch):
    run = _sample(tmp_path, monkeypatch)
    path = out.write_xlsx(run, "hr", "payroll", Path(run["folder"]) / "hr_compare_payroll__results.xlsx")
    wb = load_workbook(path, read_only=True)
    assert wb.sheetnames == ["Summary", "Differing rows", "Only in hr", "Only in payroll", "Duplicate keys"]
    summary = {r[0]: r[1] for r in wb["Summary"].iter_rows(values_only=True)}
    js = json.loads((Path(run["folder"]) / "hr_compare_payroll__summary.json").read_text(encoding="utf-8"))
    assert summary["Key"] == "emp_id" and summary["Matched rows"] == js["result"]["matched_rows"]
    assert summary["Distinct keys"] == js["distinct_keys"] and summary["Duplicate key rows payroll"] == 0
    rows = list(wb["Differing rows"].iter_rows(values_only=True))
    assert rows[1][0] == "emp_id" and "department · hr" in rows[1] and "department · payroll" in rows[1]
    for sheet, n in (("Only in hr", js["result"]["only_left"]), ("Only in payroll", js["result"]["only_right"])):
        got = list(wb[sheet].iter_rows(values_only=True))
        assert got[0][0] == f"All {n:,} rows." and len(got) - 2 == n
    assert list(wb["Duplicate keys"].iter_rows(values_only=True))[0][0] == "All 0 rows."
    wb.close()
    run["con"].close()


def test_a_cap_and_formula_looking_text(tmp_path, monkeypatch):
    monkeypatch.setenv("COMPARE_WORK_DIR", str(tmp_path / "work"))
    a = "id,note,amt\n" + "".join(f"{i},x,1\n" for i in range(1, 21)) + "21,=1+1,5\n"
    b = "id,note,amt\n" + "".join(f"{i},y,2\n" for i in range(1, 21))
    A, B = _side(tmp_path / "a.csv", "A", a), _side(tmp_path / "b.csv", "B", b)
    specs = [ColSpec(canon="id", a_src="id", b_src="id"), ColSpec(canon="note", a_src="note", b_src="note"),
             ColSpec(canon="amt", a_src="amt", b_src="amt", kind="number")]
    run = run_comparison(A, B, _cfg(specs, ["id"], ["note", "amt"]), ReadOptions(tokens=("NULL", ""), trim=True), "sig")
    path = out.write_xlsx(run, "A", "B", tmp_path / "r.xlsx", cap=10)
    wb = load_workbook(path)
    rows = list(wb["Differing rows"].iter_rows(values_only=True))
    assert rows[0][0] == "First 10 of 20 rows - every row is in hr_compare_payroll__cell_diffs.csv."
    assert len(rows) == 12 and wb["Differing rows"].freeze_panes == "A3"
    head = list(rows[1])
    assert rows[2][head.index("amt · Δ")] == 1.0 and rows[2][head.index("amt · A")] == 1.0
    assert rows[2][head.index("note · A")] == "x"
    only = wb["Only in A"]
    assert [c.value for c in only[3]] == ["21", "=1+1", 5.0] and only["B3"].data_type == "s"
    run["con"].close()


def test_duplicate_keys_beside_a_column_called_side(tmp_path, monkeypatch):
    monkeypatch.setenv("COMPARE_WORK_DIR", str(tmp_path / "work"))
    a = "id,side,amt\n1,buy,1\n1,buy,2\n2,sell,3\n"
    b = "id,side,amt\n1,buy,1\n2,sell,3\n2,sell,4\n"
    A, B = _side(tmp_path / "a.csv", "A", a), _side(tmp_path / "b.csv", "B", b)
    specs = [ColSpec(canon="id", a_src="id", b_src="id"), ColSpec(canon="side", a_src="side", b_src="side"),
             ColSpec(canon="amt", a_src="amt", b_src="amt", kind="number")]
    run = run_comparison(A, B, _cfg(specs, ["id"], ["side", "amt"]), ReadOptions(tokens=("NULL", ""), trim=True), "sig")
    path = out.write_xlsx(run, "A", "B", tmp_path / "r.xlsx")
    rows = list(load_workbook(path)["Duplicate keys"].iter_rows(values_only=True))
    assert rows[0][0] == "All 2 rows." and rows[1][0] == "_Side" and "side" in rows[1]
    assert sorted(r[0] for r in rows[2:]) == ["A", "B"]
    run["con"].close()
