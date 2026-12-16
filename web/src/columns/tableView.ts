// web/src/columns/tableView.ts - how the column table is shown: filter chip, order, search, show all.
// A module store like shell/view.ts, so the Auto panel can press a chip; and the rules that decide
// which rows show, in which order, and which need a decision (worked out here, no fetching).
import { useSyncExternalStore } from "react";
import type { PossibleType, PossibleTypes, Row, SetupReady } from "../setup/api";
import { paired } from "./pairing";

export type ColumnFilter = "all" | "keys" | "decide" | "one" | "auto";
export type ColumnOrder = "keys" | "file" | "name";
export type ColumnView = { filter: ColumnFilter; order: ColumnOrder; search: string; showAll: boolean };

/** The default view's length; more keys than this all show. */
export const FIRST = 10;

let state: ColumnView = { filter: "all", order: "keys", search: "", showAll: false };
const subs = new Set<() => void>();

export function setColumnView(patch: Partial<ColumnView>) {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
}

export function useColumnView(): ColumnView {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => state);
}

/** The other ways a pair's values could be read (the could-be chip); none when text alone is offered. */
export function couldBeWays(row: Row, ways: PossibleTypes | undefined): PossibleType[] {
  const a = ways?.A?.[row["A column"]] ?? [], b = ways?.B?.[row["B column"]] ?? [];
  const list = [...new Map([...a, ...b].map((w) => [w.label, w])).values()].filter((w) => w.format || w.type !== row.Type);
  return !list.length || (list.length === 1 && list[0].type === "text") ? [] : list;
}

/** Why a row needs a decision, in the order checked; "" when it does not. */
export function needsDecision(row: Row, ways: PossibleTypes | undefined): "" | "one-sided" | "matched" | "type" {
  if (!row["A column"] || !row["B column"]) return "one-sided";
  if (!["name", "you"].includes(row["Matched by"])) return "matched";     // a pair picked by hand is decided
  return couldBeWays(row, ways).length ? "type" : "";
}

export const DECISION_TITLE = { "one-sided": "One-sided", matched: "Matched by data - check the pair", type: "The type is uncertain" } as const;

/** The rows Auto changed: a type it set, or a pair with steps (Auto's steps are counted, not named). */
export function autoRows(s: SetupReady, typesChanged: { column: string }[] | undefined): Set<number> {
  const names = new Set((typesChanged ?? []).map((t) => t.column));
  const stepped = new Set(s.specs.filter((sp) => sp.a_steps.length || sp.b_steps.length).map((sp) => sp.canon));
  const out = new Set<number>();
  s.rows.forEach((r, i) => {
    if ([r["Common name"], r["A column"], r["B column"]].some((n) => n && names.has(n)) || (paired(r) && stepped.has(r["Common name"]))) out.add(i);
  });
  return out;
}

export type Picked = {
  order: number[];             // indexes into s.rows, in display order
  total: number;               // every row
  matches: number;             // rows the search and chip let through
  limit: number;               // the default view's length
  expandable: boolean;         // the default view has more rows than its length: Show all applies
  counts: Record<ColumnFilter, number>;
};

/** The rows to draw for a view: narrowed by the chip and the search, ordered, capped in the default view. */
export function pickRows(s: SetupReady, ways: PossibleTypes | undefined, auto: Set<number>, v: ColumnView): Picked {
  const why = s.rows.map((r) => needsDecision(r, ways));
  const test: Record<ColumnFilter, (i: number) => boolean> = {
    all: () => true, keys: (i) => s.rows[i].Key, decide: (i) => !!why[i], one: (i) => !paired(s.rows[i]), auto: (i) => auto.has(i),
  };
  const all = s.rows.map((_, i) => i);
  const counts = Object.fromEntries((Object.keys(test) as ColumnFilter[]).map((f) => [f, all.filter(test[f]).length])) as Record<ColumnFilter, number>;
  const q = v.search.trim().toLowerCase();
  const hit = (r: Row) => [r["A column"], r["B column"], r["Common name"]].some((n) => n.toLowerCase().includes(q));
  const shown = all.filter((i) => test[v.filter](i) && (!q || hit(s.rows[i])));
  const rank = (i: number) => (s.rows[i].Key ? 0 : why[i] ? 1 : 2);
  const left = (i: number) => (s.rows[i]["A column"] || s.rows[i]["B column"]).toLowerCase();
  if (v.order === "keys") shown.sort((x, y) => rank(x) - rank(y) || x - y);
  if (v.order === "name") shown.sort((x, y) => left(x).localeCompare(left(y)) || x - y);
  const limit = Math.max(FIRST, counts.keys);
  const expandable = v.filter === "all" && !q && shown.length > limit;
  return { order: expandable && !v.showAll ? shown.slice(0, limit) : shown, total: all.length, matches: shown.length, limit, expandable, counts };
}
