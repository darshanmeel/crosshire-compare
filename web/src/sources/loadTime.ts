// web/src/sources/loadTime.ts - how long each side's last Load took, for the card's "Loaded · 0.3s".
// The API does not keep it, so the page times its own Load; a side loaded some other way (the example,
// a config) shows plain "Loaded". Kept outside React so it survives the Compare | Profiling switch.
import { useSyncExternalStore } from "react";
import type { SideView, Tag } from "./types";

const times = new Map<Tag, { sig: string; secs: number; asked: string }>();
const sigOf = (v: SideView) => `${v.origin}|${v.label}|${v.rows}|${v.columns.join(",")}`;

/** asked: what the Load sent (its JSON, the name left out) - so the card can tell when the choices changed since. */
export function noteLoadTime(tag: Tag, v: SideView, secs: number, asked = "") { times.set(tag, { sig: sigOf(v), secs, asked }); }

/** True when this page loaded the side and the choices now differ from what that Load sent. */
export function changedSinceLoad(tag: Tag, v: SideView | undefined, asked: string): boolean {
  const t = times.get(tag);
  return !!(v?.loaded && t && t.sig === sigOf(v) && t.asked && t.asked !== asked);
}

const uncut = (asked: string) => JSON.stringify({ ...JSON.parse(asked), where: "", order_by: [], desc: false, limit: 0, snapshot: false });

/** True when the file picked (path, sheet, lines skipped...) is not the one this page loaded - the cut left out. */
export function pickChangedSinceLoad(tag: Tag, v: SideView | undefined, asked: string): boolean {
  const t = times.get(tag);
  return !!(v?.loaded && t && t.sig === sigOf(v) && t.asked && uncut(t.asked) !== uncut(asked));
}

/** The seconds the Load that read this very side took, or null when this page did not time it. */
export function loadTime(tag: Tag, v?: SideView): number | null {
  const t = times.get(tag);
  return v?.loaded && t && t.sig === sigOf(v) ? t.secs : null;
}

export function resetLoadTimes() { times.clear(); status = {}; emit(); }

/** Each card's Load as it goes - "loading" or "error" - for the Sources disclosure's answer line. */
export type LoadStatus = "loading" | "error" | "";
let status: Partial<Record<Tag, LoadStatus>> = {};
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function setLoadStatus(tag: Tag, s: LoadStatus) {
  if ((status[tag] ?? "") === s) return;
  status = { ...status, [tag]: s };
  emit();
}

export function useLoadStatus(): Partial<Record<Tag, LoadStatus>> {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => status);
}

/** 0.3s, 59.9s, then 1m 00s: rounded first, so 59.97 is not "60.0s" and 119.6 is not "1m 60s". */
export const secs = (s: number) => { const r = Math.round(s); return s < 59.95 ? `${s.toFixed(1)}s` : `${Math.floor(r / 60)}m ${String(r % 60).padStart(2, "0")}s`; };
