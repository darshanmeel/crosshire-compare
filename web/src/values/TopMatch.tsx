// web/src/values/TopMatch.tsx - the steps' preview: each side's most common values as compared
// (after its steps and the pair's Type), and whether the other side has each one.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { errorText, type SetupReady, type Spec } from "../setup/api";
import { sideLabels } from "../sources/names";
import { Icon } from "../ui/icons";
import { ErrorNote, num, Seg } from "../ui/kit";

/** GET /api/setup/topvalues - one side's count and its top values. */
export type TopValue = { value: string; count: number; share: number; matched: boolean; other: number };
export type TopSide = { rows: number; nulls: number; distinct: number; found: number; top: TopValue[] };
export type TopValues = { error: string; n: number; A: TopSide | null; B: TopSide | null };

const pct = (x: number) => `${x.toFixed(2)} %`;

function SideList({ side, me, them, tone }: { side: TopSide; me: string; them: string; tone: "a" | "b" }) {
  return (
    <div className="vx-topside">
      <p className="vx-topsay">
        <b>{num(side.found)} of {num(side.distinct)}</b> {me} values found in {them}
        {side.nulls > 0 && <span className="dim"> · {num(side.nulls)} empty</span>}
      </p>
      {side.top.length ? (
        <table className="tbl compact vx-toptbl" aria-label={`Top values · ${me}`}>
          <thead><tr>
            <th><span className={`sw ${tone}`} />{me} value</th><th className="r">Rows</th><th className="r">Share</th><th>In {them}</th>
          </tr></thead>
          <tbody>{side.top.map((r) => (
            <tr key={r.value}>
              <td className="m">{r.value}</td>
              <td className="r">{num(r.count)}</td>
              <td className="r">{pct(r.share)}</td>
              <td className={r.matched ? "pos" : "neg"} title={r.matched ? `${num(r.other)} rows in ${them}` : undefined}>
                <Icon name={r.matched ? "check" : "x"} size="sm" /> {r.matched ? "match" : `not in ${them}`}
              </td>
            </tr>
          ))}</tbody>
        </table>
      ) : <div className="vx-cap">No values - every row is empty.</div>}
    </div>
  );
}

/** Top 5 or 10 values on each side, A | B, after the steps. */
export function TopMatch({ s, spec }: { s: SetupReady; spec: Spec }) {
  const [n, setN] = useState<"5" | "10">("10");
  const labels = sideLabels(s.names[0], s.names[1]);
  const q = useQuery({
    queryKey: ["setup-topvalues", spec.canon, n, s.rev],     // in DERIVED_KEYS: a step fetches it again
    queryFn: () => api.get<TopValues>(`/api/setup/topvalues?canon=${encodeURIComponent(spec.canon)}&n=${n}`),
    // a step or Top 5/10 keeps this pair's lists in place while they recount; another pair starts blank
    placeholderData: (prev: TopValues | undefined, pq?: { queryKey: readonly unknown[] }) => (pq?.queryKey[1] === spec.canon ? prev : undefined),
  });
  const d = q.data;
  return (
    <section className="panel vx-preview vx-top" aria-label="Top values" aria-busy={q.isFetching}>
      <div className="panel-head">
        <h4 className="vx-h">Top values on each side</h4>
        <span className="sub">as compared, after the steps</span>
        <span className="grow" />
        <Seg<"5" | "10"> mini label="How many values" value={n} onChange={setN}
             options={[{ value: "5", label: "Top 5" }, { value: "10", label: "Top 10" }]} />
      </div>
      {q.isLoading ? <div className="vx-cap" role="status">Counting the values…</div>
        : q.error ? <div className="vx-check"><ErrorNote role="alert">{errorText(q.error)}</ErrorNote></div>
        : d?.error ? <div className="vx-check"><ErrorNote role="alert">{d.error}</ErrorNote></div>
        : d?.A && d.B ? (
          <div className="vx-topgrid">
            <SideList side={d.A} me={labels[0]} them={labels[1]} tone="a" />
            <SideList side={d.B} me={labels[1]} them={labels[0]} tone="b" />
          </div>
        ) : null}
    </section>
  );
}
