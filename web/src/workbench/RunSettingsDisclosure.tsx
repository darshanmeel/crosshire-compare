// web/src/workbench/RunSettingsDisclosure.tsx - Run settings in the setup's left column: the work
// folder, DuckDB's limits and the run options, its answer line saying where and how the run goes.
import { gib, useEngine, type EngineView } from "../shell/EngineLimits";
import { RunSettingsCard } from "../keys/RunSettingsCard";
import { Disclosure } from "./Disclosure";

/** The last segment of a path, for a line with no room for the whole of it. */
export const lastSegment = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

export function runAnswer(v: EngineView | undefined): string {
  if (!v?.memory) return "…";
  return `${lastSegment(v.work_dir)} · ${gib(v.work_free)} GiB free · DuckDB ${v.memory} · spill ${v.disk}`;
}

export function RunSettingsDisclosure() {
  const v = useEngine().data;
  return (
    <Disclosure name="run-settings" title="Run settings" answer={runAnswer(v)}>
      <RunSettingsCard />
    </Disclosure>
  );
}
