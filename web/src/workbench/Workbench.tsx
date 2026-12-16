// web/src/workbench/Workbench.tsx - the Compare setup as one screen: a left column of three folds
// (Sources, Rows, Run settings) and the right area - the running panel, the welcome, the Auto panel,
// the column table - which scrolls by itself, with the Compare bar sticky under both.
import type { Meta } from "../api/client";
import { ColumnsSection } from "../columns/ColumnsSection";
import { CompareBar } from "../compare/CompareBar";
import { RunningPanel } from "../compare/RunningPanel";
import { Welcome } from "../shell/Welcome";
import { SourcesCards, useSourcesLine } from "../sources/SourcesSection";
import { useSources } from "../sources/useSources";
import { AutoPanel } from "./AutoPanel";
import { Disclosure } from "./Disclosure";
import { RowsDisclosure } from "./RowsDisclosure";
import { RunSettingsDisclosure } from "./RunSettingsDisclosure";
import { ValuesDisclosure } from "./ValuesDisclosure";
import "./workbench.css";

function SourcesDisclosure({ meta }: { meta: Meta }) {
  return (
    <Disclosure name="sources" n="01" title="Sources" answer={useSourcesLine()}>
      <SourcesCards meta={meta} />
    </Disclosure>
  );
}

export function Workbench({ meta }: { meta: Meta }) {
  const sides = useSources().data?.sides;
  const nothing = !!sides && !sides.A.loaded && !sides.B.loaded;
  return (
    <div className="wb">
      <aside className="wb-side" aria-label="Setup">
        <SourcesDisclosure meta={meta} />
        <RowsDisclosure />
        <ValuesDisclosure />
        <RunSettingsDisclosure />
      </aside>
      <div id="wb-main" className="wb-main">
        <RunningPanel />
        {nothing && <Welcome page="Compare" meta={meta} setPage={() => undefined} />}
        <AutoPanel />
        <ColumnsSection />
      </div>
      <CompareBar />
    </div>
  );
}
