import { screen, waitFor, within } from "@testing-library/react";
import { vi } from "vitest";
import { ColumnsSection } from "../columns/ColumnsSection";
import { setForm } from "../sources/formStore";
import { body, META, view } from "../sources/testkit";
import { Workbench } from "../workbench/Workbench";
import { SetupSync } from "./SetupPage";
import { compareState, IDLE, json, mount, setup, type Call } from "./testkit";

function stub(s: unknown, loaded = true, cmp: unknown = IDLE.compare) {
  const calls: Call[] = [];
  const sides = body({ sides: { A: view("A", { loaded }), B: view("B", { loaded }), P: view("P") } });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    if (url === "/api/sources") return json(sides);
    if (url === "/api/setup" || url === "/api/setup/names") return json(s);
    if (url === "/api/compare") return json(cmp);
    if (url === "/api/log") return json(IDLE.log);
    return json({ columns: [], rows: [], error: "" });
  }));
  return calls;
}

test("nothing to pair until both sides are loaded", async () => {
  stub({ ready: false, names: ["Left", "Right"] }, false);
  mount(<><SetupSync /><ColumnsSection /></>);
  expect(await screen.findByText("appears once both sides are loaded")).toBeInTheDocument();
  expect(screen.queryByRole("table", { name: "Column table" })).toBeNull();
});

test("the Name boxes are sent to the server, and the board is headed by them", async () => {
  setForm("A", { name: "HR" });
  setForm("B", { name: "Payroll" });
  const calls = stub(setup({ names: ["HR", "Payroll"] }));
  mount(<><SetupSync /><ColumnsSection /></>);
  await waitFor(() => expect(calls.some(([u, i]) => u === "/api/setup/names" && i?.method === "PUT")).toBe(true));
  expect(JSON.parse(calls.find(([u]) => u === "/api/setup/names")![1]!.body as string)).toEqual({ A: "HR", B: "Payroll" });
  expect(await screen.findByRole("columnheader", { name: "Payroll column" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 2, name: "Columns" })).toBeInTheDocument();
});

test("with nothing paired the section says to pick a counterpart", async () => {
  stub(setup({ specs: [], pairs: 0, compare: [] }));
  mount(<><SetupSync /><ColumnsSection /></>);
  expect(await screen.findByText("Nothing is paired yet - pick a counterpart for at least one column in the table.")).toBeInTheDocument();
  expect(screen.getByText("0 pairs · 1 only in HR · 1 only in PR")).toBeInTheDocument();
});

test("the setup view is the workbench: with neither side loaded the welcome takes the right area and Sources asks for both", async () => {
  stub({ ready: false, names: ["Left", "Right"] }, false, compareState({ gate: "load" }));
  mount(<Workbench meta={META} />);
  const main = document.getElementById("wb-main")!;
  expect(await within(main).findByRole("region", { name: "Welcome" })).toBeInTheDocument();
  const side = screen.getByRole("complementary", { name: "Setup" });
  await waitFor(() => expect(within(side).getByRole("button", { name: "Sources" })).toHaveAccessibleDescription("load both sides to continue"));
  expect(within(side).getByRole("region", { name: "File A" })).toBeInTheDocument();
});

test("both sides loaded: no welcome, the column table in the right area", async () => {
  stub(setup(), true, compareState());
  mount(<Workbench meta={META} />);
  const main = document.getElementById("wb-main")!;
  expect(await within(main).findByRole("table", { name: "Column table" })).toBeInTheDocument();
  expect(within(main).queryByRole("region", { name: "Welcome" })).toBeNull();
});
