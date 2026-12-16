// web/src/results/ColumnsView.tsx - the Columns & values tab: one column at a time. A column picker
// (differing first) with quick chips, a Rows filter over the run's buckets, and three views of the
// picked column - its values, its value pairs with near-match, and the key values its differing rows
// sit under. Only the open view asks the server, and only for the picked column.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import type { RunView } from "../compare/types";
import { Button, Chip, Loading, num, pctText, Seg } from "../ui/kit";
import { marks } from "../ui/marks";
import { KeyBars, KeyTable } from "./BucketProfile";
import { useNearMatch } from "./detailApi";
import { Failed } from "./Failed";
import { Grid } from "./Grid";
import { usePick } from "./pickStore";
import { ValueDetail } from "./TopValues";
import { useSummary } from "./useSummary";
import type { Subset } from "./valuesApi";
import { countsOf, ledgerRows, type BucketBody, type LedgerRow, type Pairs, type Summary } from "./types";

type View = "values" | "pairs" | "keys";
const SUBSET: Record<string, Subset> = { all: "all", matched: "matched", same: "same", differ: "differ", left: "only_a", right: "only_b", own: "differ" };
const CHIPS = 6;
const PAIRS = 25;
const bad = (r: LedgerRow) => (typeof r.Mismatched === "number" ? r.Mismatched : 0);
const ok = (r: LedgerRow) => (typeof r.Matched === "number" ? r.Matched : null);

/** Every column in the order the picker lists them: differing (most first), matching, key, the rest, one-sided. */
function ordered(s: Summary) {
  const rows = ledgerRows(s.ledger);
  const differ = rows.filter((r) => r.Role === "compared" && bad(r) > 0).sort((x, y) => bad(y) - bad(x));
  const match = rows.filter((r) => r.Role === "compared" && bad(r) === 0);
  const key = rows.filter((r) => r.Role === "key");
  const sided = rows.filter((r) => r.Role.startsWith("only in"));
  const rest = rows.filter((r) => ![...differ, ...match, ...key, ...sided].includes(r));
  return { all: [...differ, ...match, ...key, ...rest, ...sided], differ, match };
}

function optionLabel(r: LedgerRow) {
  if (r.Role === "compared") return bad(r) ? `${r.Column} · ${num(bad(r))} differ` : `${r.Column} · matches`;
  return `${r.Column} · ${r.Role === "key" ? "key" : r.Role}`;
}

export function ColumnsView({ run }: { run: RunView }) {
  const q = useSummary(run.id);
  if (q.error) return <Failed error={q.error} />;
  if (!q.data) return <Loading>Reading…</Loading>;
  return <ColumnPanel run={run} s={q.data} />;
}

function ColumnPanel({ run, s }: { run: RunView; s: Summary }) {
  const [NA, NB] = run.names;
  const { all, differ, match } = ordered(s);
  const [held, setCol] = usePick<string>(`cv_col_${run.id}`, "");
  const r = all.find((x) => x.Column === held) ?? differ[0] ?? match[0] ?? all[0];
  const [view, setView] = usePick<View>("cv_view", "values");
  const [bucketHeld, setBucket] = usePick<string>("cv_bucket", "");
  if (!r) return <p className="caption">No columns in this run.</p>;
  const col = r.Column;
  const misses = bad(r), good = ok(r);
  const keyed = s.mode === "key" && countsOf(s).diff > 0 && s.buckets.some((b) => b.id === "differ");
  const views: { label: string; value: View }[] = [
    { label: "Values", value: "values" }, { label: "Value pairs & near-match", value: "pairs" },
    ...(keyed ? [{ label: "By key value", value: "keys" as const }] : []),
  ];
  const v = views.some((x) => x.value === view) ? view : "values";
  const buckets = [
    { label: "All rows", value: "all" }, ...s.buckets.map((b) => ({ label: b.label, value: b.id })),
    ...(misses && s.mode === "key" ? [{ label: `${col} differs (${num(misses)})`, value: "own" }] : []),
  ];
  const bucket = buckets.some((b) => b.value === bucketHeld) ? bucketHeld : buckets.some((b) => b.value === s.default_bucket) ? s.default_bucket : "all";
  const where = (buckets.find((b) => b.value === bucket)?.label ?? bucket).replace(/ \([\d,]+\)$/, "");
  // the sides a bucket of rows has, and the sides the column is on
  const rowSides = bucket === "left" ? ["a"] : bucket === "right" ? ["b"] : ["a", "b"];
  const colSides = r.Role === `only in ${NA}` ? ["a"] : r.Role === `only in ${NB}` ? ["b"] : ["a", "b"];
  const sides = rowSides.filter((x) => colSides.includes(x)) as ("a" | "b")[];
  const readAs = String(r["Read as"] ?? "").split(" · ")[0];
  return (
    <section className="panel col-one" aria-label="Column">
      <div className="panel-head col-one-head">
        <h2>Column</h2>
        <select className="sel m" aria-label="Column" value={col} onChange={(e) => setCol(e.target.value)}>
          {all.map((x) => <option key={x.Column} value={x.Column}>{optionLabel(x)}</option>)}
        </select>
        {differ.length > 0 && (
          <span className="col-one-chips" role="group" aria-label="Columns that differ">
            {differ.slice(0, CHIPS).map((x) => (
              <button key={x.Column} type="button" className="fchip" aria-pressed={x.Column === col} onClick={() => setCol(x.Column)}>
                {x.Column} <span className="n">{num(bad(x))}</span>
              </button>
            ))}
          </span>
        )}
        <span className="col-one-facts">
          {good != null && <><span className={misses ? "neg-n" : "dim"}>{num(misses)} differ</span> · {pctText(good, good + misses)}% match · </>}
          {readAs && <Chip>{readAs}</Chip>}
        </span>
      </div>
      <div className="panel-body">
        <div className="col-one-rows">
          <span className="vc-lbl">Rows</span>
          <Seg label="Bucket" value={bucket} onChange={setBucket} options={buckets} />
        </div>
        <div className="tabs col-one-views" role="group" aria-label="Column views">
          {views.map((x) => (
            <button key={x.value} type="button" className={x.value === v ? "on" : undefined} aria-pressed={x.value === v} onClick={() => setView(x.value)}>{x.label}</button>
          ))}
        </div>
        {v === "values" && (sides.length
          ? <ValueDetail key={`${col}|${bucket}`} runId={run.id} column={col} names={run.names} where={where}
              subset={bucket === "all" ? undefined : SUBSET[bucket]} differs={bucket === "own" ? col : undefined} sides={sides} />
          : <p className="caption">{col} is not on the rows of {where}.</p>)}
        {v === "pairs" && <PairsView run={run} r={r} matched={countsOf(s).matched} hash={s.mode === "hash" ? s.hash_caption : ""} />}
        {v === "keys" && <KeysView run={run} column={col} />}
      </div>
    </section>
  );
}

/** The picked column's value pairs (A → B, rows) on the rows where it differs, and how alike they are. */
function PairsView({ run, r, matched, hash }: { run: RunView; r: LedgerRow; matched: number; hash: string }) {
  const [NA, NB] = run.names;
  const col = r.Column, n = bad(r);
  const q = useQuery({
    enabled: n > 0, staleTime: Infinity, queryKey: ["results", run.id, "pairs", col, PAIRS],
    queryFn: () => api.get<Pairs>(`/api/results/${run.id}/pairs/${encodeURIComponent(col)}?limit=${PAIRS}`),
  });
  if (hash) return <p className="caption">{hash}</p>;
  if (r.Role === "key") return <p className="caption">{col} is in the key: rows are paired on it, so its values agree on every paired row and there are no value pairs.</p>;
  if (r.Role !== "compared") return <p className="caption">{col} is not compared, so it has no value pairs.</p>;
  if (!n) return <p className="caption">All {num(matched)} paired rows agree on {col}.</p>;
  const d = q.data;
  return (
    <div className="col-one-pairs">
      <div className="cv-block">
        <h3>Value pairs <span className="sub">{NA} → {NB} on the {num(n)} rows where {col} differs</span></h3>
        {matched > 0 && n >= 0.99 * matched && (
          <div className="note warning">Every matched row differs on this column - usually two different fields paired by mistake,
            or a value that converts on one side only. Check the column in the transform section.</div>
        )}
        {q.error && <Failed error={q.error} />}
        {!d && !q.error && <Loading>Reading the pairs…</Loading>}
        {d && (
          <>
            <div className="tblwrap">
              <table className="tbl compact" aria-label={`Where ${col} differs`}>
                <thead><tr><th>{NA}</th><th>{NB}</th><th className="num">Rows</th><th className="num">%</th></tr></thead>
                <tbody>{d.pairs.map((p, i) => (
                  <tr key={i}><td className="m ca">{p.a}</td><td className="m cb">{p.b}</td>
                    <td className="num m">{num(p.n)}</td><td className="num m">{pctText(p.n, d.mismatches)}%</td></tr>
                ))}</tbody>
              </table>
            </div>
            <p className="caption">
              {d.pairs.length < d.distinct ? `Top ${num(d.pairs.length)} of ${num(d.distinct)} value pairs.` : `${plural(d.distinct)} account for all of them.`}
            </p>
          </>
        )}
      </div>
      <NearMatch runId={run.id} column={col} />
    </div>
  );
}

const plural = (n: number) => (n === 1 ? "One value pair" : `${num(n)} value pairs`);

/** Near-match reads every differing cell of the run, so it waits for its button - unless Why they differ read it already. */
function NearMatch({ runId, column }: { runId: string; column: string }) {
  const [asked, setAsked] = useState(false);
  const q = useNearMatch(runId, asked);
  const row = q.data && { ...q.data, rows: q.data.rows.filter((x) => x[0] === column) };
  return (
    <div className="cv-block">
      <h3>Near-match <span className="sub">is it formatting or real data?</span></h3>
      <p className="caption">High similarity means the two values are nearly the same text - formatting, padding or casing rather than data.</p>
      {!q.data && <Button size="sm" icon="sparkle" disabled={q.isFetching} onClick={() => setAsked(true)}>Run near-match analysis</Button>}
      {q.error && <Failed error={q.error} />}
      {row && (row.rows.length ? <Grid frame={row} label="Near-match analysis" /> : <p className="caption">No near-match figures for {column}.</p>)}
    </div>
  );
}

/** Where the differing rows sit, per key column: the top values as bars and every value as a table. */
function KeysView({ run, column }: { run: RunView; column: string }) {
  const q = useQuery({
    staleTime: Infinity, queryKey: ["results", run.id, "bucket", "differ", []],
    queryFn: () => api.get<BucketBody>(`/api/results/${run.id}/buckets/differ?exact=true`),
  });
  const tables = q.data?.by_key?.tables ?? [];
  const [held, setKey] = usePick<string>("cv_key", "");
  const t = tables.find((x) => x.column === held) ?? tables[0];
  if (q.error) return <Failed error={q.error} />;
  if (!q.data) return <Loading>Counting key values…</Loading>;
  if (!t) return <p className="caption">No key values to show for this run.</p>;
  return (
    <div className="col-one-keys">
      <p className="bucket-line">{marks(q.data.by_key!.title)} <span className="dim">- over every differing row, not {column}'s alone</span></p>
      {tables.length > 1 && <Seg label="Key column" value={t.column} onChange={setKey} options={tables.map((x) => ({ label: x.column, value: x.column }))} />}
      <p className="caption">{marks(t.title)}</p>
      <KeyBars frame={t.table} />
      <KeyTable runId={run.id} column={t.column} />
    </div>
  );
}
