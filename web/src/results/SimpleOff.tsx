// web/src/results/SimpleOff.tsx - what a view of a Simple compare run says in place of what it did not
// build (the report, value profiles), with the one button that turns Simple compare off and compares again.
import { useRunCompare } from "../compare/actions";
import { useSaveSettings } from "../compare/useCompare";
import { Button } from "../ui/kit";

export function SimpleOff({ what }: { what: string }) {
  const save = useSaveSettings();
  const compare = useRunCompare();
  const busy = save.isPending || compare.isPending;
  return (
    <div className="note" role="status">
      <p>{what} - not built in Simple compare, which keeps to the counts, the column mismatches and the differing rows.</p>
      <Button variant="primary" disabled={busy} onClick={() => save.mutate({ simple: false }, { onSuccess: () => compare.mutate() })}>
        Run the full compare
      </Button>
    </div>
  );
}
