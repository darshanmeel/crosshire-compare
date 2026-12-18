// web/src/columns/ColumnsBox.tsx - the Columns section's body: the toolbar (search, filter chips,
// Match by data, Mapping, Add a column), the notes and panels under it, the pairing board in its
// panel with the foot, and the setup card behind "Summary".
import { useEffect, useId, useState } from "react";
import { useCompareNow } from "../compare/useCompare";
import { goToSection } from "../shell/view";
import { marks } from "../ui/marks";
import { Button, Callout, ErrorNote, LinkButton, MenuButton, num, ToneNote } from "../ui/kit";
import { Icon } from "../ui/icons";
import { usePossibleTypes, type SetupReady } from "../setup/api";
import { FrameTable } from "../setup/FrameTable";
import { AddColumn, AddedColumns } from "./AddColumn";
import { ColumnTable } from "./ColumnTable";
import { autoRows, pickRows, setColumnView, useColumnView, type ColumnFilter, type Picked } from "./tableView";
import type { ColumnCalls } from "./useColumnCalls";
import "./columns.css";

/** The card: what the table amounts to. The server escaped every name in it (setup.card_rows). */
const cut = (xs: string[]) => (xs.length > 12 ? `${xs.slice(0, 12).join(", ")} …` : xs.join(", "));
let dismissed = "";                // the kept-setup note closed for this version of the table

/** "Kept the setup from …": a reload with the same columns keeps the table; with other columns, the pairs still there. */
function KeptNote({ s }: { s: SetupReady }) {
  const [, redraw] = useState(0);
  const k = s.carried;
  if (!k || dismissed === s.rev) return null;
  const from = [...new Set([k.from.A, k.from.B].filter(Boolean))].join(" and ");
  return (
    <div className="callout">
      <Icon name="info" />
      <div className="grow">
        {k.same
          ? <>Kept the setup from {from} - same columns, so the key, types, steps and filters carry over.</>
          : <>Kept the setup from {from} for the columns both files still have.
              {k.added.length > 0 && <> New: {cut(k.added)}.</>}{k.gone.length > 0 && <> Gone: {cut(k.gone)}.</>}</>}
      </div>
      <Button size="sm" variant="ghost" aria-label="Dismiss the kept setup note" onClick={() => { dismissed = s.rev; redraw((n) => n + 1); }}>Dismiss</Button>
    </div>
  );
}

export function SetupCard({ s }: { s: SetupReady }) {
  return (
    <dl className="cols-card" aria-label="Setup">
      {s.card.map((r) => (
        <div className="row" key={r.label}>
          <dt className="k">{r.label}</dt>
          <dd className="v" dangerouslySetInnerHTML={{ __html: r.html }} />
        </div>
      ))}
    </dl>
  );
}

/** The toolbar's actions: pair the leftovers by their values; save, load or reset the mapping. */
function ColumnsActions({ s, c }: { s: SetupReady; c: ColumnCalls }) {
  const matching = c.pending === "/match";
  return (
    <>
      <Button variant="dark" disabled={!s.can_match || c.busy} onClick={() => c.call("/match")}
              title={s.can_match ? "Reads a sample of both files and pairs the unpaired columns that hold the same values, whatever they are called."
                                 : "Every column has a partner on the other side, or one side has none left over."}>
        {matching ? "Comparing the values…" : "Match by data"}
      </Button>
      <MenuButton className="btn" label="Mapping" group="Mapping">
        <a className="btn" href="/api/setup/mapping" download="mapping.json">Save mapping</a>
        <label className="btn cols-file">
          Load mapping…
          <input type="file" aria-label="Load mapping" accept=".json,application/json" disabled={c.busy}
                 onChange={async (e) => { const f = e.target.files?.[0]; if (f) c.call("/mapping", "POST", { text: await f.text() }); e.target.value = ""; }} />
        </label>
        <Button disabled={c.busy} onClick={() => c.call("/reset")}>Reset to name matches</Button>
      </MenuButton>
    </>
  );
}

/** Search, the filter chips with their counts, then the actions. The search waits 150 ms after typing. */
function Toolbar({ s, c, p, autoChip, adding, setAdding, addId }: {
  s: SetupReady; c: ColumnCalls; p: Picked; autoChip: boolean; adding: boolean; setAdding: (b: boolean) => void; addId: string;
}) {
  const v = useColumnView();
  const [q, setQ] = useState(v.search);
  useEffect(() => setQ(v.search), [v.search]);
  useEffect(() => {
    if (q === v.search) return;
    const t = setTimeout(() => setColumnView({ search: q }), 150);
    return () => clearTimeout(t);
  }, [q]);    // only typing starts the wait; a search set from outside is taken above
  const chips: [ColumnFilter, string][] = [["all", "All"], ["keys", "Keys"], ["decide", "Needs a decision"], ["one", "Only in one side"]];
  if (autoChip) chips.push(["auto", "Changed by Auto"]);
  return (
    <div className="cols-toolbar">
      <label className="cols-search">
        <Icon name="search" />
        <span className="sr-only">Search columns</span>
        <input type="search" value={q} placeholder={`Search ${num(s.rows.length)} columns`} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="cols-chips" role="group" aria-label="Show columns">
        {chips.map(([f, label]) => (
          <button key={f} type="button" className={f === "decide" ? "fchip cols-chip warn" : "fchip cols-chip"} aria-pressed={v.filter === f}
                  onClick={() => setColumnView({ filter: f })}>
            {f === "decide" && <i className="cols-chip-dot" aria-hidden="true" />}{label} <span className="c">{num(p.counts[f])}</span>
          </button>
        ))}
      </div>
      <div className="cols-acts">
        <ColumnsActions s={s} c={c} />
        <Button id={addId} icon="plus" aria-pressed={adding} disabled={c.busy} onClick={() => setAdding(!adding)}>Add a column</Button>
      </div>
    </div>
  );
}

/** What Match by data found: the pairs it would make, to apply or dismiss. */
function DataMatch({ s, c }: { s: SetupReady; c: ColumnCalls }) {
  const dm = s.data_match;
  if (!dm) return null;
  return (
    <div className="panel cols-match" role="region" aria-label="Match by data result">
      <div className="panel-head">
        <h3>Match by data</h3>
        <span className="sub">{dm.pairs
          ? `${dm.pairs} pair(s) of columns hold the same values.`
          : "No unpaired column on one side holds the same values as one on the other - they look like genuinely different fields."}</span>
        <div className="actions">
          {dm.pairs > 0 && <Button variant="primary" size="sm" icon="check" disabled={c.busy} onClick={() => c.call("/match/apply")}>Apply these pairs</Button>}
          <Button size="sm" disabled={c.busy} onClick={() => c.call("/match", "DELETE")}>Dismiss</Button>
        </div>
      </div>
      {dm.pairs > 0 && <FrameTable label="Match by data" frame={dm} />}
    </div>
  );
}

const EMPTY: Record<ColumnFilter, string> = {
  all: "No columns to show.", keys: "No column is a key yet.", decide: "No columns need a decision.",
  one: "No column is only in one side.", auto: "Auto changed no column in this table.",
};

/** The panel foot: Showing 10 of 64 · Show all · Key emp_id · Compare 5 columns · Skip 2 one-sided · Summary. */
function Foot({ s, p, open, toggle }: { s: SetupReady; p: Picked; open: boolean; toggle: () => void }) {
  const v = useColumnView();
  const skippedPairs = s.rows.filter((r) => r["A column"] && r["B column"] && !r.Key && !r.Compare).length;
  const oneSided = s.only_a.length + s.only_b.length;
  const skip = [oneSided && `${num(oneSided)} one-sided`, skippedPairs && `${num(skippedPairs)} not compared`].filter(Boolean).join(", ");
  const narrowed = v.filter !== "all" || !!v.search.trim();
  return (
    <div className="panel-foot cols-foot">
      <span className="cols-shown">{narrowed ? `${num(p.matches)} of ${num(p.total)} match` : `Showing ${num(p.order.length)} of ${num(p.total)}`}</span>
      {p.expandable && (
        <button type="button" className="link-btn" aria-expanded={v.showAll} onClick={() => setColumnView({ showAll: !v.showAll })}>
          {v.showAll ? `Show the first ${p.limit}` : `Show all ${num(p.total)}`}
        </button>
      )}
      {s.keys.length
        ? <span><strong>Key</strong> <code>{s.keys.join(" + ")}</code></span>
        : <span className="cols-nokey"><span className="chip warn">Key: none</span>
            <button type="button" className="link-btn" onClick={() => goToSection("rows")}>Pick a key</button></span>}
      <span><strong>Compare</strong> {num(s.compare.length)} {s.compare.length === 1 ? "column" : "columns"}</span>
      {skip && <span><strong>Skip</strong> {skip}</span>}
      <span className="grow" />
      <button type="button" className="link-btn" aria-expanded={open} onClick={toggle}>
        Summary<Icon name="chevron" size="sm" />
      </button>
    </div>
  );
}

/** The Columns section's body for a loaded pair: toolbar, panels and notes under it, the table, its foot. */
export function ColumnsBox({ s, c }: { s: SetupReady; c: ColumnCalls }) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const addId = useId();
  const v = useColumnView();
  const ways = usePossibleTypes(JSON.stringify(s.columns)).data;
  const auto = useCompareNow().data?.auto;
  const changed = auto?.types_changed ?? [];
  const autoChip = changed.length > 0 || (auto?.steps_added ?? 0) > 0;
  const view = autoChip || v.filter !== "auto" ? v : { ...v, filter: "all" as const };
  const p = pickRows(s, ways, autoRows(s, changed), view);
  const q = view.search.trim();
  return (
    <>
      <Toolbar s={s} c={c} p={p} autoChip={autoChip} adding={adding} setAdding={setAdding} addId={addId} />
      {adding && <AddColumn s={s} onClose={() => { setAdding(false); document.getElementById(addId)?.focus(); }} />}
      <AddedColumns s={s} />
      <KeptNote s={s} />
      {!s.specs.length && (
        <Callout tone="warn" icon="swap">Nothing is paired yet - pick a counterpart for at least one column in the table.</Callout>
      )}
      {s.said.map((n, i) => <ToneNote key={i} tone={n.tone}>{marks(n.text)}</ToneNote>)}
      {s.duplicates.length > 0 && <ErrorNote>{marks(`Common name used more than once: **${s.duplicates.join(", ")}**`)}</ErrorNote>}
      {c.err && <ErrorNote role="alert">{c.err}</ErrorNote>}
      <DataMatch s={s} c={c} />
      <div className="panel cols-panel">
        <ColumnTable s={s} busy={c.busy} edit={c.edit} setRole={c.setRole} order={p.order} byName={view.order === "name"}
                     ways={ways} autoTypes={new Set(changed.map((x) => x.column))} />
        {!p.order.length && (
          <p className="cols-empty">
            {q ? <>No column matches “{q}”. <LinkButton onClick={() => setColumnView({ search: "" })}>Clear search</LinkButton></> : EMPTY[view.filter]}
          </p>
        )}
        <Foot s={s} p={p} open={open} toggle={() => setOpen(!open)} />
        {open && (
          <div className="cols-summary">
            <SetupCard s={s} />
            <div className="chips" aria-label="Columns at a glance">
              {s.chips.map((x, i) => <span key={i} className={x.cls === "key" ? "chip key" : x.cls === "off" ? "chip neg" : "chip"}>{x.text}</span>)}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
