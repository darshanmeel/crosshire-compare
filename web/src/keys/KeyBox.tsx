// web/src/keys/KeyBox.tsx - "How they pair up" (SPEC §06): the match mode, the key columns as chips
// (A column ⇄ B column), Add a column, Suggest keys (a job; candidates as chips, chosen on click),
// Check key and its uniqueness line (checked once on its own while both sides are under 1,000,000 rows),
// and a key the two sides write differently - fixed when simple, offered when not.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type LogEntry } from "../api/client";
import { useJobOfKind } from "../api/useJob";
import { RunDisc } from "../shell/RunDisc";
import { Icon } from "../ui/icons";
import { Button, Callout, ErrorNote, LinkButton, num, Seg, ToneNote } from "../ui/kit";
import { marks } from "../ui/marks";
import { Tips } from "../ui/Tips";
import { errorText, refreshSetup, SETUP_KEY, useSetup, type KeysView, type Said, type SetupView } from "../setup/api";
import { FrameTable } from "../setup/FrameTable";
import { useSources } from "../sources/useSources";
import { KeyLimitField } from "./KeyLimitField";
import "./keys.css";

export const KEYS_KEY = ["setup-keys"];
export const useKeys = (enabled = true) => useQuery({ queryKey: KEYS_KEY, queryFn: () => api.get<KeysView>("/api/setup/keys"), enabled });

type Mode = "key" | "position" | "hash";

/** Below this many rows on each side the key is checked on its own once it is set. */
export const AUTO_CHECK_ROWS = 1_000_000;

function Line({ said }: { said: Said }) {
  return said.tone === "caption" ? <p className="caption">{marks(said.text)}</p> : <ToneNote tone={said.tone}>{marks(said.text)}</ToneNote>;
}

/** The figure a suggestion's row says beside its columns - its overlap when the frame has one. */
function overlapOf(columns: string[], row: unknown[] | undefined): string {
  if (!row) return "";
  const i = columns.findIndex((c) => /overlap|%/i.test(c));
  return i >= 0 && row[i] != null && row[i] !== "" ? `${row[i]}${/%/.test(columns[i]) && !String(row[i]).includes("%") ? "%" : ""}` : "";
}

/** What a key check found, in a line: unique on both sides' rows, or how many rows repeat a key value
 *  (rows sharing a key are paired in file order). Read from the check's frame: Side, Rows, Duplicate rows. */
export function uniqueLine(report: KeysView["report"]): { warn: boolean; text: string } | null {
  if (!report) return null;
  const col = (name: string) => report.columns.indexOf(name);
  const iRows = col("Rows"), iDup = col("Duplicate rows");
  if (iRows < 0 || iDup < 0 || !report.rows.length) return null;
  const dup = report.rows.reduce((n, r) => n + Number(r[iDup] ?? 0), 0);
  if (dup > 0) return { warn: true, text: `${num(dup)} rows repeat a key value - paired in file order` };
  return { warn: false, text: `Unique on ${report.rows.map((r) => num(Number(r[iRows] ?? 0))).join(" and ")} rows` };
}

/** The key and the calls that change it - shared by the Rows page's KeyBox and the setup's Rows disclosure.
 *  A key on a small pair is checked once on its own. */
export function useKeyEdit() {
  const qc = useQueryClient();
  const q = useKeys();
  const { data: setup } = useSetup();
  const [err, setErr] = useState("");
  const [wantKey, setWantKey] = useState(false);      // "On a key" pressed with no key yet: the picker shows
  const [adding, setAdding] = useState(false);
  const keysCall = useMutation({
    mutationFn: ({ method = "POST", path, body }: { method?: "POST" | "DELETE" | "PUT"; path: string; body?: unknown }) =>
      api.send<KeysView>(method, path, body),
    onSuccess: (v) => {
      setErr(v && "error" in v ? v.error : "");
      refreshSetup(qc);
    },
    onError: (e) => setErr(errorText(e)),
  });
  /** Key ticks in the column table, one cell at a time, each sent with the rev the last one answered. */
  const ticks = useMutation({
    mutationFn: async ({ on, off }: { on?: string; off: string[] }) => {
      let s = qc.getQueryData<SetupView>(SETUP_KEY) ?? setup;
      if (!s?.ready) throw new Error("Load both files first.");
      const send = async (name: string, value: boolean) => {
        const row = s!.ready ? s!.rows.findIndex((r) => r["Common name"] === name && r.Key !== value) : -1;
        if (row < 0 || !s!.ready) return;
        s = await api.send<SetupView>("POST", "/api/setup/cell", { rev: s!.rev, row, column: "Key", value });
      };
      for (const name of off) await send(name, false);
      if (on) await send(on, true);
      return s!;
    },
    onSuccess: (s) => { setErr(""); qc.setQueryData(SETUP_KEY, s); refreshSetup(qc); },
    onError: (e) => { setErr(errorText(e)); refreshSetup(qc); },
  });
  const { data: src } = useSources();
  const autoChecked = useRef("");                     // the key last checked on its own - once per key
  const k = q.data;
  const rowsA = src?.sides?.A?.rows, rowsB = src?.sides?.B?.rows;
  const small = rowsA != null && rowsB != null && rowsA < AUTO_CHECK_ROWS && rowsB < AUTO_CHECK_ROWS;
  const keyId = k?.keys.join("\u0000") ?? "";
  useEffect(() => {
    if (!k || !keyId || k.report || !small || autoChecked.current === keyId || ticks.isPending || keysCall.isPending) return;
    autoChecked.current = keyId;
    keysCall.mutate({ path: "/api/setup/keys/check" });
  }, [keyId, !!k?.report, small, ticks.isPending, keysCall.isPending]);
  const rows = setup?.ready ? setup.rows : [];
  const mode: Mode = k && (k.keys.length || wantKey) ? "key" : k?.nokey_mode ?? "hash";
  const pending = ticks.isPending || keysCall.isPending;
  const pickMode = (m: Mode) => {
    if (!k) return;
    setErr("");
    if (m === "key") { setWantKey(true); setAdding(true); return; }
    setWantKey(false); setAdding(false);
    const put = () => keysCall.mutate({ method: "PUT", path: "/api/setup/settings", body: { nokey_mode: m } });
    if (k.keys.length) ticks.mutate({ off: k.keys }, { onSuccess: put });
    else put();
  };
  const addKey = (name: string) => { if (name) ticks.mutate({ on: name, off: [] }, { onSuccess: () => { setAdding(false); setWantKey(false); } }); };
  return {
    q, k, rows, err, setErr, wantKey, setWantKey, adding, setAdding, keysCall, ticks, mode, pending, pickMode, addKey,
    pairOf: (name: string) => rows.find((r) => r["Common name"] === name),
    addable: rows.filter((r) => r["A column"] && r["B column"] && !r.Key),
    checking: keysCall.isPending && keysCall.variables?.path === "/api/setup/keys/check",
  };
}
export type KeyEdit = ReturnType<typeof useKeyEdit>;

/** Match rows as a segmented control: On a key · By position · By hash. */
export function MatchSeg({ edit }: { edit: KeyEdit }) {
  const { k, mode, pending, pickMode } = edit;
  if (!k) return null;
  return (
    <Seg<Mode> label="Match mode" value={mode} onChange={pickMode}
      options={[{ value: "key", label: "On a key", short: "Key", icon: "key", disabled: pending },
                { value: "position", label: "By position", short: "Position", disabled: pending, title: k.nokey_modes.position },
                { value: "hash", label: "By hash of compared columns", short: "Hash", disabled: pending, title: k.nokey_modes.hash }]} />
  );
}

/** The key columns as chips (A column ⇄ B column, each with Remove), Add a key column, Check key and
 *  what the check found. `children` sits before Check key (the Rows page's Suggest keys). `short`: the
 *  setup's Rows disclosure - the uniqueness line in a few words rather than the check's whole sentence. */
export function KeyChips({ edit, short, children }: { edit: KeyEdit; short?: boolean; children?: ReactNode }) {
  const { k, mode, pending, adding, setAdding, wantKey, addKey, addable, pairOf, ticks, keysCall, checking } = edit;
  if (!k) return null;
  const line = short ? uniqueLine(k.report) : null;
  return (
    <>
      <div className="row key-chips" role="group" aria-label="Key">
        {mode === "key" && k.keys.map((name) => {
          const r = pairOf(name);
          return (
            <span key={name} className="chip key">
              <Icon name="key" size="sm" />
              {r && r["A column"] && r["B column"] ? <>{r["A column"]} ⇄ {r["B column"]}</> : name}
              <button type="button" className="chip-x" aria-label={`Remove ${name} from the key`} disabled={pending}
                      onClick={() => ticks.mutate({ off: [name] })}><Icon name="x" size="sm" /></button>
            </span>
          );
        })}
        {mode !== "key" && <span className="caption">no key - {k.nokey_modes[k.nokey_mode]}</span>}
        {adding ? (
          <select className="in mono" aria-label="Add a key column" value="" disabled={pending} autoFocus
                  onChange={(e) => addKey(e.target.value)} onBlur={() => !wantKey && setAdding(false)}>
            <option value="">Pick a column…</option>
            {addable.map((r) => <option key={r["Common name"]} value={r["Common name"]}>{r["A column"]} ⇄ {r["B column"]}</option>)}
          </select>
        ) : (
          <LinkButton icon="plus" disabled={pending || !addable.length} onClick={() => setAdding(true)}>Add a column</LinkButton>
        )}
        {children}
        <Button size="sm" icon="check" disabled={!k.keys.length || pending} title="Counts distinct key values against rows on each side."
                onClick={() => keysCall.mutate({ path: "/api/setup/keys/check" })}>
          {checking ? "Counting distinct keys on both sides…" : "Check key"}
        </Button>
      </div>
      {line
        ? <div className={`pairup-line ${line.warn ? "warning" : "success"}`}>{line.warn && <Icon name="alert" size="sm" />}{line.text}</div>
        : k.report
        ? <div className={`pairup-line ${k.report.said.tone}`}>{marks(k.report.said.text)}</div>
        : <span className="pairup-line">{checking ? "Counting distinct keys on both sides…" : k.keys.length
            ? short ? <>Rows are matched on <strong>{k.keys.join(" + ")}</strong> · not checked yet</>
              : <>Rows are matched on <strong>{k.keys.join(" + ")}</strong> · <em>Check key</em> counts its uniqueness and overlap · up to four columns can form a key together</>
            : wantKey ? (short ? "Pick a column to match rows on." : "Pick a column to match rows on, or press Suggest keys.") : "Rows can still be compared without a key."}</span>}
    </>
  );
}

/** The match mode, the key and everything that checks it. */
export function KeyBox() {
  const qc = useQueryClient();
  const edit = useKeyEdit();
  const { k, q, err, setErr, keysCall, mode } = edit;
  const [picks, setPicks] = useState<number[]>([]);
  const suggest = useMutation({
    mutationFn: () => api.send<LogEntry>("POST", "/api/setup/keys/suggest"),
    onSuccess: (e) => { setErr(""); setPicks([]); follow(e.id); qc.invalidateQueries({ queryKey: ["log"] }); },
    onError: (e) => setErr(errorText(e)),
  });
  const { follow, busy, running } = useJobOfKind("Key search", "Compare", "", (e) => {
    if (e.state === "error") setErr(e.lines.at(-1) ?? e.label);
    qc.invalidateQueries({ queryKey: KEYS_KEY });
  });
  const found = running?.lines.length ?? 0;
  useEffect(() => { if (busy) qc.invalidateQueries({ queryKey: KEYS_KEY }); }, [busy, found]);   // candidates as they are found
  if (!k) return q.error ? <ErrorNote>{errorText(q.error)}</ErrorNote> : null;
  const s = k.suggestions;
  const chosen = s ? [...new Set(picks.flatMap((i) => s.combos[i] ?? []))] : [];
  return (
    <div className="card pairup">
      <div className="pairup-top">
        <div className="field">
          <span className="lbl">Match rows</span>
          <MatchSeg edit={edit} />
        </div>
        <div className="field pairup-keys">
          <span className="lbl">Key columns</span>
          <KeyChips edit={edit}>
            <Button size="sm" icon="sparkle" disabled={busy || suggest.isPending} onClick={() => suggest.mutate()}
                    title="Finds the column combinations that identify a row on both sides, a level at a time - every column, then every pair, then three, then four - counted on the first side and verified on the second, with Desbordante (HyUCC / PyroUCC) when it is installed. Minutes on a wide or big pair. Only runs when pressed.">
              Suggest keys
            </Button>
            <KeyLimitField />
          </KeyChips>
        </div>
      </div>

      {running && <RunDisc entry={running} />}
      {err && <ErrorNote>{marks(err)}</ErrorNote>}

      {s && (
        <div className="pairup-sugg">
          <Line said={s.said} />
          <div className="row" role="group" aria-label="Use these">
            {s.labels.map((l, i) => {
              const on = picks.includes(i);
              const ov = overlapOf(s.columns, s.rows[i]);
              return (
                <button key={i} type="button" className={`chip cand${on ? " on" : ""}`} aria-pressed={on}
                        onClick={() => setPicks(on ? picks.filter((x) => x !== i) : [...picks, i])}>
                  {on && <Icon name="check" size="sm" />}{l}{ov && <span className="ov">{ov}</span>}
                </button>
              );
            })}
          </div>
          {chosen.length > 0 && <p className="caption">{marks(`Key would be **${chosen.join(" + ")}**`)}</p>}
          <div className="row">
            <Button variant="primary" size="sm" disabled={!chosen.length}
                    onClick={() => { keysCall.mutate({ path: "/api/setup/keys/use", body: { picks } }); setPicks([]); edit.setWantKey(false); }}>Use as key</Button>
            <Button size="sm" onClick={() => keysCall.mutate({ method: "DELETE", path: "/api/setup/keys/suggest" })}>Dismiss</Button>
          </div>
          <details className="pairup-more">
            <summary>Every figure of the search</summary>
            <FrameTable label="Suggested keys" frame={s} />
          </details>
        </div>
      )}

      {k.report && (
        <details className="pairup-more">
          <summary>Every figure of the check</summary>
          <FrameTable label="Key check" frame={k.report} />
        </details>
      )}

      {k.formats.length > 0 && (
        <div className="pairup-formats">
          {k.formats.map((f, i) => (
            <div key={i} className="row format">
              <Line said={f} />
              {f.apply != null && <Button variant="primary" size="sm" onClick={() => keysCall.mutate({ path: `/api/setup/keys/formats/${f.apply}/apply` })}>Apply</Button>}
            </div>
          ))}
          {k.formats[0].tone !== "caption" && (
            <div><Button size="sm" onClick={() => keysCall.mutate({ method: "DELETE", path: "/api/setup/keys/formats" })}>Dismiss</Button></div>
          )}
        </div>
      )}

      <Callout>
        <span className="pairup-explain"><strong>By position</strong> pairs line 1 with line 1 - for exports that keep their order.{" "}
          <strong>By hash</strong> finds rows that are identical across every compared column - when nothing identifies a row.</span>
        <details className="pairup-more">
          <summary>{mode === "key" ? "How key search works" : "How rows pair without a key"}</summary>
          <Tips items={mode === "key" ? k.tips : k.nokey_tips} />
        </details>
      </Callout>
    </div>
  );
}
