// web/src/results/DownloadsTab.tsx - Results · Downloads (SPEC §12): every file of the run in one list
// with what it is, ticked for a download of several, the whole run as one zip, the paired rows and the
// Parquet copies on request, saves to a folder, and how to run it again without the page. Tables as
// is a run setting (Run settings under Rows); this tab says what it is and links there.
import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type LogEntry } from "../api/client";
import { useJobOfKind } from "../api/useJob";
import { RunDisc } from "../shell/RunDisc";
import type { RunView } from "../compare/types";
import { goToSection, setView } from "../shell/view";
import { Icon } from "../ui/icons";
import { Button, Command, InfoTip, LinkButton, Loading, num, plural, usePhone } from "../ui/kit";
import { download, fileUrl, filesKey, pickedUrl, size, useRunFiles, type FilesView } from "./detailApi";
import { Failed } from "./Failed";
import { FolderSave } from "./FolderSave";
import { countsOf } from "./types";
import { useSummary } from "./useSummary";
import "./detail.css";

const FORMATS = { csv: "CSV", parquet: "Parquet", both: "CSV and Parquet" } as const;
const XLSX_WHAT = "Summary, differing rows, one-sided rows and duplicate keys - up to 50,000 rows a sheet";
const ZIP_HELP = "Every file of this run in one archive - the paired rows written first when they are not on disk yet - next to the run folder";

/** Run settings, under Rows, with its fold open - where Tables as is set for the next run. */
export const goToRunSettings = () => setView({ view: "rows", anchor: "rows-run" });

type Row = { name: string; what: ReactNode; fact?: string; bytes?: number; off?: boolean; action?: ReactNode; pick?: boolean };
type Rows = Partial<Record<string, number>>;

/** How many rows each table of the run holds, by its suffix - from the Summary and the verdict. */
function rowsOf(run: RunView, s: ReturnType<typeof useSummary>["data"]): Rows {
  const i = run.verdict.segments.findIndex((g, j, all) => g.bold && all[j + 1]?.text === " cells");
  const cells = i < 0 ? undefined : Number(run.verdict.segments[i].text.replace(/,/g, ""));
  const c = s ? countsOf(s) : null;
  return { "cell_diffs.csv": Number.isFinite(cells) ? cells : undefined, "left_only.csv": c?.onlyA, "right_only.csv": c?.onlyB,
           "left_duplicates.csv": c?.dupA, "right_duplicates.csv": c?.dupB,
           "paired.csv": c?.matched, "columns.csv": s?.ledger.rows.length, "summary.csv": 1 };
}

/** What each file of a run is, by its suffix - in the order the list shows them. */
function describe(suffix: string, NA: string, NB: string): { what: ReactNode; fact?: string; order: number; pick?: boolean } {
  const parquet = suffix.endsWith(".parquet");
  const base = parquet ? suffix.replace(/\.parquet$/, ".csv") : suffix;
  const known: Record<string, { what: ReactNode; fact?: string; order: number; pick?: boolean }> = {
    "report.html": { what: "Standalone report - the Report tab, as one file", fact: "opens anywhere", order: 0, pick: true },
    "summary.json": { what: "Every figure - counts, per-column match, key, timings, settings", fact: "machine-readable", order: 1, pick: true },
    "summary.csv": { what: "The same summary as a flat table", order: 2 },
    "cell_diffs.csv": { what: `Every differing cell - key, column, ${NA} value, ${NB} value`, order: 3, pick: true },
    "left_only.csv": { what: `Rows with no partner in ${NB}, as read`, order: 5 },
    "right_only.csv": { what: `Rows with no partner in ${NA}, as read`, order: 6 },
    "left_duplicates.csv": { what: `${NA} rows whose key repeats more often than in ${NB} - no partner left for them`, order: 6.2 },
    "right_duplicates.csv": { what: `${NB} rows whose key repeats more often than in ${NA} - no partner left for them`, order: 6.3 },
    "results.xlsx": { what: XLSX_WHAT, fact: "opens in Excel", order: 6.8, pick: true },
    "paired.csv": { what: `Every matched row, ${NA} beside ${NB}`, order: 7 },
    "config.json": { what: "Sources, pairs, steps, key, filters - reruns this exact comparison; never a password or the data", fact: "re-runnable", order: 8, pick: true },
    "columns.csv": { what: "Column metadata for both sides - names, detected types, roles", order: 9 },
    "profile.csv": { what: "Per-column statistics", order: 10 },
    "diff.html": { what: "The engine's own HTML report, as it produces it", fact: "opens anywhere", order: 11 },
  };
  const k = known[base];
  if (parquet) return { what: k ? <>Same as {base}, for DuckDB, pandas or a warehouse</> : "Parquet copy", order: (k?.order ?? 12) + 0.5 };
  return k ?? { what: "", order: 12 };
}

export function DownloadsTab({ run, limit }: { run: RunView; limit: number }) {
  const qc = useQueryClient();
  const f = useRunFiles(run.id, limit);
  const summary = useSummary(run.id).data;
  const [saving, setSaving] = useState(false);
  const phone = usePhone();
  const put = (d: FilesView) => qc.setQueryData(filesKey(run.id, limit), d);
  const act = useMutation({
    mutationFn: (what: "paired" | "zip" | "parquet") => api.send<FilesView>("POST", `/api/results/${run.id}/${what}`),
    onSuccess: (d, what) => { put(d); if (what === "zip" && d.zip) download(fileUrl(run.id, d.zip.name), d.zip.name); },
  });
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [xlsxFailed, setXlsxFailed] = useState("");
  const xlsx = useJobOfKind("Excel", "Compare", "", (e: LogEntry) => {
    if (e.state === "error") setXlsxFailed(e.lines[e.lines.length - 1] ?? "The workbook could not be written.");
    qc.invalidateQueries({ queryKey: filesKey(run.id, limit) });
  });
  const writeXlsx = async () => {
    setXlsxFailed("");
    try {
      const e = await api.send<LogEntry>("POST", `/api/results/${run.id}/xlsx`);
      xlsx.follow(e.id);
      qc.invalidateQueries({ queryKey: ["log"] });
    } catch (x) { setXlsxFailed((x as Error).message); }
  };
  if (f.error) return <div className="rd"><Failed error={f.error} /></div>;
  const d = f.data;
  if (!d) return <div className="rd"><Loading>Reading…</Loading></div>;
  const busy = act.isPending ? act.variables : null;
  const [NA, NB] = run.names;
  const pair = run.pair;
  const suffix = (name: string) => (name.startsWith(`${pair}__`) ? name.slice(pair.length + 2) : name);

  const listed = [...d.files, ...(d.config ? [{ name: d.config.name, label: "Config", bytes: d.config.bytes }] : [])];
  const counts = rowsOf(run, summary);
  const rows: (Row & { order: number })[] = listed.map((x) => {
    const k = describe(suffix(x.name), NA, NB);
    const n = counts[suffix(x.name).replace(/\.parquet$/, ".csv")];
    return { name: x.name, what: k.what || x.label, fact: n != null ? plural(n, "row") : k.fact, bytes: x.bytes, order: k.order, pick: k.pick };
  });
  if (!d.paired) {
    rows.push({ name: `${pair}__paired.csv`, order: 7, off: true, what: <>Every matched row, {NA} beside {NB} - written when asked for; <em>slower than the comparison was</em> on a wide pair</>,
                action: <Button size="sm" className="rd-write" disabled={!!busy} onClick={() => act.mutate("paired")}>{busy === "paired" ? "Writing the paired rows…" : "Write the paired rows"}</Button> });
  }
  if (!listed.some((x) => suffix(x.name) === "results.xlsx")) {
    rows.push({ name: `${pair}__results.xlsx`, order: 6.8, off: true, what: <>{XLSX_WHAT}{xlsxFailed && <span className="rd-err" role="alert"> - {xlsxFailed}</span>}</>,
                action: xlsx.running ? <RunDisc entry={xlsx.running} />
                  : <Button size="sm" className="rd-write" disabled={xlsx.busy} onClick={writeXlsx}>Write the Excel workbook</Button> });
  }
  if (!listed.some((x) => suffix(x.name) === "profile.csv")) {
    rows.push({ name: `${pair}__profile.csv`, order: 10, off: true, fact: "not in this run",
                what: <>Per-column statistics - only when <em>Profile by bucket</em> or Profile ran</> });
  }
  rows.sort((a, b) => a.order - b.order);
  const ready = rows.filter((r) => !r.off).map((r) => r.name);
  const chosen = picked ?? new Set(rows.filter((r) => r.pick && !r.off).map((r) => r.name));
  const sel = ready.filter((n) => chosen.has(n));
  const toggle = (name: string, on: boolean) => {
    const s = new Set(chosen);
    if (on) s.add(name); else s.delete(name);
    setPicked(s);
  };
  // one file as itself; several as one zip, since a browser holds back several downloads started at once
  const getSelected = () => (sel.length === 1 ? download(fileUrl(run.id, sel[0]), sel[0])
                                              : download(pickedUrl(run.id, sel), `${pair}__picked.zip`));
  const command = `python -m tablecmp.run ${d.config?.name ?? `${pair}__config.json`} \\\n  --left <new ${NA} file> --right <new ${NB} file> --out results`;

  const zip = d.zip
    ? <a className="btn primary" href={fileUrl(run.id, d.zip.name)} download><Icon name="zip" />Download {d.zip.name} · {size(d.zip.bytes)}</a>
    : <Button variant="primary" icon="zip" title={ZIP_HELP} disabled={!!busy} onClick={() => act.mutate("zip")}>
        {busy === "zip" ? (d.paired ? "Zipping the run folder…" : "Writing the paired rows and zipping…") : "Everything as one zip"}
      </Button>;
  // a file's name without the run's shared prefix - what a phone shows; the full name stays its name and title
  const short = (name: string) => (phone ? suffix(name) : name);

  return (
    <div className="rd">
      <div className="toolbar rd-dl-bar">
        {phone && zip}
        <FolderSave runId={run.id} what="all" field="Run folder" label="Save everything to folder" folder={d.save_folder} onSaved={put} />
        <Button disabled={sel.length === 0} onClick={getSelected} title={sel.length > 1 ? "The ticked files as one zip" : undefined}>Download selected · {num(sel.length)}</Button>
        {!phone && zip}
      </div>
      {act.error && <Failed error={act.error} />}

      <section className="panel" aria-label="Files in this run">
        <div className="panel-head">
          <h3>Files in this run</h3>
          <span className="sub">{num(ready.length)} on disk · complete results, not just the rows displayed · tick what you want, or take the zip</span>
        </div>
        <ul className="files rd-files">
          {rows.map((r) => {
            // a phone keeps the row count beside the size; a fact in words joins what the file is, behind its info button
            const inLine = !phone || !r.fact || /\d rows?$/.test(r.fact);
            const fact = inLine ? r.fact : undefined;
            return (
              <li key={r.name} className={r.off ? "off" : undefined}>
                <input type="checkbox" aria-label={`Select ${r.name}`} disabled={r.off} checked={!r.off && chosen.has(r.name)}
                       onChange={(e) => toggle(r.name, e.target.checked)} />
                <span className="f">
                  <Icon name="file" size="sm" />
                  {r.off ? <span title={phone ? r.name : undefined}>{short(r.name)}</span>
                    : <a href={fileUrl(run.id, r.name)} download title={phone ? r.name : undefined} aria-label={phone ? r.name : undefined}>{short(r.name)}</a>}
                </span>
                {!phone && <span className="d">{r.what}{r.action}</span>}
                <span className="r">
                  {fact && <span className="fact">{fact}</span>}
                  {fact && r.bytes != null && " · "}
                  {r.bytes != null && <span>{size(r.bytes)}</span>}
                </span>
                {phone && <>
                  {(r.what || r.fact) && <InfoTip label={`About ${r.name}`} text={<>{r.what}{!inLine && <> · {r.fact}</>}</>} />}
                  {r.action}
                </>}
              </li>
            );
          })}
        </ul>
        <div className="panel-foot">
          <span className="caption">Tables as {FORMATS[d.out_fmt]} for the next run - set in{" "}
            <LinkButton className="rd-inline" onClick={goToRunSettings}>Run settings</LinkButton></span>
          <span className="grow" />
          {d.out_fmt !== "csv" && !d.parquet && (
            <Button size="sm" disabled={!!busy} onClick={() => act.mutate("parquet")}>
              {busy === "parquet" ? "Writing Parquet…" : "Write Parquet copies for this run"}
            </Button>
          )}
        </div>
      </section>

      <div className="two">
        <div className="callout rd-callout">
          <div className="rd-col">
            <strong>Run it again without the UI</strong>
            <span>The config file reproduces this comparison headless - in CI, on a schedule, or for a batch of pairs with <code>--pairs pairs.csv</code>.</span>
            <Command text={command} label="Command to run it again" />
            {d.config && (
              <>
                <span className="row">
                  <a className="btn sm" href={fileUrl(run.id, d.config.name)} download><Icon name="download" />Download config</a>
                  <LinkButton iconAfter="chevron" className={saving ? "rd-open" : undefined} aria-expanded={saving}
                              aria-controls={`save-config-${run.id}`} onClick={() => setSaving(!saving)}>Save config to a folder</LinkButton>
                </span>
                {saving && (
                  <div id={`save-config-${run.id}`}>
                    <FolderSave runId={run.id} what="config" field="Config to" label="Save config to folder" folder={d.save_folder} />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        <div className="callout rd-callout">
          <div className="rd-col">
            <strong>Keep the setup, not the data</strong>
            <span>Save mapping under Columns stores just the pairs and steps - load it next month against the new files and press Compare.</span>
            <span className="row">
              <Button size="sm" onClick={() => goToSection("columns")}>Save mapping</Button>
              <Button size="sm" onClick={() => setView({ view: "config" })}>Run from config</Button>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
