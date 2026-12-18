# tests/test_auto_types.py
"""Auto reads a value as a date only where it can be one (auto.read_date): the counts it types
columns from, and so the types it picks, are what trying every value would give."""
from pathlib import Path

import pytest

from tablecmp import auto
from tablecmp.columns import build_table, specs_from
from tablecmp.sources import Side, file_stamp, source_expr, source_schema
from tablecmp.sql import scratch
from tablecmp.values import ReadOptions, cast_date, fold_nulls, raw_text, strptime_any

EX = Path(__file__).resolve().parent.parent / "examples"
OPTS = ReadOptions(tokens=("NULL", ""), trim=True)


def _side(path: Path, name: str) -> Side:
    s = Side(name=name, label=path.name, csv_path=str(path))
    s.schema = source_schema(s.csv_path, "csv", ",", True, file_stamp(s.csv_path))
    s.source_columns = list(s.schema)
    return s


def _synthetic(folder: Path) -> tuple[Path, Path]:
    """Id-like integers (6-8 digits read as %Y%m%d, some of them real days), numbers with signs and
    points, dates in several spellings, times, and a word a timestamp cast takes (epoch)."""
    head = "id,code8,code7,neg,price,iso,dmy,mdy,dotted,stamp,clock,word,mixed\n"
    rows = []
    for i in range(400):
        rows.append(",".join([str(100000 + i), str(20240101 + i % 28), str(2024010 + i % 9), str(-i), f"{i / 7:.2f}",
                              f"2024-01-{1 + i % 28:02d}", f"{1 + i % 28}/02/2024", f"02/{1 + i % 28}/2024",
                              f"{1 + i % 28}.03.2024", f"2024-03-01 1{i % 10}:30:00", f"1{i % 10}:15",
                              "epoch" if i % 2 else "EPOCH", "20240101" if i % 3 else "abc"]))
    a, b = folder / "a.csv", folder / "b.csv"
    a.write_text(head + "\n".join(rows) + "\n", encoding="utf-8")
    b.write_text(head + "\n".join(reversed(rows)) + "\n", encoding="utf-8")
    return a, b


def _probe_before(side: Side, specs, which: str) -> dict:
    """auto.probe_types as it was: every value tried as a date, by every spelling."""
    aggs = []
    for sp in specs:
        t = f"trim({fold_nulls(raw_text(side, sp.src(which)), OPTS.tokens)})"
        ts = f"coalesce({cast_date(t)}, {strptime_any(t)})"
        aggs += [f"count({t})", f"count(try_cast({t} AS DOUBLE))", f"count(try_cast(replace({t}, ',', '') AS DOUBLE))",
                 f"count(try_cast({t} AS TIMESTAMP))", f"count(try_strptime({t}, '%d/%m/%Y'))",
                 f"count(try_strptime({t}, '%m/%d/%Y'))", f"count({ts})",
                 f"count(*) FILTER (WHERE CAST({ts} AS TIME) <> TIME '00:00:00')", f"count(try_cast({t} AS BOOLEAN))"]
    row = scratch().execute(f"SELECT {', '.join(aggs)} FROM (SELECT * FROM {source_expr(side)} "
                            f"LIMIT {auto.PROBE_ROWS})").fetchone()
    keys = ("n", "num", "num_nc", "iso", "dmy", "mdy", "anydate", "has_time", "bool")
    return {sp.canon: dict(zip(keys, (int(v) for v in row[9 * i: 9 * i + 9]))) for i, sp in enumerate(specs)}


def _types(A: Side, B: Side, probe) -> tuple[list, list]:
    specs = specs_from(build_table(A, B))
    pa, pb = probe(A, specs, "A"), probe(B, specs, "B")
    picked = [auto.decide_type(sp, pa[sp.canon], pb[sp.canon], A.schema.get(sp.a_src, ""),
                               B.schema.get(sp.b_src, "")) for sp in specs]
    return [pa, pb], picked


@pytest.mark.parametrize("pair", ["examples", "synthetic"])
def test_auto_picks_the_same_types_with_the_date_gate(pair, tmp_path):
    a, b = ((EX / "hr_employees.csv", EX / "payroll_employees.csv") if pair == "examples" else _synthetic(tmp_path))
    A, B = _side(a, "A"), _side(b, "B")
    gated = _types(A, B, lambda S, specs, w: auto.probe_types(S, specs, w, OPTS))
    assert gated == _types(A, B, _probe_before)
    if pair == "synthetic":
        kinds = {sp: k for sp, (k, *_rest) in zip([s.canon for s in specs_from(build_table(A, B))], gated[1])}
        assert kinds["code8"] == "number" and kinds["iso"] == "date" and kinds["stamp"] == "timestamp"


def test_a_value_infinity_does_not_stop_the_type_probe(tmp_path):
    """'infinity' reads as an infinite timestamp; the time-of-day count used to cast it to TIME, which throws."""
    a = tmp_path / "a.csv"
    a.write_text("id,when\n" + "".join(f"{i},{'infinity' if i % 5 == 0 else f'2024-01-{1 + i % 28:02d} 10:30:00'}\n"
                                       for i in range(50)), encoding="utf-8")
    A = _side(a, "A")
    specs = specs_from(build_table(A, _side(a, "B")))
    got = auto.probe_types(A, specs, "A", OPTS)["when"]
    assert got["has_time"] >= 40 and got["anydate"] == 50
