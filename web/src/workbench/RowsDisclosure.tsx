// web/src/workbench/RowsDisclosure.tsx - "03 Rows" in the setup's left column: how rows match (the
// segmented mode, the key chips, Check key and what it found), the rows each side reads, the filters
// at compare, Profile by bucket and the profile's state - each a line here, edited on the Rows page.
import type { ReactNode } from "react";
import { useSetup } from "../setup/api";
import { setView } from "../shell/view";
import { useSources } from "../sources/useSources";
import { Button, ErrorNote, LinkButton } from "../ui/kit";
import { BucketCard, useBucketColumn } from "../keys/BucketCard";
import { KeyChips, MatchSeg, useKeyEdit, useKeys } from "../keys/KeyBox";
import { activeFilters } from "../values/FiltersBox";
import { profileLine, readLine, rowsAnswer, useFilters, useProfileHeld } from "../keys/summary";
import { marks } from "../ui/marks";
import { Disclosure } from "./Disclosure";

/** What a fold says before both sides are loaded - its parts would ask the server for what is not there yet. */
export const LOAD_BOTH = "Load both sides first";

/** The Rows page, scrolled to one of its parts. */
const toRows = (anchor = "rows-top") => setView({ view: "rows", anchor });

function Part({ title, children }: { title: string; children: ReactNode }) {
  return <div className="wb-part"><h3>{title}</h3>{children}</div>;
}

function RowsBody() {
  const edit = useKeyEdit();
  const src = useSources().data;
  const f = useFilters().data;
  const p = useProfileHeld().data;
  const n = activeFilters(f).length;
  return (
    <>
      <Part title="Match rows">
        <MatchSeg edit={edit} />
        <KeyChips edit={edit} short />
        {edit.err && <ErrorNote>{marks(edit.err)}</ErrorNote>}
        <LinkButton onClick={() => toRows("rows-match")}>Suggest keys on the Rows page</LinkButton>
      </Part>
      <Part title="Rows to read">
        <p className="wb-line">{readLine(src?.sides?.A)}</p>
        <p className="wb-line">{readLine(src?.sides?.B)}</p>
        <LinkButton onClick={() => toRows("rows-read")}>Edit rows to read</LinkButton>
      </Part>
      <Part title="Filters at compare">
        <p className="wb-line">{n ? `${n} filter${n === 1 ? "" : "s"}` : "None - every paired row takes part"}</p>
        <LinkButton onClick={() => toRows("rows-filters")}>Edit filters</LinkButton>
      </Part>
      <Part title="Profile by bucket"><BucketCard /></Part>
      <Part title="Profile">
        <p className="wb-line">{profileLine(p)}</p>
        <LinkButton onClick={() => toRows("rows-profile")}>Profile on the Rows page</LinkButton>
      </Part>
    </>
  );
}

export function RowsDisclosure() {
  const s = useSetup().data;
  const ready = !!s?.ready;                  // before both sides are loaded the server answers 409: not asked
  const k = useKeys(ready).data;
  const src = useSources().data;
  const f = useFilters(ready).data;
  const [bucket] = useBucketColumn();
  return (
    <Disclosure name="rows" n="03" title="Rows" answer={ready ? rowsAnswer(s, k, src, f, bucket) : LOAD_BOTH}
                extra={<Button onClick={() => toRows()}>Edit rows</Button>}>
      {ready ? <RowsBody /> : <p className="wb-line">{LOAD_BOTH}.</p>}
    </Disclosure>
  );
}
