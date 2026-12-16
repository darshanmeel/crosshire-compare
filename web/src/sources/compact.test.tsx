// web/src/sources/compact.test.tsx - the Compare page's compact card for a loaded side: four lines,
// warn chips, Columns (N), the Preview drawer, Show details, the out-of-space link, and the Sources
// disclosure's answer line.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { setForm } from "./formStore";
import { getView } from "../shell/view";
import { SideCard } from "./SideCard";
import { SourcesCards, useSourcesLine } from "./SourcesSection";
import { body, json, META, mount, serve, view } from "./testkit";

const SCHEMA = { label: "hr.csv", kind: "csv", columns: [{ name: "emp_id", type: "VARCHAR" }, { name: "first_name", type: "VARCHAR" }], error: "" };
const HR = view("A", { loaded: true, name: "HR", label: "hr_employees.csv", rows: 3000, columns: ["emp_id", "first_name"], snapshot: true });
const PAY = view("B", { loaded: true, name: "Payroll", label: "payroll.csv", rows: 2985, columns: ["EmployeeId"] });
const SPACE = "DuckDB ran out of disk space in the work folder - free some space or pick another folder.";

function Line() { return <p data-testid="line">{useSourcesLine()}</p>; }

test("a loaded side is four lines: name and status, the file, rows × columns, how it was read - then its actions", async () => {
  serve(body({ sides: { A: HR, B: view("B"), P: view("P") } }), { "/api/sources/A/schema": SCHEMA });
  setForm("A", { how: "path", path: "D:/data/hr_employees.csv", name: "HR" });
  mount(<SideCard tag="A" meta={META} />);
  await screen.findByRole("button", { name: "Show details" });
  const A = screen.getByRole("region", { name: "File A" });
  expect(within(A).getByRole("status")).toHaveTextContent("Loaded");
  expect(within(A).getByLabelText("Name")).toHaveValue("HR");                         // still editable
  expect(within(A).getByText("hr_employees.csv")).toHaveAttribute("title", "D:/data/hr_employees.csv");
  expect(within(A).getByText("3,000 rows × 2 columns")).toBeInTheDocument();
  expect(within(A).getByText(/header · skip 0 · snapshot/)).toHaveTextContent(", · header · skip 0 · snapshot");
  expect(within(A).getByRole("button", { name: /^Rows to read: all/ })).toBeInTheDocument();
  expect(within(A).getByRole("button", { name: "Preview 10 rows" })).toBeInTheDocument();
  for (const gone of ["Delimiter", "First row is a header", "Path to CSV or JSON"]) expect(within(A).queryByLabelText(gone)).toBeNull();
  expect(within(A).queryByRole("button", { name: /^Load/ })).toBeNull();
  expect(within(A).queryByRole("button", { name: /set aside|warning|changed/ })).toBeNull();   // no chip when nothing applies
});

test("Show details opens the full card in place, every pinned name there; Hide details closes it", async () => {
  serve(body({ sides: { A: HR, B: view("B"), P: view("P") } }), { "/api/sources/A/schema": SCHEMA });
  setForm("A", { how: "path", path: "D:/data/hr_employees.csv", name: "HR" });
  mount(<SideCard tag="A" meta={META} />);
  const details = await screen.findByRole("button", { name: "Show details" });
  const A = screen.getByRole("region", { name: "File A" });
  expect(details).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(details);
  expect(details).toHaveAttribute("aria-expanded", "true");
  expect(within(A).getByRole("radiogroup", { name: "Source of HR" })).toBeInTheDocument();
  expect(within(A).getByRole("radio", { name: "Path on disk" })).toBeChecked();
  expect(within(A).getByLabelText("Path to CSV or JSON")).toHaveValue("D:/data/hr_employees.csv");
  expect(within(A).getByLabelText("Delimiter")).toHaveValue(",");
  expect(within(A).getByLabelText("Skip lines at top")).toHaveValue(0);
  expect(within(A).getByLabelText("First row is a header")).toBeChecked();
  expect(within(A).getByRole("button", { name: "Load A" })).toHaveTextContent("Load A again");
  await userEvent.click(within(A).getByRole("button", { name: "Advanced" }));
  expect(within(A).getByLabelText("Snapshot the rows read to Parquet")).toBeChecked();
  expect(within(A).getAllByRole("button", { name: /^Rows to read/ })).toHaveLength(1);   // one Rows to read, on the actions line
  await userEvent.click(within(A).getByRole("button", { name: "Hide details" }));
  expect(within(A).queryByLabelText("Delimiter")).toBeNull();
});

test("Columns (N) opens the side's column names, searchable", async () => {
  serve(body({ sides: { A: HR, B: view("B"), P: view("P") } }), { "/api/sources/A/schema": SCHEMA });
  setForm("A", { how: "path", path: "D:/x/hr.csv", name: "HR" });
  mount(<SideCard tag="A" meta={META} />);
  const cols = await screen.findByRole("button", { name: "Column names (2)" });
  expect(cols).toHaveTextContent("Columns (2)");
  expect(cols).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(cols);
  expect(cols).toHaveAttribute("aria-expanded", "true");
  const list = screen.getByRole("list", { name: "Column names of HR" });
  expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["emp_id", "first_name"]);
  await userEvent.type(screen.getByLabelText("Search the column names of HR"), "FIRST");
  expect(within(screen.getByRole("list", { name: "Column names of HR" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["first_name"]);
  await userEvent.clear(screen.getByLabelText("Search the column names of HR"));
  await userEvent.type(screen.getByLabelText("Search the column names of HR"), "zzz");
  expect(screen.getByText("No column matches “zzz”.")).toBeInTheDocument();
});

test("warn chips: rows set aside, the warnings counted, and a changed choice as a button that opens the details", async () => {
  const A = view("A", { ...HR, notes: [{ tone: "warning", text: "The filter left no rows." }, { tone: "error", text: "These column names look like a data row." }],
                        set_aside: { rows: 1204, kept: 1000, fields: 3, said: "1,204 rows set aside", by: [] } });
  serve(body({ sides: { A, B: view("B"), P: view("P") } }), { "/api/sources/A/schema": SCHEMA });
  setForm("A", { how: "path", path: "D:/x/hr.csv", name: "HR" });
  mount(<SideCard tag="A" meta={META} />);
  expect(await screen.findByRole("button", { name: "1,204 rows set aside" })).toHaveAttribute("aria-expanded", "false");
  const warn = screen.getByRole("button", { name: "2 warnings" });
  expect(screen.queryByText("The filter left no rows.")).toBeNull();
  await userEvent.click(warn);
  expect(warn).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("The filter left no rows.")).toBeInTheDocument();
  expect(screen.getByText("These column names look like a data row.")).toBeInTheDocument();
});

test("a Load that runs out of disk space keeps the card open and offers Change the work folder", async () => {
  let fail = SPACE;
  serve(body({ sides: { A: HR, B: view("B"), P: view("P") } }),
        { "/api/sources/A/schema": SCHEMA, "/api/sources/A/load": () => json({ detail: fail }, 400) });
  setForm("A", { how: "path", path: "D:/x/hr.csv", name: "HR" });
  mount(<><SideCard tag="A" meta={META} /><Line /></>);
  await userEvent.click(await screen.findByRole("button", { name: "Show details" }));
  await userEvent.click(screen.getByRole("button", { name: "Load A" }));
  expect(await screen.findByText(SPACE)).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Error");
  expect(screen.getByLabelText("Delimiter")).toBeInTheDocument();                       // the full card, not the compact one
  expect(screen.queryByRole("button", { name: "Show details" })).toBeNull();
  expect(screen.getByTestId("line")).toHaveTextContent("HR failed to load");
  await userEvent.click(screen.getByRole("button", { name: "Change the work folder" }));
  expect(getView()).toMatchObject({ view: "setup", anchor: "run-settings" });
  fail = "The file is locked by another program.";
  await userEvent.click(screen.getByRole("button", { name: "Load A" }));
  expect(await screen.findByText(fail)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Change the work folder" })).toBeNull();  // only for running out of space
});

test("useSourcesLine: none, one, both loaded", async () => {
  serve(body());
  const { unmount } = mount(<Line />);
  await waitFor(() => expect(screen.getByTestId("line")).toHaveTextContent("load both sides to continue"));
  unmount();
  serve(body({ sides: { A: HR, B: view("B"), P: view("P") } }));
  setForm("A", { name: "HR" });
  const second = mount(<Line />);
  await waitFor(() => expect(screen.getByTestId("line")).toHaveTextContent("HR loaded · Right not loaded"));
  second.unmount();
  serve(body({ sides: { A: HR, B: PAY, P: view("P") } }));
  mount(<Line />);
  await waitFor(() => expect(screen.getByTestId("line")).toHaveTextContent("3,000 vs 2,985 rows · both loaded"));
});

test("SourcesCards: card A above card B, no section heading", async () => {
  serve(body({ sides: { A: HR, B: PAY, P: view("P") } }), { "/api/compare": { busy: false } });
  const { container } = mount(<SourcesCards meta={META} />);
  await screen.findAllByRole("button", { name: "Show details" });
  const regions = screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"));
  expect(regions).toEqual(["File A", "File B"]);
  expect(container.querySelector("h2")).toBeNull();
});
