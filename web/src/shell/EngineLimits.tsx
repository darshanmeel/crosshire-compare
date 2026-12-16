// web/src/shell/EngineLimits.tsx - DuckDB's memory and spill-to-disk limits and the work folder
// (GET / PUT /api/engine), so a big pair spills to disk rather than taking the machine, onto a drive
// with room. A value the machine's owner fixed with COMPARE_DUCKDB_MEMORY / _DISK / COMPARE_WORK_DIR
// shows, but cannot be edited.
import { useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorText } from "../api/client";
import { Icon } from "../ui/icons";
import { Button, ErrorNote } from "../ui/kit";

export type EngineView = {
  memory: string; memory_from: "env" | "saved" | "default";
  disk: string; disk_from: "env" | "saved" | "default";
  machine_memory: number; default_memory: string; default_disk: string;
  work_dir: string; work_dir_from: "env" | "saved" | "default"; default_work_dir: string; work_free: number;
};

type EngineIn = { memory: string; disk: string; work_dir?: string };

const FROM = { env: "COMPARE_WORK_DIR", saved: "saved here", default: "the default" } as const;
const ENV = { memory: "COMPARE_DUCKDB_MEMORY", disk: "COMPARE_DUCKDB_DISK", work_dir: "COMPARE_WORK_DIR" } as const;

const GIB = 2 ** 30;
const gibFmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const gib = (bytes: number) => gibFmt.format(bytes / GIB);

/** The engine as GET /api/engine has it - the Run settings answer line and the Compare bar read it too. */
export const useEngine = () => useQuery({ queryKey: ["engine"], queryFn: () => api.get<EngineView>("/api/engine") });

export function EngineLimits() {
  const id = useId();
  const qc = useQueryClient();
  const v = useEngine().data;
  const [draft, setDraft] = useState<{ memory?: string; disk?: string; work_dir?: string }>({});
  const save = useMutation({
    mutationFn: (b: EngineIn) => api.send<EngineView>("PUT", "/api/engine", b),
    onSuccess: (got) => { qc.setQueryData(["engine"], got); setDraft({}); },
  });
  if (!v?.memory) return null;
  const memory = draft.memory ?? v.memory, disk = draft.disk ?? v.disk, dir = draft.work_dir ?? v.work_dir;
  const changed = memory !== v.memory || disk !== v.disk || dir !== v.work_dir;
  const fixed = (k: keyof typeof ENV) => v[`${k}_from`] === "env";
  const setBy = (k: keyof typeof ENV) => fixed(k) && <span className="caption env-set">Set by {ENV[k]} on this machine</span>;
  const err = save.error ? errorText(save.error) : "";
  return (
    <form className="engine-limits" aria-label="DuckDB limits"
          onSubmit={(e) => { e.preventDefault(); if (changed) save.mutate({ memory, disk, ...(dir !== v.work_dir ? { work_dir: dir } : {}) }); }}>
      <span className="runset-rows work-dir">
        <label htmlFor="work-folder"><Icon name="folder" size="sm" />Work folder</label>
        <input id="work-folder" className="in mono" value={dir} disabled={fixed("work_dir")} spellCheck={false}
               aria-describedby={`${id}-wf`}
               title={`A full path on a drive with room. Empty: ${v.default_work_dir}`}
               onChange={(e) => setDraft((d) => ({ ...d, work_dir: e.target.value }))} />
        <span id={`${id}-wf`} className="caption">{gib(v.work_free)} GiB free · from {FROM[v.work_dir_from]}</span>
        {setBy("work_dir")}
        <span className="caption">Snapshots, spill files and run tables go here.</span>
      </span>
      <span className="runset-rows">
        <label htmlFor={`${id}-m`}>DuckDB memory</label>
        <input id={`${id}-m`} className="in mono" value={memory} disabled={fixed("memory")} spellCheck={false}
               title={`e.g. 2GB or 512MB - at most this machine's ${gib(v.machine_memory)} GiB`}
               onChange={(e) => setDraft((d) => ({ ...d, memory: e.target.value }))} />
        {setBy("memory")}
      </span>
      <span className="runset-rows">
        <label htmlFor={`${id}-d`}>Spill to disk at most</label>
        <input id={`${id}-d`} className="in mono" value={disk} disabled={fixed("disk")} spellCheck={false}
               title="e.g. 20GB - past the memory limit DuckDB writes to the work folder, up to this"
               onChange={(e) => setDraft((d) => ({ ...d, disk: e.target.value }))} />
        {setBy("disk")}
      </span>
      {changed && <Button type="submit" disabled={save.isPending}>Save limits</Button>}
      <span className="caption runset-help">
        Past the memory limit DuckDB spills to the work folder, up to the spill limit. Defaults {v.default_memory} and {v.default_disk}, never past the work folder's free space; the next step uses them.
      </span>
      {err && <ErrorNote role="alert">{err}</ErrorNote>}
    </form>
  );
}
