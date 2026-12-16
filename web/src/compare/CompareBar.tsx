// web/src/compare/CompareBar.tsx - the foot of the setup and the Rows page, sticky at the bottom of the
// viewport: the big "Compare <A> against <B>" button, one line with what it will compare and how the run
// behaves (columns, key, DuckDB memory and spill, the work folder and its free space), a Run settings
// button, and why it cannot run when it cannot - nothing paired, no column ticked, a filter the engine
// refused, or the server's refusal of the last press. An out-of-space note links to the work folder.
import { useId } from "react";
import { useSetup } from "../setup/api";
import { gib, useEngine } from "../shell/EngineLimits";
import { openRunSettings } from "../shell/view";
import { NoteLine } from "../sources/NoteLine";
import { Button, Callout, ErrorNote, LinkButton, plural } from "../ui/kit";
import { marks } from "../ui/marks";
import { useRunCompare, useRunError } from "./actions";
import { isSpaceError, TICK_COMPARE } from "./types";
import { useCompareNow } from "./useCompare";
import "./running.css";

export const NOTHING_PAIRED = "Nothing is paired yet - pick a counterpart for at least one column in the table.";   // = comparing.NOTHING_PAIRED

const folderOf = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

function SpaceLink({ text }: { text: string }) {
  return isSpaceError(text)
    ? <LinkButton className="space-link" icon="folder" onClick={openRunSettings}>Change the work folder</LinkButton>
    : null;
}

export function CompareBar() {
  const st = useCompareNow().data;
  const setup = useSetup().data;
  const engine = useEngine().data;
  const go = useRunCompare();
  const err = useRunError();
  const whyId = useId();
  const refused = err ? <><Callout tone="neg" icon="x"><span role="alert">{marks(err)}</span></Callout><SpaceLink text={err} /></> : null;
  if (!st || st.gate === "load") return refused && <div className="compare-bar">{refused}</div>;

  const why = st.gate === "pair" ? NOTHING_PAIRED : st.gate === "tick" ? TICK_COMPARE : "";
  const line: string[] = [];
  if (setup?.ready) {
    line.push(plural(setup.compare.length, "column", "columns"));
    line.push(setup.keys.length ? `key ${setup.keys.join(" + ")}`
      : setup.settings.nokey_mode === "position" ? "no key - rows paired by position" : "no key - rows paired by hash");
  }
  if (engine?.memory) line.push(`DuckDB ${engine.memory}`, `spill ${engine.disk}`);
  const folder = engine?.work_dir
    ? <span title={engine.work_dir}>{`${folderOf(engine.work_dir)} · ${gib(engine.work_free)} GiB free`}</span>
    : null;

  return (
    <div className="compare-bar">
      <div className="actions">
        {!st.busy && (     /* while a run is busy the rail's Comparing… is the one busy button */
          <Button variant="primary" size="lg" iconAfter="arrow" disabled={!!why || go.isPending}
                  aria-describedby={why ? whyId : undefined} onClick={() => go.mutate()}>
            {`Compare ${st.names[0]} against ${st.names[1]}`}
          </Button>
        )}
        {why
          ? <span className="why" id={whyId}>{marks(why)}</span>
          : <span className="help">{line.join(" · ")}{folder && <>{line.length ? " · " : ""}{folder}</>}</span>}
        <span className="grow" />
        <Button aria-label="Open Run settings" onClick={openRunSettings}>Run settings</Button>
      </div>
      {st.filter_error && <ErrorNote>{marks(st.filter_error)}</ErrorNote>}
      {refused}
      {st.said.map((n, i) => <div key={i} className="said"><NoteLine note={n} /><SpaceLink text={n.text} /></div>)}
    </div>
  );
}
