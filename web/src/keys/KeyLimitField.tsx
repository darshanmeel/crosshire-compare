// web/src/keys/KeyLimitField.tsx - "Stop the search after N s", beside Suggest keys and in the
// Profiling page's key search: written when the box is left, refused outside its bounds.
import { useId, useState } from "react";
import { errorText } from "../api/client";
import { useKeyLimit, useSetKeyLimit } from "./limitApi";
import "./keys.css";

export function KeyLimitField() {
  const id = useId();
  const lim = useKeyLimit().data;
  const set = useSetKeyLimit();
  const [typed, setTyped] = useState<string | null>(null);
  if (typeof lim?.seconds !== "number") return null;
  const commit = () => {
    const n = Number(typed);
    if (typed !== null && typed.trim() && Number.isFinite(n) && n !== lim.seconds) set.mutate(n, { onSettled: () => setTyped(null) });
    else setTyped(null);
  };
  return (
    <span className="key-limit">
      <label className="lbl" htmlFor={id}>Stop the search after</label>
      <input id={id} type="number" className="in num" min={lim.min} max={lim.max} step={5}
             value={typed ?? String(lim.seconds)} onChange={(e) => setTyped(e.target.value)} onBlur={commit}
             onKeyDown={(e) => { if (e.key === "Enter") commit(); }}
             title={`${lim.min} to ${lim.max.toLocaleString("en-US")} seconds; ${lim.default} by default`} />
      <span className="unit">s</span>
      {set.error && <span className="err" role="alert">{errorText(set.error)}</span>}
    </span>
  );
}
