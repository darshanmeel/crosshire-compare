import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { FiltersBox } from "./FiltersBox";
import { HowValuesRead } from "./HowValuesRead";
import { ValuesEditor } from "./ValuesEditor";
import { getView, setView } from "../shell/view";
import { json, mount, setup, stepsMeta, topValues, type Call } from "../setup/testkit";
import { TransformBox, numberToStart } from "./TransformBox";

const META = stepsMeta();
const TRY = { columns: ["In the file", "After the steps", "Compared as", "Converts"], rows: [["12,686.95", "12686.95", "12686.95", "yes"]], error: "" };
const FILTERS = { rev: "0", rows: [{ "Apply to": "Both", Column: "", Operator: "=", Value: "", Type: "auto" }], columns: ["emp_id", "salary"],
                  apply_to: ["Both", "HR", "PR"], ops: ["=", "between", "is null"], types: ["auto", "string", "number", "date"], error: "" };

function stub(answer: (url: string, init?: RequestInit) => Response | unknown) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    const a = answer(url, init);
    return a instanceof Response ? a : json(a);
  }));
  return calls;
}
const bodies = (calls: Call[], url: string) =>
  calls.filter(([u, i]) => u === url && i?.body).map(([, i]) => JSON.parse(i!.body as string));

const SALARY = { ...setup().specs[1], b_steps: [{ op: "trim", params: {} as Record<string, string> }, { op: "left N characters", params: { n: "10" } }],
                 b_said: ["trim", "left N characters (N=10)"] };
const S = setup({ specs: [setup().specs[0], SALARY] });
const TRY_B = { columns: TRY.columns, rows: [["12,686.95", "12686.95", "12686.95", "yes"], ["7,713.67", "7713.67", "7713.67", "yes"]], error: "" };
const TRY_A = { columns: TRY.columns, rows: [["12686.95", "12686.95", "12686.95", "yes"], ["7713.60", "7713.60", "7713.6", "yes"]], error: "" };
const CHECK = { columns: ["Column", "Side", "Read as", "Values", "Converted", "Failed"],
                rows: [["emp_id", "HR", "date", 3000, 3000, 0], ["emp_id", "PR", "date", 2985, 2980, 5]], said: "" };

/** The server for the editor: the setup, the step meta, both sides' first rows, the check. */
function server(over: (url: string, init?: RequestInit) => unknown = () => undefined) {
  return stub((url, init) => {
    const o = over(url, init);
    if (o !== undefined) return o;
    if (url === "/api/setup/steps" && !init?.method) return META;
    if (url.startsWith("/api/setup/try")) return url.endsWith("which=A") ? TRY_A : TRY_B;
    if (url.startsWith("/api/setup/topvalues")) return topValues(Number(new URL(url, "http://x").searchParams.get("n")));
    if (url === "/api/setup/check") return CHECK;
    if (url === "/api/setup/settings") return S.settings;
    return S;
  });
}
const stepBodies = (calls: Call[]) => bodies(calls, "/api/setup/steps");

test("the values editor: the pairs on the left, the chosen pair's steps, the preview of both sides and the match", async () => {
  setView({ view: "values", pair: 1 });
  const calls = server();
  mount(<ValuesEditor />);
  expect(await screen.findByRole("region", { name: "Steps for salary and Salary" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "salary and Salary" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "emp_id and EmployeeId" })).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByText("B · 2 steps")).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "PR steps · 2" })).toHaveAttribute("aria-pressed", "true");
  const list = screen.getByRole("list", { name: "PR steps" });
  expect(list.querySelectorAll(".pstep")).toHaveLength(2);
  expect(list).toHaveTextContent("trim");
  expect(screen.getByLabelText("N, step 2")).toHaveValue(10);
  expect(await screen.findByText("12,686.95")).toBeInTheDocument();
  await waitFor(() => expect(screen.getAllByRole("img", { name: "matches" })).toHaveLength(1));
  expect(screen.getAllByRole("img", { name: "differs" })).toHaveLength(1);
  expect(screen.getByText("1 of 2 shown rows match after these steps")).toBeInTheDocument();
  expect(screen.getByText("7713.6").closest("td")).toHaveClass("ca");                  // the other side in its colour
  expect(screen.getByRole("columnheader", { name: /salary$/ })).toHaveAttribute("title", "HR as it is compared, the same row of its file");
  expect(calls.some(([u]) => u === "/api/setup/try?canon=salary&which=B")).toBe(true);
  expect(calls.some(([u]) => u === "/api/setup/try?canon=salary&which=A")).toBe(true);
  await userEvent.click(screen.getByRole("button", { name: "HR steps · 0" }));
  expect(screen.getByText(/^No steps - HR reads/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "emp_id and EmployeeId" }));
  expect(getView().pair).toBe(0);
  expect(await screen.findByRole("region", { name: "Steps for emp_id and EmployeeId" })).toBeInTheDocument();
});

test("Add a step: a chip with parameters opens the new step, one without adds at once; Copy goes to the other side", async () => {
  setView({ pair: 1 });
  const calls = server();
  mount(<ValuesEditor />);
  const add = await screen.findByRole("group", { name: "Add a step" });
  expect([...add.querySelectorAll("button")].map((b) => b.textContent)).toEqual(
    ["trim", "left N characters…", "replace text…", "to date…", "custom expression…"]);
  await userEvent.click(screen.getByRole("button", { name: "left N characters…" }));
  expect(screen.getByLabelText("N")).toHaveValue(6);
  await userEvent.click(screen.getByRole("button", { name: "Add step" }));
  await waitFor(() => expect(stepBodies(calls)[0]).toEqual(
    { canon: "salary", which: "B", action: "add", step: { op: "left N characters", params: { n: "6" } } }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Add step" })).toBeNull());
  await userEvent.click(screen.getByRole("button", { name: "trim" }));
  await waitFor(() => expect(stepBodies(calls)[1]).toEqual({ canon: "salary", which: "B", action: "add", step: { op: "trim", params: {} } }));
  expect(screen.getByRole("button", { name: "Copy to HR" }).closest(".vx-sides")).not.toBeNull();   // on the side switch's row
  await userEvent.click(screen.getByRole("button", { name: "Copy to HR" }));
  await waitFor(() => expect(stepBodies(calls)[2]).toMatchObject({ action: "copy", which: "B", step: null }));
  await userEvent.click(screen.getByRole("button", { name: "Clear" }));
  await waitFor(() => expect(stepBodies(calls)[3]).toMatchObject({ action: "clear", which: "B" }));
});

test("move up, remove and a changed parameter send the side's steps again in their new order", async () => {
  setView({ pair: 1 });
  const calls = server();
  mount(<ValuesEditor />);
  expect(await screen.findByRole("button", { name: "Move step 1 up" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Move step 2 up" }));
  await waitFor(() => expect(stepBodies(calls)).toHaveLength(3));
  expect(stepBodies(calls).map((b) => [b.action, b.step?.op ?? null])).toEqual(
    [["clear", null], ["add", "left N characters"], ["add", "trim"]]);
  await waitFor(() => expect(screen.getByRole("button", { name: "Remove step 2" })).toBeEnabled());
  await userEvent.click(screen.getByRole("button", { name: "Remove step 2" }));
  await waitFor(() => expect(stepBodies(calls)).toHaveLength(4));
  expect(stepBodies(calls)[3]).toMatchObject({ action: "pop", which: "B" });
  await waitFor(() => expect(screen.getByRole("button", { name: "Remove step 1" })).toBeEnabled());
  await userEvent.click(screen.getByRole("button", { name: "Remove step 1" }));
  await waitFor(() => expect(stepBodies(calls)).toHaveLength(6));
  expect(stepBodies(calls).slice(4).map((b) => [b.action, b.step?.op ?? null])).toEqual([["clear", null], ["add", "left N characters"]]);
  const n = screen.getByLabelText("N, step 2");
  await userEvent.clear(n);
  await userEvent.type(n, "12");
  await userEvent.tab();
  await waitFor(() => expect(stepBodies(calls)).toHaveLength(9));
  expect(stepBodies(calls).at(-1)).toEqual({ canon: "salary", which: "B", action: "add", step: { op: "left N characters", params: { n: "12" } } });
});

test("a step the server refuses is said, and a date step offers the spellings", async () => {
  server((url, init) => url === "/api/setup/steps" && init?.method === "POST"
    ? json({ detail: "Type the find first - one space counts." }, 400) : undefined);
  mount(<ValuesEditor />);
  await userEvent.click(await screen.findByRole("button", { name: "to date…" }));
  await userEvent.selectOptions(screen.getByLabelText("What the value looks like"), "27/08/2026");
  expect(screen.getByLabelText("or a format")).toHaveValue("%d/%m/%Y");
  await userEvent.click(screen.getByRole("button", { name: "replace text…" }));
  expect(screen.getByLabelText("find")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Add to both" }));       // no steps on either side: one list
  expect(await screen.findByText("Type the find first - one space counts.")).toBeInTheDocument();
});

test("the custom expression step searches DuckDB's functions", async () => {
  const FNS = { columns: ["name", "template", "description", "example"],
                rows: [["split_part", "split_part(x, 'sep', 2)", "Splits the string", "split_part('a b', ' ', 2)"]] };
  server((url) => (url === "/api/setup/functions" ? FNS : undefined));
  mount(<ValuesEditor />);
  await userEvent.click(await screen.findByRole("button", { name: "custom expression…" }));
  expect(screen.getByLabelText("expression, x = the value")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("DuckDB functions"), "split_part");
  expect(await screen.findByText(/Splits the string/)).toBeInTheDocument();
});

test("the head changes the type, Check counts what converts, and the other conversions open their pair", async () => {
  const calls = server();
  mount(<ValuesEditor />);
  await userEvent.selectOptions(await screen.findByLabelText("Type · both sides"), "date");
  await waitFor(() => expect(bodies(calls, "/api/setup/type")[0]).toEqual({ canon: "emp_id", kind: "date" }));
  expect(screen.getByText("paired by name")).toBeInTheDocument();
  expect(screen.getByText("exact case")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Check this column on all rows" }));
  expect(await screen.findByText("HR: 3,000 of 3,000 convert · PR: 2,980 of 2,985 convert")).toBeInTheDocument();
  expect(screen.getByRole("table", { name: "Conversion check" })).toBeInTheDocument();
  expect(bodies(calls, "/api/setup/check")[0]).toEqual({ canon: "emp_id" });
  expect(screen.getByText("HR: as in the file · PR: trim → left 10 characters → number")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Edit salary and Salary" }));
  expect(getView().pair).toBe(1);
  expect(await screen.findByRole("region", { name: "Steps for salary and Salary" })).toBeInTheDocument();
});

test("before both sides are loaded the editor says so, and Back goes to the column table", async () => {
  server((url) => (url === "/api/setup" ? { ready: false, names: ["HR", "PR"] } : undefined));
  mount(<ValuesEditor />);
  expect(await screen.findByText(/^Load both sides first/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Back to the column table" }));
  expect(getView()).toMatchObject({ view: "setup", anchor: "columns" });
});

test("How values are read sits in the editor: a switch is sent at once, a typed box when it is left", async () => {
  const calls = stub(() => setup().settings);
  mount(<HowValuesRead settings={setup().settings} />);
  expect(screen.getByRole("group", { name: "How values are read" })).toBeInTheDocument();
  await userEvent.click(screen.getByLabelText("Ignore case in values"));
  await waitFor(() => expect(bodies(calls, "/api/setup/settings")[0]).toEqual({ ignore_case: true }));
  await userEvent.click(screen.getByLabelText("Empty string is null"));
  await waitFor(() => expect(bodies(calls, "/api/setup/settings")[1]).toEqual({ empty_as_null: false }));
  await userEvent.click(screen.getByLabelText("Trim whitespace"));
  await waitFor(() => expect(bodies(calls, "/api/setup/settings")[2]).toEqual({ trim: false }));
  expect(screen.getByLabelText("Null on both sides counts as equal")).toBeChecked();
  await userEvent.click(screen.getByLabelText("Null on both sides counts as equal"));
  await waitFor(() => expect(bodies(calls, "/api/setup/settings")[3]).toEqual({ nulls_equal: false }));
  calls.length = 0;
  const tol = screen.getByLabelText("Numeric tolerance");
  await userEvent.clear(tol);
  await userEvent.type(tol, "0.5");
  expect(bodies(calls, "/api/setup/settings")).toHaveLength(0);
  await userEvent.tab();
  await waitFor(() => expect(bodies(calls, "/api/setup/settings")[0]).toEqual({ tolerance: 0.5 }));
  const nulls = screen.getByLabelText("Null tokens");
  expect(nulls).toHaveValue("NULL, N/A");
  await userEvent.type(nulls, ", -");
  await userEvent.tab();
  await waitFor(() => expect(bodies(calls, "/api/setup/settings")[1]).toEqual({ null_tokens: "NULL, N/A, -" }));
  expect(calls.every(([, i]) => (i?.headers as Record<string, string>)["X-Compare"] === "1")).toBe(true);
});

test("the filters: a row added, a value typed, and what the server cannot read said", async () => {
  let view = FILTERS;
  const calls = stub((url, init) => {
    if (url === "/api/setup/filters" && init?.method === "PUT") {
      const rows = JSON.parse(init.body as string).rows;
      view = { ...FILTERS, rows, error: rows.some((r: { Operator: string; Value: string }) => r.Operator === "between" && !r.Value.includes(","))
        ? "'between' on salary needs two values, e.g. 2026-07-20, 2026-07-31" : "" };
    }
    return view;
  });
  mount(<FiltersBox />);
  await userEvent.click(await screen.findByRole("button", { name: "Add a filter" }));     // the one line: the held blank row opens
  await userEvent.selectOptions(screen.getByLabelText("Column, filter 1"), "salary");
  await userEvent.selectOptions(screen.getByLabelText("Operator, filter 1"), "between");
  await userEvent.type(screen.getByLabelText("Value, filter 1"), "1");
  await userEvent.tab();
  expect(await screen.findByText(/'between' on salary needs two values/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Add a filter" }));
  await waitFor(() => expect(screen.getByLabelText("Column, filter 2")).toBeInTheDocument());
  await userEvent.click(screen.getByRole("button", { name: "Remove filter 1" }));
  await waitFor(() => expect(bodies(calls, "/api/setup/filters").at(-1)!.rows).toHaveLength(1));
});

test("the filters: a typed value and an Operator changed at once are sent one after the other, from the latest rows", async () => {
  let view = FILTERS;
  const calls = stub((url, init) => {
    if (url === "/api/setup/filters" && init?.method === "PUT") {
      const body = JSON.parse(init.body as string);
      view = { ...FILTERS, rev: String(Number(view.rev) + 1), rows: body.rows };
    }
    return view;
  });
  mount(<FiltersBox />);
  await userEvent.click(await screen.findByRole("button", { name: "Add a filter" }));     // the one line: the held blank row opens
  await userEvent.type(screen.getByLabelText("Value, filter 1"), "2026-01-01");
  await userEvent.selectOptions(screen.getByLabelText("Operator, filter 1"), "between");     // the blur and this change race
  await waitFor(() => expect(bodies(calls, "/api/setup/filters")).toHaveLength(2));
  const last = bodies(calls, "/api/setup/filters").at(-1)!;
  expect(last.rows[0]).toMatchObject({ Operator: "between", Value: "2026-01-01" });
  expect(last.rev).toBe("1");
});

test("the filters: a 409 shows the filters as they are now and says why", async () => {
  let held = FILTERS;
  stub((url, init) => {
    if (url === "/api/setup/filters" && init?.method === "PUT") {
      held = { ...FILTERS, rev: "5", rows: [{ ...FILTERS.rows[0], Value: "elsewhere" }] };
      return new Response(JSON.stringify({ detail: "The filters changed since - they are shown again as they are now." }),
                          { status: 409, headers: { "Content-Type": "application/json" } });
    }
    return held;
  });
  mount(<FiltersBox />);
  await userEvent.click(await screen.findByRole("button", { name: "Add a filter" }));     // the one line: the held blank row opens
  await userEvent.selectOptions(screen.getByLabelText("Operator, filter 1"), "between");
  expect(await screen.findByText(/The filters changed since/)).toBeInTheDocument();
  await waitFor(() => expect(screen.getByLabelText("Value, filter 1")).toHaveValue("elsewhere"));
});

test("How values are read: the null-token and order captions are info buttons whose text shows when pressed", async () => {
  server();
  mount(<HowValuesRead settings={S.settings} />);
  const order = screen.getByRole("button", { name: "Order, per value" });
  expect(order).toHaveAttribute("title", "Order, per value: transform steps → null folding → trim → type.");
  expect(order).toHaveAccessibleDescription("Order, per value: transform steps → null folding → trim → type.");
  await userEvent.click(order);
  expect(order).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText(/^Order, per value:/)).not.toHaveClass("sr-only");
  const nulls = screen.getByRole("button", { name: "About null tokens" });
  expect(nulls).toHaveAccessibleDescription("Comma separated, any case - read as null on both sides");
  expect(screen.getByLabelText("Null tokens")).toHaveAttribute("title", "Comma separated, any case - read as null on both sides");
});

const EXPR = { op: "custom expression", params: { expr: "case when x is null then 0 else x end" } as Record<string, string> };
test("after a Remove, focus goes to the step now in its place or the one before - not the page, so Esc still closes", async () => {
  setView({ pair: 1 });
  const ONE = setup({ specs: [setup().specs[0], { ...SALARY, b_steps: SALARY.b_steps.slice(0, 1), b_said: SALARY.b_said.slice(0, 1) }] });
  let popped = false;
  server((url, init) => {
    if (url === "/api/setup/steps" && init?.method === "POST" && JSON.parse(String(init.body)).action === "pop") popped = true;
    return popped && (url === "/api/setup" || (url === "/api/setup/steps" && init?.method === "POST")) ? ONE : undefined;
  });
  mount(<ValuesEditor />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Remove step 2" })).toBeEnabled());
  await userEvent.click(screen.getByRole("button", { name: "Remove step 2" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Remove step 1" })).toHaveFocus());
  expect(screen.queryByRole("button", { name: "Remove step 2" })).toBeNull();
});

const BOTH = { ...setup().specs[1], a_steps: [EXPR], b_steps: [EXPR], a_said: ["custom expression (x=…)"], b_said: ["custom expression (x=…)"] };

test("both sides alike: one list, a short line, and every edit goes to both sides", async () => {
  const S2 = setup({ specs: [setup().specs[0], BOTH] });
  setView({ pair: 1 });
  const calls = server((url, init) => (url === "/api/setup" || (url === "/api/setup/steps" && init?.method === "POST") ? S2 : undefined));
  mount(<ValuesEditor />);
  expect(await screen.findByRole("button", { name: /^Both sides · 1/ })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("list", { name: "Steps on both sides" })).toHaveTextContent("custom expression");
  expect(screen.getByText("Both:").closest("p")).toHaveTextContent("Both: custom expression · compared as number");
  expect(screen.queryByRole("button", { name: /^Copy to/ })).toBeNull();
  const box = screen.getByLabelText("expression, x = the value, step 1");
  expect(box.tagName).toBe("TEXTAREA");                                   // the whole row, many lines
  await userEvent.click(screen.getByRole("button", { name: "trim" }));
  await waitFor(() => expect(stepBodies(calls).map((b) => [b.which, b.action])).toEqual([["A", "add"], ["B", "add"]]));
  await waitFor(() => expect(screen.getByRole("button", { name: "Remove step 1" })).toBeEnabled());
  await userEvent.click(screen.getByRole("button", { name: "Remove step 1" }));
  await waitFor(() => expect(stepBodies(calls).slice(2).map((b) => [b.which, b.action])).toEqual([["A", "pop"], ["B", "pop"]]));
});

test("choosing Both on a pair whose sides differ copies the steps on screen to the other side", async () => {
  setView({ pair: 1 });
  const COPIED = setup({ specs: [setup().specs[0], { ...SALARY, a_steps: SALARY.b_steps, a_said: SALARY.b_said }] });
  let copied = false;
  const calls = server((url, init) => {
    if (url === "/api/setup/steps" && init?.method === "POST") { copied = true; return COPIED; }
    return url === "/api/setup" && copied ? COPIED : undefined;
  });
  mount(<ValuesEditor />);
  expect(await screen.findByRole("button", { name: "PR steps · 2" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("HR:").closest("p")).toHaveTextContent("HR: as in the file · PR: trim → left 10 characters · compared as number");
  await userEvent.click(screen.getByRole("button", { name: /^Both sides/ }));
  await waitFor(() => expect(stepBodies(calls)[0]).toMatchObject({ action: "copy", which: "B" }));
  expect(screen.getByRole("button", { name: /^Both sides/ })).toHaveAttribute("aria-pressed", "true");
});

test("an expression the server refuses is said under it and the steps stay as they were", async () => {
  const S2 = setup({ specs: [setup().specs[0], BOTH] });
  setView({ pair: 1 });
  const calls = server((url, init) => {
    if (url === "/api/setup") return S2;
    if (url === "/api/setup/steps" && init?.method === "POST") {
      const b = JSON.parse(init.body as string);
      return b.action === "add" && b.step.params.expr !== EXPR.params.expr ? json({ detail: "The brackets don't match - 2 opened, 1 closed." }, 400) : S2;
    }
    return undefined;
  });
  mount(<ValuesEditor />);
  const box = await screen.findByLabelText("expression, x = the value, step 1");
  await userEvent.clear(box);
  await userEvent.type(box, "upper(trim(x)");
  await userEvent.tab();
  expect(await screen.findByText("The brackets don't match - 2 opened, 1 closed.")).toBeInTheDocument();
  const sent = stepBodies(calls).map((b) => [b.which, b.action, b.step?.params?.expr ?? null]);
  expect(sent).toEqual([["A", "clear", null], ["A", "add", "upper(trim(x)"], ["A", "clear", null], ["A", "add", EXPR.params.expr]]);  // put back; B untouched
});

test("both sides alike: a changed parameter is sent to both sides; one that fails puts the first back", async () => {
  const LEFT = { op: "left N characters", params: { n: "4" } as Record<string, string> };
  const S2 = setup({ specs: [setup().specs[0], { ...setup().specs[1], a_steps: [LEFT], b_steps: [LEFT], a_said: ["left N characters (N=4)"], b_said: ["left N characters (N=4)"] }] });
  setView({ pair: 1 });
  let failB = false;
  const calls = server((url, init) => {
    if (url === "/api/setup") return S2;
    if (url === "/api/setup/steps" && init?.method === "POST") {
      const b = JSON.parse(init.body as string);
      return failB && b.which === "B" && b.action === "add" && b.step.params.n === "9" ? json({ detail: "B refused" }, 400) : S2;
    }
    return undefined;
  });
  mount(<ValuesEditor />);
  const n = await screen.findByLabelText("N, step 1");
  await userEvent.clear(n);
  await userEvent.type(n, "6");
  await userEvent.tab();
  await waitFor(() => expect(stepBodies(calls).filter((b) => b.action === "add").map((b) => [b.which, b.step.params.n])).toEqual([["A", "6"], ["B", "6"]]));
  calls.length = 0;
  failB = true;
  await userEvent.clear(n);
  await userEvent.type(n, "9");
  await userEvent.tab();
  expect(await screen.findByText("B refused")).toBeInTheDocument();
  const adds = stepBodies(calls).filter((b) => b.action === "add").map((b) => [b.which, b.step.params.n]);
  expect(adds.at(-1)).toEqual(["A", "4"]);                               // A put back to what both had
});

test("a number pair's own tolerance: absolute and relative %, sent with the version; the preview honours it", async () => {
  setView({ view: "values", pair: 1 });
  const tol = setup({ specs: [setup().specs[0], { ...SALARY, kind: "number", tolerance: 0.1, rel_tolerance: null }] });
  const calls = server((url, init) => (url === "/api/setup/tolerance" && init?.method === "PUT" ? tol : undefined));
  mount(<ValuesEditor />);
  const abs = await screen.findByLabelText("Absolute tolerance for salary");
  expect(abs).toHaveAttribute("placeholder", `global ${S.settings.tolerance}`);
  await userEvent.type(abs, "0.1");
  await userEvent.tab();
  await waitFor(() => expect(bodies(calls, "/api/setup/tolerance")).toEqual([{ rev: S.rev, canon: "salary", abs: 0.1, rel_pct: null }]));
  await waitFor(() => expect(screen.getAllByRole("img", { name: "matches" })).toHaveLength(2));   // 7713.60 vs 7713.67 within 0.1
  await userEvent.click(screen.getByRole("button", { name: "Clear the tolerance for salary" }));
  await waitFor(() => expect(bodies(calls, "/api/setup/tolerance")[1]).toEqual({ rev: S.rev, canon: "salary", abs: null, rel_pct: null }));
  expect(screen.getByLabelText("Relative tolerance % for salary")).toHaveAttribute("placeholder", "none");
});

test("the step picker: steps by group, a search narrows them, nothing found is said", async () => {
  setView({ pair: 1 });
  server();
  mount(<TransformBox s={S} pair={1} inline />);
  const add = await screen.findByRole("group", { name: "Add a step" });
  expect(within(add).getByRole("group", { name: "Clean" })).toHaveTextContent("trim");
  expect(within(add).getByRole("group", { name: "Convert" })).toHaveTextContent("to date…");
  await userEvent.type(screen.getByRole("searchbox", { name: "Find a step" }), "REPL");
  expect(within(add).getAllByRole("button").map((b) => b.textContent)).toEqual(["replace text…"]);
  expect(within(add).queryByRole("group", { name: "Clean" })).toBeNull();
  await userEvent.click(within(add).getByRole("button", { name: "replace text…" }));
  expect(screen.getByLabelText("find")).toBeInTheDocument();               // its parameters open as before
  await userEvent.clear(screen.getByRole("searchbox", { name: "Find a step" }));
  await userEvent.type(screen.getByRole("searchbox", { name: "Find a step" }), "zzz");
  expect(within(add).getByText("No step called “zzz”.")).toBeInTheDocument();
});

test("the top values: each side's values as compared, a match mark in words, the headline, Top 5 or 10", async () => {
  const calls = server();
  mount(<TransformBox s={S} pair={1} inline />);
  expect(await screen.findByRole("status")).toHaveTextContent("Counting the values…");
  const hr = await screen.findByRole("table", { name: "Top values · HR" });
  expect(screen.getByText("HR values found in PR", { exact: false }).closest("p")).toHaveTextContent("2 of 3 HR values found in PR");
  expect(within(hr).getAllByRole("row")[1]).toHaveTextContent("Okafor1,20040.00 % match");
  expect(within(hr).getAllByRole("row")[3]).toHaveTextContent("Dubois30.10 % not in PR");
  expect(within(screen.getByRole("table", { name: "Top values · PR" })).queryByText("not in HR")).toBeNull();
  expect(screen.queryByRole("region", { name: "Preview" })).toBeNull();     // inline: the first-rows preview gives way
  expect(calls.some(([u]) => u === "/api/setup/topvalues?canon=salary&n=10")).toBe(true);
  await userEvent.click(screen.getByRole("button", { name: "Top 5" }));
  await waitFor(() => expect(calls.some(([u]) => u === "/api/setup/topvalues?canon=salary&n=5")).toBe(true));
});

test("the top values: a step the server cannot read is said in its words", async () => {
  server((url) => (url.startsWith("/api/setup/topvalues") ? { error: "DuckDB says: no function called +*", n: 10, A: null, B: null } : undefined));
  mount(<TransformBox s={S} pair={1} inline />);
  expect(await screen.findByRole("alert")).toHaveTextContent("DuckDB says: no function called +*");
  expect(screen.queryByRole("table", { name: "Top values · HR" })).toBeNull();
});

test("a step's form starts a position at 1, a length at 6: part N split by S no longer opens on part 6", () => {
  expect(numberToStart("part N split by S", "n")).toBe("1");
  expect([numberToStart("characters from N, M long", "n"), numberToStart("characters from N, M long", "m")]).toEqual(["1", "4"]);
  expect([numberToStart("left N characters", "n"), numberToStart("pad left to N with C", "n")]).toEqual(["6", "6"]);
});
