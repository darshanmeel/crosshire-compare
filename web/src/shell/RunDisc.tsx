import type { LogEntry } from "../api/client";
import { useStopJob } from "../api/useJob";
import { Button } from "../ui/kit";

/** Stop for a running job that can be stopped; "Stopping…" (disabled) once asked. */
export function StopButton({ entry }: { entry: LogEntry }) {
  const stop = useStopJob();
  if (!entry.stoppable || entry.state !== "running") return null;
  const asked = !!entry.stopping || stop.isPending;
  return (
    <Button icon="x" aria-label={`Stop ${entry.kind}`} disabled={asked} onClick={() => stop.mutate(entry.id)}>
      {asked ? "Stopping…" : "Stop"}
    </Button>
  );
}

export function RunDisc({ entry }: { entry: LogEntry }) {
  return (
    <div className={`runbox ${entry.state}`} role="status">
      <span className="disc">{entry.state === "done" ? "✓" : ""}</span>
      <div>
        <div className="runlabel">{entry.label}</div>
        {entry.lines.length > 0 && <div className="runline">{entry.lines[entry.lines.length - 1]}</div>}
      </div>
      <span className="grow" />
      <StopButton entry={entry} />
    </div>
  );
}
