// web/src/sources/SourcesSection.tsx - the body of the Compare page's Sources disclosure: card A above
// card B - one line each while a run is going - and, when a side reads a database, the table-vs-query
// note once (dismissable); useSourcesLine is the disclosure's answer line. ProfileSource is the Profile
// page's single card (14, 15).
import { useEffect, useState } from "react";
import type { Meta } from "../api/client";
import { useCompareNow } from "../compare/useCompare";
import { useRunProfile } from "../profiling/actions";
import { useProfiling } from "../profiling/useProfiling";
import { useView } from "../shell/view";
import { Button, Callout, LinkButton, Section, SideBadge, num } from "../ui/kit";
import { useSideForm } from "./formStore";
import { useLoadStatus } from "./loadTime";
import { loadedSummary } from "./LoadedLine";
import { sideName } from "./names";
import { SideCard } from "./SideCard";
import { SideLine } from "./SideLine";
import { useSources } from "./useSources";
import "./sources.css";

const DISMISS_KEY = "fs-db-callout";
let dismissedNow = false;              // for this page load, when the browser keeps no storage
function wasDismissed(): boolean {
  if (dismissedNow) return true;
  try { return localStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; }
}

function DatabaseCallout() {
  const [gone, setGone] = useState(wasDismissed);
  if (gone) return null;
  const dismiss = () => {
    dismissedNow = true;
    try { localStorage.setItem(DISMISS_KEY, "1"); } catch { /* the page still hides it until reloaded */ }
    setGone(true);
  };
  return (
    <Callout icon="db" onDismiss={dismiss}>
      <strong>SQL query</strong> reads exactly what you write — join, filter or cast on the warehouse side and compare the result.{" "}
      <strong>A table</strong> is read whole, then cut by <em>Rows to read</em> here. Either way the rows land in DuckDB once; comparing never goes back to the database.
    </Callout>
  );
}

/** The Sources disclosure's answer: "2,000 vs 1,990 rows · both loaded", "load both sides to continue",
 *  "Left loaded · Right not loaded", "Left failed to load" or "reading…". */
export function useSourcesLine(): string {
  const sides = useSources().data?.sides;
  const status = useLoadStatus();
  const [fa] = useSideForm("A");
  const [fb] = useSideForm("B");
  const a = sides?.A, b = sides?.B;
  const na = sideName("A", fa.name, a), nb = sideName("B", fb.name, b);
  if (status.A === "loading" || status.B === "loading") return "reading…";
  if (status.A === "error") return `${na} failed to load`;
  if (status.B === "error") return `${nb} failed to load`;
  if (a?.loaded && b?.loaded) return `${num(a.rows ?? 0)} vs ${num(b.rows ?? 0)} rows · both loaded`;
  if (a?.loaded) return `${na} loaded · ${nb} not loaded`;
  if (b?.loaded) return `${nb} loaded · ${na} not loaded`;
  return "load both sides to continue";
}

/** Card A above card B, for the 360 px left column; the Sources disclosure is their heading. */
export function SourcesCards({ meta }: { meta: Meta }) {
  const sides = useSources().data?.sides;
  const busy = !!useCompareNow().data?.busy;
  const [fa] = useSideForm("A");
  const [fb] = useSideForm("B");
  const both = !!sides?.A.loaded && !!sides?.B.loaded;
  if (busy && both)
    return <div className="src-cards"><SideLine tag="A" /><SideLine tag="B" /></div>;
  return (
    <div className="src-cards">
      <SideCard tag="A" meta={meta} />
      <SideCard tag="B" meta={meta} />
      {(fa.how === "database" || fb.how === "database") && <DatabaseCallout />}
    </div>
  );
}

export function ProfileSource({ meta }: { meta: Meta }) {
  const P = useSources().data?.sides?.P;
  const [fp] = useSideForm("P");
  const name = P ? sideName("P", fp.name, P) : "Table";
  const held = useProfiling(!!P?.loaded).data;
  const { go, busy } = useRunProfile(name);
  const { column } = useView();
  const [editing, setEditing] = useState(false);       // a column's page: the card one click away
  useEffect(() => { if (!column) setEditing(false); }, [column]);
  if (P?.loaded && column && !editing) {               // screen 16: the source as one meta line
    const s = loadedSummary(P);
    return (
      <div id="sources" className="profile-source loaded">
        <p className="source-meta">
          <SideBadge side="P" /><strong>{name}</strong><span>· {s.what} · {s.rest}</span>
          <LinkButton onClick={() => setEditing(true)}>Edit source</LinkButton>
        </p>
      </div>
    );
  }
  if (P?.loaded)                        // screen 15: one compact card above the profile, no section head
    return (
      <div id="sources" className="profile-source loaded">
        <SideCard tag="P" meta={meta} compact extra={held?.profile &&
          <Button variant="dark" size="sm" icon="refresh" disabled={busy} onClick={go}>Profile again</Button>} />
        {fp.how === "database" && <DatabaseCallout />}
      </div>
    );
  return (
    <Section n="01" id="sources" title="Source" sub="one table">
      <div className="profile-source">
        <SideCard tag="P" meta={meta} />
        {fp.how === "database" && <DatabaseCallout />}
      </div>
    </Section>
  );
}
