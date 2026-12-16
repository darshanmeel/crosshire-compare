// web/src/sources/NoteLine.tsx - an engine note under a side, and a Load or fetch error.
import { isSpaceError } from "../compare/types";
import { openRunSettings } from "../shell/view";
import { marks } from "../ui/marks";
import type { Note } from "./types";
import { ErrorNote, LinkButton, ToneNote } from "../ui/kit";

export function NoteLine({ note }: { note: Note }) {
  return note.tone === "caption"
    ? <p className="caption">{marks(note.text)}</p>
    : <ToneNote tone={note.tone}>{marks(note.text)}</ToneNote>;
}

/** A Load or fetch error; when the work folder ran out of space, "Change the work folder" after it. */
export function LoadError({ text }: { text: string }) {
  return <>
    <ErrorNote>{text}</ErrorNote>
    {isSpaceError(text) && <LinkButton className="space-link" icon="folder" onClick={openRunSettings}>Change the work folder</LinkButton>}
  </>;
}
