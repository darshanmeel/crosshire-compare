// web/src/results/SummaryView.tsx - the Summary tab (SPEC §08): the tiles and their caption, the
// Columns panel with its match bars and the one-sided columns, and Why they differ beside it. A row's
// Inspect opens that column on the Columns & values tab.
import type { ReactNode } from "react";
import type { RunView } from "../compare/types";
import { setView } from "../shell/view";
import { Icon } from "../ui/icons";
import { Button, Chip, ErrorNote, Loading, num, pctText, plural, Tile } from "../ui/kit";
import { marks } from "../ui/marks";
import { Failed } from "./Failed";
import { NONE, usePick } from "./pickStore";
import { SimpleOff } from "./SimpleOff";
import { RankKey, TopCell, ValueDetail } from "./TopValues";
import { useSummary } from "./useSummary";
import { WhyTheyDiffer } from "./WhyTheyDiffer";
import { countsOf, ledgerRows, type LedgerRow, type Summary } from "./types";

const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** "number · B: remove thousands separators" -> the type chip and what was done to it. */
function ReadAs({ text }: { text: string }) {
  const [type, ...rest] = text.split(" · ");
  return <span className="read-as"><Chip>{type}</Chip>{rest.length > 0 && <span className="how">{rest.join(" · ")}</span>}</span>;
}

/** One bar for a column: how much matched, and at its end in red how much did not - drawn at
 *  least a sliver wide when anything differs, so 6 mismatches in 600,000 still show. The figure
 *  never reads 100% unless every row agrees. */
function MatchBars({ ok, bad, pct }: { ok: number; bad: number; pct: number }) {
  const all = ok + bad;
  const miss = all ? (100 * bad) / all : 0;
  const tone = bad ? (pct >= 95 ? "good" : "warn") : "ok";
  return (
    <span className="barcell match-bars" title={bad ? `${num(bad)} of ${num(all)} differ - ${pctText(bad, all)}%` : undefined}>
      <span className="bar" role="presentation">
        <i className={tone} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
        {bad > 0 && <i className="miss" style={{ width: `max(3px, ${miss}%)` }} />}
      </span>
      <span className="v">{all ? pctText(ok, all) : pct.toFixed(2)}%</span>
    </span>
  );
}

function ColumnsPanel({ s, names, matched, runId, simple }: { s: Summary; names: [string, string]; matched: number; runId: string; simple?: boolean }) {
  const [NA, NB] = names;
  const [open, setOpen] = usePick<string[]>("vc_open", NONE);
  const [, pickColumn] = usePick<string>(`cv_col_${runId}`, "");
  const rows = ledgerRows(s.ledger);
  const [fold, setFold] = usePick("fold_matched", true);
  const bad = (r: LedgerRow) => n(r.Mismatched) ?? 0;
  const listed = rows.filter((r) => !r.Role.startsWith("only in"));
  const differ = listed.filter((r) => bad(r) > 0).sort((x, y) => bad(y) - bad(x));
  // with differences: the differing columns first (most first), then key and not compared, the rest folded into one line
  const clean = differ.length ? listed.filter((r) => bad(r) === 0 && r.Role !== "key" && n(r.Matched) != null) : [];
  const rest = differ.length ? listed.filter((r) => bad(r) === 0 && !clean.includes(r)) : [];
  const shown = differ.length ? [...differ, ...rest, ...(fold ? [] : clean)] : listed;
  const onlyA = rows.filter((r) => r.Role === `only in ${NA}`), onlyB = rows.filter((r) => r.Role === `only in ${NB}`);
  const hash = s.mode === "hash";
  const gapA = `Values only in ${NA}`, gapB = `Values only in ${NB}`;
  // a phone card labels each value with the header it sits under
  const [h1, h2, h3] = hash ? [`Only in ${NA}`, `Only in ${NB}`, undefined] : ["Matched", "Mismatched", "Match %"];
  const td = (cls: string, v: ReactNode, label?: string) => <td className={cls || undefined} data-label={label}>{v}</td>;
  const cell = (r: LedgerRow) => {
    if (r.Role === "key") return <>{td("num m dim", "-", h1)}{td("num m dim", "-", h2)}{td("", <Chip tone="key">key</Chip>, h3)}</>;
    if (hash) {
      const a = n(r[gapA]), b = n(r[gapB]);
      return <>{td(a ? "num m neg-n" : "num m dim", a == null ? "-" : num(a), h1)}
               {td(b ? "num m neg-n" : "num m dim", b == null ? "-" : num(b), h2)}<td /></>;
    }
    const ok = n(r.Matched), bad = n(r.Mismatched) ?? 0, pct = n(r["Match %"]);
    if (ok == null) return <>{td("num m dim", "-", h1)}{td("num m dim", "-", h2)}{td("dim", "not compared", h3)}</>;
    const all = ok + bad;
    return (
      <>
        {td("num m", num(ok), h1)}
        {td(bad ? "num m neg-n" : "num m dim", num(bad), h2)}
        {td("", <MatchBars ok={ok} bad={bad} pct={all ? (100 * ok) / all : pct ?? 0} />, h3)}
      </>
    );
  };
  return (
    <section className="panel" aria-labelledby="h-cols">
      <div className="panel-head">
        <h2 id="h-cols">Columns</h2>
        <span className="sub">{hash ? "values present on one side only, per compared column" : `match measured on the ${num(matched)} paired rows`}{simple ? "" : " · open a row for every value"}</span>
        {!simple && <div className="actions"><RankKey /></div>}
      </div>
      {!simple && (
        <p className="caption vc-note">
          Top values: <span className="sw a" />{NA} and <span className="sw b" />{NB} each show their own values, as % of that side's rows - not mismatches.
          {!hash && <> <span className="sw d" />Mismatches: the value pairs that differ, {NA} → {NB}, as % of that column's mismatched rows.</>}
        </p>
      )}
      <div className="tblwrap">
        <table className="tbl cards" aria-label="Columns">
          <thead><tr>
            <th><span className="sw a" />{NA}</th><th><span className="sw b" />{NB}</th><th>Read as</th>
            {hash
              ? <><th className="num">Only in {NA}</th><th className="num">Only in {NB}</th><th /></>
              : <><th className="num">Matched</th><th className="num">Mismatched</th><th className="match-col">Match %</th></>}
            {!simple && <><th className="vc-top-h">Top values · % of each side's rows</th><th><span className="sr-only">Open</span></th></>}
          </tr></thead>
          <tbody>{shown.map((r, i) => {
            const on = !simple && open.includes(r.Column);
            return [
              <tr key={r.Column} className={[r.Role === "paired, not compared" ? "muted" : "", on ? "vc-on" : ""].filter(Boolean).join(" ") || undefined}>
                <td className="m ca" data-label={NA}>{String(r[NA] ?? "-")}</td><td className="m cb" data-label={NB}>{String(r[NB] ?? "-")}</td>
                <td data-label="Read as"><ReadAs text={String(r["Read as"] ?? "")} /></td>
                {cell(r)}
                {!simple && <><td data-label="Top values"><TopCell runId={runId} column={r.Column} names={names} mismatched={hash ? 0 : bad(r)} /></td>
                <td className="vc-acts">
                  <button type="button" className="icon-btn" aria-label={`Inspect ${r.Column}`} title={`Inspect ${r.Column} on Columns & values`}
                          onClick={() => { pickColumn(r.Column); setView({ tab: "columns" }); }}>
                    <Icon name="search" />
                  </button>
                  <button type="button" className="icon-btn vc-open" aria-expanded={on} aria-controls={on ? `vc-${i}` : undefined}
                          aria-label={`Values of ${r.Column}`} title={`Values of ${r.Column}`}
                          onClick={() => setOpen(on ? open.filter((c) => c !== r.Column) : [...open, r.Column])}>
                    <Icon name="chevron" />
                  </button>
                </td></>}
              </tr>,
              on && (
                <tr key={"vc:" + r.Column} id={`vc-${i}`} className="vc-detail">
                  <td colSpan={8}><ValueDetail runId={runId} column={r.Column} names={names} /></td>
                </tr>
              ),
            ];
          })}</tbody>
        </table>
      </div>
      {clean.length > 0 && (
        <div className="panel-foot">
          <span>{plural(clean.length, "column matches", "columns match")} on every row</span>
          <Button size="sm" variant="ghost" aria-expanded={!fold} onClick={() => setFold(!fold)}>{fold ? "Show them" : "Hide them"}</Button>
        </div>
      )}
      {(onlyA.length > 0 || onlyB.length > 0) && (
        <div className="panel-foot not-compared">
          <span><strong>Not compared</strong> - present on one side only:</span>
          {onlyA.map((r) => <span key={"a" + r.Column} className="m ca">{r.Column} <span className="dim">· only in {NA}</span></span>)}
          {onlyB.map((r) => <span key={"b" + r.Column} className="m cb">{r.Column} <span className="dim">· only in {NB}</span></span>)}
        </div>
      )}
    </section>
  );
}

export function SummaryView({ run }: { run: RunView }) {
  const q = useSummary(run.id);
  if (q.error) return <Failed error={q.error} />;
  const s = q.data;
  if (!s) return <Loading>Reading…</Loading>;
  const c = countsOf(s);
  const [NA, NB] = run.names;
  const cc = Object.fromEntries(s.column_counts.map((m) => [m.label, m.value]));
  const every = s.ledger.rows.length;
  const overall = s.overall?.[0]?.value;
  return (
    <div className="summary">
      {s.key_warning && (
        <div className="note warning">{marks(s.key_warning.head)}
          <ul>{s.key_warning.points.map((p, i) => <li key={i}>{marks(p)}</li>)}</ul></div>
      )}
      {s.filter_note && <div className="note">{marks(s.filter_note)}</div>}
      {s.unmatched && (
        <ErrorNote>{marks(s.unmatched.lead)}
          <ul>{s.unmatched.lines.map((l, i) => <li key={i}>{marks(l)}</li>)}</ul></ErrorNote>
      )}
      <div className="tiles">
        <Tile label={s.counts[0]?.label ?? `Rows ${NA}`} value={num(c.rowsA)} />
        <Tile label={s.counts[1]?.label ?? `Rows ${NB}`} value={num(c.rowsB)} />
        {overall !== undefined && <Tile label="Overall match" value={String(overall)} />}
        <Tile label="Columns compared" value={num(cc.Compared as number)} small={`of ${num(every)} · key ${num(cc.Key as number)}`} />
      </div>
      {/* matched and fully-matched rows are in the headline and the Row outcome bar above */}
      {s.overall_caption && <p className="caption">{s.overall_caption}</p>}
      {s.hash_caption && <p className="caption">{s.hash_caption}</p>}
      {/* the cause first when anything differs; both need the page's width */}
      {run.simple && <SimpleOff what="Value profiles and why the values differ" />}
      {!run.simple && c.diff > 0 && <WhyTheyDiffer run={run} s={s} />}
      <ColumnsPanel s={s} names={run.names} matched={c.matched} runId={run.id} simple={run.simple} />
      {!run.simple && c.diff === 0 && <WhyTheyDiffer run={run} s={s} />}
    </div>
  );
}
