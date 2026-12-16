// web/src/sources/LoadedLine.tsx - the card's foot once a side is loaded: what was read (file or
// table · rows × columns · cut, fetch, snapshot), its column names, the Preview 10 rows toggle, then
// the name hint and the engine's notes on what it read. LoadedFacts: the same, as the three lines of
// the Compare page's compact card (file, counts, how it was read).
import { Fragment, type ReactNode } from "react";
import { LinkButton, num } from "../ui/kit";
import { marks } from "../ui/marks";
import { nameHint, sideName } from "./names";
import { NoteLine } from "./NoteLine";
import type { SideForm, SideView, Tag } from "./types";

/** "hr_employees.csv · 3,000 rows × 7 columns · Parquet snapshot" (an Excel side adds "sheet Sales · B4:H500"), from the side the API reports. A
 *  database side reads table first and its connection last: "payroll.employees · 2,985 rows × 7
 *  columns · … · SAMPLE · DuckDB file" (its origin is "<kind> · <table or query>"). */
export function loadedSummary(view: SideView, sheet = ""): { what: string; rest: string } {
  const capped = /capped at [\d,]+/.exec(view.caption)?.[0];
  const [kind, ...read] = view.is_database ? view.origin.split(" · ") : [];
  const conn = view.is_database && [view.conn, kind].filter(Boolean).join(" · ");
  // how the file was read: "sheet Sales · B4:H500" or "skips 2 lines"; the first sheet, read by default, by its name
  const from = [view.kind === "excel" && !view.sheet && sheet && `sheet ${sheet}`, view.read_from].filter(Boolean).join(" · ");
  const rest = [`${num(view.rows ?? 0)} rows × ${view.columns.length} columns`, from, view.cut, view.fetched_at && `fetched ${view.fetched_at}`,
                capped, view.snapshot && "Parquet snapshot", conn].filter(Boolean).join(" · ");
  return { what: (read.length ? read.join(" · ") : view.origin) || view.label, rest };
}

export function LoadedLine({ tag, view, sheet = "", box, otherBox, otherView, preview, onPreview, previewId, cols, children }:
  { tag: Tag; view: SideView; sheet?: string; box: string; otherBox: string; otherView?: SideView; preview: boolean; onPreview: () => void;
    previewId: string; cols?: string; children?: ReactNode }) {
  const otherTag: Tag = tag === "A" ? "B" : "A";
  const hint = tag === "P" ? "" : nameHint(sideName(tag, box, view), sideName(otherTag, otherBox, otherView));
  const s = loadedSummary(view, sheet);
  return <>
    <div className="card-foot loaded">
      <span className="what"><strong>{s.what}</strong> · {s.rest}</span>
      <span className="cols">{cols ?? view.columns.join(", ")}</span>
      <span className="foot-end">
        <LinkButton className={preview ? "preview-toggle open" : "preview-toggle"} aria-expanded={preview} aria-controls={previewId}
                    onClick={onPreview} iconAfter="chevron">Preview 10 rows</LinkButton>
        {children}
      </span>
    </div>
    {hint && <p className="caption hint">{marks(hint)}</p>}
    {view.notes.map((n, i) => <NoteLine key={i} note={n} />)}
  </>;
}

const KIND: Record<string, string> = { csv: "CSV", json: "JSON", parquet: "Parquet", excel: "Excel" };

/** How the side was read, one fact group: "`,` · header · skip 0 · snapshot" for a CSV, the sheet and
 *  range for Excel, the connection and fetch for a database. */
function readFacts(view: SideView, f: SideForm, sheet: string): ReactNode[] {
  const head = f.header ? "header" : "no header";
  const [kind] = view.is_database ? view.origin.split(" · ") : [];
  const parts: ReactNode[] =
    view.is_database ? [[view.conn, kind].filter(Boolean).join(" · "), view.fetched_at && `fetched ${view.fetched_at}`,
                        /capped at [\d,]+/.exec(view.caption)?.[0]]
    : view.kind === "csv" ? [<code key="d" aria-label={`delimiter ${f.delimiter}`}>{f.delimiter}</code>, head, `skip ${num(view.skip_rows ?? f.skip_rows)}`]
    : view.kind === "excel" ? [`sheet ${view.sheet || sheet}`, view.cell_range, head]
    : [KIND[view.kind] ?? view.kind];
  return [...parts, view.cut, view.snapshot && "snapshot"].filter(Boolean);
}

/** The compact card's lines 2 and 3: the file (full path in its title), then rows × columns and how it was read. */
export function LoadedFacts({ tag, view, form, sheet, path, otherBox, otherView }:
  { tag: Tag; view: SideView; form: SideForm; sheet: string; path: string; otherBox: string; otherView?: SideView }) {
  const otherTag: Tag = tag === "A" ? "B" : "A";
  const hint = nameHint(sideName(tag, form.name, view), sideName(otherTag, otherBox, otherView));
  const what = loadedSummary(view, sheet).what;
  const facts = readFacts(view, form, sheet);
  return <>
    <p className="src-file" title={path || what}>{what}</p>
    <p className="src-facts">{num(view.rows ?? 0)} rows × {num(view.columns.length)} columns</p>
    {facts.length > 0 && <p className="src-facts">{facts.map((x, i) => <Fragment key={i}>{i > 0 && " · "}{x}</Fragment>)}</p>}
    {hint && <p className="caption hint">{marks(hint)}</p>}
  </>;
}
