// web/src/results/ResultsView.tsx - the body of the results tab on screen (the head holds the tabs).
import type { RunView } from "../compare/types";
import { useView } from "../shell/view";
import { BucketTab } from "./BucketProfile";
import { ColumnsView } from "./ColumnsView";
import { DiffRowsTab } from "./DiffRowsTab";
import { DownloadsTab } from "./DownloadsTab";
import { DuplicatesTab, OneSidedTab } from "./OneSidedTab";
import { ReportTab } from "./ReportTab";
import { SetAsideTab } from "./SetAsideTab";
import { SimpleOff } from "./SimpleOff";
import { SummaryView } from "./SummaryView";

export function ResultsView({ run, limit }: { run: RunView; limit: number }) {
  const { tab } = useView();
  // a Simple compare run has no report and no value profiles: those views say so
  const off = run.simple ? { columns: "Columns & values", buckets: "Profile by bucket", report: "The report" }[tab as string] : undefined;
  if (off) return <div className="results-body" role="tabpanel"><SimpleOff what={off} /></div>;
  return (
    <div className="results-body" role="tabpanel">
      {tab === "summary" && <SummaryView run={run} />}
      {tab === "columns" && <ColumnsView run={run} />}
      {tab === "buckets" && <BucketTab run={run} />}
      {tab === "rows" && <DiffRowsTab run={run} />}
      {tab === "onesided" && <OneSidedTab run={run} />}
      {tab === "dups" && <DuplicatesTab run={run} />}
      {tab === "aside" && <SetAsideTab />}
      {tab === "report" && <ReportTab run={run} limit={limit} />}
      {tab === "downloads" && <DownloadsTab run={run} limit={limit} />}
    </div>
  );
}
