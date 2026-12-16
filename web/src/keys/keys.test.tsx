// web/src/keys/keys.test.tsx - the rows page and Edit rows on the setup's Rows disclosure.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, vi } from "vitest";
import { KeyBox } from "./KeyBox";
import { ProfileBox, setFreqPicks } from "./ProfileBox";
import { RowsToReadCard } from "./RowsToReadCard";
import { BucketCard } from "./BucketCard";
import { RunSettingsCard } from "./RunSettingsCard";
import { RowsEditor } from "./RowsEditor";
import type { KeysView, SetupReady } from "../setup/api";
import { compareState, json, mount, row, setup, type Call } from "../setup/testkit";
import { getForm, setForm } from "../sources/formStore";
import { body, view } from "../sources/testkit";
import { blankForm, type SideView, type SourcesBody } from "../sources/types";
import { usePick } from "../results/pickStore";
import { getView, resetView } from "../shell/view";
import { useAnchor } from "../workbench/anchor";
import { RowsDisclosure } from "../workbench/RowsDisclosure";
import { engine } from "../workbench/testkit";

beforeEach(() => { setFreqPicks(null); });

const KEYS: KeysView = {
  keys: [], mode: "hash", nokey_mode: "hash",
  nokey_modes: { hash: "match identical rows by hashing the compared columns", position: "pair by position - line 1 against line 1" },
  tips: ["**Suggest keys** tries single columns"], nokey_tips: ["**hash** - rows identical"],
  suggestions: null, report: null, formats: [], error: "",
};
const KEYED: SetupReady = setup({
  keys: ["emp_id"], compare: ["salary"],
  rows: [row("emp_id", "EmployeeId", { "Common name": "emp_id", Key: true, Compare: false }), row("salary", "Salary", { Type: "number" }),
         row("department", ""), row("", "Dept")],
});
const entry = (id: string, state: string, label: string, kind = "Key search") =>
  ({ id, at: "10:00:00", kind, label, state, seconds: null, lines: ["Measuring every column of HR…"], page: "Compare" });
const side = (tag: "A" | "B", over: Partial<SideView> = {}): SideView => view(tag, {
  loaded: true, name: tag === "A" ? "HR" : "PR", rows: tag === "A" ? 3000 : 2985,
  columns: tag === "A" ? ["emp_id", "salary", "department"] : ["EmployeeId", "Salary", "Dept"], snapshot: true, ...over });
const SOURCES = (over: Partial<SourcesBody["sides"]> = {}): SourcesBody => body({
  sides: { A: side("A"), B: side("B"), P: { ...side("A"), tag: "P", loaded: false }, ...over },
  quick_ops: ["=", "!=", "is null"], name_help: { side: "", table: "" }, upload_types: [] });
const ENGINE = engine();
/** useAnchor is mounted once in App; the tests that follow an anchor mount it beside the page. */
function Anchor() { useAnchor(); return null; }
const FILTERS = { rows: [], rev: "0", columns: ["emp_id", "salary"], apply_to: ["Both", "HR", "PR"], ops: ["="], types: ["auto"], error: "" };

/** fetch answered per path (and method) - "PUT /api/x" before "/api/x"; anything else {}. */
function stub(routes: Record<string, (init?: RequestInit) => unknown>) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    const path = url.split("?")[0];
    const f = routes[`${init?.method ?? "GET"} ${path}`] ?? routes[path] ?? routes[url];
    return json(f ? f(init) : {});
  }));
  return calls;
}
const sent = (calls: Call[], url: string, method = "POST") =>
  calls.filter(([u, i]) => u === url && (i?.method ?? "GET") === method).map(([, i]) => JSON.parse(i!.body as string));

// ---- How they pair up -----------------------------------------------------------------------
test("no key: the match mode says hash, By position is kept on the server and Check key waits for a key", async () => {
  const calls = stub({ "/api/setup/keys": () => KEYS, "/api/setup": () => setup(), "PUT /api/setup/settings": () => ({ nokey_mode: "position" }) });
  mount(<KeyBox />);
  const mode = await screen.findByRole("group", { name: "Match mode" });
  expect(within(mode).getByRole("button", { name: "By hash of compared columns" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(within(mode).getByRole("button", { name: "By position" }));
  await waitFor(() => expect(sent(calls, "/api/setup/settings", "PUT")).toEqual([{ nokey_mode: "position" }]));
  expect(calls.some(([u]) => u === "/api/setup/cell")).toBe(false);
  expect(screen.getByRole("button", { name: "Check key" })).toBeDisabled();
  expect(screen.getByText("hash", { selector: "b" })).toBeInTheDocument();          // the tips without a key
});

test("On a key with no key: the picker opens and the column picked is ticked Key in the table", async () => {
  const calls = stub({ "/api/setup/keys": () => KEYS, "/api/setup": () => setup(), "/api/setup/cell": () => KEYED });
  mount(<KeyBox />);
  await userEvent.click(await screen.findByRole("button", { name: "On a key" }));
  expect(screen.getByRole("button", { name: "On a key" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.selectOptions(await screen.findByLabelText("Add a key column"), "salary");
  await waitFor(() => expect(sent(calls, "/api/setup/cell")).toEqual([{ rev: "1.a", row: 1, column: "Key", value: true }]));
});

test("a key: its chip reads A ⇄ B, it can be removed, and By hash unticks it before the mode is set", async () => {
  const unkeyed = setup({ rev: "2.b" });
  const calls = stub({ "/api/setup/keys": () => ({ ...KEYS, keys: ["emp_id"], mode: "key" }), "/api/setup": () => KEYED,
                       "/api/setup/cell": () => unkeyed, "PUT /api/setup/settings": () => ({ nokey_mode: "hash" }) });
  mount(<KeyBox />);
  expect(await screen.findByText("emp_id ⇄ EmployeeId")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "On a key" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: "By hash of compared columns" }));
  await waitFor(() => expect(sent(calls, "/api/setup/settings", "PUT")).toEqual([{ nokey_mode: "hash" }]));
  expect(sent(calls, "/api/setup/cell")).toEqual([{ rev: "1.a", row: 0, column: "Key", value: false }]);
  await userEvent.click(screen.getByRole("button", { name: "Remove emp_id from the key" }));
  await waitFor(() => expect(sent(calls, "/api/setup/cell")).toHaveLength(2));
});

test("Suggest keys runs as a job with its disc; the candidates are chips picked on click, then Use as key", async () => {
  let done = false;
  const found: KeysView = { ...KEYS, suggestions: {
    said: { tone: "success", text: "1 combination(s) identify a single row on both sides - best: **emp_id**. Found." },
    columns: ["Key columns", "Unique on both", "Overlap %"], rows: [["emp_id", "yes", 98.7], ["last_name + salary", "yes", 90]],
    combos: [["emp_id"], ["last_name", "salary"]], labels: ["emp_id", "last_name + salary"] } };
  const calls = stub({
    "/api/setup/keys/suggest": () => entry("k1", "running", "Looking for keys…"),
    "/api/jobs/k1": () => { done = true; return entry("k1", "done", "Best key: emp_id in 0.2s"); },
    "/api/setup/keys/use": () => ({ ...KEYS, keys: ["emp_id"], mode: "key" }),
    "/api/setup/keys": () => (done ? found : KEYS), "/api/setup": () => setup(),
  });
  mount(<KeyBox />);
  await userEvent.click(await screen.findByRole("button", { name: "Suggest keys" }));
  const picks = await screen.findByRole("group", { name: "Use these" });
  expect(screen.getByRole("table", { name: "Suggested keys", hidden: true })).toBeInTheDocument();
  expect(within(picks).getByRole("button", { name: /emp_id\s*98\.7%/ })).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByRole("button", { name: "Use as key" })).toBeDisabled();
  await userEvent.click(within(picks).getByRole("button", { name: /last_name \+ salary/ }));
  await userEvent.click(within(picks).getByRole("button", { name: /^emp_id/ }));
  expect(screen.getByText("last_name + salary + emp_id", { selector: "b" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Use as key" }));
  await waitFor(() => expect(sent(calls, "/api/setup/keys/use")).toEqual([{ picks: [1, 0] }]));
});

test("Stop the search after: the limit beside Suggest keys, written when the box is left", async () => {
  const calls = stub({
    "/api/setup/keys": () => KEYS, "/api/setup": () => setup(),
    "GET /api/setup/keys/limit": () => ({ seconds: 60, default: 60, min: 5, max: 1800 }),
    "PUT /api/setup/keys/limit": () => ({ seconds: 120, default: 60, min: 5, max: 1800 }),
  });
  mount(<KeyBox />);
  const box = await screen.findByLabelText("Stop the search after");
  expect(box).toHaveValue(60);
  await userEvent.clear(box);
  await userEvent.type(box, "120");
  await userEvent.tab();
  await waitFor(() => expect(sent(calls, "/api/setup/keys/limit", "PUT")).toEqual([{ seconds: 120 }]));
  expect(await screen.findByLabelText("Stop the search after")).toHaveValue(120);
});

test("a checked key: the uniqueness line and its table; a key written differently: Apply, and Dismiss", async () => {
  const checked: KeysView = { ...KEYS, keys: ["emp_id"], mode: "key",
    report: { said: { tone: "success", text: "**emp_id** identifies a single row on both sides." },
              columns: ["Side", "Rows"], rows: [["HR", 40], ["PR", 40]] },
    formats: [{ tone: "success", text: ":green[**Applied**] · emp_id: spaces", apply: null },
              { tone: "warning", text: ":orange[**Suggested**] · ref: a prefix R- on A", apply: 1 }] };
  const calls = stub({ "/api/setup/keys": () => checked, "/api/setup": () => KEYED, "/api/setup/keys/check": () => checked,
                       "/api/setup/keys/formats/1/apply": () => checked, "DELETE /api/setup/keys/formats": () => checked });
  mount(<KeyBox />);
  expect(await screen.findByRole("table", { name: "Key check", hidden: true })).toBeInTheDocument();   // behind Every figure of the check
  expect(screen.getByText("identifies a single row on both sides.", { exact: false })).toBeInTheDocument();
  expect(screen.getByText("Applied").closest(".pos")).not.toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Apply" }));
  await waitFor(() => expect(calls.some(([u, i]) => u === "/api/setup/keys/formats/1/apply" && i?.method === "POST")).toBe(true));
  await userEvent.click(screen.getByRole("button", { name: "Check key" }));
  await waitFor(() => expect(calls.some(([u]) => u === "/api/setup/keys/check")).toBe(true));
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  await waitFor(() => expect(calls.some(([u, i]) => u === "/api/setup/keys/formats" && i?.method === "DELETE")).toBe(true));
});

test("a key on a small pair is checked once on its own; on a pair of a million rows or more it waits for Check key", async () => {
  const checked: KeysView = { ...KEYS, keys: ["emp_id"], mode: "key",
    report: { said: { tone: "success", text: "**Unique on both sides** · 2,960 keys in both" }, columns: ["Side", "Rows"], rows: [["HR", 3000]] } };
  let held: KeysView = { ...KEYS, keys: ["emp_id"], mode: "key" };
  const calls = stub({ "/api/setup/keys": () => held, "/api/setup": () => KEYED, "/api/sources": () => SOURCES(),
                       "/api/setup/keys/check": () => { held = checked; return checked; } });
  mount(<KeyBox />);
  expect(await screen.findByText("Unique on both sides", { selector: "b" })).toBeInTheDocument();
  expect(calls.filter(([u, i]) => u === "/api/setup/keys/check" && i?.method === "POST")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Check key" })).toBeEnabled();          // still there, for a re-check

  resetView();
  const big = stub({ "/api/setup/keys": () => ({ ...KEYS, keys: ["emp_id"], mode: "key" }), "/api/setup": () => KEYED,
                     "/api/sources": () => SOURCES({ A: side("A", { rows: 1_000_000 }) }) });
  mount(<KeyBox />);
  expect(await screen.findByText(/counts its uniqueness and overlap/)).toBeInTheDocument();
  await waitFor(() => expect(big.some(([u]) => u === "/api/sources")).toBe(true));
  expect(big.some(([u]) => u === "/api/setup/keys/check")).toBe(false);
});

test("the tips sit behind How key search works", async () => {
  stub({ "/api/setup/keys": () => ({ ...KEYS, keys: ["emp_id"], mode: "key" }), "/api/setup": () => KEYED });
  mount(<KeyBox />);
  const fold = (await screen.findByText("How key search works")).closest("details")!;
  expect(fold).not.toHaveAttribute("open");
  expect(within(fold).getByText("Suggest keys", { selector: "b" })).toBeInTheDocument();
});

// ---- Profile both files ---------------------------------------------------------------------
test("Profile both files runs as a job; the tabs, the stale line and the frequencies picked as chips", async () => {
  let made = false;
  const prof = { stale: true, names: ["HR", "PR"], stale_said: "This profile is from earlier settings - run it again to refresh.",
                 both: { columns: ["Column", "Null % gap"], rows: [["salary", 0]] }, A: { columns: ["Column", "Type", "Nulls", "Distinct"], rows: [["salary", "number", 0, 3000]] },
                 B: { columns: ["Column", "Type", "Nulls", "Distinct"], rows: [["salary", "number", 0, 2985]] }, freq_columns: ["emp_id", "salary"], freq_default: ["emp_id"] };
  const freq = { title: "**emp_id** · key - text · HR: 3,000 distinct · PR: 2,985 distinct",
                 A: { top: { columns: ["Value", "Count", "%"], rows: [["E1", 1, 0.03]] }, bottom: { columns: ["Value"], rows: [] } },
                 B: { top: { columns: ["Value", "Count", "%"], rows: [["E1", 1, 0.03]] }, bottom: { columns: ["Value"], rows: [] } } };
  const calls = stub({
    "POST /api/setup/profile": () => entry("p1", "running", "Profiling…", "Profile"),
    "/api/setup/profile": () => (made ? prof : null),
    "/api/jobs/p1": () => { made = true; return entry("p1", "done", "Profile ready in 0.3s", "Profile"); },
    "/api/setup/profile/freq": () => freq,
  });
  mount(<ProfileBox />);
  await userEvent.click(screen.getByRole("button", { name: "Profile both files" }));
  expect(await screen.findByText("This profile is from earlier settings - run it again to refresh.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Profile again" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("tab", { name: "PR" }));
  expect(screen.getByRole("tab", { name: "PR" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByText("2,985")).toBeInTheDocument();
  expect(await screen.findByText("emp_id", { selector: "b" })).toBeInTheDocument();          // the default: the key
  expect(calls.some(([u]) => u === "/api/setup/profile/freq?col=emp_id")).toBe(true);
  const list = screen.getByRole("group", { name: "Columns to list" });
  expect(within(list).getByRole("button", { name: "emp_id" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(within(list).getByRole("button", { name: "salary" }));
  await waitFor(() => expect(calls.some(([u]) => u === "/api/setup/profile/freq?col=salary")).toBe(true));
});

// ---- Rows to read ---------------------------------------------------------------------------
test("Rows to read: the rows pill, a condition built, Apply loads the side again with the rows options", async () => {
  setForm("A", { how: "path", path: "D:/x/hr.csv", name: "HR" });
  const calls = stub({ "/api/sources": () => SOURCES(), "/api/setup": () => KEYED,
                       "/api/sources/quick-clause": () => ({ where: "salary > '100'" }),
                       "/api/sources/A/load": () => ({ side: side("A", { rows: 120, cut: "where salary > '100'" }), warnings: ["Heads up"] }) });
  mount(<RowsToReadCard tag="A" />);
  const card = await screen.findByRole("region", { name: "Rows to read from HR" });
  expect(await within(card).findByText("3,000 rows")).toBeInTheDocument();
  const build = within(card).getByRole("button", { name: "Build a condition" });
  expect(build).toHaveAttribute("aria-expanded", "false");
  expect(within(card).queryByLabelText("Column")).toBeNull();
  await userEvent.click(build);
  expect(build).toHaveAttribute("aria-expanded", "true");
  await userEvent.selectOptions(within(card).getByLabelText("Column"), "salary");
  await userEvent.type(within(card).getByLabelText("Value"), "100");
  await userEvent.click(within(card).getByRole("button", { name: "Add to filter" }));
  await waitFor(() => expect(within(card).getByLabelText("Filter · WHERE")).toHaveValue("salary > '100'"));
  expect(sent(calls, "/api/sources/quick-clause")[0]).toMatchObject({ column: "salary", value: "100", where: "" });
  await userEvent.type(within(card).getByLabelText("Order by"), "salary");
  const desc = within(card).getByRole("button", { name: "Descending" });
  expect(desc).toHaveAttribute("aria-pressed", "false");
  await userEvent.click(desc);
  expect(desc).toHaveAttribute("aria-pressed", "true");
  await userEvent.type(within(card).getByLabelText("Top N"), "500");
  await userEvent.click(within(card).getByRole("button", { name: "Apply to HR" }));
  await waitFor(() => expect(sent(calls, "/api/sources/A/load")).toHaveLength(1));
  expect(sent(calls, "/api/sources/A/load")[0]).toMatchObject({ how: "path", path: "D:/x/hr.csv", name: "HR", where: "salary > '100'",
                                                               order_by: ["salary"], desc: true, limit: 500 });
  expect(await within(card).findByText("Heads up")).toBeInTheDocument();
});

test("Rows to read: Copy to the other side takes the cut, the order's columns become their partners", async () => {
  setForm("A", { where: "salary > 1", order_by: ["salary", "nope"], desc: true, limit: 10 });
  stub({ "/api/sources": () => SOURCES({ A: side("A", { cut: "where salary > 1" }) }), "/api/setup": () => KEYED });
  mount(<RowsToReadCard tag="A" />);
  expect(await screen.findByText("3,000 rows · cut")).toBeInTheDocument();
  expect(screen.getByText("HR has no column nope - the load will say so.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Copy to PR" }));
  expect(getForm("B")).toMatchObject({ where: "salary > 1", order_by: ["Salary", "nope"], desc: true, limit: 10 });
  expect(getForm("B").path).toBe(blankForm("B").path);
});

test("Rows to read after a page reload, the setup never drawn: Apply keeps the side's name and source", async () => {
  const calls = stub({ "/api/sources": () => SOURCES(), "/api/setup": () => KEYED,
                       "/api/sources/A/load": () => ({ side: side("A"), warnings: [] }) });
  mount(<RowsToReadCard tag="A" />);
  const card = await screen.findByRole("region", { name: "Rows to read from HR" });
  await userEvent.click(within(card).getByRole("button", { name: "Apply to HR" }));
  await waitFor(() => expect(sent(calls, "/api/sources/A/load")).toHaveLength(1));
  expect(sent(calls, "/api/sources/A/load")[0]).toMatchObject({ how: "path", name: "HR" });
});

// ---- Profile by bucket, Run settings ------------------------------------------------------
function Held({ k }: { k: string }) { const [v] = usePick<string[] | null>(k, null); return <output aria-label={k}>{(v ?? []).join(",")}</output>; }

test("Profile by bucket: the tick and the column go into every bucket's picked columns on the tab, and come out again", async () => {
  stub({ "/api/setup": () => KEYED });
  mount(<><BucketCard /><Held k="bucket_pick_differ" /><Held k="bucket_pick_left" /></>);
  const tick = await screen.findByLabelText("Count a column in every bucket");
  expect(screen.getByLabelText("Bucket column")).toBeDisabled();
  await userEvent.click(tick);
  expect(screen.getByLabelText("bucket_pick_differ")).toHaveTextContent("salary");     // the first that is not the key
  await userEvent.selectOptions(screen.getByLabelText("Bucket column"), "emp_id");
  expect(screen.getByLabelText("bucket_pick_left")).toHaveTextContent(/^emp_id$/);
  await userEvent.click(tick);
  expect(screen.getByLabelText("bucket_pick_differ")).toHaveTextContent(/^$/);
});

test("Run settings: Re-run on every change, Profile both sides first and Rows to display go to the compare settings", async () => {
  const calls = stub({ "/api/compare": () => compareState(), "PUT /api/compare/settings": () => compareState().settings });
  mount(<RunSettingsCard />);
  await userEvent.click(await screen.findByLabelText("Re-run on every change"));
  await userEvent.click(screen.getByLabelText("Profile both sides first"));
  const rows = screen.getByLabelText("Rows to display per section");
  await userEvent.clear(rows);
  await userEvent.type(rows, "2049{Enter}");
  await waitFor(() => expect(sent(calls, "/api/compare/settings", "PUT")).toEqual([{ auto_rerun: true }, { auto_profile: true }, { display_rows: 2000 }]));
});

test("Run settings: Simple compare is a checkbox kept as a compare setting, its help on it", async () => {
  const calls = stub({ "/api/compare": () => compareState(), "PUT /api/compare/settings": () => ({ ...compareState().settings, simple: true }) });
  mount(<RunSettingsCard />);
  const box = await screen.findByRole("checkbox", { name: "Simple compare" });
  expect(box).not.toBeChecked();
  expect(box.closest("label")).toHaveAttribute("title", "Counts, column mismatches and differing rows only - no report, no value profiles");
  await userEvent.click(box);
  await waitFor(() => expect(sent(calls, "/api/compare/settings", "PUT")).toEqual([{ simple: true }]));
});

test("Run settings: Tables as is kept as a compare setting for the next run", async () => {
  const calls = stub({ "/api/compare": () => compareState(), "PUT /api/compare/settings": () => compareState().settings });
  mount(<RunSettingsCard />);
  const group = await screen.findByRole("radiogroup", { name: "Tables as" });
  expect(within(group).getByRole("radio", { name: "CSV" })).toBeChecked();
  await userEvent.click(within(group).getByRole("radio", { name: "Parquet" }));
  await waitFor(() => expect(sent(calls, "/api/compare/settings", "PUT")).toEqual([{ out_fmt: "parquet" }]));
});

test("the rows page: Downloads' Run settings link lands on the visible Run settings card, focus on the work folder", async () => {
  stub({ "/api/setup": () => KEYED, "/api/setup/keys": () => ({ ...KEYS, keys: ["emp_id"], mode: "key" }), "/api/setup/filters": () => FILTERS,
         "/api/sources": () => SOURCES(), "/api/compare": () => compareState(), "/api/setup/profile": () => null, "/api/engine": () => ENGINE });
  const { goToRunSettings } = await import("../results/DownloadsTab");
  goToRunSettings();
  expect(getView()).toMatchObject({ view: "rows", anchor: "rows-run" });
  mount(<><Anchor /><RowsEditor /></>);
  expect(await screen.findByRole("heading", { name: "Run settings" })).toBeVisible();
  expect(document.getElementById("rows-run")).toContainElement(await screen.findByRole("radiogroup", { name: "Tables as" }));
  await waitFor(() => expect(screen.getByLabelText("Work folder")).toHaveFocus());
}, 15_000);   // the cold dynamic import of DownloadsTab can pass 5s when every file runs at once

// ---- the setup's Rows disclosure and the rows page ------------------------------------------
test("Edit rows sits on the Rows disclosure's header and opens the rows page, focus on its heading", async () => {
  stub({ "/api/setup": () => KEYED, "/api/setup/keys": () => ({ ...KEYS, keys: ["emp_id"], mode: "key" }), "/api/setup/filters": () => FILTERS,
         "/api/sources": () => SOURCES(), "/api/compare": () => compareState(), "/api/setup/profile": () => null, "/api/engine": () => ENGINE });
  const shown = mount(<RowsDisclosure />);
  const sec = await screen.findByRole("region", { name: "Rows" });
  expect(within(sec).getByRole("button", { name: "Rows" })).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(within(sec).getByRole("button", { name: "Edit rows" }));      // beside the toggle, the fold stays shut
  expect(getView()).toMatchObject({ view: "rows", anchor: "rows-top" });
  shown.unmount();
  mount(<><Anchor /><RowsEditor /></>);
  await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: "Rows · how they pair up" })).toHaveFocus());
});

test("the rows page: its parts in order, no More - Profile both files and Run settings visible - Back to the setup, and Compare from the bar", async () => {
  const calls = stub({ "/api/setup": () => KEYED, "/api/setup/keys": () => ({ ...KEYS, keys: ["emp_id"], mode: "key" }),
                       "/api/setup/filters": () => FILTERS, "/api/sources": () => SOURCES(), "/api/compare": () => compareState(),
                       "/api/setup/profile": () => null, "/api/engine": () => ENGINE,
                       "POST /api/compare": () => entry("c1", "running", "Comparing…", "Compare") });
  mount(<RowsEditor />);
  expect(await screen.findByRole("region", { name: "Rows · how they pair up" })).toBeInTheDocument();
  const nav = screen.getByRole("navigation", { name: "On this page" });
  expect(within(nav).getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual(
    [["Match", "#rows-match"], ["Rows to read", "#rows-read"], ["Filters", "#rows-filters"], ["Profile", "#rows-profile"], ["Run settings", "#rows-run"]]);
  for (const [, href] of within(nav).getAllByRole("link").map((l) => [l, l.getAttribute("href")!])) expect(document.querySelector(href as string)).not.toBeNull();
  expect(await screen.findByRole("region", { name: "Rows to read from HR" })).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Rows to read from PR" })).toBeInTheDocument();
  expect(await screen.findByText("Filters at compare")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Profile by bucket" })).toBeInTheDocument();
  expect(screen.queryByText("More")).toBeNull();
  expect(screen.getByRole("heading", { name: "Profile both files" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Run settings" })).toBeVisible();
  expect(await screen.findByLabelText("Rows to display per section")).toBeVisible();
  await userEvent.click(await screen.findByRole("button", { name: "Compare HR against PR" }));
  await waitFor(() => expect(calls.some(([u, i]) => u === "/api/compare" && i?.method === "POST")).toBe(true));
  await userEvent.click(screen.getByRole("button", { name: "Back to the setup" }));
  expect(getView()).toMatchObject({ view: "setup", anchor: "rows" });
});

test("the rows page: a profile held shows in its own card, Profile again on it", async () => {
  const prof = { stale: false, names: ["HR", "PR"], stale_said: "", both: { columns: ["Column"], rows: [["salary"]] },
                 A: { columns: ["Column", "Type", "Nulls", "Distinct"], rows: [["salary", "number", 0, 3000]] },
                 B: { columns: ["Column", "Type", "Nulls", "Distinct"], rows: [["salary", "number", 0, 2985]] }, freq_columns: [], freq_default: [] };
  stub({ "/api/setup": () => KEYED, "/api/setup/keys": () => ({ ...KEYS, keys: ["emp_id"], mode: "key" }), "/api/setup/filters": () => FILTERS,
         "/api/sources": () => SOURCES(), "/api/compare": () => compareState(), "/api/setup/profile": () => prof, "/api/engine": () => ENGINE });
  mount(<RowsEditor />);
  const card = document.getElementById("rows-profile")!;
  expect(await within(card).findByRole("button", { name: "Profile again" })).toBeVisible();
});
