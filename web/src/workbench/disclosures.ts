// web/src/workbench/disclosures.ts - which of the setup's three disclosures are open, kept for the
// session outside React's tree (like the view), so a rail step or the Auto panel can open one.
import { useSyncExternalStore } from "react";

export type DisclosureName = "sources" | "rows" | "values" | "run-settings";

const START: Record<DisclosureName, boolean> = { sources: true, rows: false, values: false, "run-settings": false };
let open = START;
const subs = new Set<() => void>();

export function setOpen(name: DisclosureName, on: boolean) {
  if (open[name] === on) return;
  open = { ...open, [name]: on };
  subs.forEach((f) => f());
}

export function resetDisclosures() { open = START; subs.forEach((f) => f()); }

export function useOpen(name: DisclosureName): boolean {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => open[name]);
}
