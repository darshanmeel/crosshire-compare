import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { ColumnsSection } from "./ColumnsSection";
import { VIRTUAL_FROM } from "./ColumnTable";
import { plainStep } from "./pairing";
import { getView } from "../shell/view";
import { setColumnView } from "./tableView";
import { IDLE, json, mount, row, setup, stepsMeta, topValues, type Call } from "../setup/testkit";
import type { SetupView } from "../setup/api";
import { body as srcBody, view as srcView } from "../sources/testkit";

/** Every fetch answered: GET /api/setup with `view`, writes by `answer`, the rest idle. */
function stub(view: SetupView, answer: (url: string, init?: RequestInit) => unknown = () => view,
              extra: { compare?: unknown; log?: unknown } = {}) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    if (url === "/api/compare") return json(extra.compare ?? IDLE.compare);
    if (url === "/api/log") return json(extra.log ?? IDLE.log);
    if (url === "/api/setup" && (!init?.method || init.method === "GET")) return json(view);
    const a = await answer(url, init);
    return a instanceof Response ? a : json(a);
  }));
  return calls;
}
const writes = (calls: Call[], url: string) => calls.filter(([u, i]) => u === url && i?.method && i.method !== "GET");
const sent = (calls: Call[], url: string, n = 0) => JSON.parse(writes(calls, url)[n][1]!.body as string);
const reads = (calls: Call[]) => calls.filter(([u, i]) => u === "/api/setup" && (!i?.method || i.method === "GET")).length;
const board = () => screen.findByRole("table", { name: "Column table" });

beforeEach(() => setColumnView({ filter: "all", order: "keys", search: "", showAll: false }));

test("before both sides load, the section explains what will appear", async () => {
  stub({ ready: false, names: ["HR", "PR"] });
  mount(<ColumnsSection />);
  expect(await screen.findByText(/Every column from either file lands in one table/)).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Columns" })).toHaveAttribute("id", "columns");
  expect(screen.queryByRole("table")).toBeNull();
});

test("the board: one row per pair, then the one-sided columns muted with role Skip", async () => {
  stub(setup());
  mount(<ColumnsSection />);
  const t = await board();
  expect(screen.getByText("2 pairs · 1 only in HR · 1 only in PR")).toBeInTheDocument();
  expect(screen.getByText(/· key none/)).toBeInTheDocument();
  expect(within(t).getByRole("columnheader", { name: "HR column" })).toBeInTheDocument();
  expect(within(t).getByRole("columnheader", { name: "PR column" })).toBeInTheDocument();
  expect(screen.getByLabelText("HR column, row 1")).toHaveValue("emp_id");
  expect(screen.getByLabelText("PR column, row 1")).toHaveValue("EmployeeId");
  expect(screen.getByLabelText("PR column, row 1")).toHaveClass("sel", "b");
  expect(screen.getByLabelText("PR column, row 3")).toHaveClass("sel", "none");
  expect(within(screen.getByLabelText("PR column, row 3")).getByRole("option", { name: "no partner" })).toBeInTheDocument();
  expect(screen.getByLabelText("Type, row 2")).toHaveValue("number");
  const one = screen.getByLabelText("PR column, row 3").closest("tr")!;          // HR's column with no partner
  expect(one).toHaveClass("muted");
  expect(within(one).getByRole("button", { name: "Skip" })).toHaveAttribute("aria-pressed", "true");
  expect(within(one).getByRole("button", { name: "Key" })).toBeDisabled();
  expect(within(screen.getByRole("group", { name: "Role, row 1" })).getByRole("button", { name: "Compare" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByLabelText("HR column, row 4")).toHaveClass("sel", "none");    // PR's column with no partner
});

test("the foot sums it up, and Summary opens the setup card and the chips", async () => {
  stub(setup());
  mount(<ColumnsSection />);
  await board();
  expect(screen.getByText("Key: none")).toHaveClass("chip", "warn");
  await userEvent.click(screen.getByRole("button", { name: "Pick a key" }));
  expect(getView()).toMatchObject({ view: "setup", anchor: "rows" });
  expect(screen.getByText("2 columns")).toBeInTheDocument();
  expect(screen.getByText("2 one-sided")).toBeInTheDocument();
  expect(screen.queryByLabelText("Setup")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Summary" }));
  expect(within(screen.getByLabelText("Setup")).getByText("1 only in HR, 1 only in PR")).toHaveClass("m");
  expect(screen.getByText("Dept · only in PR")).toHaveClass("chip", "neg");
});

test("a changed column, type or case goes to the server with the table's version", async () => {
  const calls = stub(setup());
  mount(<ColumnsSection />);
  await board();
  await userEvent.selectOptions(screen.getByLabelText("PR column, row 2"), "");
  await waitFor(() => expect(writes(calls, "/api/setup/cell")).toHaveLength(1));
  expect(sent(calls, "/api/setup/cell")).toEqual({ rev: "1.a", row: 1, column: "B column", value: "" });
  await userEvent.selectOptions(screen.getByLabelText("Type, row 1"), "number");
  await waitFor(() => expect(writes(calls, "/api/setup/cell")).toHaveLength(2));
  expect(sent(calls, "/api/setup/cell", 1)).toMatchObject({ row: 0, column: "Type", value: "number" });
  await userEvent.selectOptions(screen.getByLabelText("Case, row 1"), "ignore");
  await waitFor(() => expect(writes(calls, "/api/setup/cell")).toHaveLength(3));
  expect(sent(calls, "/api/setup/cell", 2)).toMatchObject({ row: 0, column: "Case", value: "ignore" });
});

test("could be: the other ways a column reads, one click to change the type", async () => {
  const ways = { A: { emp_id: [{ type: "number", label: "number" }, { type: "date", format: "%d/%m/%y", label: "date · 27/08/26" }, { type: "text", label: "text" }],
                      salary: [{ type: "number", label: "number" }, { type: "text", label: "text" }] }, B: {} };
  const calls = stub(setup(), (url) => (url === "/api/setup/possible-types" ? ways : setup()));
  mount(<ColumnsSection />);
  const chip = await screen.findByRole("button", { name: "Types emp_id could be" });
  expect(chip).toHaveTextContent("could be 2");
  expect(chip).toHaveAttribute("aria-haspopup", "dialog");
  expect(screen.queryByRole("button", { name: "Types salary could be" })).toBeNull();                 // text alone is no choice
  expect(screen.queryByRole("button", { name: "Read emp_id as number" })).toBeNull();                 // behind the chip
  await userEvent.click(chip);
  const pop = within(screen.getByRole("dialog", { name: "Types emp_id could be" }));
  expect(pop.queryByRole("button", { name: "Read emp_id as text" })).toBeNull();                     // already its type
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(chip).toHaveFocus();
  await userEvent.click(chip);
  await userEvent.click(screen.getByRole("button", { name: "Read emp_id as number" }));
  await waitFor(() => expect(writes(calls, "/api/setup/cell")).toHaveLength(1));
  expect(sent(calls, "/api/setup/cell")).toMatchObject({ row: 0, column: "Type", value: "number" });
  expect(screen.getByLabelText("Type, row 1")).toHaveFocus();
  await userEvent.click(chip);
  await userEvent.click(screen.getByRole("button", { name: "Read emp_id as date · 27/08/26" }));
  expect(getView().view).toBe("values");                                                               // the format is set there
});

test("Case is offered on text pairs only; blank says what the switch makes it", async () => {
  stub(setup());
  mount(<ColumnsSection />);
  await board();
  expect(within(screen.getByLabelText("Case, row 1")).getByRole("option", { name: "exact · default" })).toBeInTheDocument();
  expect(screen.queryByLabelText("Case, row 2")).toBeNull();          // salary reads as a number
});

test("Case reads as text until a pair sets its own; then it keeps its border", async () => {
  stub(setup({ rows: [row("emp_id", "EmployeeId"), row("last_name", "FullName", { Case: "ignore" })] }));
  mount(<ColumnsSection />);
  await board();
  expect(screen.getByLabelText("Case, row 1")).toHaveClass("sel", "case");
  expect(screen.getByLabelText("Case, row 1")).not.toHaveClass("set");
  expect(screen.getByLabelText("Case, row 2")).toHaveClass("set");
});

test("a step in plain words: the op's letters take their values, other values follow it", () => {
  expect(plainStep({ op: "part N split by S", params: { s: " ", n: "2" } })).toBe('part 2 split by " "');
  expect(plainStep({ op: "to date", params: { fmt: "%d/%m/%Y" } })).toBe("to date %d/%m/%Y");
  expect(plainStep({ op: "to date", params: { fmt: "" } })).toBe("to date");
  expect(plainStep({ op: "characters from N, M long", params: { n: "3", m: "4" } })).toBe("characters from 3, 4 long");
  expect(plainStep({ op: "replace text", params: { a: "-", b: "" } })).toBe('replace text "-" → ""');
  expect(plainStep({ op: "trim", params: {} })).toBe("trim");
});

test("the role buttons write the Key and Compare ticks, the second with the version the first answered", async () => {
  const keyed = setup({ rows: [row("emp_id", "EmployeeId", { "Common name": "emp_id", Key: true, Role: "key", tone: "pos" }), ...setup().rows.slice(1)],
                        keys: ["emp_id"], compare: ["salary"] });
  const calls = stub(keyed, () => setup({ rev: "2.b", rows: keyed.rows }));
  mount(<ColumnsSection />);
  await board();
  await userEvent.click(within(screen.getByRole("group", { name: "Role, row 1" })).getByRole("button", { name: "Skip" }));
  await waitFor(() => expect(writes(calls, "/api/setup/cell")).toHaveLength(2));
  expect(sent(calls, "/api/setup/cell", 0)).toEqual({ rev: "1.a", row: 0, column: "Key", value: false });
  expect(sent(calls, "/api/setup/cell", 1)).toEqual({ rev: "2.b", row: 0, column: "Compare", value: false });
});

test("Key on a compared pair is one tick", async () => {
  const calls = stub(setup());
  mount(<ColumnsSection />);
  await board();
  await userEvent.click(within(screen.getByRole("group", { name: "Role, row 2" })).getByRole("button", { name: "Key" }));
  await waitFor(() => expect(writes(calls, "/api/setup/cell")).toHaveLength(1));
  expect(sent(calls, "/api/setup/cell")).toEqual({ rev: "1.a", row: 1, column: "Key", value: true });
});

test("the row detail holds the common name, sent when the box is left, and what each side looks like", async () => {
  const s = setup({ rows: [row("emp_id", "EmployeeId", { "Common name": "emp_id", "A looks like": "integer" }), ...setup().rows.slice(1)] });
  const calls = stub(s);
  mount(<ColumnsSection />);
  await board();
  expect(screen.getByLabelText("HR column, row 1")).toHaveAttribute("title", "detected VARCHAR · looks like integer");
  await userEvent.click(screen.getByRole("button", { name: /More on row 1/ }));
  expect(screen.getByRole("button", { name: /More on row 1/ })).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("integer").parentElement).toHaveAttribute("title", expect.stringContaining("sample"));
  await userEvent.click(screen.getByRole("button", { name: /More on row 2/ }));
  const box = screen.getByLabelText("Common name, row 2");
  await userEvent.clear(box);
  await userEvent.type(box, "pay");
  expect(writes(calls, "/api/setup/cell")).toHaveLength(0);
  await userEvent.tab();
  await waitFor(() => expect(sent(calls, "/api/setup/cell")).toMatchObject({ row: 1, column: "Common name", value: "pay" }));
});

test("a pair's steps open under its row in the table, one at a time; Done and Esc close it and give the focus back", async () => {
  const s = setup();
  s.specs[1] = { ...s.specs[1], b_said: ["remove thousands separators"] };
  stub(s, (url) => (url === "/api/setup/steps" ? stepsMeta() : url.startsWith("/api/setup/topvalues") ? topValues() : s));
  mount(<ColumnsSection />);
  await board();
  const steps = screen.getByRole("button", { name: "Steps for salary: B · remove thousands separators" });
  await userEvent.click(steps);
  expect(getView().view).not.toBe("values");                         // inline, not the separate page
  expect(steps).toHaveAttribute("aria-expanded", "true");
  const panel = await screen.findByRole("region", { name: "Steps for salary and Salary" });
  expect(panel.closest("tr")).toHaveClass("cols-tx");
  expect(await within(panel).findByRole("table", { name: "Top values · HR" })).toBeInTheDocument();
  await userEvent.click(within(panel).getByRole("button", { name: "Done - back to the table" }));
  expect(screen.queryByRole("region", { name: "Steps for salary and Salary" })).toBeNull();
  await waitFor(() => expect(steps).toHaveFocus());
  const add = screen.getByRole("button", { name: "Add a step to emp_id" });
  await userEvent.click(add);
  expect(await screen.findByRole("region", { name: "Steps for emp_id and EmployeeId" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Steps for salary: B · remove thousands separators" }));
  expect(await screen.findByRole("region", { name: "Steps for salary and Salary" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Steps for emp_id and EmployeeId" })).toBeNull();   // one open at a time
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("region", { name: "Steps for salary and Salary" })).toBeNull();
  await waitFor(() => expect(screen.getByRole("button", { name: "Steps for salary: B · remove thousands separators" })).toHaveFocus());
});

test("the steps cell says them in plain words, with the engine's text in the tooltip", async () => {
  const s = setup();
  s.specs[1] = { ...s.specs[1], b_steps: [{ op: "part N split by S", params: { s: " ", n: "2" } }], b_said: ["part N split by S (separator=' ', N=2)"] };
  stub(s);
  mount(<ColumnsSection />);
  await board();
  const cell = screen.getByRole("button", { name: "Steps for salary: B · part N split by S (separator=' ', N=2)" });
  expect(cell).toHaveTextContent('B · part 2 split by " "');
  expect(cell).toHaveAttribute("title", "B · part N split by S (separator=' ', N=2)");
});

test("how each pair was made sits under More, not in a column; a guess carries the needs-a-decision dot", async () => {
  stub(setup({ rows: [row("emp_id", "EmployeeId"), row("last_name", "FullName", { "Matched by": "data" }),
                      row("hire_date", "HireDate", { "Matched by": "similar name" }), row("x", "y", { "Matched by": "you" })] }));
  mount(<ColumnsSection />);
  const t = await board();
  expect(within(t).queryByRole("columnheader", { name: "Matched by" })).toBeNull();     // the table fits the right area at 1440
  expect(screen.queryByText("guess · check")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: /^More on row 2/ }));
  expect(screen.getByText("guess · check")).toHaveClass("warn");
  await userEvent.click(screen.getByRole("button", { name: /^More on row 3/ }));
  expect(screen.getByText("similarity")).toBeInTheDocument();
  const dot = (n: number) => within(screen.getByRole("group", { name: `Role, row ${n}` }).closest("td")!).queryByText("needs a decision");
  expect(dot(2)?.parentElement).toHaveAttribute("title", "Matched by data - check the pair");
  expect(dot(3)?.parentElement).toHaveAttribute("title", "Matched by data - check the pair");    // similar name: check it too
  expect(dot(1)).toBeNull();
  expect(dot(4)).toBeNull();                                                                       // picked by hand
});

test("Match by data asks the server, shows what it found, and Apply sends it", async () => {
  const found = setup({ data_match: { columns: ["HR column", "PR column", "Values in common"], rows: [["department", "Dept", 100]], pairs: 1 } });
  const calls = stub(setup(), (url, init) => (url === "/api/setup/match" && init?.method === "POST" ? found : setup()));
  mount(<ColumnsSection />);
  await board();
  await userEvent.click(screen.getByRole("button", { name: "Match by data" }));
  expect(await screen.findByText("1 pair(s) of columns hold the same values.")).toBeInTheDocument();
  expect(screen.getByRole("table", { name: "Match by data" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Apply these pairs" }));
  await waitFor(() => expect(writes(calls, "/api/setup/match/apply")).toHaveLength(1));
});

test("Dismiss drops the data match, and nothing found says so", async () => {
  const none = setup({ data_match: { columns: [], rows: [], pairs: 0 } });
  const calls = stub(none, () => setup());
  mount(<ColumnsSection />);
  expect(await screen.findByText(/they look like genuinely different fields/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Apply these pairs" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  await waitFor(() => expect(calls.some(([u, i]) => u === "/api/setup/match" && i?.method === "DELETE")).toBe(true));
});

test("While Match by data works, the Columns head says pairing…", async () => {
  let done = (_: unknown) => {};
  stub(setup(), (url, init) => (url === "/api/setup/match" && init?.method === "POST" ? new Promise((r) => { done = r; }) : setup()));
  mount(<ColumnsSection />);
  await board();
  await userEvent.click(screen.getByRole("button", { name: "Match by data" }));
  expect(await screen.findByText("pairing…")).toBeInTheDocument();
  await act(async () => done(setup()));
  await waitFor(() => expect(screen.queryByText("pairing…")).toBeNull());
});

test("Match by data waits for a column left over on both sides", async () => {
  stub(setup({ can_match: false }));
  mount(<ColumnsSection />);
  await board();
  expect(screen.getByRole("button", { name: "Match by data" })).toBeDisabled();
});

test("Reset, Save mapping and Load mapping sit under Mapping; a refusal is said", async () => {
  const calls = stub(setup(), (url) => (url === "/api/setup/mapping" ? json({ detail: "Could not read the mapping file: no columns" }, 400) : setup()));
  mount(<ColumnsSection />);
  await board();
  expect(screen.queryByRole("link", { name: "Save mapping" })).toBeNull();
  const open = () => userEvent.click(screen.getByRole("button", { name: "Mapping" }));
  await open();
  expect(within(screen.getByRole("group", { name: "Mapping" })).getByRole("link", { name: "Save mapping" })).toHaveAttribute("href", "/api/setup/mapping");
  await userEvent.click(screen.getByRole("button", { name: "Reset to name matches" }));
  await waitFor(() => expect(writes(calls, "/api/setup/reset")).toHaveLength(1));
  if (!screen.queryByLabelText("Load mapping")) await open();
  await userEvent.upload(screen.getByLabelText("Load mapping"), new File(['{"columns": []}'], "mapping.json", { type: "application/json" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not read the mapping file: no columns");
  expect(sent(calls, "/api/setup/mapping")).toEqual({ text: '{"columns": []}' });
});

test("a table changed since is said, and fetched again", async () => {
  const calls = stub(setup(), () => json({ detail: "The column table changed since - it is shown again as it is now." }, 409));
  mount(<ColumnsSection />);
  await board();
  const before = reads(calls);
  await userEvent.selectOptions(screen.getByLabelText("Type, row 1"), "date");
  expect(await screen.findByRole("alert")).toHaveTextContent("The column table changed since");
  await waitFor(() => expect(reads(calls)).toBeGreaterThan(before));
});

test("the engine's notes, duplicate names and nothing paired are said", async () => {
  stub(setup({ said: [{ tone: "warning", text: "hire_date looks like a date" }], duplicates: ["name"], specs: [] }));
  mount(<ColumnsSection />);
  await board();
  expect(screen.getByText("hire_date looks like a date")).toHaveClass("note", "warning");
  expect(screen.getByText(/Common name used more than once/)).toBeInTheDocument();
  expect(screen.getByText("Nothing is paired yet - pick a counterpart for at least one column in the table.")).toBeInTheDocument();
});

test("a wide pair draws only the rows in sight", async () => {
  const many = Array.from({ length: VIRTUAL_FROM + 50 }, (_, i) => row(`a${i}`, `b${i}`));
  stub(setup({ rows: many }));
  mount(<ColumnsSection />);
  await board();
  await userEvent.click(screen.getByRole("button", { name: `Show all ${VIRTUAL_FROM + 50}` }));
  expect(screen.getAllByRole("row").length).toBeLessThan(60);
});

test("while Auto runs, the pairs known so far are read-only and the leftovers say pairing by values", async () => {
  stub(setup(), undefined, { compare: { ...IDLE.compare, busy: true },
                             log: { entries: [{ id: "1", at: "", kind: "Auto", label: "", state: "running", seconds: null, lines: [], page: "Compare" }] } });
  mount(<ColumnsSection />);
  expect(await screen.findByText("pairing…")).toBeInTheDocument();
  expect(screen.getAllByText("pairing by values…")).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "Match by data" })).toBeNull();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.getByText("EmployeeId")).toHaveClass("cb");
});

/** 55 pairs (keys at rows 11, 21, 31; row 41 paired by data), then 7 columns only in HR and 2 only in PR: 64 rows. */
function wide() {
  const pairs = Array.from({ length: 55 }, (_, i) => {
    const n = String(i + 1).padStart(2, "0");
    return row(`col_${n}`, `COL_${n}`, { "Common name": `col_${n}`, Key: [10, 20, 30].includes(i), "Matched by": i === 40 ? "data" : "name" });
  });
  const rows = [...pairs, ...Array.from({ length: 7 }, (_, i) => row(`hr_${i}`, "")), row("", "pr_a"), row("", "pr_b")];
  const keys = ["col_11", "col_21", "col_31"];
  return setup({ rows, keys, compare: pairs.map((r) => r["Common name"]).filter((c) => !keys.includes(c)),
                 only_a: rows.slice(55, 62).map((r) => r["A column"]), only_b: ["pr_a", "pr_b"],
                 specs: pairs.map((r) => ({ ...setup().specs[0], canon: r["Common name"], a_src: r["A column"], b_src: r["B column"] })) });
}
const shownRows = () => screen.getAllByRole("group", { name: /^Role, row / }).map((g) => g.getAttribute("aria-label")!.replace("Role, row ", ""));
const chip = (name: RegExp) => within(screen.getByRole("group", { name: "Show columns" })).getByRole("button", { name });

test("the default view: keys, then rows needing a decision, then file order - ten rows, and Show all", async () => {
  stub(wide());
  mount(<ColumnsSection />);
  await board();
  expect(shownRows()).toEqual(["11", "21", "31", "41", "56", "57", "58", "59", "60", "61"]);
  expect(screen.getByText("Showing 10 of 64")).toBeInTheDocument();
  expect(screen.getAllByText("needs a decision")).toHaveLength(7);
  expect(screen.getByText("55 pairs · 7 only in HR · 2 only in PR")).toBeInTheDocument();
  expect(screen.getByText("col_11 + col_21 + col_31", { selector: "code" })).toBeInTheDocument();
  expect(screen.getByText("52 columns")).toBeInTheDocument();                         // 55 pairs, 3 keys
  expect(screen.getByText("9 one-sided")).toBeInTheDocument();
  const all = screen.getByRole("button", { name: "Show all 64" });
  expect(all).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(all);
  expect(shownRows()).toHaveLength(64);
  expect(screen.getByText("Showing 64 of 64")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Show the first 10" }));
  expect(shownRows()).toHaveLength(10);
});

test("the filter chips count every row and narrow the table", async () => {
  stub(wide());
  mount(<ColumnsSection />);
  await board();
  expect(chip(/^All/)).toHaveAccessibleName("All 64");
  expect(chip(/^All/)).toHaveAttribute("aria-pressed", "true");
  expect(chip(/^Keys/)).toHaveAccessibleName("Keys 3");
  expect(chip(/^Needs a decision/)).toHaveAccessibleName("Needs a decision 10");
  expect(chip(/^Only in one side/)).toHaveAccessibleName("Only in one side 9");
  expect(screen.queryByRole("button", { name: /^Changed by Auto/ })).toBeNull();
  await userEvent.click(chip(/^Only in one side/));
  expect(chip(/^Only in one side/)).toHaveAttribute("aria-pressed", "true");
  expect(chip(/^All/)).toHaveAttribute("aria-pressed", "false");
  expect(shownRows()).toEqual(["56", "57", "58", "59", "60", "61", "62", "63", "64"]);
  expect(screen.getByText("9 of 64 match")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Show all/ })).toBeNull();
  await userEvent.click(chip(/^Keys/));
  expect(shownRows()).toEqual(["11", "21", "31"]);
  expect(chip(/^Needs a decision/)).toHaveAccessibleName("Needs a decision 10");      // counts stay of all rows
});

test("a chip with nothing to show says so", async () => {
  stub(setup({ rows: [row("emp_id", "EmployeeId")], only_a: [], only_b: [] }));
  mount(<ColumnsSection />);
  await board();
  await userEvent.click(chip(/^Needs a decision/));
  expect(screen.getByText("No columns need a decision.")).toBeInTheDocument();
  await userEvent.click(chip(/^Only in one side/));
  expect(screen.getByText("No column is only in one side.")).toBeInTheDocument();
});

test("search matches either side's name or the common name; nothing found offers Clear search", async () => {
  stub(wide());
  mount(<ColumnsSection />);
  await board();
  const box = screen.getByRole("searchbox", { name: "Search columns" });
  expect(box).toHaveAttribute("placeholder", "Search 64 columns");
  await userEvent.type(box, "PR_");
  await waitFor(() => expect(shownRows()).toEqual(["63", "64"]));
  expect(screen.getByText("2 of 64 match")).toBeInTheDocument();
  await userEvent.clear(box);
  await userEvent.type(box, "zzz");
  expect(await screen.findByText(/No column matches “zzz”\./)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
  await waitFor(() => expect(shownRows()).toHaveLength(10));
  expect(box).toHaveValue("");
});

test("the Order group: Name A–Z sorts on the left name and marks its header", async () => {
  stub(wide());
  mount(<ColumnsSection />);
  await board();
  const order = within(screen.getByRole("group", { name: "Order" }));
  expect(order.getByRole("button", { name: "Keys first" })).toHaveAttribute("aria-pressed", "true");
  const head = screen.getByRole("columnheader", { name: "HR column" });
  expect(head).not.toHaveAttribute("aria-sort");
  await userEvent.click(order.getByRole("button", { name: "Name A–Z" }));
  expect(head).toHaveAttribute("aria-sort", "ascending");
  expect(shownRows()).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  await userEvent.click(screen.getByRole("button", { name: "Show all 64" }));
  expect(shownRows().slice(-9)).toEqual(["56", "57", "58", "59", "60", "61", "62", "63", "64"]);    // hr_…, then pr_…
  await userEvent.click(order.getByRole("button", { name: "File order" }));
  expect(head).not.toHaveAttribute("aria-sort");
  expect(shownRows()[10]).toBe("11");
});

test("the dot says why a row needs a decision", async () => {
  const ways = { A: { salary: [{ type: "date", label: "date" }] }, B: {} };
  stub(setup(), (url) => (url === "/api/setup/possible-types" ? ways : setup()));
  mount(<ColumnsSection />);
  await screen.findByRole("button", { name: "Types salary could be" });
  const why = (n: number) => within(screen.getByRole("group", { name: `Role, row ${n}` }).closest("td")!).queryByText("needs a decision")?.parentElement;
  expect(why(1)).toBeUndefined();
  expect(why(2)).toHaveAttribute("title", "The type is uncertain");
  expect(why(3)).toHaveAttribute("title", "One-sided");
  expect(why(4)).toHaveAttribute("title", "One-sided");
});

test("Changed by Auto shows only while an Auto summary is held, with a sparkle on the types it set", async () => {
  const auto = { types_changed: [{ column: "salary", from: "text", to: "number" }], steps_added: 0 };
  stub(setup(), undefined, { compare: { ...IDLE.compare, auto } });
  mount(<ColumnsSection />);
  const c = await screen.findByRole("button", { name: "Changed by Auto 1" });
  expect(screen.getAllByRole("img", { name: "Set by Auto" })).toHaveLength(1);
  await userEvent.click(c);
  expect(shownRows()).toEqual(["2"]);
});

test("the Auto panel can press a chip from outside", async () => {
  stub(setup(), undefined, { compare: { ...IDLE.compare, auto: { types_changed: [{ column: "salary", from: "text", to: "number" }], steps_added: 0 } } });
  mount(<ColumnsSection />);
  await screen.findByRole("button", { name: "Changed by Auto 1" });
  act(() => setColumnView({ filter: "auto", search: "" }));
  expect(screen.getByRole("button", { name: "Changed by Auto 1" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("heading", { level: 2, name: "Columns" })).toHaveAttribute("id", "cols-h");
});

test("a reload keeps the setup and says so; with other columns it lists what is new and gone; Dismiss hides it", async () => {
  stub({ ...setup(), carried: { from: { A: "hr_employees.csv", B: "payroll_employees.csv" }, same: true, added: [], gone: [] } });
  const { unmount } = mount(<ColumnsSection />);
  expect(await screen.findByText(/Kept the setup from hr_employees\.csv and payroll_employees\.csv - same columns/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Dismiss the kept setup note" }));
  expect(screen.queryByText(/Kept the setup/)).toBeNull();
  unmount();
  stub({ ...setup(), rev: "9", carried: { from: { A: "hr.csv", B: "pr.csv" }, same: false, added: ["A:Dept"], gone: ["A:hire_date"] } });
  mount(<ColumnsSection />);
  expect(await screen.findByText(/for the columns both files still have\. New: A:Dept\. Gone: A:hire_date\./)).toBeInTheDocument();
});

test("both sides loaded but the table not built yet: the head says pairing, not the welcome", async () => {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    if (url === "/api/sources") return json(srcBody({ sides: { A: srcView("A", { loaded: true }), B: srcView("B", { loaded: true }), P: srcView("P") } }));
    if (url === "/api/setup") return json({ ready: false, names: ["HR", "PR"] });
    return json(IDLE.compare);
  }));
  mount(<ColumnsSection />);
  expect(await screen.findByText("Pairing the columns of both files…")).toBeInTheDocument();
  expect(screen.getByText("pairing columns…")).toBeInTheDocument();
  expect(screen.queryByText(/Every column from either file lands in one table/)).toBeNull();
});
