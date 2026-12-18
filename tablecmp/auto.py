"""Two files in, the rest worked out. Brute force: several passes over both files."""
from __future__ import annotations

import re
from dataclasses import asdict

import pandas as pd

from .columns import build_table, match_columns_by_data, pair_rows, set_steps, specs_from
from .keyformat import Fix, applied, key_format_fixes, suggestion
from .keys import key_affinity, probe, suggest_keys
from .profile import profile_tables
from .sources import Side
from .sql import ident, scratch
from .values import DATE_TYPES, ColSpec, ReadOptions, cast_date, fold_nulls, raw_text, strptime_any
from .sources import source_expr

DATEY = re.compile(r"date|day|time|stamp|_dt$|_at$|^dt_|period|month|year", re.I)
PROBE_ROWS = 50_000


def cast_word(t: str) -> str:
    """Whether t is a word a timestamp cast or strptime reads whatever the format: infinity, epoch."""
    return f"regexp_full_match({t}, '[+-]?(inf|infinity|epoch)', 'i')"


def read_date(t: str) -> str:
    """Text t as a date by any of the usual spellings (cast_date, then FALLBACK_FORMATS) - tried only
    where one can succeed, which is most of Auto's time saved: 6-8 digits only as %Y%m%d; else only
    text with a - / . : or space that is not a plain number, or a word a timestamp cast takes."""
    some = (f"{cast_word(t)} OR (regexp_matches({t}, '[-/.: ]') "
            f"AND NOT regexp_full_match({t}, '[+-]?([0-9]+[.]?[0-9]*|[.][0-9]+)'))")
    return (f"CASE WHEN regexp_full_match({t}, '[0-9]{{6,8}}') THEN coalesce({cast_date(t)}, try_strptime({t}, '%Y%m%d')) "
            f"WHEN {some} THEN coalesce({cast_date(t)}, {strptime_any(t)}) END")


def probe_types(side: Side, specs: list[ColSpec], which: str, opts: ReadOptions
                ) -> dict[str, dict[str, int]]:
    """One pass over the first PROBE_ROWS rows: how many values of each column read as
    a number, a number once commas go, an ISO date, d/m/y, m/d/y, any known date
    spelling, a date with a time of day, or a boolean."""
    aggs, names, inner = [], [], []
    for i, sp in enumerate(specs):
        t = f"trim({fold_nulls(raw_text(side, sp.src(which)), opts.tokens)})"
        inner += [f"{t} AS t{i}",            # the date read once, and only where it can succeed
                  f"{read_date(t)} AS d{i}"]
        t, ts = f"t{i}", f"d{i}"
        aggs += [f"count({t})",
                 f"count(try_cast({t} AS DOUBLE))",
                 f"count(try_cast(replace({t}, ',', '') AS DOUBLE))",
                 f"count(try_cast({t} AS TIMESTAMP))",
                 f"count(CASE WHEN contains({t}, '/') OR {cast_word(t)} THEN try_strptime({t}, '%d/%m/%Y') END)",
                 f"count(CASE WHEN contains({t}, '/') OR {cast_word(t)} THEN try_strptime({t}, '%m/%d/%Y') END)",
                 f"count({ts})",
                 # past its own date, as in sniff.py: CAST(... AS TIME) throws on an infinite timestamp
                 f"count(*) FILTER (WHERE {ts} <> CAST(try_cast({ts} AS DATE) AS TIMESTAMP))",
                 f"count(try_cast({t} AS BOOLEAN))"]
        names.append(sp.canon)
    row = scratch().execute(f"SELECT {', '.join(aggs)} FROM (SELECT {', '.join(inner)} FROM "
                            f"(SELECT * FROM {source_expr(side)} LIMIT {PROBE_ROWS}))").fetchone()
    keys = ("n", "num", "num_nc", "iso", "dmy", "mdy", "anydate", "has_time", "bool")
    return {c: dict(zip(keys, (int(v) for v in row[9 * i: 9 * i + 9])))
            for i, c in enumerate(names)}


def decide_type(sp: ColSpec, pa: dict[str, int], pb: dict[str, int],
                det_a: str, det_b: str) -> tuple[str, list, list, str]:
    """(kind, steps for A, steps for B, why) from what the two sides hold."""
    def ok(p, k):
        return p["n"] > 0 and p[k] / p["n"] >= 0.98

    if pa["n"] == 0 or pb["n"] == 0:
        return "text", [], [], f"{sp.canon}: empty on {'both sides' if not (pa['n'] or pb['n']) else 'one side'} - left as text"
    datey = bool(DATEY.search(sp.canon)) or any(
        d in det for det in (det_a.upper(), det_b.upper()) for d in DATE_TYPES)
    num_ok = ok(pa, "num") and ok(pb, "num")
    num_nc_ok = ok(pa, "num_nc") and ok(pb, "num_nc")
    date_ok = ok(pa, "anydate") and ok(pb, "anydate")
    if ok(pa, "bool") and ok(pb, "bool") and not num_ok:
        return "boolean", [], [], f"{sp.canon}: boolean"
    if date_ok and (datey or not (num_ok or num_nc_ok)):
        kind = "timestamp" if (pa["has_time"] + pb["has_time"]) else "date"
        steps, why = {}, []
        for w, p in (("A", pa), ("B", pb)):
            if ok(p, "iso"):
                steps[w] = []
            elif ok(p, "dmy") and not ok(p, "mdy"):
                steps[w] = [{"op": f"to {kind}", "params": {"fmt": "%d/%m/%Y"}}]
            elif ok(p, "mdy") and not ok(p, "dmy"):
                steps[w] = [{"op": f"to {kind}", "params": {"fmt": "%m/%d/%Y"}}]
            elif ok(p, "dmy") and ok(p, "mdy"):
                steps[w] = [{"op": f"to {kind}", "params": {"fmt": "%d/%m/%Y"}}]
                why.append(f"{w}: day/month order ambiguous, assumed day first")
            else:
                steps[w] = []                   # the built-in list of spellings reads it
        note = f"{sp.canon}: {kind}" + "".join(
            f" ({w}: {s[0]['params']['fmt']})" for w, s in steps.items() if s)
        return kind, steps["A"], steps["B"], note + ("; " + "; ".join(why) if why else "")
    if num_ok:
        return "number", [], [], f"{sp.canon}: number"
    if num_nc_ok:
        steps = {w: ([] if ok(p, "num") else [{"op": "remove thousands separators", "params": {}}])
                 for w, p in (("A", pa), ("B", pb))}
        return ("number", steps["A"], steps["B"],
                f"{sp.canon}: number, thousands separators removed on "
                + " and ".join(w for w, s in steps.items() if s))
    partial = [k for k, p in (("A", pa), ("B", pb)) if ok(p, "num") or ok(p, "anydate")]
    return "text", [], [], (f"{sp.canon}: text" + (f" - only {partial[0]} converts, so compared as text"
                                                   if len(partial) == 1 else ""))


def case_probe(A: Side, B: Side, specs: list[ColSpec], opts: ReadOptions,
               sample: int = 5000) -> list[str]:
    """Text pairs whose two sides only agree once case is ignored."""
    text = [sp for sp in specs if sp.kind == "text" and not sp.a_steps and not sp.b_steps]
    if not text:
        return []
    con = probe(A, B, text, opts)
    out = []
    for sp in text:
        c = ident(sp.canon)
        raw, upper = [], []
        for v in ("probe_a", "probe_b"):
            df = con.execute(f"SELECT {c} AS v FROM {v} WHERE {c} IS NOT NULL LIMIT {int(sample)}").fetchdf()
            vals = {str(x) for x in df["v"]}
            raw.append(vals)
            upper.append({x.upper() for x in vals})
        if min(len(raw[0]), len(raw[1])) < 5:
            continue
        share_raw = len(raw[0] & raw[1]) / min(len(raw[0]), len(raw[1]))
        share_up = len(upper[0] & upper[1]) / min(len(upper[0]), len(upper[1]))
        if share_up >= 0.8 and share_up - share_raw >= 0.3:
            out.append(sp.canon)
    return out


def _take_fixes(cmap: pd.DataFrame, specs: list[ColSpec], fixes: list[Fix], notes: list[str],
                found: list | None) -> list[ColSpec]:
    """Simple key-format fixes into the column table; every fix a note, and onto `found`."""
    by = {sp.canon: sp for sp in specs}
    for fx in fixes:
        if fx.simple:
            sa, sb = applied(by[fx.canon], fx)
            set_steps(cmap, fx.canon, "A", sa)
            set_steps(cmap, fx.canon, "B", sb)
        notes.append(suggestion(fx))
        if found is not None:
            found.append(fx)
    return specs_from(cmap)


def auto_configure(A: Side, B: Side, name_a: str, name_b: str, opts: ReadOptions, say,
                   profile: dict | None = None, want_profile: bool = False,
                   found_fixes: list | None = None, found_key: dict | None = None,
                   found_partial: dict | None = None, seconds: float | None = None,
                   found_table: dict | None = None) -> tuple[pd.DataFrame, list[str], list[str], dict | None]:
    """Pair, type, key, compare - from the data. Returns the column table, the notes, the key,
    and the profile that fed the key search: the one passed in when it was measured on the
    specs Auto settled on, the one made here when `want_profile` is on and there was no such
    profile, or None. Key columns written differently on the two sides are fixed when the
    fix is simple and suggested when not; each fix goes onto `found_fixes` when given. When a key
    is chosen, `found_key` (when given) gets its figures from the key search's own table.
    `found_partial` (when given) gets the table and notes as they stand before the key search -
    what a Stop during the search keeps. `seconds` limits the key search; `found_table` (when given)
    gets its candidates (table, combos, how), so the page can list them and use one."""
    notes: list[str] = []
    say("Pairing columns by name…")
    cmap = build_table(A, B)
    spare_a = [r["A column"] for _, r in cmap.iterrows() if r["A column"] and not r["B column"]]
    spare_b = [r["B column"] for _, r in cmap.iterrows() if r["B column"] and not r["A column"]]
    if spare_a and spare_b:
        say(f"Pairing {len(spare_a)} × {len(spare_b)} leftover columns by their values…")
        _, found = match_columns_by_data(A, B, spare_a, spare_b, name_a, name_b, opts)
        cmap = pair_rows(cmap, found, A, B)
        notes += [f"paired {a} with {b} by their values" for a, b in found.items()]
    paired = cmap[(cmap["A column"] != "") & (cmap["B column"] != "")]
    notes.insert(0, f"{len(paired)} columns paired ({int((paired['Matched by'] == 'name').sum())} by "
                    f"name, {int(paired['Matched by'].str.contains('similar|guess').sum())} by similar "
                    f"name, {int((paired['Matched by'] == 'data').sum())} by data); unpaired: "
                    f"{', '.join(r['A column'] for _, r in cmap.iterrows() if r['A column'] and not r['B column']) or 'none'} in {name_a}, "
                    f"{', '.join(r['B column'] for _, r in cmap.iterrows() if r['B column'] and not r['A column']) or 'none'} in {name_b}")
    specs = specs_from(cmap)
    if not specs:
        return cmap, notes + ["nothing could be paired - stop here"], [], profile

    say(f"Analysing {len(specs)} columns on both sides for number, date, timestamp, boolean "
        f"and the date spelling each side uses (first {PROBE_ROWS:,} rows)…")
    pa, pb = probe_types(A, specs, "A", opts), probe_types(B, specs, "B", opts)
    for sp in specs:
        kind, sa, sb, why = decide_type(sp, pa[sp.canon], pb[sp.canon],
                                        A.schema.get(sp.a_src, ""), B.schema.get(sp.b_src, ""))
        cmap.loc[cmap["Common name"] == sp.canon, "Type"] = kind
        set_steps(cmap, sp.canon, "A", sa)
        set_steps(cmap, sp.canon, "B", sb)
        notes.append(why)
    specs = specs_from(cmap)

    say("Checking whether text columns differ only by case…")
    for canon in case_probe(A, B, specs, opts):
        set_steps(cmap, canon, "A", [{"op": "upper", "params": {}}])
        set_steps(cmap, canon, "B", [{"op": "upper", "params": {}}])
        notes.append(f"{canon}: the two files spell the same values in different case - compared upper-cased")
    specs = specs_from(cmap)

    # before the key search: a key whose sides are written differently shares no values,
    # and the search refuses a combination the other side shares nothing of
    idlike = [sp.canon for sp in specs if sp.kind == "text" and not sp.a_steps and not sp.b_steps
              and key_affinity(sp.canon, A.schema.get(sp.a_src, ""), B.schema.get(sp.b_src, "")) >= 3]
    if idlike:
        say(f"Checking whether {len(idlike)} key-like columns are written differently on the two sides…")
        specs = _take_fixes(cmap, specs, key_format_fixes(A, B, specs, idlike, opts), notes, found_fixes)

    # a profile measured on other specs - the ones before the retyping, usually - would
    # feed the key search counts of differently typed values
    if profile is not None and profile.get("specs") != [asdict(s) for s in specs]:
        profile = None
    if want_profile and profile is None:
        say("Profiling both sides…")
        profile = profile_tables(A, B, specs, opts, progress=say)
    if profile:
        notes += list(profile.get("notes", []))

    if found_partial is not None:
        found_partial.update(cmap=cmap.copy(), notes=list(notes))
    say("Finding the key - unique column combinations on both sides…")
    table, combos, how = suggest_keys(A, B, specs, name_a, name_b, opts, progress=say, profile=profile, seconds=seconds)
    if found_table is not None:
        found_table.update(table=table, combos=combos, how=how)
    cmap["Key"] = False
    chosen: list[str] = []
    if combos:
        good = [c for c, u in zip(combos, table["Unique on both"]) if u == "yes"]
        chosen = good[0] if good else combos[0]
        cmap.loc[cmap["Common name"].isin(chosen), "Key"] = True
        i = combos.index(chosen)
        if found_key is not None:
            row = table.iloc[i]
            found_key.update(columns=list(chosen), unique=row["Unique on both"] == "yes",
                             distinct_a=int(row[f"Distinct in {name_a}"]), distinct_b=int(row[f"Distinct in {name_b}"]),
                             duplicate_rows=int(row["Duplicate rows"]))
        # the runner-up is a real alternative: another key unique on both sides when the
        # chosen one is, else the next closest - never the chosen key with a column added
        runner = next((j for j, c in enumerate(combos) if j != i and not set(chosen) < set(c)
                       and (not good or c in good)), None)
        notes.append(f"key: {' + '.join(chosen)}"
                     + ("" if good else " - NOT unique on both sides; the closest found. "
                                         "Rows sharing it are paired in file order")
                     + f" - {table.iloc[i]['Why']}"
                     + (f". Runner-up: {' + '.join(combos[runner])} - {table.iloc[runner]['Why']}"
                        if runner is not None else ""))
        notes.append(f"key search: {how}")
        say(f"Key: {' + '.join(chosen)}" + ("" if good else " (not unique - closest found)"))
        unchecked = [c for c in chosen if c not in idlike]
        if unchecked:
            say("Checking whether the key is written differently on the two sides…")
            _take_fixes(cmap, specs, key_format_fixes(A, B, specs, unchecked, opts), notes, found_fixes)
    else:
        notes.append("key: none found - rows will be matched by hashing the compared columns")
        say("No key found - rows will be matched by hashing the compared columns")
    paired_mask = (cmap["A column"] != "") & (cmap["B column"] != "")
    cmap.loc[paired_mask & ~cmap["Key"], "Compare"] = True
    notes.append(f"comparing all {int((paired_mask & ~cmap['Key']).sum())} paired non-key columns")
    return cmap, notes, chosen, profile
