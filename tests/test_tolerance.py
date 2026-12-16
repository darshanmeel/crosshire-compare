"""Per-column tolerance: absolute and relative on a number pair, unset follows the global one."""
import json

from tablecmp.columns import apply_mapping_json, build_table, mapping_json, specs_from
from tablecmp.compare import column_rules, run_comparison
from tablecmp.report import _values_row
from tablecmp.values import ColSpec, ReadOptions
from tests.test_duplicates import _side


def diff_count(tmp_path, pairs, glob=0.0, **own) -> int:
    """Rows that differ on one number pair `amt`, values (A, B) a row each, keyed by row number."""
    A = _side(tmp_path / "a.csv", "Left", "id,amt\n" + "".join(f"{i},{a}\n" for i, (a, _) in enumerate(pairs)))
    B = _side(tmp_path / "b.csv", "Right", "id,amt\n" + "".join(f"{i},{b}\n" for i, (_, b) in enumerate(pairs)))
    specs = [ColSpec("id", "id", "id"), ColSpec("amt", "amt", "amt", kind="number", **own)]
    cfg = {"name": "Left_compare_Right", "mode": "key", "keys": ["id"], "specs": [s.__dict__ for s in specs],
           "compare_columns": ["amt"], "only_a": [], "only_b": [], "trim": True, "empty_as_null": True,
           "ignore_case": False, "tolerance": glob, "column_rules": column_rules(specs, ["amt"]), "filters": {},
           "left_filters": {}, "right_filters": {}, "display_rows": 100, "null_tokens": ["NULL"],
           "table_formats": ["csv"], "matched_by": {}}
    run = run_comparison(A, B, cfg, ReadOptions(tokens=("NULL", ""), trim=True), "sig")
    run["con"].close()
    return run["result"].diff_rows


def rules(**kw):
    return column_rules([ColSpec("price", "price", "price", kind="number", **kw)], ["price"])["price"]


def test_unset_follows_the_global_tolerance_and_an_explicit_zero_is_exact():
    assert rules() == {"type": "number"}
    assert rules(tolerance=0.0) == {"type": "number", "tolerance": 0.0}
    assert rules(tolerance=0.001, rel_tolerance=0.01) == {"type": "number", "tolerance": 0.001, "rel_tolerance": 0.01}


def test_the_engine_matches_within_either(tmp_path):
    assert diff_count(tmp_path, [("1.0", "1.0005")], tolerance=0.001) == 0
    assert diff_count(tmp_path, [("100", "100.9")], rel_tolerance=0.01) == 0
    assert diff_count(tmp_path, [("100", "102")], rel_tolerance=0.01) == 1
    assert diff_count(tmp_path, [("1.0", "1.2")], tolerance=0.0, glob=0.5) == 1     # its own 0 beats the global 0.5
    assert diff_count(tmp_path, [("1.0", "1.2")], glob=0.5) == 0                     # unset: the global one


def test_the_mapping_round_trip_keeps_them(tmp_path):
    A = _side(tmp_path / "a.csv", "Left", "id,amt\n1,10\n")
    B = _side(tmp_path / "b.csv", "Right", "id,amt\n1,10\n")
    cmap = build_table(A, B)
    i = cmap.index[(cmap["A column"] != "") & (cmap["B column"] != "")][0]
    cmap.loc[i, ["Type", "Tolerance", "Rel tolerance"]] = ["number", "0.5", "0.0001"]
    back = apply_mapping_json(mapping_json(cmap), A, B)
    sp = next(s for s in specs_from(back) if s.canon == cmap.at[i, "Common name"])
    assert (sp.tolerance, sp.rel_tolerance) == (0.5, 0.0001)
    old = json.loads(mapping_json(cmap))
    for c in old["columns"]:
        c.pop("tolerance"), c.pop("rel_tolerance")
    assert all(s.tolerance is None and s.rel_tolerance is None
               for s in specs_from(apply_mapping_json(json.dumps(old), A, B)))      # an older file: unset


def test_the_report_names_a_pairs_own_tolerance():
    cfg = {"specs": [{"canon": "price", "kind": "number", "tolerance": 1e-06, "rel_tolerance": None},
                     {"canon": "notional", "kind": "number", "tolerance": None, "rel_tolerance": 0.0001}]}
    assert "price ± 1e-06 · notional ± 0.01 %" in _values_row(cfg)


def test_put_tolerance_sets_and_clears_a_number_pair(c):
    from tests.webkit import W, load_pair
    load_pair(c)
    v = c.get("/api/setup").json()
    num = next(sp for sp in v["specs"] if sp["kind"] == "number")
    text = next(sp for sp in v["specs"] if sp["kind"] == "text")
    put = lambda body: c.put("/api/setup/tolerance", json={"rev": c.get("/api/setup").json()["rev"], **body}, headers=W)
    r = put({"canon": num["canon"], "abs": 0.5, "rel_pct": 1})
    assert r.status_code == 200
    got = next(sp for sp in r.json()["specs"] if sp["canon"] == num["canon"])
    assert (got["tolerance"], got["rel_tolerance"]) == (0.5, 0.01)
    assert put({"canon": num["canon"], "abs": None, "rel_pct": None}).json()["specs"] and \
        next(sp for sp in c.get("/api/setup").json()["specs"] if sp["canon"] == num["canon"])["tolerance"] is None
    assert put({"canon": text["canon"], "abs": 1, "rel_pct": None}).status_code == 400
    assert put({"canon": "nope", "abs": 1, "rel_pct": None}).status_code == 404
    assert c.put("/api/setup/tolerance", json={"rev": "stale", "canon": num["canon"], "abs": 1}, headers=W).status_code == 409
    assert put({"canon": num["canon"], "abs": -1}).status_code == 422
