// web/src/keys/summary.ts - the Rows step in words: how rows match and what cuts them, said the same
// way on the setup's Rows disclosure and wherever else a line about the rows is wanted.
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import type { FiltersView, KeysView, ProfileView, SetupView } from "../setup/api";
import type { SideView, SourcesBody } from "../sources/types";
import { FILTERS_KEY, activeFilters } from "../values/FiltersBox";
import { num } from "../ui/kit";

export const useFilters = (enabled = true) =>
  useQuery({ queryKey: FILTERS_KEY, queryFn: () => api.get<FiltersView>("/api/setup/filters"), enabled });

/** The Rows disclosure's answer: "on key ORDER_ID · all rows · no filter · bucket off" and its variants. */
export function rowsAnswer(s: SetupView | undefined, k: KeysView | undefined, src: SourcesBody | undefined,
                           f: FiltersView | undefined, bucket: string): string {
  if (!s?.ready || !k || !f) return "…";
  const match = s.keys.length ? `on key ${s.keys.join(" + ")}` : `no key - rows paired by ${k.nokey_mode === "position" ? "position" : "hash"}`;
  const cut = [src?.sides?.A, src?.sides?.B].some((v) => v?.loaded && v.cut);
  const n = activeFilters(f).length;
  return [match, cut ? "rows cut" : "all rows", n ? `${n} filter${n === 1 ? "" : "s"}` : "no filter",
          bucket ? `bucket ${bucket}` : "bucket off"].join(" · ");
}

/** One side's Rows to read in a line: "HR: all 3,000 rows" or "PR: top 50 · 50 rows". */
export function readLine(v: SideView | undefined): string {
  if (!v) return "";
  if (!v.loaded) return `${v.name}: not loaded`;
  return v.cut ? `${v.name}: ${v.cut} · ${num(v.rows ?? 0)} rows` : `${v.name}: all ${num(v.rows ?? 0)} rows`;
}

export const PROFILE_KEY = ["setup-profile"];
export const useProfileHeld = () => useQuery({ queryKey: PROFILE_KEY, queryFn: () => api.get<ProfileView>("/api/setup/profile") });

export function profileLine(p: ProfileView | undefined): string {
  return !p ? "Not profiled yet" : p.stale ? "Profile out of date" : "Both files profiled";
}
