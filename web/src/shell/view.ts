// web/src/shell/view.ts - which view of a page is on screen, outside React's tree like the forms,
// so a header button, a rail step or a section's link can switch it. Compare: the setup (sources,
// columns, rows), the values editor, the rows editor, the results, the Log or Run from config;
// Profiling: the profile, or one column of it. The drawer (Connections) sits over any of them.
import { useSyncExternalStore } from "react";

export type View = "setup" | "values" | "rows" | "results" | "log" | "config";
export type ResultsTab = "summary" | "columns" | "buckets" | "rows" | "onesided" | "dups" | "aside" | "report" | "downloads";
export type ViewState = {
  view: View; drawer: "connections" | null; tab: ResultsTab; pair: number; column: string | null;
  anchor: string | null;     // a section to open and scroll to once drawn: "sources" | "columns" | "rows" | "run-settings" | "rows-run"
};

const START: ViewState = { view: "setup", drawer: null, tab: "summary", pair: 0, column: null, anchor: null };
let state = START;
const subs = new Set<() => void>();

export function getView(): ViewState { return state; }

export function setView(patch: Partial<ViewState>) {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
}

export function resetView() { setView(START); }

let beforeLog: View = "setup";
/** The header's Log button and the Log's Close: open the Log, or close it back to the view it was opened from. */
export function toggleLog() {
  if (state.view === "log") return setView({ view: beforeLog });
  beforeLog = state.view;
  setView({ view: "log" });
}

/** The view the Log was opened from: the rail keeps its steps and actions while the Log is open. */
export function logOrigin(): View { return beforeLog; }

/** Back to the setup with one section in view: the rail's steps and the editors' Back buttons. */
export function goToSection(anchor: "sources" | "columns" | "rows" | "run-settings") { setView({ view: "setup", anchor }); }

/** The Compare bar's Run settings and "Change the work folder": the Run settings in view, focus on #work-folder.
 * On the Rows page its own Run settings card; anywhere else the setup's Run settings disclosure. */
export function openRunSettings() {
  if (state.view === "rows") setView({ anchor: "rows-run" });
  else setView({ view: "setup", anchor: "run-settings" });
}

export function useView(): ViewState {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => state);
}
