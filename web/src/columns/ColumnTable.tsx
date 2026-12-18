// web/src/columns/ColumnTable.tsx - the pairing board (SPEC §04): one row per pair, then the columns one
// side alone has, muted, at the bottom (the server sorts them so). Every control writes one cell of
// the column table (POST /api/setup/cell); the server makes the table whole again and sends it back.
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Editable, PossibleTypes, Row, SetupReady } from "../setup/api";
import { setView } from "../shell/view";
import { Icon } from "../ui/icons";
import { CommitInput, LinkButton, Seg } from "../ui/kit";
import { InlineTransform } from "../values/InlineTransform";
import { caseText, isText, originOf, paired, roleOf, specIndex, stepsLine, type Role } from "./pairing";
import { couldBeWays, DECISION_TITLE, needsDecision } from "./tableView";

/** Past this many rows only the rows in sight are drawn - a pair of wide files has hundreds. */
export const VIRTUAL_FROM = 200;
const ROW_PX = 47;           // 46 px row + its border
const COLS = 8;

const HELP = {
  role: "Key: what identifies a row. Compare: check its values. Skip: leave it out - a column one side alone has is always skipped.",
  type: "The type both sides are converted to before comparing. number: 100.00 = 100 · date: 27/08/2026 = 2026-08-27 · timestamp keeps the time · boolean: 1 = yes = true.",
  steps: "Steps that change a side's values before comparing - open one to edit it.",
  matched: "How the pair was made: by the same name, a similar name, the values (a guess - check it) or by you.",
  case: "Text pairs: ignore or exact case; default follows the Ignore case in values switch.",
};

type Edit = (row: number, column: Editable, value: string | boolean) => void;

/** What DuckDB read a column as and what its values look like - the select's tooltip. */
const sniffed = (detected: string, looks: string) =>
  [detected && `detected ${detected}`, looks && `looks like ${looks}`].filter(Boolean).join(" · ") || undefined;

function ColumnPick({ side, row, i, s, busy, edit }: { side: "A" | "B"; row: Row; i: number; s: SetupReady; busy: boolean; edit: Edit }) {
  const key = side === "A" ? "A column" : "B column";
  const value = row[key];
  const name = side === "A" ? s.names[0] : s.names[1];
  return (
    <select className={value ? `sel ${side.toLowerCase()}` : "sel none"} aria-label={`${name} column, row ${i + 1}`} value={value}
            disabled={busy} title={sniffed(row[`${side} detected`], row[`${side} looks like`])}
            onChange={(e) => edit(i, key, e.target.value)}>
      {["", ...s.columns[side]].map((o) => <option key={o} value={o}>{o || "no partner"}</option>)}
    </select>
  );
}

function Detail({ row, i, s, busy, edit }: { row: Row; i: number; s: SetupReady; busy: boolean; edit: Edit }) {
  const [NA, NB] = s.names;
  const o = originOf(row, s.names);
  const side = (k: "A" | "B", name: string) => row[`${k} column`] && (
    <div className="cols-sniff">
      <span className="lbl">{name}</span>
      <span>detected <code>{row[`${k} detected`] || "-"}</code></span>
      <span title={s.looks_help}>looks like <code>{row[`${k} looks like`] || "-"}</code></span>
    </div>
  );
  return (
    <tr className="cols-detail">
      <td colSpan={COLS}>
        <div className="cols-detail-body">
          <label className="field cols-name">
            <span className="lbl">Common name</span>
            <CommitInput className="in mono" aria-label={`Common name, row ${i + 1}`} value={row["Common name"]} disabled={busy} trim
                         onDone={(v) => edit(i, "Common name", v)} />
          </label>
          {side("A", NA)}
          {side("B", NB)}
          {o.text && <div className="cols-sniff"><span className="lbl">Matched by</span><span className={o.tone || "dim"} title={o.title}>{o.text}</span></div>}
        </div>
      </td>
    </tr>
  );
}

/** Every other way this pair's values could be read, behind one chip: a click reads it so; a date
 *  spelling opens its Values page to name the format. Escape or a click away closes it. */
function CouldBe({ row, i, si, ways, busy, edit, typeRef }: {
  row: Row; i: number; si: number; ways: PossibleTypes | undefined; busy: boolean; edit: Edit; typeRef: RefObject<HTMLSelectElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState({ top: 0, left: 0 });
  const box = useRef<HTMLDivElement>(null), chip = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { const t = e.target as Node; if (!box.current?.contains(t) && !pop.current?.contains(t)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); chip.current?.focus(); } };
    const gone = (e: Event) => { if (!pop.current?.contains(e.target as Node)) setOpen(false); };   // fixed under the chip: a scroll or a new size closes it
    addEventListener("mousedown", away);
    addEventListener("keydown", key);
    addEventListener("scroll", gone, true);
    addEventListener("resize", gone);
    return () => { removeEventListener("mousedown", away); removeEventListener("keydown", key); removeEventListener("scroll", gone, true); removeEventListener("resize", gone); };
  }, [open]);
  // drawn on the page's body (the table's box would cut it), kept inside the window and above the Compare bar:
  // moved left when it would run off the right edge, opened above the chip when there is no room below
  useLayoutEffect(() => {
    const el = pop.current, c = chip.current?.getBoundingClientRect();
    if (!open || !el || !c) return;
    const bar = document.querySelector(".compare-bar")?.getBoundingClientRect();
    const B = (bar && bar.height && bar.top > c.bottom ? bar.top : innerHeight) - 8;
    const r = el.getBoundingClientRect();
    const top = c.bottom + 4 + r.height > B && c.top - 4 - r.height >= 8 ? c.top - 4 - r.height : c.bottom + 4;
    const left = Math.max(8, Math.min(c.left, innerWidth - 8 - r.width));
    if (top !== at.top || left !== at.left) setAt({ top, left });
  }, [open, at]);
  useEffect(() => { if (open) pop.current?.querySelector("button")?.focus(); }, [open]);
  const toggle = () => {
    const r = chip.current?.getBoundingClientRect();
    if (r) setAt({ top: r.bottom + 4, left: r.left });
    setOpen(!open);
  };
  const list = couldBeWays(row, ways);
  if (!list.length) return null;
  const name = row["Common name"];
  return (
    <div className="cols-could" ref={box}>
      <button ref={chip} type="button" className="cols-could-chip" aria-haspopup="dialog" aria-expanded={open} aria-controls={id}
              aria-label={`Types ${name} could be`} onClick={toggle}>
        could be {list.length}<Icon name="chevron" size="sm" />
      </button>
      {open && createPortal(
        <div ref={pop} className="cols-could-pop" id={id} role="dialog" aria-label={`Types ${name} could be`} style={at}>
          {list.map((w) => (
            <button key={w.label} type="button" disabled={busy} aria-label={`Read ${name} as ${w.label}`}
                    title={w.format ? `Reads as ${w.format} - opens this pair's steps to set the format` : `Read as ${w.type}`}
                    onClick={() => {
                      setOpen(false);
                      typeRef.current?.focus();
                      if (w.type !== row.Type) edit(i, "Type", w.type);
                      if (w.format && si >= 0) setView({ view: "values", pair: si });
                    }}>{w.label}</button>
          ))}
        </div>, document.body
      )}
    </div>
  );
}

function PairRow({ row, i, s, busy, edit, setRole, open, toggle, ways, byAuto, editing, onEdit }: {
  row: Row; i: number; s: SetupReady; busy: boolean; edit: Edit; setRole: (i: number, r: Role) => void; open: boolean; toggle: () => void;
  ways: PossibleTypes | undefined; byAuto: boolean; editing: boolean; onEdit: () => void;
}) {
  const typeRef = useRef<HTMLSelectElement>(null);
  const why = needsDecision(row, ways);
  const both = paired(row);
  const si = specIndex(s, row);
  const sp = si >= 0 ? s.specs[si] : undefined;
  const tol = sp?.kind === "number" ? [sp.tolerance != null ? `± ${sp.tolerance}` : "", sp.rel_tolerance != null ? `± ${+(sp.rel_tolerance * 100).toPrecision(12)} %` : ""].filter(Boolean).join(" · ") : "";
  const steps = stepsLine(s.specs[si]);            // as the engine says them: the tooltip and the name
  const words = stepsLine(s.specs[si], true);      // in plain words: what the cell shows
  const role = roleOf(row);
  return (
    <tr className={both ? (role === "key" ? "cols-key" : undefined) : "muted"}>
      <td>
        <Seg mini label={`Role, row ${i + 1}`} value={role} onChange={(v) => setRole(i, v)}
             options={[{ label: "Key", value: "key", disabled: busy || !both }, { label: "Compare", value: "compare", disabled: busy || !both },
                       { label: "Skip", value: "skip", disabled: busy || !both }]} />
        {why && <span className="cols-dot" title={DECISION_TITLE[why]}><i aria-hidden="true" /><span className="sr-only">needs a decision</span></span>}
      </td>
      <td data-label={`${s.names[0]} column`}><ColumnPick side="A" row={row} i={i} s={s} busy={busy} edit={edit} /></td>
      <td className="swap ph-gone"><Icon name="swap" size="sm" /></td>
      <td data-label={`${s.names[1]} column`}><ColumnPick side="B" row={row} i={i} s={s} busy={busy} edit={edit} /></td>
      <td className="cols-readas" data-label="Read as">
        <select ref={typeRef} className="sel type" aria-label={`Type, row ${i + 1}`} value={row.Type} disabled={busy}
                onChange={(e) => edit(i, "Type", e.target.value)}>
          {s.types.map((t) => <option key={t}>{t}</option>)}
        </select>
        {byAuto && <Icon name="sparkle" size="sm" label="Set by Auto" className="icon sm cols-auto" />}
        <CouldBe row={row} i={i} si={si} ways={ways} busy={busy} edit={edit} typeRef={typeRef} />
        {tol && <span className="chip cols-tol" title="Tolerance on this pair">{tol}</span>}
      </td>
      <td className="cols-steps" data-label="Transform">
        {both && si >= 0 && (steps
          ? <button type="button" className="cols-steps-link" title={steps} onClick={onEdit} data-tx={row["Common name"]}
                    aria-expanded={editing} aria-label={`Steps for ${row["Common name"]}: ${steps}`}>{words}</button>
          : <LinkButton className="cols-add" onClick={onEdit} data-tx={row["Common name"]} aria-expanded={editing}
                        aria-label={`Add a step to ${row["Common name"]}`}>+ Add</LinkButton>)}
      </td>
      <td className="dim" data-label="Case">
        {both && isText(row)
          ? <select className={row.Case ? "sel case set" : "sel case"} aria-label={`Case, row ${i + 1}`} value={row.Case} disabled={busy}
                    onChange={(e) => edit(i, "Case", e.target.value)}>
              {s.cases.map((x) => <option key={x} value={x}>{caseText(x, s.settings.ignore_case)}</option>)}
            </select>
          : "—"}
      </td>
      <td className="cols-more-cell">
        <button type="button" className={open ? "cols-more open" : "cols-more"} aria-expanded={open}
                aria-label={`More on row ${i + 1}: common name and detected types`} onClick={toggle}>
          <Icon name="chevron" size="sm" />
        </button>
      </td>
    </tr>
  );
}

/** The scroll box the table lives in: the workbench's right area, or the table's own box. */
const scroller = (el: HTMLElement | null) => (el?.closest<HTMLElement>("#wb-main") ?? el);

/** The pairing board: every column from either file, a row a pair or a column on one side alone.
 *  `order` holds the rows to draw, as indexes into s.rows, so every name keeps the row's own number. */
export function ColumnTable({ s, busy, edit, setRole, order, byName, ways, autoTypes }: {
  s: SetupReady; busy: boolean; edit: Edit; setRole: (i: number, r: Role) => void;
  order: number[]; byName: boolean; ways: PossibleTypes | undefined; autoTypes: Set<string>;
}) {
  const [NA, NB] = s.names;
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);      // the pair whose steps are open under its row
  /** Close the steps panel and give the focus back to its row's Transform button (it may be a new one). */
  const done = () => {
    const was = editing;
    setEditing(null);
    setTimeout(() => [...(box.current?.querySelectorAll<HTMLElement>("[data-tx]") ?? [])].find((b) => b.dataset.tx === was)?.focus());
  };
  const [margin, setMargin] = useState(0);
  const keyOf = (r: Row) => `${r["A column"]}\u0000${r["B column"]}`;
  const virtual = order.length >= VIRTUAL_FROM;
  // the rows start below whatever sits above the table in the shared scroll box, and below the head
  useLayoutEffect(() => {
    const el = box.current, sc = scroller(el);
    if (!virtual || !el || !sc) return;
    const head = el.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    const m = (sc === el ? 0 : el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop) + head;
    if (Math.abs(m - margin) > 1) setMargin(m);
  });
  const v = useVirtualizer({ count: order.length, getScrollElement: () => scroller(box.current), estimateSize: () => ROW_PX,
                             overscan: 12, enabled: virtual, scrollMargin: margin });
  const items = virtual ? v.getVirtualItems() : null;
  const shown = items ? items.map((it) => it.index) : order.map((_, n) => n);
  const top = items?.length ? items[0].start - margin : 0;
  const bottom = items?.length ? v.getTotalSize() - (items[items.length - 1].end - margin) : 0;
  return (
    <div className="tblwrap cols-wrap" ref={box} aria-busy={busy}>
      <table className="tbl cols-tbl cards" aria-label="Column table">
        <thead><tr>
          <th className="w-role" title={HELP.role}>Role</th>
          <th className="w-col" aria-sort={byName ? "ascending" : undefined}><span className="sw a" />{NA} column</th>
          <th className="w-swap"><span className="sr-only">pairs with</span></th>
          <th className="w-col"><span className="sw b" />{NB} column</th>
          <th className="w-type" title={HELP.type}>Read as</th>
          <th className="w-steps" title={HELP.steps}>Transform</th>
          <th className="w-case" title={HELP.case}>Case</th>
          <th className="w-more"><span className="sr-only">More</span></th>
        </tr></thead>
        {top > 0 && <tbody><tr style={{ height: top }} /></tbody>}
        {shown.map((n) => {
          const i = order[n];
          const row = s.rows[i];
          const k = keyOf(row);
          const isOpen = open.has(k);
          const toggle = () => setOpen((o) => { const x = new Set(o); if (x.has(k)) x.delete(k); else x.add(k); return x; });
          const byAuto = autoTypes.has(row["Common name"]) || autoTypes.has(row["A column"]) || autoTypes.has(row["B column"]);
          const canon = row["Common name"], si = specIndex(s, row);
          return (
            <tbody key={k + i} data-index={n} ref={virtual ? v.measureElement : undefined}>
              <PairRow row={row} i={i} s={s} busy={busy} edit={edit} setRole={setRole} open={isOpen} toggle={toggle} ways={ways} byAuto={byAuto}
                       editing={editing === canon} onEdit={() => (editing === canon ? done() : setEditing(canon))} />
              {isOpen && <Detail row={row} i={i} s={s} busy={busy} edit={edit} />}
              {editing === canon && si >= 0 && (
                <tr className="cols-tx"><td colSpan={COLS}><InlineTransform s={s} pair={si} onClose={done} /></td></tr>
              )}
            </tbody>
          );
        })}
        {bottom > 0 && <tbody><tr style={{ height: bottom }} /></tbody>}
      </table>
    </div>
  );
}
