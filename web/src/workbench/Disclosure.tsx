// web/src/workbench/Disclosure.tsx - one fold of the setup's left column: h2 > button with the number,
// the title, a chevron and an answer line, so a closed fold still says what it holds. The button is
// named by the title alone; the answer is its description. `extra` sits beside the toggle (Edit rows).
import type { ReactNode } from "react";
import { Icon } from "../ui/icons";
import { setOpen, useOpen, type DisclosureName } from "./disclosures";

export function Disclosure({ name, n, title, answer, extra, children }:
  { name: DisclosureName; n?: string; title: string; answer: string; extra?: ReactNode; children: ReactNode }) {
  const open = useOpen(name);
  return (
    <section className={open ? "wb-disc open" : "wb-disc"} id={name} aria-labelledby={`${name}-t`}>
      <div className="wb-disc-head">
        <h2>
          <button type="button" id={`${name}-t`} className="wb-disc-btn" aria-expanded={open} aria-controls={`${name}-b`}
                  aria-label={title} aria-describedby={`${name}-a`} onClick={() => setOpen(name, !open)}>
            {n && <span className="no" aria-hidden="true">{n}</span>}
            <span className="t">{title}</span>
            <span className="chev"><Icon name="chevron" size="sm" /></span>
            <span className="ans" id={`${name}-a`} title={answer}>{answer}</span>
          </button>
        </h2>
        {extra}
      </div>
      <div className="wb-disc-body" id={`${name}-b`} hidden={!open}>{open && children}</div>
    </section>
  );
}
