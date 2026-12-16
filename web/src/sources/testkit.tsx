// web/src/sources/testkit.tsx - what the sources tests share (not a test file itself)
import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Meta } from "../api/client";
import type { SideView, SourcesBody, Tag } from "./types";
import type { ColumnValues } from "./ValuePicker";

export type Call = [string, RequestInit | undefined];
export const META: Meta = { app_name: "X", tagline: "", theme: "aurora", kinds: {}, form: {} as Meta["form"], filepick: false };

export function view(tag: Tag, over: Partial<SideView> = {}): SideView {
  return { tag, loaded: false, name: "", label: "", origin: "", kind: "csv", rows: null, columns: [], cut: "",
           is_database: false, conn: "", fetched_at: "", snapshot: false, caption: "", notes: [], staged: "",
           fetched: null, ...over };
}

export function body(over: Partial<SourcesBody> = {}): SourcesBody {
  return { sides: { A: view("A"), B: view("B"), P: view("P") }, defaults: { A: "Left", B: "Right", P: "Table" },
           quick_ops: ["=", "contains", "is null"], name_help: { side: "side help", table: "table help" },
           upload_types: ["csv", "json", "parquet"], config: null, ...over };
}

export const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

// render()'s result, so a test can unmount and draw the same component again on new data
export function mount(ui: ReactElement) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
}

/** GET /api/sources/{tag}/values - a column's values with their row counts. */
export function values(over: Partial<ColumnValues> = {}): ColumnValues {
  return { column: "department", rows: 3000, distinct: 3,
           values: [{ value: "Engineering", n: 1204 }, { value: "Finance", n: 380 }, { value: null, n: 2 }], more: false, ...over };
}

/** fetch answering each URL from `routes` (a value, or a function of the request), else GET /api/sources with `sources`. */
export function serve(sources: SourcesBody, routes: Record<string, unknown | ((init?: RequestInit) => Response)> = {}) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    const r = routes[url];
    if (typeof r === "function") return r(init);
    if (r !== undefined) return json(r);
    return url === "/api/sources/folders" ? json([]) : json(sources);
  }));
  return calls;
}
