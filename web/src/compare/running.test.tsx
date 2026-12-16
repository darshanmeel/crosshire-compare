// web/src/compare/running.test.tsx - the running panel (SPEC §07), the Compare bar and Re-run on every change.
import { render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import type { LogEntry } from "../api/client";
import { compareState, setup } from "../setup/testkit";
import { CompareRail } from "../shell/StepRail";
import { getView, resetView, setView, toggleLog } from "../shell/view";
import { body, json, mount, view, type Call } from "../sources/testkit";
import { AutoRerun } from "./AutoRerun";
import { CompareBar, NO_KEY_HASH, NOTHING_PAIRED } from "./CompareBar";
import { RunningPanel } from "./RunningPanel";
import type { EngineView } from "../shell/EngineLimits";
import { isSpaceError, type CompareState, type RunView } from "./types";
import { useCompareFreshness } from "./useCompare";

const RUN: RunView = {
  id: "r1", at: "10:00:00", pair: "HR_compare_PR", mode: "key", names: ["HR", "PR"], keys: ["emp_id"],
  columns: ["salary"], matched: 2960, diff_rows: 12, stale: false,
  verdict: { tone: "warn", word: "Small differences", when: "1.2s at 10:00:00", segments: [] },
};

const ENGINE: EngineView = {
  memory: "2GB", memory_from: "default", disk: "20GB", disk_from: "default", machine_memory: 16 * 2 ** 30,
  default_memory: "2GB", default_disk: "20GB", work_dir: "D:\\data\\crosshire-work", work_dir_from: "saved",
  default_work_dir: "C:\\tmp\\crosshire", work_free: 211.6 * 2 ** 30,
};
const LINE = "2 columns · key emp_id · tolerance 0 · case exact · trim on · DuckDB 2GB · spill 20GB · crosshire-work · 211.6 GiB free";
const SPACE = "The comparison failed: DuckDB ran out of disk space while spilling to the work folder D:\\w (0.1 GiB free, spill limit 20GB). Free space on that drive, or set Work folder to a bigger drive in Run settings.";

/** The bar's settings line, read whole (the work folder sits in its own span, for its title). */
const barLine = (text: string | RegExp) => screen.findByText((_, el) =>
  !!el?.classList.contains("help") && (typeof text === "string" ? el.textContent === text : text.test(el.textContent ?? "")));

const entry = (over: Partial<LogEntry> = {}): LogEntry => ({
  id: "e1", at: "10:00:00", kind: "Auto", label: "Auto - figuring it all out…", state: "running", seconds: null,
  lines: [], page: "Compare", ...over,
});

type Handler = (url: string, init?: RequestInit) => unknown;
type Reply = { status: number; body: unknown };

function mock(routes: Record<string, Handler>, calls: Call[] = []) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    const hit = Object.keys(routes).find((k) => url === k || url.startsWith(k + "?"));
    if (hit) {
      const r = routes[hit](url, init);
      if (r && typeof r === "object" && "status" in (r as Reply)) return json((r as Reply).body, (r as Reply).status);
      return json(r);
    }
    if (url === "/api/sources") return json(body());
    if (url === "/api/log") return json({ entries: [], last: {} });
    if (url === "/api/setup") return json(setup());
    if (url === "/api/engine") return json(ENGINE);
    return json({ detail: "not here" }, 404);
  });
}

const posts = (calls: Call[], url: string) => calls.filter(([u, i]) => u === url && i?.method === "POST");

// ---- RunningPanel

test("while Auto runs, the panel lists each reported line as done and the newest as running", async () => {
  const lines = ["Pairing columns by name…", "Pairing 2 × 2 leftover columns by their values…"];
  vi.stubGlobal("fetch", mock({
    "/api/compare": () => compareState({ busy: true }),
    "/api/log": () => ({ entries: [entry({ lines })], last: {} }),
  }));
  mount(<RunningPanel />);
  const panel = await screen.findByRole("region", { name: "Progress" });
  expect(within(panel).getByRole("heading", { name: "Working it out…" })).toBeInTheDocument();
  expect(within(panel).getByRole("status")).toHaveTextContent(lines[1]);
  expect(within(panel).getByText(/step 2 ·/)).toBeInTheDocument();
  expect(within(panel).queryByText(/ of /)).toBeNull();                  // the job does not say how many steps
  const items = within(panel).getAllByRole("listitem");
  expect(items).toHaveLength(2);                                          // no invented todo steps
  expect(items[0]).toHaveClass("done");
  expect(items[0]).toHaveTextContent("Done: Pairing columns by name…");
  expect(items[1]).toHaveClass("run");
  expect(items[1]).toHaveTextContent("running");
  expect(panel.querySelector(".progress.indeterminate")).not.toBeNull();
  expect(within(panel).queryByRole("button")).toBeNull();                 // not stoppable: no Stop
});

test("a stoppable job has Stop: it posts the stop and then reads Stopping…", async () => {
  const calls: Call[] = [];
  let stopping = false;
  vi.stubGlobal("fetch", mock({
    "/api/compare": () => compareState({ busy: true }),
    "/api/log": () => ({ entries: [entry({ stoppable: true, stopping, lines: ["Finding the key…"] })], last: {} }),
    "/api/jobs/e1/stop": () => { stopping = true; return entry({ stoppable: true, stopping: true }); },
  }, calls));
  mount(<RunningPanel />);
  await userEvent.click(await screen.findByRole("button", { name: "Stop Auto" }));
  expect(posts(calls, "/api/jobs/e1/stop")).toHaveLength(1);
  await waitFor(() => expect(screen.getByRole("button", { name: "Stop Auto" })).toBeDisabled());
  expect(screen.getByRole("button", { name: "Stop Auto" })).toHaveTextContent("Stopping…");
});

test("the elapsed time counts up on the page", async () => {
  vi.stubGlobal("fetch", mock({
    "/api/compare": () => compareState({ busy: true }),
    "/api/log": () => ({ entries: [entry({ id: "tick", kind: "Compare", lines: ["Reading HR…"] })], last: {} }),
  }));
  mount(<RunningPanel />);
  const secs = await screen.findByText(/^\d+\.\ds$/);
  const first = parseFloat(secs.textContent!);
  await waitFor(() => expect(parseFloat(screen.getByText(/^\d+\.\ds$/).textContent!)).toBeGreaterThan(first), { timeout: 1500 });
});

test("before the job says anything, its label stands in for the current line", async () => {
  vi.stubGlobal("fetch", mock({
    "/api/compare": () => compareState({ busy: true }),
    "/api/log": () => ({ entries: [entry({ kind: "Config", label: "Running config.json…" })], last: {} }),
  }));
  mount(<RunningPanel />);
  const panel = await screen.findByRole("region", { name: "Progress" });
  expect(within(panel).getByRole("status")).toHaveTextContent("Running config.json…");
  expect(within(panel).getAllByText("Running config.json…")).toHaveLength(1);     // said once, in the head
  expect(within(panel).queryByRole("list")).toBeNull();
  expect(within(panel).queryByText(/step/)).toBeNull();
});

test("the panel is not shown when nothing runs, or only a Key search or Profile runs", async () => {
  vi.stubGlobal("fetch", mock({
    "/api/compare": () => compareState({ busy: true }),
    "/api/log": () => ({ entries: [entry({ kind: "Key", lines: ["Finding the key…"] })], last: {} }),
  }));
  mount(<RunningPanel />);
  await new Promise((r) => setTimeout(r, 100));
  expect(screen.queryByRole("region", { name: "Progress" })).toBeNull();
});

test("the panel goes once the compare state is no longer busy", async () => {
  vi.stubGlobal("fetch", mock({
    "/api/compare": () => compareState({ busy: false }),
    "/api/log": () => ({ entries: [entry({ lines: ["x"] })], last: {} }),
  }));
  mount(<RunningPanel />);
  await new Promise((r) => setTimeout(r, 100));
  expect(screen.queryByRole("region", { name: "Progress" })).toBeNull();
});

// ---- CompareBar

test("the Compare bar names both sides, says what it compares, and starts a run", async () => {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", mock({
    "/api/compare": (_u, init) => (init?.method === "POST" ? { id: "j1", state: "running" } : compareState({ run: RUN })),
    "/api/setup": () => setup({ keys: ["emp_id"] }),
  }, calls));
  mount(<CompareBar />);
  const go = await screen.findByRole("button", { name: "Compare HR against PR" });
  expect(await barLine(LINE)).toBeInTheDocument();
  await userEvent.click(go);
  await waitFor(() => expect(posts(calls, "/api/compare")).toHaveLength(1));
  const [, init] = posts(calls, "/api/compare")[0];
  expect(init!.body).toBeUndefined();
  expect((init!.headers as Record<string, string>)["X-Compare"]).toBe("1");
});

test("with no key Pick a key comes first, Compare stays one click away, and the line says what hashing does", async () => {
  vi.stubGlobal("fetch", mock({ "/api/compare": () => compareState({ stale: true, run: { ...RUN, stale: true } }) }));
  mount(<CompareBar />);
  const pick = await screen.findByRole("button", { name: "Pick a key before comparing" });
  expect(pick).toHaveClass("primary");
  expect(screen.getByRole("button", { name: "Compare HR against PR" })).not.toHaveClass("primary");
  expect(await barLine(`${NO_KEY_HASH} · 2 columns · tolerance 0 · case exact · trim on · DuckDB 2GB · spill 20GB · crosshire-work · 211.6 GiB free`)).toBeInTheDocument();
  await userEvent.click(pick);
  expect(getView()).toMatchObject({ view: "setup", anchor: "rows-key" });
});

test("a pair's own tolerance is counted on the line", async () => {
  const s = setup({ keys: ["emp_id"] });
  vi.stubGlobal("fetch", mock({ "/api/compare": () => compareState({ run: RUN }),
    "/api/setup": () => ({ ...s, specs: s.specs.map((sp, i) => (i === 1 ? { ...sp, tolerance: 0.01, rel_tolerance: null } : sp)) }) }));
  mount(<CompareBar />);
  expect(await barLine(/trim on · 1 column with their own tolerance · DuckDB/)).toBeInTheDocument();
});

test("while the table is built the button waits and says so", async () => {
  vi.stubGlobal("fetch", mock({ "/api/compare": () => compareState({ gate: "build" }) }));
  mount(<CompareBar />);
  expect(await screen.findByRole("button", { name: "Compare HR against PR" })).toBeDisabled();
  expect(screen.getByText("Pairing the columns…")).toBeInTheDocument();
});

test("nothing paired: the button is disabled and says why", async () => {
  vi.stubGlobal("fetch", mock({ "/api/compare": () => compareState({ gate: "pair" }) }));
  mount(<CompareBar />);
  const go = await screen.findByRole("button", { name: "Compare HR against PR" });
  expect(go).toBeDisabled();
  expect(go).toHaveAccessibleDescription(NOTHING_PAIRED);
});

test("no column ticked: the button is disabled and says to tick Compare", async () => {
  vi.stubGlobal("fetch", mock({ "/api/compare": () => compareState({ gate: "tick" }) }));
  mount(<CompareBar />);
  const go = await screen.findByRole("button", { name: "Compare HR against PR" });
  expect(go).toBeDisabled();
  expect(go).toHaveAccessibleDescription(/on at least one column in the table/);
});

test("nothing loaded: no bar", async () => {
  vi.stubGlobal("fetch", mock({ "/api/compare": () => compareState({ gate: "load" }) }));
  mount(<CompareBar />);
  await new Promise((r) => setTimeout(r, 100));
  expect(screen.queryByRole("button")).toBeNull();
});

test("busy: the foot's Compare hides - the rail says Comparing - and its line, notes and Run settings stay", async () => {
  vi.stubGlobal("fetch", mock({ "/api/compare": () => compareState({ busy: true, said: [{ tone: "info", text: "A note" }] }) }));
  mount(<CompareBar />);
  expect(await screen.findByText("A note")).toBeInTheDocument();
  expect(await barLine(/DuckDB 2GB · spill 20GB/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Compare / })).toBeNull();
  expect(screen.getByRole("button", { name: "Open Run settings" })).toBeInTheDocument();
});

test("the work folder shows its last segment, the full path in its title", async () => {
  vi.stubGlobal("fetch", mock({ "/api/compare": () => compareState() }));
  mount(<CompareBar />);
  const folder = await screen.findByText("crosshire-work · 211.6 GiB free");
  expect(folder).toHaveAttribute("title", ENGINE.work_dir);
});

test("Run settings opens the setup's Run settings disclosure; on the Rows page its card", async () => {
  vi.stubGlobal("fetch", mock({ "/api/compare": () => compareState() }));
  resetView();
  setView({ view: "results" });
  mount(<CompareBar />);
  const open = await screen.findByRole("button", { name: "Open Run settings" });
  expect(open).toHaveTextContent("Run settings");
  await userEvent.click(open);
  expect(getView()).toMatchObject({ view: "setup", anchor: "run-settings" });
  setView({ view: "rows", anchor: null });
  await userEvent.click(open);
  expect(getView()).toMatchObject({ view: "rows", anchor: "rows-run" });
  resetView();
});

test("an out-of-space note links to the work folder; other notes do not", async () => {
  expect(isSpaceError(SPACE)).toBe(true);
  expect(isSpaceError("The comparison failed: no such column x")).toBe(false);
  vi.stubGlobal("fetch", mock({ "/api/compare": () => compareState({ said: [{ tone: "error", text: SPACE }, { tone: "info", text: "A note" }] }) }));
  resetView();
  mount(<CompareBar />);
  const links = await screen.findAllByRole("button", { name: "Change the work folder" });
  expect(links).toHaveLength(1);
  await userEvent.click(links[0]);
  expect(getView()).toMatchObject({ view: "setup", anchor: "run-settings" });
  resetView();
});

test("a refused press that ran out of space links to the work folder too", async () => {
  vi.stubGlobal("fetch", mock({
    "/api/compare": (_u, init) => (init?.method === "POST" ? { status: 507, body: { detail: SPACE } } : compareState()),
  }));
  mount(<CompareBar />);
  await userEvent.click(await screen.findByRole("button", { name: "Compare HR against PR" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("DuckDB ran out of disk space");
  expect(screen.getByRole("button", { name: "Change the work folder" })).toBeInTheDocument();
});

test("the Log opened from the results keeps the results' rail: Edit setup and Download report", async () => {
  vi.stubGlobal("fetch", mock({
    "/api/compare": () => compareState({ run: RUN }),
    "/api/sources": () => body({ sides: { A: view("A", { loaded: true, rows: 3000 }), B: view("B", { loaded: true, rows: 2985 }), P: view("P") } }),
    "/api/setup/filters": () => ({ rows: [] }),
  }));
  setView({ view: "results" });
  toggleLog();
  mount(<CompareRail />);
  expect(await screen.findByRole("button", { name: "Edit setup" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Download report" })).toHaveAttribute("href", "/api/results/r1/report?download=true");
  expect(screen.getByRole("button", { name: /Results/ })).toHaveAttribute("aria-current", "step");
  toggleLog();
  expect(getView().view).toBe("results");
  resetView();
});

test("a refused press, a filter the engine refused and the engine's notes are shown under the button", async () => {
  vi.stubGlobal("fetch", mock({
    "/api/compare": (_u, init) => (init?.method === "POST" ? { status: 409, body: { detail: "That is running already - wait for it to finish." } }
      : compareState({ filter_error: "The filter on salary is not a number", said: [{ tone: "warning", text: "Read **2** columns as text" }] })),
  }));
  mount(<CompareBar />);
  expect(await screen.findByText("The filter on salary is not a number")).toHaveClass("note", "error");
  expect(screen.getByText("2")).toBeInTheDocument();                       // the note's markup, as spans
  await userEvent.click(screen.getByRole("button", { name: "Compare HR against PR" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("That is running already - wait for it to finish.");
});

// ---- useCompareFreshness: the run's end opens the results (before AutoRerun, whose quiet re-run would keep the setup)

function Fresh() { useCompareFreshness(); return null; }

function mountFresh(states: CompareState[]) {
  let i = 0;
  vi.stubGlobal("fetch", mock({ "/api/compare": () => states[Math.min(i++, states.length - 1)] }));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><Fresh /></QueryClientProvider>);
  return { qc, read: () => waitFor(() => expect(qc.getQueryData(["compare"])).toBeDefined()) };
}

test("a fast run never seen busy still opens the results when its run id comes in", async () => {
  resetView();
  const { qc, read } = mountFresh([compareState(), compareState({ run: RUN })]);
  await read();
  await new Promise((r) => setTimeout(r, 20));
  expect(getView().view).toBe("setup");
  qc.invalidateQueries({ queryKey: ["compare"] });
  await waitFor(() => expect(getView()).toMatchObject({ view: "results", tab: "summary" }));
});

test("a job that ends with an older run held - Auto - stays on the setup", async () => {
  resetView();
  const { qc, read } = mountFresh([compareState({ run: RUN }), compareState({ run: RUN, busy: true }), compareState({ run: RUN })]);
  await read();
  qc.invalidateQueries({ queryKey: ["compare"] });
  await waitFor(() => expect((qc.getQueryData(["compare"]) as CompareState).busy).toBe(true));
  qc.invalidateQueries({ queryKey: ["compare"] });
  await waitFor(() => expect((qc.getQueryData(["compare"]) as CompareState).busy).toBe(false));
  await new Promise((r) => setTimeout(r, 50));
  expect(getView().view).toBe("setup");
});

test("a run seen busy that ends with a new run id opens the results", async () => {
  resetView();
  const { qc, read } = mountFresh([compareState({ run: RUN }), compareState({ run: RUN, busy: true }), compareState({ run: { ...RUN, id: "r2" } })]);
  await read();
  qc.invalidateQueries({ queryKey: ["compare"] });
  await waitFor(() => expect((qc.getQueryData(["compare"]) as CompareState).busy).toBe(true));
  qc.invalidateQueries({ queryKey: ["compare"] });
  await waitFor(() => expect(getView()).toMatchObject({ view: "results", tab: "summary" }));
  resetView();
});

test("a page load with a run already there stays on the setup", async () => {
  resetView();
  const { read } = mountFresh([compareState({ run: RUN })]);
  await read();
  await new Promise((r) => setTimeout(r, 50));
  expect(getView().view).toBe("setup");
});

// ---- AutoRerun

test("with Re-run on every change, a stale run is compared again once per change", async () => {
  const calls: Call[] = [];
  let sig = "s1";
  vi.stubGlobal("fetch", mock({
    "/api/compare": (_u, init) => {
      if (init?.method === "POST") {
        if (posts(calls, "/api/compare").length === 1) sig = "s2";     // the table changed after the first run
        return { id: "j", state: "running" };
      }
      return compareState({ sig, stale: true, run: { ...RUN, stale: true }, settings: { ...compareState().settings, auto_rerun: true } });
    },
  }, calls));
  mount(<AutoRerun />);
  await waitFor(() => expect(posts(calls, "/api/compare")).toHaveLength(2));
  await new Promise((r) => setTimeout(r, 300));
  expect(posts(calls, "/api/compare")).toHaveLength(2);    // still stale (it keeps failing), but not run again
});

test("Re-run on every change waits while off, busy, gated, the filter is refused or its Compare was stopped", async () => {
  for (const over of [{ settings: { ...compareState().settings, auto_rerun: false } }, { busy: true }, { gate: "tick" as const },
                      { filter_error: "bad filter" }, { stopped: true }]) {
    const calls: Call[] = [];
    vi.stubGlobal("fetch", mock({
      "/api/compare": () => compareState({ stale: true, run: { ...RUN, stale: true }, settings: { ...compareState().settings, auto_rerun: true }, ...over }),
    }, calls));
    mount(<AutoRerun />);
    await waitFor(() => expect(calls.some(([u]) => u === "/api/compare")).toBe(true));
    await new Promise((r) => setTimeout(r, 100));
    expect(posts(calls, "/api/compare")).toHaveLength(0);
  }
});
