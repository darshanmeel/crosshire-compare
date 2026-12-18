// web/src/compare/CompareBar.tsx - the foot of the setup and the Rows page, sticky at the bottom of the
// viewport: the big "Compare <A> against <B>" button, one line with what it will compare and how the run
// behaves (columns, key, DuckDB memory and spill, the work folder and its free space), a Run settings
// button, and why it cannot run when it cannot - nothing paired, no column ticked, a filter the engine
// refused, or the server's refusal of the last press. An out-of-space note links to the work folder.
import { useCallback, useId, useRef } from "react";
import { useSetup } from "../setup/api";
import { gib, useEngine } from "../shell/EngineLimits";
import { openRunSettings, setView } from "../shell/view";
import { NoteLine } from "../sources/NoteLine";
import { Button, Callout, ErrorNote, LinkButton, Pill, plural } from "../ui/kit";
import { marks } from "../ui/marks";
import { useRunCompare, useRunError } from "./actions";
import { isSpaceError, TICK_COMPARE } from "./types";
import { useCompareNow } from "./useCompare";
import "./running.css";

export const NOTHING_PAIRED = "Nothing is paired yet - pick a counterpart for at least one column in the table.";   // = comparing.NOTHING_PAIRED

export const NO_KEY_HASH = "No key - rows are matched by hashing every compared column, so a row that differs in any column shows as one-sided on both sides.";
export const NO_KEY_POSITION = "No key - rows are paired by position, so an inserted or missing row shifts every row after it.";

const folderOf = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

function SpaceLink({ text }: { text: string }) {
  return isSpaceError(text)
    ? <LinkButton className="space-link" icon="folder" onClick={openRunSettings}>Change the work folder</LinkButton>
    : null;
}

/** The bar's height as --bar-h on the page: the workbench's scroll box ends above it, menus stop above it
 *  and a focused field is scrolled clear of it, however many lines the bar wraps to. */
function useBarHeight() {
  const ro = useRef<ResizeObserver | null>(null);
  return useCallback((el: HTMLDivElement | null) => {
    const root = document.documentElement.style;
    ro.current?.disconnect();
    if (!el) { root.removeProperty("--bar-h"); return; }
    if (typeof ResizeObserver === "undefined") return;
    ro.current = new ResizeObserver(() => root.setProperty("--bar-h", `${el.offsetHeight}px`));
    ro.current.observe(el);
  }, []);
}

export function CompareBar() {
  const barRef = useBarHeight();
  const st = useCompareNow().data;
  const setup = useSetup().data;
  const engine = useEngine().data;
  const go = useRunCompare();
  const err = useRunError();
  const whyId = useId();
  const refused = err ? <><Callout tone="neg" icon="x"><span role="alert">{marks(err)}</span></Callout><SpaceLink text={err} /></> : null;
  if (!st || st.gate === "load") return refused && <div className="compare-bar" ref={barRef}>{refused}</div>;

  const why = st.gate === "pair" ? NOTHING_PAIRED : st.gate === "tick" ? TICK_COMPARE : "";
  const building = st.gate === "build";
  const noKey = !why && !building && !!setup?.ready && setup.specs.length > 0 && !setup.keys.length;
  const line: string[] = [];
  if (setup?.ready) {
    const v = setup.settings;
    if (noKey) line.push(v.nokey_mode === "position" ? NO_KEY_POSITION : NO_KEY_HASH);
    line.push(plural(setup.compare.length, "column", "columns"));
    if (setup.keys.length) line.push(`key ${setup.keys.join(" + ")}`);
    line.push(`tolerance ${v.tolerance}`, `case ${v.ignore_case ? "ignore" : "exact"}`, `trim ${v.trim ? "on" : "off"}`);
    const own = setup.specs.filter((sp) => sp.tolerance != null || sp.rel_tolerance != null).length;
    if (own) line.push(`${plural(own, "column", "columns")} with their own tolerance`);
  }
  if (engine?.memory) line.push(`DuckDB ${engine.memory}`, `spill ${engine.disk}`);
  const folder = engine?.work_dir
    ? <span title={engine.work_dir}>{`${folderOf(engine.work_dir)} · ${gib(engine.work_free)} GiB free`}</span>
    : null;

  return (
    <div className="compare-bar" ref={barRef}>
      <div className="actions">
        {!st.busy && noKey && (
          <Button variant="primary" size="lg" icon="key" onClick={() => setView({ view: "setup", anchor: "rows-key" })}>
            Pick a key before comparing
          </Button>
        )}
        {!st.busy && (     /* while a run is busy the rail's Comparing… is the one busy button */
          <Button variant={noKey ? undefined : "primary"} size="lg" iconAfter="arrow" disabled={!!why || building || go.isPending}
                  aria-describedby={why ? whyId : undefined} onClick={() => go.mutate()}>
            {`Compare ${st.names[0]} against ${st.names[1]}`}
          </Button>
        )}
        {building
          ? <Pill tone="run">Pairing the columns…</Pill>
          : why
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
