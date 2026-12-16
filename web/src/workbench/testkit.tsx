// web/src/workbench/testkit.tsx - what the workbench tests share (not a test file itself): the Auto
// summary on GET /api/compare, DELETE /api/auto, GET /api/engine, and a fetch stub routed by path.
import { vi } from "vitest";
import type { AutoSummary } from "../compare/types";
import type { EngineView } from "../shell/EngineLimits";
import { compareState, json, type Call } from "../setup/testkit";

export { compareState, json, mount, row, setup, type Call } from "../setup/testkit";

/** What Auto settled on, for HR against PR: key emp_id, unique, two pairs by name, one each side to Skip. */
export function autoSummary(over: Partial<AutoSummary> = {}): AutoSummary {
  return { seconds: 4.2, rev: "1.a", key: ["emp_id"], key_unique: true, duplicate_rows: 0, distinct_a: 3000, distinct_b: 2985,
           pairs: 2, by_name: 2, by_similar: 0, by_data: 0, only_a: 1, only_b: 1,
           types_changed: [{ column: "hire_date", from: "text", to: "date" }], steps_added: 0, ...over };
}

/** GET /api/compare holding an Auto summary. */
export const withAuto = (over: Partial<AutoSummary> = {}) => compareState({ auto: autoSummary(over) });

/** GET /api/engine: 2GB and 20GB, the work folder by default with 128 GiB free. */
export function engine(over: Partial<EngineView> = {}): EngineView {
  return { memory: "2GB", memory_from: "default", disk: "20GB", disk_from: "default", machine_memory: 16 * 2 ** 30,
           default_memory: "2GB", default_disk: "20GB", work_dir: "/data/crosshire-work", work_dir_from: "default",
           default_work_dir: "/data/crosshire-work", work_free: 128 * 2 ** 30, ...over };
}

/** fetch answered per "METHOD /path" or "/path" (GET); DELETE /api/auto answers the state with no summary;
 *  anything else {}. Returns the calls made. */
export function stubApi(routes: Record<string, (init?: RequestInit) => unknown>) {
  const calls: Call[] = [];
  const all: Record<string, (init?: RequestInit) => unknown> = {
    "DELETE /api/auto": () => compareState({ auto: null }), "/api/engine": () => engine(), ...routes };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    const path = url.split("?")[0];
    const f = all[`${init?.method ?? "GET"} ${path}`] ?? all[path];
    return json(f ? f(init) : {});
  }));
  return calls;
}
