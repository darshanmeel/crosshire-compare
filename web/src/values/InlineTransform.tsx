// web/src/values/InlineTransform.tsx - one pair's steps, opened in the column table under the pair's
// row: the pair head, each side's steps, the step picker and the top values. Esc or Done closes it.
import { useEffect, useRef } from "react";
import type { SetupReady } from "../setup/api";
import { Button } from "../ui/kit";
import { PairHead, TransformBox } from "./TransformBox";

export function InlineTransform({ s, pair, onClose }: { s: SetupReady; pair: number; onClose: () => void }) {
  const box = useRef<HTMLElement>(null);
  const spec = s.specs[pair];
  useEffect(() => { box.current?.focus({ preventScroll: true }); box.current?.scrollIntoView?.({ block: "nearest" }); }, []);
  if (!spec) return null;
  return (
    <section ref={box} tabIndex={-1} className="panel vx-edit vx-inline" aria-label={`Steps for ${spec.a_src} and ${spec.b_src}`}
             onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <PairHead s={s} spec={spec} />
      <TransformBox s={s} pair={pair} inline />
      <div className="panel-foot vx-inline-foot">
        <span className="grow" />
        <Button variant="primary" onClick={onClose}>Done - back to the table</Button>
      </div>
    </section>
  );
}
