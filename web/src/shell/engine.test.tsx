import { expect, test, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { json, mount } from "../setup/testkit";
import { EngineLimits, type EngineView } from "./EngineLimits";

const VIEW: EngineView = { memory: "2GB", memory_from: "default", disk: "20GB", disk_from: "default",
  machine_memory: 16 * 2 ** 30, default_memory: "2GB", default_disk: "20GB",
  work_dir: "D:\\app\\crosshire-work", work_dir_from: "default", default_work_dir: "D:\\app\\crosshire-work", work_free: 120.5 * 2 ** 30 };

test("the limits show, a change is saved with Save limits, and a refusal is said", async () => {
  const puts: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const b = JSON.parse(init.body as string);
      puts.push(b);
      if (b.memory === "10MB") return new Response(JSON.stringify({ detail: "Memory must be at least 256MB" }), { status: 422 });
      return json({ ...VIEW, ...b, memory_from: "saved", disk_from: "saved" });
    }
    return json(VIEW);
  }));
  mount(<EngineLimits />);
  const mem = await screen.findByLabelText("DuckDB memory");
  expect(mem).toHaveValue("2GB");
  expect(screen.getByLabelText("Spill to disk at most")).toHaveValue("20GB");
  expect(screen.queryByRole("button", { name: "Save limits" })).toBeNull();
  await userEvent.clear(mem);
  await userEvent.type(mem, "10MB");
  await userEvent.click(screen.getByRole("button", { name: "Save limits" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Memory must be at least 256MB");
  await userEvent.clear(mem);
  await userEvent.type(mem, "4GB");
  await userEvent.click(screen.getByRole("button", { name: "Save limits" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Save limits" })).toBeNull());
  expect(puts.at(-1)).toEqual({ memory: "4GB", disk: "20GB" });
  expect(mem).toHaveValue("4GB");
});

test("a limit fixed on the machine cannot be edited here", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ ...VIEW, memory: "8GB", memory_from: "env" })));
  mount(<EngineLimits />);
  expect(await screen.findByLabelText("DuckDB memory")).toBeDisabled();
  expect(screen.getByText("Set by COMPARE_DUCKDB_MEMORY on this machine")).toBeVisible();   // said, not only in a title
  expect(screen.getByLabelText("Spill to disk at most")).toBeEnabled();
  expect(screen.queryByText("Set by COMPARE_DUCKDB_DISK on this machine")).toBeNull();
});

test("the work folder comes first, with its stable id and what goes there", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json(VIEW)));
  mount(<EngineLimits />);
  const dir = await screen.findByLabelText("Work folder");
  expect(dir).toHaveAttribute("id", "work-folder");
  const inputs = screen.getAllByRole("textbox");
  expect(inputs[0]).toBe(dir);
  expect(screen.getByText("Snapshots, spill files and run tables go here.")).toBeInTheDocument();
});

test("the work folder shows its free space and where it comes from, and a new one is saved with the limits", async () => {
  const puts: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const b = JSON.parse(init.body as string);
      puts.push(b);
      if (b.work_dir === "relative") return new Response(JSON.stringify({ detail: "Work folder must be a full path" }), { status: 422 });
      return json({ ...VIEW, ...b, work_dir_from: "saved", work_free: 900 * 2 ** 30 });
    }
    return json(VIEW);
  }));
  mount(<EngineLimits />);
  const dir = await screen.findByLabelText("Work folder");
  expect(dir).toHaveValue("D:\\app\\crosshire-work");
  expect(dir).toHaveAccessibleDescription("120.5 GiB free · from the default");
  await userEvent.clear(dir);
  await userEvent.type(dir, "relative");
  await userEvent.click(screen.getByRole("button", { name: "Save limits" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Work folder must be a full path");
  await userEvent.clear(dir);
  await userEvent.type(dir, "E:\\big");
  await userEvent.click(screen.getByRole("button", { name: "Save limits" }));
  await waitFor(() => expect(dir).toHaveAccessibleDescription("900.0 GiB free · from saved here"));
  expect(puts.at(-1)).toEqual({ memory: "2GB", disk: "20GB", work_dir: "E:\\big" });
});

test("a work folder set by COMPARE_WORK_DIR cannot be edited here", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => json({ ...VIEW, work_dir: "/work", work_dir_from: "env" })));
  mount(<EngineLimits />);
  const dir = await screen.findByLabelText("Work folder");
  expect(dir).toBeDisabled();
  expect(dir).toHaveAccessibleDescription("120.5 GiB free · from COMPARE_WORK_DIR");
  expect(screen.getByText("Set by COMPARE_WORK_DIR on this machine")).toBeVisible();
});
