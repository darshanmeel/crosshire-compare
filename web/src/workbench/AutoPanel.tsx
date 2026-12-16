// web/src/workbench/AutoPanel.tsx - what Figure it all out settled on, at the top of the right area
// until Dismiss, Compare now or a new Load: the key and whether it holds, how the columns paired, what
// went to Skip, the types it changed. Nothing has run yet; Compare now runs exactly what the table shows -
// once the table changes (a Use, an edit) the panel says so and names the key in use.
import { useEffect, useRef } from "react";
import { setColumnView } from "../columns/tableView";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { useDismissAuto, useRunCompare } from "../compare/actions";
import type { AutoSummary } from "../compare/types";
import { useCompareNow } from "../compare/useCompare";
import { errorText, refreshSetup, useSetup, type KeysView } from "../setup/api";
import { goToSection, setView } from "../shell/view";
import { Icon } from "../ui/icons";
import { Button, Chip, ErrorNote, num } from "../ui/kit";
import { focusOn, whenThere } from "./anchor";

let shown = "";                     // the summary whose heading took focus last

const secs = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });

export function autoHeading(a: AutoSummary): string {
  if (a.stopped) return "Stopped before a key was found - nothing has run yet";
  if (!a.key.length) return "No key found - nothing has run yet";
  return a.key_unique === false ? "Check the key before comparing - nothing has run yet" : "Ready to compare - nothing has run yet";
}

function Fact({ label, value, small }: { label: string; value: number; small: string }) {
  return <div><dt>{label}</dt><dd><span className="n">{num(value)}</span><small>{small}</small></dd></div>;
}

export function AutoPanel() {
  const st = useCompareNow().data;
  const setup = useSetup().data;
  const rev = setup?.ready ? setup.rev : undefined;
  const go = useRunCompare();
  const dismiss = useDismissAuto();
  const qc = useQueryClient();
  const use = useMutation({
    mutationFn: (i: number) => api.send<KeysView>("POST", "/api/setup/keys/use", { picks: [i] }),
    onSuccess: () => refreshSetup(qc),
  });
  const h2 = useRef<HTMLHeadingElement>(null);
  const a = st && !st.busy ? st.auto : null;
  const seen = a ? `${a.rev}|${a.seconds}` : "";
  useEffect(() => {                  // a new summary: say it first; not again on a remount (back from the Rows page)
    if (seen && seen !== shown) { shown = seen; h2.current?.focus(); }
  }, [seen]);
  if (!a || !st) return null;
  const [left, right] = st.names;
  const repeats = a.key.length > 0 && a.key_unique === false;
  const steps = a.steps_added;
  const changed = !!rev && a.rev !== rev;
  const inUse = setup?.ready ? setup.keys.join(" + ") : a.key.join(" + ");     // the key Compare now runs on
  return (
    <section className="auto-panel" aria-labelledby="auto-h">
      <div className="auto-head">
        <span className="auto-label"><Icon name="sparkle" size="sm" />Auto · figured out in {secs.format(a.seconds)} s</span>
        <h2 id="auto-h" ref={h2} tabIndex={-1}>{autoHeading(a)}</h2>
      </div>
      {changed
        ? <p className="auto-line warn"><Icon name="alert" size="sm" /><span>The table changed since - Compare now runs the table as it is now,
            {inUse ? <> on the key <strong>{inUse}</strong></> : " with no key"}. Below are Auto's choices.</span></p>
        : <p className="auto-line">Nothing has run yet. Compare now uses exactly what is below.</p>}
      {a.key.length ? (
        <div className={repeats ? "auto-key warn" : "auto-key"} role={repeats ? "alert" : undefined}>
          <span className="eyebrow">Key</span><span className="kn">{a.key.join(" + ")}</span>
          {repeats
            ? <span className="say"><Icon name="alert" size="sm" />{num(a.duplicate_rows)} rows repeat a key value - they are paired in file order</span>
            : <span className="say ok"><Icon name="check" size="sm" />unique on {num(a.distinct_a)} and {num(a.distinct_b)} rows</span>}
        </div>
      ) : a.stopped ? (
        <div className="auto-key warn"><span className="eyebrow">Key</span>
          <span className="say"><Icon name="alert" size="sm" />Auto was stopped during the key search - pick a key, or run Suggest keys with a longer limit.</span></div>
      ) : (
        <div className="auto-key warn"><span className="eyebrow">Key</span>
          <span className="say"><Icon name="alert" size="sm" />No key found - rows will be matched by hashing the compared columns</span></div>
      )}
      {a.search_cut && <p className="auto-line">The key search stopped at its time limit - the best it found by then is listed.</p>}
      {(a.candidates?.length ?? 0) > 1 && (
        <div className="auto-cands">
          <span className="eyebrow">Other keys found</span>
          <ul>
            {a.candidates!.map((k, i) => {
              const cols = k.columns.join(" + ");
              if (cols === a.key.join(" + ")) return null;
              return (
                <li key={cols}>
                  <span className="kn">{cols}</span>
                  <span className="say">unique in {left}: {k.unique_a ? "yes" : "no"} · unique in {right}: {k.unique_b ? "yes" : "no"}
                    {k.duplicate_rows > 0 && <> · {num(k.duplicate_rows)} rows repeat</>}</span>
                  {cols === inUse
                    ? <Chip tone="key">in use</Chip>
                    : <Button size="sm" aria-label={`Use ${cols} as the key`} disabled={use.isPending} onClick={() => use.mutate(i)}>Use {cols}</Button>}
                </li>
              );
            })}
          </ul>
          {use.error && <ErrorNote role="alert">{errorText(use.error)}</ErrorNote>}
        </div>
      )}
      <dl className="auto-facts">
        <Fact label="Pairs" value={a.pairs} small={`${num(a.by_name)} by name, ${num(a.by_similar)} by similar name, ${num(a.by_data)} by data`} />
        <Fact label={`Only in ${left}`} value={a.only_a} small="set to Skip" />
        <Fact label={`Only in ${right}`} value={a.only_b} small="set to Skip" />
        <Fact label="Types changed" value={a.types_changed.length}
              small={steps ? `${num(steps)} transform${steps === 1 ? "" : "s"} added` : "no transforms added"} />
      </dl>
      {a.types_changed.length > 0 && (
        <div className="auto-types">
          <span className="eyebrow">Types</span>
          {a.types_changed.map((t) => (
            <span key={t.column} className="chip" title={`${t.column}: ${t.from} to ${t.to}`}>
              <span className="col">{t.column}</span>&nbsp;to {t.to}
            </span>
          ))}
        </div>
      )}
      <div className="auto-acts">
        <Button variant="primary" iconAfter="arrow" disabled={go.isPending} onClick={() => go.mutate()}>Compare now</Button>
        <Button onClick={() => { setColumnView({ filter: "auto", search: "", showAll: false }); goToSection("columns"); }}>Review columns</Button>
        <Button className={repeats || !a.key.length ? "warn-edge" : undefined} icon="key"
                onClick={() => setView({ view: "setup", anchor: "rows-key" })}>Change key</Button>
        <Button variant="ghost" icon="x" disabled={dismiss.isPending}
                onClick={() => dismiss.mutate(undefined, { onSuccess: () => whenThere("#cols-h", focusOn) })}>Dismiss</Button>
      </div>
    </section>
  );
}
