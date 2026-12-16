// web/src/columns/ColumnsSection.tsx - 02 Columns: the head (title, coverage line, Order), then the
// pairing board with its toolbar and foot; while a run works, the read-only table; before both
// sides load, a callout says what will appear here.
import type { ReactNode } from "react";
import { useCompareNow } from "../compare/useCompare";
import { useSetup, type SetupReady } from "../setup/api";
import { useLog } from "../shell/LogPanel";
import { useSources } from "../sources/useSources";
import { Callout, Loading, Pill, Seg } from "../ui/kit";
import { ColumnsBox } from "./ColumnsBox";
import { subLine } from "./pairing";
import { RunningTable } from "./RunningTable";
import { setColumnView, useColumnView, type ColumnOrder } from "./tableView";
import { useColumnCalls } from "./useColumnCalls";
import "./columns.css";

const BEFORE = (
  <Callout icon="table">
    Every column from either file lands in one table: pick each column's partner, what is the <strong>key</strong>, what
    is <strong>compared</strong>, and what type both sides become. <strong>Auto</strong> fills it in by name, then by the values.
  </Callout>
);

const ORDERS: { label: string; value: ColumnOrder }[] = [
  { label: "Keys first", value: "keys" }, { label: "File order", value: "file" }, { label: "Name A–Z", value: "name" },
];

/** The section with its own head: h2#cols-h takes focus when a rail step or Auto points here. */
function Shell({ sub, order, children }: { sub: ReactNode; order?: boolean; children: ReactNode }) {
  const v = useColumnView();
  return (
    <section className="sec cols-sec" id="columns" aria-labelledby="cols-h">
      <div className="sec-head">
        <span className="eyebrow accent">02</span>
        <h2 id="cols-h" tabIndex={-1}>Columns</h2>
        <span className="sub">{sub}</span>
        {order && (
          <div className="actions cols-order">
            <Seg mini label="Order" value={v.order} options={ORDERS} onChange={(o) => setColumnView({ order: o })} />
          </div>
        )}
      </div>
      {children}
    </section>
  );
}

/** 55 pairs · 7 only in Left · 2 only in Right · key ORDER_ID + LEG_NO */
const coverage = (s: SetupReady) => <>{subLine(s)}<span> · key {s.keys.length ? <strong>{s.keys.join(" + ")}</strong> : "none"}</span></>;

function Ready({ s }: { s: SetupReady }) {
  const c = useColumnCalls(s);
  const busy = !!useCompareNow().data?.busy;
  const auto = !!useLog().data?.entries?.some((e) => e.state === "running" && e.kind === "Auto");
  if (busy) {
    const pairing = auto && s.only_a.length > 0 && s.only_b.length > 0;
    return (
      <Shell sub={pairing ? <Pill tone="run">pairing…</Pill> : coverage(s)}>
        <div className="panel cols-panel"><RunningTable s={s} pairing={pairing} /></div>
      </Shell>
    );
  }
  return <Shell sub={c.pending === "/match" ? <Pill tone="run">pairing…</Pill> : coverage(s)} order><ColumnsBox s={s} c={c} /></Shell>;
}

export function ColumnsSection() {
  const { data: s } = useSetup();
  const sides = useSources().data?.sides;
  if (s?.ready) return <Ready s={s} />;
  if (sides?.A.loaded && sides?.B.loaded) {          // both loaded: the first /api/setup is building the table
    return <Shell sub={<Pill tone="run">pairing columns…</Pill>}><Loading>Pairing the columns of both files…</Loading></Shell>;
  }
  return <Shell sub="appears once both sides are loaded">{BEFORE}</Shell>;
}
