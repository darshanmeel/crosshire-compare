# tests/test_duplicates.py
"""A one-sided row whose key value is on the other side too is a duplicate-key row, counted and
written apart from Only in; a key absent on the other side stays Only in, repeated or not."""
import csv
import json

from tablecmp import outputs as out
from tablecmp.compare import run_comparison
from tablecmp.sources import Side, file_stamp, source_schema
from tablecmp.values import ColSpec, ReadOptions


def _side(path, name, text):
    path.write_text(text, encoding="utf-8", newline="\n")
    s = Side(name=name, label=path.name, csv_path=str(path))
    s.schema = source_schema(s.csv_path, "csv", ",", True, file_stamp(s.csv_path))
    s.source_columns = list(s.schema)
    return s


def _run(tmp_path, monkeypatch, a: str, b: str, mode="key"):
    monkeypatch.setenv("COMPARE_WORK_DIR", str(tmp_path / "work"))
    A, B = _side(tmp_path / "a.csv", "Left", a), _side(tmp_path / "b.csv", "Right", b)
    specs = [ColSpec(canon="id", a_src="id", b_src="id"), ColSpec(canon="amt", a_src="amt", b_src="amt", kind="number")]
    cfg = {"name": "Left_compare_Right", "mode": mode, "keys": ["id"] if mode == "key" else [],
           "specs": [s.__dict__ for s in specs], "compare_columns": ["amt"], "only_a": [], "only_b": [],
           "trim": True, "empty_as_null": True, "ignore_case": False, "tolerance": 0.0,
           "column_rules": {"amt": {"type": "number"}}, "filters": {}, "left_filters": {}, "right_filters": {},
           "display_rows": 100, "null_tokens": ["NULL"], "table_formats": ["csv"], "matched_by": {}}
    return run_comparison(A, B, cfg, ReadOptions(tokens=("NULL", ""), trim=True), "sig"), A, B


def _csv(path):
    with open(path, newline="", encoding="utf-8") as fh:
        return list(csv.reader(fh))


def test_a_second_copy_of_a_paired_key_is_a_duplicate_not_only_in(tmp_path, monkeypatch):
    a = "id,amt\n" + "".join(f"{i},{i}0\n" for i in range(1, 6))
    b = "id,amt\n" + "".join(f"{i},{i}0\n" for i in range(1, 6)) + "3,31\n6,60\n"
    run, A, B = _run(tmp_path, monkeypatch, a, b)
    res, folder = run["result"], run["folder"]
    assert (res.matched_rows, res.only_left, res.only_right) == (5, 0, 1)
    assert (res.dup_left, res.dup_right, res.distinct_keys) == (0, 1, 6)
    assert res.duplicate_keys_right == 1                       # the engine's own figure is kept
    assert res.matched_rows + res.only_left + res.dup_left == res.rows_left == 5
    assert res.matched_rows + res.only_right + res.dup_right == res.rows_right == 7
    assert _csv(folder / "Left_compare_Right__right_duplicates.csv") == [["id", "occurrence", "amt"], ["3", "2", "31"]]
    assert _csv(folder / "Left_compare_Right__right_only.csv") == [["id", "amt"], ["6", "60"]]
    assert _csv(folder / "Left_compare_Right__left_duplicates.csv") == [["id", "occurrence", "amt"]]   # header when empty
    html = (folder / "Left_compare_Right__diff.html").read_text(encoding="utf-8")
    assert "the report counts them as duplicate keys" in html
    out.write_summary(run, A, B, "Left", "Right")
    js = json.loads((folder / "Left_compare_Right__summary.json").read_text(encoding="utf-8"))
    assert js["schema_version"] == 2 and js["duplicate_rows_right"] == 1 and js["distinct_keys"] == 6
    assert js["result"]["only_right"] == 1
    run["con"].close()


def test_a_key_repeated_on_one_side_and_absent_on_the_other_stays_only_in(tmp_path, monkeypatch):
    run, _, _ = _run(tmp_path, monkeypatch, "id,amt\n1,10\n", "id,amt\n1,10\n7,70\n7,71\n")
    res = run["result"]
    assert (res.only_right, res.dup_right, res.distinct_keys) == (2, 0, 2)
    assert len(_csv(run["folder"] / "Left_compare_Right__right_only.csv")) == 3
    html = (run["folder"] / "Left_compare_Right__diff.html").read_text(encoding="utf-8")
    assert "duplicate keys" not in html
    run["con"].close()


def test_without_a_key_nothing_is_a_duplicate(tmp_path, monkeypatch):
    run, _, _ = _run(tmp_path, monkeypatch, "id,amt\n1,10\n", "id,amt\n1,10\n1,10\n", mode="hash")
    res = run["result"]
    assert (res.only_right, res.dup_right, res.distinct_keys) == (1, 0, None)
    run["con"].close()


def test_no_repeated_key_skips_the_split_with_the_same_files_and_counts(tmp_path, monkeypatch):
    run, _, _ = _run(tmp_path, monkeypatch, "id,amt\n1,10\n2,20\n3,30\n", "id,amt\n2,21\n3,30\n4,40\n,50\n")
    res, folder = run["result"], run["folder"]
    assert (res.matched_rows, res.only_left, res.only_right, res.dup_left, res.dup_right) == (2, 1, 2, 0, 0)
    assert res.distinct_keys == 5                                  # 1, 2, 3, 4 and the empty key
    for side in ("left", "right"):
        assert _csv(folder / f"Left_compare_Right__{side}_duplicates.csv") == [["id", "occurrence", "amt"]]
    assert sorted(_csv(folder / "Left_compare_Right__right_only.csv")[1:]) == [["", "50"], ["4", "40"]]
    run["con"].close()
