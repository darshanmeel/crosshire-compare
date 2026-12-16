import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import type { RunView } from "../compare/types";
import { Icon } from "../ui/icons";
import { Bar, ErrorNote, InfoTip, LinkButton, Loading, MenuButton, num, Seg, Tabs } from "../ui/kit";
import { ColumnPick, notCompared } from "./ColumnPick";
import { marks } from "../ui/marks";
import { Pager } from "./DistinctValues";
import { Failed } from "./Failed";
import { usePick } from "./pickStore";
import { useSummary } from "./useSummary";
import { ValueDetail } from "./TopValues";
import { useKeyValues } from "./valuesApi";
import { Findings, type Finding } from "../profiling/column/Findings";
import "./values.css";
import { ledgerRows, qs, type BucketBody, type BucketFacts, type Frame, type SideFacts } from "./types";

/** The Profile by bucket tab: the Summary's buckets, and the column that differs most (else the key) to start on. */
export function BucketTab({ run }: { run: RunView }) {
  const q = useSummary(run.id);
  if (q.error) return <Failed error={q.error} />;
  const s = q.data;
  if (!s) return <Loading>Reading…</Loading>;
  const top = ledgerRows(s.ledger).filter((r) => r.Role === "compared" && typeof r.Mismatched === "number" && r.Mismatched > 0)
    .sort((a, b) => (b.Mismatched as number) - (a.Mismatched as number))[0]?.Column ?? s.keys[0];
  return <BucketProfile run={run} buckets={s.buckets} first={s.default_bucket} sidedTip={s.sided_tip} top={top} />;
}

/** Profile by bucket: the picked columns' values on one bucket of rows (keys matched, matched and
 * same, matched but different, only in A, only in B), a tab a column - the top ten as bars and
 * every value as a paged table, counted when its tab opens. One column to begin with (`top`, else
 * the plan's first); more are added from the Columns menu. The bucket is held by its id across
 * runs (its label carries this run's counts). */
export function BucketProfile({ run, buckets, first, sidedTip, top }:
  { run: RunView; buckets: { id: string; label: string }[]; first: string; sidedTip: string; top?: string }) {
  const [held, setHeld] = usePick<string>("bucket_id", "");
  const bucket = buckets.some((b) => b.id === held) ? held : first;
  // null: the one column to start on; a list: exactly those, in the order picked
  const [picked, setPicked] = usePick<string[] | null>(`bucket_pick_${bucket}`, null);
  // Simple: the top values, as it always was; Extended adds each column's facts as pills
  const [depth, setDepth] = usePick<"simple" | "extended">("bucket_depth", "simple");
  const [tab, setTab] = usePick<string>(`bucket_tab_${bucket}`, "");
  const [heldKey, setKey] = usePick<string>("bucket_key", "");        // the key column the key view shows, on every bucket
  const asked = picked ?? (top ? [top] : null);
  const ask = asked ? `${qs("add", asked)}${asked.length ? "&" : "?"}exact=true` : "";
  const q = useQuery({
    // the last body stays while columns are picked, never under another bucket
    enabled: !!bucket, staleTime: Infinity, placeholderData: (prev) => (prev?.bucket === bucket ? prev : undefined),
    queryKey: ["results", run.id, "bucket", bucket, asked],
    queryFn: () => api.get<BucketBody>(`/api/results/${run.id}/buckets/${bucket}${ask}`),
  });
  const f = useQuery({
    enabled: !!bucket && depth === "extended", staleTime: Infinity,
    queryKey: ["results", run.id, "bucket-facts", bucket, asked],
    queryFn: () => api.get<BucketFacts>(`/api/results/${run.id}/buckets/${bucket}/facts${ask}`),
  });
  const facts = depth === "extended" ? new Map((f.data?.columns ?? []).map((c) => [c.column, c.sides])) : null;
  if (!buckets.length) return null;
  const d = q.data;
  const now = asked ?? d?.shown.slice(0, 1) ?? [];
  const nc = notCompared(d?.groups);
  const where = (buckets.find((b) => b.id === bucket)?.label ?? bucket).replace(/ \([\d,]+\)$/, "");   // its name, without the count
  const counted = d ? inOrder(d.columns.filter((c) => now.includes(c.column)), now) : [];
  const p = counted.find((c) => c.column === tab) ?? counted[0];     // the tab left, or the first when it was removed
  const total = d ? d.groups.reduce((n, g) => n + g.items.length, 0) : 0;
  // the key view: every key column offered, one shown - on Matched but different with its differing rows
  const keyNames = d ? (d.by_key ? d.by_key.tables.map((t) => t.column) : (d.key_columns ?? []).map((k) => k.column)) : [];
  const kc = keyNames.includes(heldKey) ? heldKey : keyNames[0];
  const keyCol = d?.key_columns?.find((k) => k.column === kc);
  return (
    <section className="panel buckets" aria-label="Profile by bucket">
      <div className="panel-head">
        <h2>Profile by bucket</h2>
        <span className="sub">the top values of a set of rows</span>
      </div>
      <div className="panel-body">
        <div className="bucket-bar">
          <Seg label="Bucket" value={bucket} onChange={setHeld} options={buckets.map((b) => ({ label: b.label, value: b.id }))} />
          <div className="bucket-end">
            <Seg label="Column profile" mini value={depth} onChange={setDepth}
              options={[{ label: "Simple", value: "simple", title: "The top values of each column" },
                        { label: "Extended", value: "extended", title: "Nulls, distinct, top value, range, shapes, first and last characters and spellings - a side each" }]} />
            <InfoTip label="About Profile by bucket" text="The key view shows one key column at a time - pick it with the Key column buttons. Then one column to start with: the one that differs most, or the key. Add more from the Columns menu, a tab each. On Matched but different, a column that differs is counted on the rows where it differs. Not compared columns show in orange. Paired rows count both sides, one-sided rows their own side." />
          </div>
        </div>
        {sidedTip && <p className="caption">{marks(sidedTip)}</p>}
        {q.error && <Failed error={q.error} />}
        {!d && !q.error && <Loading>Profiling…</Loading>}
        {d && (
          <>
            {kc && (
              <div className="bucket-keyview">
                <p className="bucket-line">{marks(d.by_key?.title ?? `**By key value** - the values of one key column at a time, on these rows`)}</p>
                {keyNames.length > 1 && <Seg label="Key column" value={kc} onChange={setKey} options={keyNames.map((k) => ({ label: k, value: k }))} />}
                {d.by_key
                  ? <OneKey tables={d.by_key.tables} runId={run.id} held={kc} open={setKey} />
                  : keyCol && <ValueDetail key={`${d.subset}:${kc}`} runId={run.id} column={kc} names={run.names} subset={d.subset} sides={keyCol.sides}
                                           title={marks(keyCol.title)} where={`${where}, key view`} />}
                {d.by_key && <p className="bucket-line">{marks(d.by_key.after)}</p>}
              </div>
            )}
            {d.groups.length > 0 && (
              <div className="bucket-cols">
                <MenuButton label={<>Columns · {num(now.length)} of {num(total)}</>} wide>
                  <ColumnPick label="Columns to count" groups={d.groups} shown={top ? [top] : d.shown.slice(0, 1)} now={now} set={setPicked} />
                </MenuButton>
                <ul className="chips" aria-label="Columns counted">
                  {now.map((c) => (
                    <li key={c} className={nc.has(c) ? "chip warn" : "chip"}>{c}
                      <button type="button" className="chip-x" aria-label={`Remove ${c}`} onClick={() => setPicked(now.filter((x) => x !== c))}>
                        <Icon name="x" size="sm" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!p
              ? <p className="caption">{d.empty || "Pick a column to count its values on these rows."}</p>
              : <>
                  {counted.length > 1 && <Tabs label="Column" value={p.column} onChange={setTab} items={counted.map((c) => ({ label: c.column, value: c.column }))} />}
                  <div className="bucket-grids">
                    <div key={`${d.subset}:${p.sides.join("")}:${p.column}`} className={nc.has(p.column) ? "nc" : undefined}>
                      {facts && <ColumnFacts sides={facts.get(p.column)} loading={f.isFetching} failed={!!f.error} />}
                      <ValueDetail runId={run.id} column={p.column} names={run.names} subset={d.subset} differs={p.differs || undefined} sides={p.sides} title={marks(p.title)} where={where} />
                    </div>
                  </div>
                </>}
          </>
        )}
      </div>
    </section>
  );
}

const STEPS = [1, 2, 5];
/** The count axis: the smallest 1, 2 or 5 times a power of ten that holds the largest count. */
export const countMax = (n: number) => {
  for (let p = 1; ; p *= 10) for (const s of STEPS) if (s * p >= n) return s * p;
};

/** By key value: every key column's top five values at a glance, as Why they differ shows its pairs,
 *  then one key column in full - its bars and every value - picked with the Key column buttons or its card's Show button. */
function OneKey({ tables, runId, held, open }: { tables: { column: string; title: string; table: Frame }[]; runId: string; held: string; open: (k: string) => void }) {
  const t = tables.find((x) => x.column === held) ?? tables[0];
  if (!t) return null;
  return (
    <div className="bucket-keys one">
      {tables.length > 1 && (
        <div className="key-glance">
          {tables.map((x) => <KeyTop key={x.column} frame={x.table} on={x.column === t.column} open={() => open(x.column)} />)}
        </div>
      )}
      <div><p className="caption">{marks(t.title)}</p><KeyBars frame={t.table} /><KeyTable runId={runId} column={t.column} /></div>
    </div>
  );
}

/** One key column's five values with the most differing rows: value, a bar, rows that differ and their %. */
function KeyTop({ frame, on, open }: { frame: Frame; on: boolean; open: () => void }) {
  const col = frame.columns[0];
  const iD = frame.columns.indexOf("Rows that differ"), iP = frame.columns.indexOf("% of those rows");
  const rows = [...frame.rows].sort((a, b) => Number(b[iD] ?? 0) - Number(a[iD] ?? 0)).slice(0, 5);
  const top = Math.max(1, Number(rows[0]?.[iD] ?? 0));
  return (
    <div className={on ? "why-col on" : "why-col"}>
      <div className="why-head">
        <span className="m">{col}</span>
        <LinkButton aria-pressed={on} onClick={open}>{on ? "Shown below" : `Show ${col}`}</LinkButton>
      </div>
      <ul className="kv" aria-label={`Top values of ${col} by rows that differ`}>
        {rows.map((r, k) => (
          <li key={k}>
            <span className="m" title={String(r[0] ?? "")}>{String(r[0] ?? "")}</span>
            <Bar pct={(100 * Number(r[iD] ?? 0)) / top} tone="warn" />
            <span className="v">{num(Number(r[iD] ?? 0))} · {Number(r[iP] ?? 0).toFixed(2)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One key column's values the differing rows sit under, in the engine's order: a bar each for
 *  the matched rows and the rows that differ on one count axis, the numbers beside them. */
export function KeyBars({ frame }: { frame: Frame }) {
  const at = (c: string) => frame.columns.indexOf(c);
  const [iM, iD, iP, iC, iL] = ["Matched rows", "Rows that differ", "% of those rows", "Cells that differ", "Columns that differ"].map(at);
  const n = (r: unknown[], i: number) => (i < 0 ? 0 : Number(r[i] ?? 0));
  const max = countMax(Math.max(1, ...frame.rows.map((r) => Math.max(n(r, iM), n(r, iD)))));
  const ticks = [0, max / 2, max].filter(Number.isInteger);
  const key = frame.columns[0];
  return (
    <div className="vc-list kb" role="list" aria-label={`${key} - rows that differ by value`}>
      <div className="vc-row vc-axis" aria-hidden="true">
        <span>{key}</span>
        <span className="vc-ticks">{ticks.map((t) => <b key={t} style={{ left: `${(100 * t) / max}%` }}>{num(t)}</b>)}</span>
        <span className="num">Rows · % differ</span>
      </div>
      {frame.rows.map((r, k) => {
        const v = String(r[0] ?? "");
        const cols = iL < 0 ? "" : String(r[iL] ?? "");
        const cells = iC < 0 ? "" : `${num(n(r, iC))} ${n(r, iC) === 1 ? "cell" : "cells"}${cols ? `: ${cols}` : ""}`;
        return (
          <div className="vc-row" role="listitem" key={k}>
            <span className="kb-val">
              <span className="m" title={v}>{v}</span>
              {cells && <span className="kb-cols" title={cells}>{cells}</span>}
            </span>
            <span className="vc-bars">
              <span className="vc-share"><i className="vc-seg kb-m" style={{ width: `${(100 * n(r, iM)) / max}%` }} /></span>
              <span className="vc-share"><i className="vc-seg kb-d" style={{ width: `${(100 * n(r, iD)) / max}%` }} /></span>
            </span>
            <span className="num vc-nums">
              <span><span className="sw kb-m" /><span>{num(n(r, iM))} matched</span></span>
              <span><span className="sw kb-d" /><span>{num(n(r, iD))} differ · <strong>{n(r, iP).toFixed(2)}%</strong></span></span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

const PAGE = 25;

/** Every value of one key column the differing rows sit under, a page at a time and searchable -
 *  the whole list under the top values the bars draw. */
export function KeyTable({ runId, column }: { runId: string; column: string }) {
  const [find, setFind] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const v = find.trim();
    if (v === search) return;
    const t = setTimeout(() => { setSearch(v); setPage(1); }, 250);
    return () => clearTimeout(t);
  }, [find, search]);
  const q = useKeyValues(runId, column, search, page, PAGE);
  const d = q.data;
  const pages = d ? Math.max(1, Math.ceil(d.values / PAGE)) : 1;
  const from = d ? (d.page - 1) * d.size + 1 : 0;
  return (
    <div className="vc-all">
      <label className="search vc-search">
        <Icon name="search" />
        <input type="search" aria-label={`Find a value of ${column}`} placeholder="Find a value" value={find} onChange={(e) => setFind(e.target.value)} />
      </label>
      {q.error && <Failed error={q.error} />}
      {!d && !q.error && <Loading>Counting key values…</Loading>}
      {d && (
        <>
          <div className="tblwrap vc-all-scroll">
            <table className="tbl compact" aria-label={`Every value of ${column} with rows that differ`} aria-busy={q.isFetching}>
              <thead><tr><th>{column}</th><th className="num">Matched</th><th className="num">Differ</th><th className="num">% differ</th>
                <th className="num">Cells that differ</th><th>Columns that differ</th></tr></thead>
              <tbody>
                {d.rows.map((r, k) => (
                  <tr key={k}>
                    <td className="m vc-val" title={r.value ?? "null"}>{r.value == null ? <em className="vc-null">null</em> : r.value}</td>
                    <td className="num m">{num(r.matched)}</td><td className="num m">{num(r.differ)}</td>
                    <td className="num m">{r.pct.toFixed(2)}%</td><td className="num m">{num(r.cells)}</td>
                    <td className="kb-list" title={r.columns}>{r.columns}</td>
                  </tr>
                ))}
                {!d.rows.length && <tr><td colSpan={6} className="dim">{search ? `No value of ${column} contains "${search}".` : "No rows."}</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="vc-all-foot">
            <span>{d.rows.length ? <>Values <strong>{num(from)}–{num(from + d.rows.length - 1)}</strong> of {num(d.values)}</> : "No values."}</span>
            <span className="grow" />
            {pages > 1 && <Pager page={page} pages={pages} setPage={setPage} label={`Pages of ${column} key values`} />}
          </div>
        </>
      )}
    </div>
  );
}

/** The columns in the order they were ticked - a new one lands at the end, so what is
 *  already on screen stays put. */
function inOrder<T extends { column: string }>(profiles: T[], now: string[]) {
  const at = (c: string) => { const i = now.indexOf(c); return i < 0 ? now.length : i; };
  return [...profiles].sort((a, b) => at(a.column) - at(b.column));
}

const pc = (v: number) => `${v.toFixed(2)}%`;

/** One side's facts as pills: nulls, distinct, the top value, the range or the length, the
 *  commonest shape, start and end, and the values spelled two ways. */
export function factPills(s: SideFacts): Finding[] {
  const out: Finding[] = [
    { tone: s.nulls ? "warn" : "info", label: "Nulls", detail: s.nulls ? `${num(s.nulls)} · ${pc(s.null_pct)}` : "none" },
    { label: "Distinct", detail: num(s.distinct) },
  ];
  if (s.top) out.push({ label: "Top", detail: `${s.top.value} · ${pc(s.top.pct)}` });
  if (s.number) out.push({ label: "Range", detail: `${num(s.number.min)} - ${num(s.number.max)} · mean ${num(s.number.mean)}` });
  if (s.date) out.push({ label: "Range", detail: `${s.date.min} - ${s.date.max}` });
  if (s.length) out.push({ label: "Length", detail: s.length.min === s.length.max ? num(s.length.min) : `${num(s.length.min)} - ${num(s.length.max)}` });
  if (s.shapes[0]) out.push({ label: "Shape", detail: `${s.shapes[0].shape} · ${pc(s.shapes[0].pct)}` });
  if (s.prefixes[0]) out.push({ label: "Starts", detail: `${s.prefixes[0].value}… · ${pc(s.prefixes[0].pct)}` });
  if (s.suffixes[0]) out.push({ label: "Ends", detail: `…${s.suffixes[0].value} · ${pc(s.suffixes[0].pct)}` });
  for (const g of s.spellings.slice(0, 2))
    out.push({ tone: "warn", label: `${g.members.length} spellings`, detail: g.members.join(" / ") });
  return out;
}

function ColumnFacts({ sides, loading, failed }: { sides?: SideFacts[]; loading: boolean; failed: boolean }) {
  if (!sides) return failed ? <ErrorNote>The column facts could not be read.</ErrorNote> : loading ? <Loading>Reading the column…</Loading> : <p className="caption" />;
  return (
    <div className="bucket-facts">
      {sides.map((s) => (
        <div key={s.side}>
          {sides.length > 1 && <span className="side">{s.label}</span>}
          <Findings items={factPills(s)} label={`Facts · ${s.label}`} />
        </div>
      ))}
    </div>
  );
}
