import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type Meta } from "./api/client";
import { AppHeader } from "./shell/AppHeader";
import { Rail } from "./shell/StepRail";
import { Welcome } from "./shell/Welcome";
import { LogView } from "./shell/LogView";
import { usePage, type Page } from "./shell/usePage";
import { setView, useView } from "./shell/view";
import { ConnectionsDrawer } from "./connections/ConnectionsDrawer";
import { ProfileSource } from "./sources/SourcesSection";
import { ConfigView } from "./sources/ConfigView";
import { useSources } from "./sources/useSources";
import { ValuesEditor } from "./values/ValuesEditor";
import { RowsEditor } from "./keys/RowsEditor";
import { useCompareFreshness } from "./compare/useCompare";
import { ResultsPage } from "./results/ResultsPage";
import { SetupSync } from "./setup/SetupPage";
import { ConfigSync } from "./sources/ConfigPanel";
import { AutoRerun } from "./compare/AutoRerun";
import { ProfilingPage } from "./profiling/ProfilingPage";
import { useAnchor } from "./workbench/anchor";
import { Workbench } from "./workbench/Workbench";

export function useMeta() {
  return useQuery({ queryKey: ["meta"], queryFn: () => api.get<Meta>("/api/meta"), staleTime: Infinity });
}

function ComparePage({ meta }: { meta: Meta }) {
  const { view } = useView();
  if (view === "results") return <ResultsPage />;
  if (view === "values") return <ValuesEditor />;
  if (view === "rows") return <RowsEditor />;      // the Rows page carries its own Compare bar
  return <Workbench meta={meta} />;
}

function ProfilePage({ meta, setPage }: { meta: Meta; setPage: (p: Page) => void }) {
  const P = useSources().data?.sides?.P;
  return (
    <>
      {P && !P.loaded && <Welcome page="Profiling" meta={meta} setPage={setPage} />}
      <ProfileSource meta={meta} />
      <ProfilingPage />
    </>
  );
}

export default function App() {
  const { data: meta } = useMeta();
  const [page, setPage] = usePage();
  useEffect(() => { if (meta?.app_name) document.title = meta.app_name; }, [meta?.app_name]);
  const v = useView();
  useCompareFreshness();
  useAnchor();
  return (
    <div className="app">
      <AppHeader meta={meta} page={page} setPage={setPage} />
      <Rail page={page} />
      <main className="page">
        {page === "Compare" && <><SetupSync /><ConfigSync /><AutoRerun /></>}
        {v.view === "log" ? <LogView />
          : v.view === "config" && page === "Compare" ? <ConfigView />
          : meta && (page === "Compare" ? <ComparePage meta={meta} /> : <ProfilePage meta={meta} setPage={setPage} />)}
      </main>
      {v.drawer === "connections" && <ConnectionsDrawer meta={meta} onClose={() => setView({ drawer: null })} />}
    </div>
  );
}
