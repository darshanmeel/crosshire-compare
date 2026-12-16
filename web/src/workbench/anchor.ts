// web/src/workbench/anchor.ts - a section asked for by a rail step, a Back button, the Auto panel or
// the Compare bar's Run settings: open its disclosure, scroll it into view once it is drawn and put
// focus where the person will work next. Mounted once, in App.
import { useEffect } from "react";
import { setView, useView } from "../shell/view";
import { setOpen, type DisclosureName } from "./disclosures";

/** The disclosure each anchor lives in; "rows-key" is the Auto panel's Change key. */
const DISCLOSURE: Record<string, DisclosureName> = { sources: "sources", rows: "rows", "rows-key": "rows", "run-settings": "run-settings" };

/** What gets focus for each anchor: the disclosure's header, the Columns heading, the work folder. */
const FOCUS: Record<string, string> = {
  sources: "#sources-t", rows: "#rows-t", "rows-key": "#rows-b .key-chips", "run-settings": "#work-folder", columns: "#cols-h",
  "rows-run": "#work-folder", "rows-top": "#rows-page h2",
};

const smooth = (): ScrollBehavior =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

/** Focus an element, giving a heading tabindex -1 first so it can take it. */
export function focusOn(el: HTMLElement | null) {
  if (!el) return;
  if (el.tabIndex < 0 && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
}

/** Run `f` with the element once it is in the page - a disclosure just opened, a query that answers
 *  later - trying each frame for about a second. */
export function whenThere(selector: string, f: (el: HTMLElement) => void, tries = 60) {
  const el = document.querySelector<HTMLElement>(selector);
  if (el) return f(el);
  if (tries > 0) requestAnimationFrame(() => whenThere(selector, f, tries - 1));
}

export function useAnchor() {
  const { view, anchor } = useView();
  useEffect(() => {
    if ((view !== "setup" && view !== "rows") || !anchor) return;
    setView({ anchor: null });
    const fold = view === "setup" ? DISCLOSURE[anchor] : undefined;
    if (fold) setOpen(fold, true);
    const target = fold ? `#${fold}` : anchor === "rows-top" ? "#rows-page" : `#${anchor}`;
    whenThere(target, (el) => {
      // Inside the right area only that area scrolls: scrollIntoView would also scroll the window
      // and push the step rail (files, key, rows) off the top.
      const box = el.closest<HTMLElement>("#wb-main");
      if (box) {
        if (window.scrollY) window.scrollTo({ top: 0, behavior: smooth() });
        box.scrollTo?.({ top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top, behavior: smooth() });
      } else el.scrollIntoView?.({ behavior: smooth(), block: "start" });
      // the key's first control - while a key check runs they are all disabled and cannot take focus,
      // so the key row itself takes it then
      whenThere(FOCUS[anchor] ?? `#${anchor} :is(h2, h3)`, (el) =>
        focusOn(anchor === "rows-key" ? el.querySelector<HTMLElement>(":is(button, select):not(:disabled)") ?? el : el));
    });
  }, [view, anchor]);
}
