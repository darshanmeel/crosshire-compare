// web/src/workbench/workbench.test.tsx - the setup as a workbench: the three folds and their answers,
// anchors and where focus lands, Run settings from either view, and the Auto panel.
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { useColumnView, setColumnView } from "../columns/tableView";
import type { KeysView } from "../setup/api";
import { RowsEditor } from "../keys/RowsEditor";
import { getView, goToSection, openRunSettings, setView } from "../shell/view";
import { body, META, view } from "../sources/testkit";
import { useAnchor } from "./anchor";
import { AutoPanel } from "./AutoPanel";
import { resetDisclosures } from "./disclosures";
import { RowsDisclosure } from "./RowsDisclosure";
import { RunSettingsDisclosure } from "./RunSettingsDisclosure";
import { Workbench } from "./Workbench";
import { compareState, mount, row, setup, stubApi, withAuto } from "./testkit";

afterEach(() => { resetDisclosures(); setColumnView({ filter: "all", order: "keys", search: "", showAll: false }); });

const KEYS: KeysView = {
  keys: ["emp_id"], mode: "key", nokey_mode: "hash",
  nokey_modes: { hash: "match identical rows by hashing the compared columns", position: "pair by position" },
  tips: [], nokey_tips: [], suggestions: null, formats: [], error: "",
  report: { said: { tone: "success", text: "**emp_id** identifies a single row on both sides." },
            columns: ["Side", "Rows", "Distinct keys", "Duplicate rows"], rows: [["HR", 3000, 3000, 0], ["PR", 2985, 2985, 0]] },
};
const KEYED = setup({ keys: ["emp_id"], compare: ["salary"],
  rows: [row("emp_id", "EmployeeId", { "Common name": "emp_id", Key: true, Compare: false }), row("salary", "Salary", { Type: "number" }),
         row("department", ""), row("", "Dept")] });
const SOURCES = body({ sides: {
  A: view("A", { loaded: true, name: "HR", rows: 3000, columns: ["emp_id", "salary", "department"] }),
  B: view("B", { loaded: true, name: "PR", rows: 2985, columns: ["EmployeeId", "Salary", "Dept"] }), P: view("P") } });
const FILTERS = { rows: [], rev: "0", columns: ["emp_id", "salary"], apply_to: ["Both", "HR", "PR"], ops: ["="], types: ["auto"], error: "" };

const ROUTES = {
  "/api/sources": () => SOURCES, "/api/setup": () => KEYED, "/api/setup/keys": () => KEYS, "/api/setup/filters": () => FILTERS,
  "/api/compare": () => compareState(), "/api/setup/profile": () => null, "/api/log": () => ({ entries: [] }),
};

/** useAnchor is mounted once in App; the tests mount it beside what they draw. */
function Anchor() { useAnchor(); return null; }

// ---- the layout and the folds ---------------------------------------------------------------
test("the workbench: a Setup column of three folds - Sources open, Rows and Run settings closed - each with its answer", async () => {
  stubApi(ROUTES);
  mount(<Workbench meta={META} />);
  const side = await screen.findByRole("complementary", { name: "Setup" });
  expect(document.getElementById("wb-main")).not.toBeNull();
  const src = within(side).getByRole("button", { name: "Sources" });
  expect(src).toHaveAttribute("aria-expanded", "true");
  await waitFor(() => expect(src).toHaveAccessibleDescription("3,000 vs 2,985 rows · both loaded"));
  const rows = within(side).getByRole("button", { name: "Rows" });
  expect(rows).toHaveAttribute("aria-expanded", "false");
  await waitFor(() => expect(rows).toHaveAccessibleDescription("on key emp_id · all rows · no filter · bucket off"));
  const run = within(side).getByRole("button", { name: "Run settings" });
  expect(run).toHaveAttribute("aria-expanded", "false");
  await waitFor(() => expect(run).toHaveAccessibleDescription("crosshire-work · 128.0 GiB free · DuckDB 2GB · spill 20GB"));
  expect(screen.getByRole("region", { name: "File A" })).toBeInTheDocument();         // Sources open: the cards
  expect(document.getElementById("rows-b")).not.toBeVisible();                         // the closed folds keep their body element
});

test("the Rows fold: opens on its header, the key chips and what the check found, a line per side, and Edit rows", async () => {
  stubApi({ ...ROUTES, "/api/sources": () => body({ sides: { ...SOURCES.sides, B: { ...SOURCES.sides.B, rows: 50, cut: "top 50" } } }),
            "/api/setup/filters": () => ({ ...FILTERS, rows: [{ "Apply to": "Both", Column: "salary", Operator: "=", Value: "1", Type: "auto" }] }) });
  mount(<RowsDisclosure />);
  const head = await screen.findByRole("button", { name: "Rows" });
  await waitFor(() => expect(head).toHaveAccessibleDescription("on key emp_id · rows cut · 1 filter · bucket off"));
  expect(head).toHaveAttribute("aria-controls", "rows-b");
  await userEvent.click(head);
  expect(head).toHaveAttribute("aria-expanded", "true");
  expect(await screen.findByRole("button", { name: "Remove emp_id from the key" })).toBeInTheDocument();
  expect(screen.getByRole("group", { name: "Match mode" })).toBeInTheDocument();
  expect(await screen.findByText("Unique on 3,000 and 2,985 rows")).toBeInTheDocument();
  expect(screen.getByText("HR: all 3,000 rows")).toBeInTheDocument();
  expect(screen.getByText("PR: top 50 · 50 rows")).toBeInTheDocument();
  expect(screen.getByText("1 filter")).toBeInTheDocument();
  expect(screen.getByText("Not profiled yet")).toBeInTheDocument();
  expect(screen.getByLabelText("Bucket column")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Edit rows to read" }));
  expect(getView()).toMatchObject({ view: "rows", anchor: "rows-read" });
  await userEvent.click(screen.getByRole("button", { name: "Edit rows" }));
  expect(getView()).toMatchObject({ view: "rows", anchor: "rows-top" });
});

test("a key that repeats: the Rows fold says how many rows share a key value, in warn", async () => {
  const report = { ...KEYS.report!, rows: [["HR", 3000, 2990, 10], ["PR", 2985, 2985, 0]] };
  stubApi({ ...ROUTES, "/api/setup/keys": () => ({ ...KEYS, report }) });
  mount(<RowsDisclosure />);
  await userEvent.click(await screen.findByRole("button", { name: "Rows" }));
  const line = await screen.findByText("10 rows repeat a key value - paired in file order");
  expect(line).toHaveClass("warning");
});

test("no key: the Rows answer says how rows pair", async () => {
  stubApi({ ...ROUTES, "/api/setup": () => setup(), "/api/setup/keys": () => ({ ...KEYS, keys: [], mode: "hash", report: null, nokey_mode: "position" }) });
  mount(<RowsDisclosure />);
  const head = await screen.findByRole("button", { name: "Rows" });
  await waitFor(() => expect(head).toHaveAccessibleDescription("no key - rows paired by position · all rows · no filter · bucket off"));
});

// ---- anchors and focus ----------------------------------------------------------------------
test("goToSection('rows') opens the Rows fold and puts focus on its header", async () => {
  stubApi(ROUTES);
  mount(<><Anchor /><RowsDisclosure /></>);
  const head = await screen.findByRole("button", { name: "Rows" });
  act(() => goToSection("rows"));
  await waitFor(() => expect(head).toHaveAttribute("aria-expanded", "true"));
  await waitFor(() => expect(head).toHaveFocus());
  expect(getView().anchor).toBeNull();
});

test("openRunSettings on the setup opens the Run settings fold with the work folder first and in focus", async () => {
  stubApi(ROUTES);
  mount(<><Anchor /><RunSettingsDisclosure /></>);
  const head = await screen.findByRole("button", { name: "Run settings" });
  act(() => openRunSettings());
  expect(getView().view).toBe("setup");
  await waitFor(() => expect(head).toHaveAttribute("aria-expanded", "true"));
  const dir = await screen.findByLabelText("Work folder");
  await waitFor(() => expect(dir).toHaveFocus());
  expect(dir).toHaveAttribute("id", "work-folder");
  expect(screen.getByText("128.0 GiB free · from the default")).toBeInTheDocument();
});

test("openRunSettings on the Rows page lands on its Run settings card", async () => {
  stubApi(ROUTES);
  act(() => setView({ view: "rows" }));
  act(() => openRunSettings());
  expect(getView()).toMatchObject({ view: "rows", anchor: "rows-run" });
  mount(<><Anchor /><RowsEditor /></>);
  const dir = await screen.findByLabelText("Work folder");
  await waitFor(() => expect(dir).toHaveFocus());
});

// ---- the Auto panel -------------------------------------------------------------------------
test("Auto with a unique key: ready to compare, nothing has run yet, the facts, the types, focus on the heading", async () => {
  stubApi({ ...ROUTES, "/api/compare": () => withAuto() });
  mount(<AutoPanel />);
  const h = await screen.findByRole("heading", { level: 2, name: "Ready to compare - nothing has run yet" });
  await waitFor(() => expect(h).toHaveFocus());
  const panel = screen.getByRole("region", { name: "Ready to compare - nothing has run yet" });
  expect(within(panel).getByText("Auto · figured out in 4.2 s")).toBeInTheDocument();
  expect(within(panel).getByText("Nothing has run yet. Compare now uses exactly what is below.")).toBeInTheDocument();
  expect(within(panel).getByText("unique on 3,000 and 2,985 rows")).toBeInTheDocument();
  expect(within(panel).getByText("2 by name, 0 by similar name, 0 by data")).toBeInTheDocument();
  expect(within(panel).getByText("Only in HR")).toBeInTheDocument();
  expect(within(panel).getAllByText("set to Skip")).toHaveLength(2);
  expect(within(panel).getByText("no transforms added")).toBeInTheDocument();
  expect(within(panel).getByText("hire_date").closest(".chip")).toHaveTextContent("hire_date to date");
  expect(within(panel).queryByRole("alert")).toBeNull();
  expect(within(panel).queryByText(/The table changed since/)).toBeNull();
  const names = within(panel).getAllByRole("button").map((b) => b.textContent);
  expect(names).toEqual(["Compare now", "Review columns", "Change key", "Dismiss"]);
});

test("Auto: the heading takes focus once per summary, not again when the panel mounts back", async () => {
  stubApi({ ...ROUTES, "/api/compare": () => withAuto({ seconds: 7.5 }) });
  const first = mount(<AutoPanel />);
  await waitFor(() => expect(screen.getByRole("heading", { level: 2 })).toHaveFocus());
  first.unmount();
  mount(<><button>elsewhere</button><AutoPanel /></>);
  const other = screen.getByRole("button", { name: "elsewhere" });
  other.focus();
  await screen.findByRole("heading", { level: 2 });
  await new Promise((r) => setTimeout(r, 50));
  expect(other).toHaveFocus();
});

test("Auto with a key that repeats: check the key first, the repeat line is an alert, Change key is outlined", async () => {
  stubApi({ ...ROUTES, "/api/compare": () => withAuto({ key_unique: false, duplicate_rows: 1204, steps_added: 3 }) });
  mount(<AutoPanel />);
  expect(await screen.findByRole("heading", { name: "Check the key before comparing - nothing has run yet" })).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("1,204 rows repeat a key value - they are paired in file order");
  expect(screen.getByRole("button", { name: "Change key" })).toHaveClass("warn-edge");
  expect(screen.getByText("3 transforms added")).toBeInTheDocument();
});

test("Auto with no key, and a table edited since Auto: said so", async () => {
  stubApi({ ...ROUTES, "/api/compare": () => withAuto({ key: [], key_unique: null, rev: "0.z" }) });
  mount(<AutoPanel />);
  expect(await screen.findByRole("heading", { name: "No key found - nothing has run yet" })).toBeInTheDocument();
  expect(screen.getByText("No key found - rows will be matched by hashing the compared columns")).toBeInTheDocument();
  const said = await screen.findByText(/The table changed since/);
  expect(said).toHaveTextContent(
    "The table changed since - Compare now runs the table as it is now, on the key emp_id. Below are Auto's choices.");
  // one span beside the icon: the line is a flex row, so loose text and <strong> would each get its gap
  expect(said.tagName).toBe("SPAN");
});

test("no Auto summary, or a run going: no panel", async () => {
  stubApi({ ...ROUTES, "/api/compare": () => ({ ...withAuto(), busy: true }) });
  mount(<AutoPanel />);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
});

function ViewOut() { const v = useColumnView(); return <output aria-label="column view">{`${v.filter}|${v.search}|${v.showAll}`}</output>; }

test("the Auto actions: Compare now runs, Review columns presses Changed by Auto, Change key opens the key, Dismiss clears", async () => {
  setColumnView({ search: "sal", showAll: true });
  const calls = stubApi({ ...ROUTES, "/api/compare": () => withAuto(),
    "POST /api/compare": () => ({ id: "c1", at: "", kind: "Compare", label: "Comparing…", state: "running", seconds: null, lines: [], page: "Compare" }) });
  mount(<><AutoPanel /><ViewOut /><h2 id="cols-h" tabIndex={-1}>Columns</h2></>);
  await userEvent.click(await screen.findByRole("button", { name: "Review columns" }));
  expect(screen.getByLabelText("column view")).toHaveTextContent("auto||false");
  expect(getView()).toMatchObject({ view: "setup", anchor: "columns" });
  await userEvent.click(screen.getByRole("button", { name: "Change key" }));
  expect(getView()).toMatchObject({ view: "setup", anchor: "rows-key" });
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  await waitFor(() => expect(calls.some(([u, i]) => u === "/api/auto" && i?.method === "DELETE")).toBe(true));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Columns" })).toHaveFocus());
  await userEvent.click(screen.getByRole("button", { name: "Compare now" }));
  await waitFor(() => expect(calls.some(([u, i]) => u === "/api/compare" && i?.method === "POST")).toBe(true));
});

test("before both sides are loaded, the Rows fold does not ask for the key or the filters", async () => {
  const calls = stubApi({ ...ROUTES, "/api/setup": () => ({ ready: false, names: ["A", "B"] }) });
  mount(<RowsDisclosure />);
  await waitFor(() => expect(calls.some(([u]) => u === "/api/setup")).toBe(true));
  await screen.findByRole("button", { name: "Rows" });
  expect(calls.map(([u]) => u.split("?")[0]).filter((u) => u === "/api/setup/keys" || u === "/api/setup/filters")).toEqual([]);
});

test("Change key, with the anchor mounted: the Rows fold opens and focus lands on the first key chip's Remove", async () => {
  stubApi({ ...ROUTES, "/api/compare": () => withAuto() });
  mount(<><Anchor /><AutoPanel /><RowsDisclosure /></>);
  await userEvent.click(await screen.findByRole("button", { name: "Change key" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Remove emp_id from the key" })).toHaveFocus());
});

test("Change key while the key is being checked (its controls disabled): focus lands on the key row itself", async () => {
  stubApi({ ...ROUTES, "/api/compare": () => withAuto(), "/api/setup/keys": () => ({ ...KEYS, report: null }) });
  const base = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation((url, init) => String(url).includes("/keys/check") ? new Promise(() => {}) : base(url, init));
  mount(<><Anchor /><AutoPanel /><RowsDisclosure /></>);
  await userEvent.click(await screen.findByRole("button", { name: "Change key" }));
  await waitFor(() => expect(screen.getByRole("group", { name: "Key" })).toHaveFocus());
  expect(screen.getByRole("button", { name: "Remove emp_id from the key" })).toBeDisabled();
});

test("How values are read is a fold of its own on the setup: its answer line, and Ignore case in values inside", async () => {
  stubApi(ROUTES);
  mount(<Workbench meta={META} />);
  const side = await screen.findByRole("complementary", { name: "Setup" });
  const fold = within(side).getByRole("button", { name: "How values are read" });
  expect(fold).toHaveAttribute("aria-expanded", "false");
  await waitFor(() => expect(fold).toHaveAccessibleDescription("tolerance 0 · case exact · trim on · empty is null on"));
  await userEvent.click(fold);
  expect(within(side).getByLabelText("Ignore case in values")).not.toBeChecked();
  expect(within(side).getByLabelText("Numeric tolerance")).toHaveValue(0);
});

test("Auto's other candidates: each with its uniqueness per side and Use, which takes it as the key", async () => {
  const calls = stubApi({ ...ROUTES, "/api/compare": () => withAuto({ candidates: [
    { columns: ["emp_id"], unique_a: true, unique_b: true, distinct_a: 3000, distinct_b: 2985, duplicate_rows: 0 },
    { columns: ["last_name", "salary"], unique_a: true, unique_b: false, distinct_a: 3000, distinct_b: 2980, duplicate_rows: 5 }] }),
    "POST /api/setup/keys/use": () => KEYS });
  mount(<AutoPanel />);
  expect(await screen.findByText("Other keys found")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Use emp_id as the key" })).toBeNull();          // the chosen key is not offered again
  expect(screen.getByText(/unique in HR: yes · unique in PR: no · 5 rows repeat/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Use last_name + salary as the key" }));
  await waitFor(() => expect(calls.some(([u, i]) => u === "/api/setup/keys/use" && JSON.parse(i!.body as string).picks[0] === 1)).toBe(true));
});

test("after Use, the panel names the key Compare now runs on and marks that candidate in use", async () => {
  stubApi({ ...ROUTES, "/api/setup": () => setup({ rev: "2.b", keys: ["last_name", "salary"] }),
    "/api/compare": () => withAuto({ candidates: [
      { columns: ["emp_id"], unique_a: true, unique_b: true, distinct_a: 3000, distinct_b: 2985, duplicate_rows: 0 },
      { columns: ["last_name", "salary"], unique_a: true, unique_b: true, distinct_a: 3000, distinct_b: 2985, duplicate_rows: 0 }] }) });
  mount(<AutoPanel />);
  const line = await screen.findByText(/The table changed since - Compare now runs the table as it is now/);
  expect(line).toHaveTextContent("on the key last_name + salary. Below are Auto's choices.");
  expect(screen.queryByText(/Compare now uses exactly what is below/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Use last_name + salary as the key" })).toBeNull();
  expect(screen.getByText("in use")).toBeInTheDocument();
});

test("Auto stopped in the key search: the heading and the key line say so", async () => {
  stubApi({ ...ROUTES, "/api/compare": () => withAuto({ stopped: true, key: [], key_unique: null }) });
  mount(<AutoPanel />);
  expect(await screen.findByRole("heading", { level: 2, name: "Stopped before a key was found - nothing has run yet" })).toBeInTheDocument();
  expect(screen.getByText(/Auto was stopped during the key search - pick a key/)).toBeInTheDocument();
});
