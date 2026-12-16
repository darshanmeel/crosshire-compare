import type { Note } from "../sources/types";

export type StripKey = "Files" | "Columns" | "Key" | "Compare" | "Result";
export type Strip = { cells: Record<StripKey, string>; tones: Partial<Record<StripKey, string>> };
export type Segment = { text: string; bold: boolean };
export type VerdictView = { tone: "ok" | "warn" | "bad"; word: string; when: string; segments: Segment[] };
export type RunView = {
  id: string; at: string; pair: string; mode: "key" | "hash" | "position"; names: [string, string];
  keys: string[]; columns: string[]; matched: number; diff_rows: number; stale: boolean; verdict: VerdictView; set_aside?: { A: number; B: number };
  simple?: boolean;               // made with Simple compare: no report, no engine report, no value profiles
};
export type CompareSettings = { display_rows: number; auto_rerun: boolean; out_fmt: "csv" | "parquet" | "both"; auto_profile: boolean; simple: boolean };
export type CompareState = {
  gate: "" | "load" | "build" | "pair" | "tick"; names: [string, string]; strip: Strip; settings: CompareSettings;
  filter_error: string; sig: string; stale: boolean; busy: boolean; said: Note[]; run: RunView | null;
  auto?: AutoSummary | null;      // what Auto settled on, held until Dismiss, a Compare or a new pair; optional so older fixtures stay valid
  stopped?: boolean;              // the last Compare of this very setup was stopped - Re-run on every change waits
};

/** What Auto settled on (GET /api/compare `auto`, comparing.auto_summary). */
export type AutoSummary = {
  seconds: number;
  rev: string;                         // the setup rev right after Auto put its table in (/api/setup `rev`)
  key: string[];                       // [] when no key was found (rows hashed)
  key_unique: boolean | null;          // null when key is []
  duplicate_rows: number;              // 0 when unique or no key
  distinct_a: number; distinct_b: number;   // the key's distinct values per side, from the key search; 0 with no key
  pairs: number; by_name: number; by_similar: number; by_data: number;
  only_a: number; only_b: number;
  types_changed: { column: string; from: string; to: string }[];
  steps_added: number;
  stopped?: boolean;                   // stopped in the key search: the pairs and types so far, no key
  candidates?: KeyCandidate[];         // the key search's best five; Use picks one (POST /api/setup/keys/use)
  search_cut?: boolean;                // the key search's time limit ended it
};

export type KeyCandidate = { columns: string[]; unique_a: boolean; unique_b: boolean; distinct_a: number; distinct_b: number; duplicate_rows: number };

export const SPACE_ERROR_START = "DuckDB ran out of disk space";   // = the start of sql.space_error
/** A note that a spill ran out of disk - it may sit inside "The comparison failed: …". */
export const isSpaceError = (text: string) => text.includes(SPACE_ERROR_START);

export const TICK_COMPARE = "Tick **Compare** on at least one column in the table.";   // = comparing.TICK_COMPARE
export const STALE = "Settings have changed since this comparison ran - the result below is from the previous settings. Press **Compare** to bring it up to date.";   // = comparing.STALE
export const SIMPLE_HELP = "Counts, column mismatches and differing rows only - no report, no value profiles";
export const RERUN_HELP = "Off: press Compare when you are ready - the last result stays on screen and is marked stale. On: every change re-runs.";
export const AUTO_PROFILE_HELP = "Off by default: it measures every column of both files - minutes on a big or wide pair - and Auto finds the key without it. Tick it and the counts, nulls and distinct values per column feed the key search, the Profile section under Rows and the profile.csv in the run folder.";
