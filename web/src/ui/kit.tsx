// The shared UI pieces, on the classes in styles.css. Each is a thin
// wrapper over a real control: buttons are <button>, toggles say aria-pressed, groups say role="group".
import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { copyText } from "./copy";
import { Icon, type IconName } from "./icons";

const fmt = new Intl.NumberFormat("en-US");
/** A number with thousands separators; anything else as it is. */
export const num = (n: number | string | null | undefined) => (typeof n === "number" ? fmt.format(n) : n ?? "");
const PLAIN = /^-?(0|[1-9]\d*)(\.\d+)?$/;
/** A number value as a cell shows it: thousands separators, its decimals as given ("14879.70" ->
 *  "14,879.70"). Anything else - text, a date, a zero-padded code - as it is. */
export function grouped(v: unknown): string {
  const s = String(v);
  if (!PLAIN.test(s)) return s;
  const [i, d] = s.split(".");
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (d === undefined ? "" : `.${d}`);
}
/** "1 pair", "6 pairs" - the count with its separators and the word it counts. */
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** `part` of `whole` as a percentage, two decimals - but never 0 or 100 when it is neither: 6 rows
 *  of 629,424 read 0.001 and 99.999, with as many decimals as that takes (up to 6). The page's
 *  twin of tablecmp.results.pct_text. */
export function pctText(part: number, whole: number) {
  if (!whole) return "0.00";
  const pct = (part / whole) * 100;
  if (!(part > 0 && part < whole) || (pct >= 0.005 && pct <= 99.995)) return pct.toFixed(2);
  const d = Math.min(6, -Math.floor(Math.log10(Math.min(pct, 100 - pct)))), f = 10 ** d;
  return ((pct < 50 ? Math.ceil(pct * f) : Math.floor(pct * f)) / f).toFixed(d).replace(/0+$/, "");
}

type CommitProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur" | "onKeyDown"> & {
  value: string; onDone: (v: string) => void; trim?: boolean;
};
/** A box that keeps what is typed and hands it on when it is left or Enter is pressed; a new value
 *  from outside (the server renamed it, say) replaces the draft. */
export function CommitInput({ value, onDone, trim, type = "text", ...rest }: CommitProps) {
  const [draft, setDraft] = useState(value);
  const [was, setWas] = useState(value);
  if (value !== was) { setWas(value); setDraft(value); }
  const done = () => { const v = trim ? draft.trim() : draft; if (v !== value) onDone(v); };
  return <input type={type} {...rest} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={done}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />;
}

type AreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "onBlur" | "onKeyDown"> & {
  value: string; onDone: (v: string) => void;
};
/** CommitInput for a longer text: as many lines as it holds (2 to 8); Ctrl+Enter hands it on too. */
export function CommitArea({ value, onDone, ...rest }: AreaProps) {
  const [draft, setDraft] = useState(value);
  const [was, setWas] = useState(value);
  if (value !== was) { setWas(value); setDraft(value); }
  const done = () => { if (draft !== value) onDone(draft); };
  return <textarea {...rest} rows={Math.min(8, Math.max(2, draft.split("\n").length))} value={draft}
                   onChange={(e) => setDraft(e.target.value)} onBlur={done}
                   onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) e.currentTarget.blur(); }} />;
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "primary" | "dark" | "ghost"; size?: "sm" | "md" | "lg"; icon?: IconName; iconAfter?: IconName; count?: number | string;
};
export function Button({ variant = "default", size = "md", icon, iconAfter, count, className, children, type = "button", ...rest }: BtnProps) {
  const cls = ["btn", variant !== "default" && variant, size !== "md" && size, className].filter(Boolean).join(" ");
  return (
    <button type={type} className={cls} {...rest}>
      {icon && <Icon name={icon} />}{children}{count !== undefined && <span className="count">{count}</span>}{iconAfter && <Icon name={iconAfter} />}
    </button>
  );
}

/** A chip that opens a panel under it - closed again by a click away or Escape (focus goes back to
 *  the chip). `group` names the panel as a group when it holds a list of picks. */
export function MenuButton({ label, group, wide, className = "fchip", children, ...rest }:
  { label: ReactNode; group?: string; wide?: boolean; className?: string; children: ReactNode; "aria-label"?: string; title?: string }) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<CSSProperties>();
  const box = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null);
  const id = useId();
  // the panel stays inside the window, above the sticky Compare bar and inside the nearest box that clips it
  // (a scroll root; a .panel lets it out while it is open): moved sideways and narrowed to fit, opened
  // upwards when there is more room above
  useLayoutEffect(() => {
    const el = pop.current, at = pop.current?.offsetParent ?? box.current;
    if (!open || !el || !at) { setPlace(undefined); return; }
    let L = 8, T = 8, R = innerWidth - 8, B = innerHeight - 8;
    const bar = document.querySelector(".compare-bar")?.getBoundingClientRect();
    if (bar && bar.height && !box.current?.closest(".compare-bar") && bar.top > (btn.current?.getBoundingClientRect().bottom ?? 0)) B = Math.min(B, bar.top - 8);
    for (let p = box.current?.parentElement; p; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
        const q = p.getBoundingClientRect();
        L = Math.max(L, q.left); R = Math.min(R, q.right); T = Math.max(T, q.top); B = Math.min(B, q.bottom);
        break;
      }
    }
    const r = el.getBoundingClientRect(), a = at.getBoundingClientRect(), s: CSSProperties = {};
    const w = Math.min(r.width, R - L), left = Math.min(Math.max(r.left, L), R - w);
    if (w < r.width || left !== r.left) Object.assign(s, { left: left - a.left, right: "auto", width: w });
    const below = B - a.bottom - 6, above = a.top - T - 6;
    if (r.height > below && above > below) Object.assign(s, { top: "auto", bottom: "calc(100% + 6px)", maxHeight: above });
    else if (r.height > below) s.maxHeight = Math.max(below, 120);
    setPlace(s);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    const shut = () => setOpen(false);      // a new window size: placed afresh on the next open
    addEventListener("mousedown", away);
    addEventListener("keydown", key);
    addEventListener("resize", shut);
    return () => { removeEventListener("mousedown", away); removeEventListener("keydown", key); removeEventListener("resize", shut); };
  }, [open]);
  return (
    <div className="menu" ref={box} onBlur={(e) => { if (e.relatedTarget && !box.current?.contains(e.relatedTarget as Node)) setOpen(false); }}>
      <button ref={btn} type="button" className={className} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} {...rest}>
        {label}<Icon name="chevron" size="sm" />
      </button>
      {open && <div ref={pop} className={wide ? "menu-pop wide" : "menu-pop"} style={place} id={id} role={group ? "group" : undefined} aria-label={group}>{children}</div>}
    </div>
  );
}

export function LinkButton({ icon, iconAfter, className, children, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: IconName; iconAfter?: IconName }) {
  return <button type={type} className={["link-btn", className].filter(Boolean).join(" ")} {...rest}>{icon && <Icon name={icon} size="sm" />}{children}{iconAfter && <Icon name={iconAfter} size="sm" />}</button>;
}

/** An "i" button whose text shows on hover (its title) and on a press, under the line it sits in;
 *  a screen reader hears it as the button's description. */
export function InfoTip({ label, text }: { label: string; text: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <>
    <button type="button" className="info-btn" aria-label={label} title={typeof text === "string" ? text : undefined} aria-expanded={open} aria-describedby={id}
            onClick={() => setOpen(!open)}><Icon name="info" /></button>
    <span id={id} className={open ? "info-text" : "info-text sr-only"}>{text}</span>
  </>;
}

export type Tone = "ok" | "warn" | "idle" | "run" | "neg";
export function Pill({ tone = "idle", children, ...rest }: { tone?: Tone; children: ReactNode; role?: string; "aria-live"?: "polite" }) {
  return <span className={`pill ${tone}`} {...rest}><i />{children}</span>;
}

export function Chip({ tone, icon, children, title }: { tone?: "key" | "a" | "b" | "neg" | "pos" | "warn"; icon?: IconName; children: ReactNode; title?: string }) {
  return <span className={tone ? `chip ${tone}` : "chip"} title={title}>{tone === "key" && !icon ? <Icon name="key" size="sm" /> : icon && <Icon name={icon} size="sm" />}{children}</span>;
}

/** `short` is the label a phone shows; the full label stays the button's name. */
export type SegOption<T extends string> = { label: ReactNode; value: T; icon?: IconName; disabled?: boolean; title?: string; short?: string };
/** A segmented control: one <button aria-pressed> per option inside role="group". */
export function Seg<T extends string>({ options, value, onChange, mini, label }: { options: SegOption<T>[]; value: T; onChange: (v: T) => void; mini?: boolean; label: string }) {
  return (
    <div className={mini ? "seg mini" : "seg"} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} className={o.value === value ? "on" : undefined}
          disabled={o.disabled} title={o.title} aria-label={o.short && typeof o.label === "string" ? o.label : undefined}
          onClick={() => o.value !== value && onChange(o.value)}>
          {o.icon && <Icon name={o.icon} size="sm" />}
          {o.short ? <><span className="seg-long">{o.label}</span><span className="seg-short" aria-hidden="true">{o.short}</span></> : o.label}
        </button>
      ))}
    </div>
  );
}

export function SideBadge({ side }: { side: "a" | "b" | "k" | "A" | "B" | "P" }) {
  const s = side.toLowerCase() === "p" ? "k" : side.toLowerCase();
  return <span className={`side-badge ${s}`} aria-hidden="true">{s === "k" ? <Icon name="table" /> : s.toUpperCase()}</span>;
}

/** A section of the page: mono numeral eyebrow, title, grey sub-line, actions on the right. */
/** `info` is the longer help behind the short sub-line, on an InfoTip. */
const about = (title: ReactNode) => (typeof title === "string" ? `About ${title}` : "About this");

export function Section({ n, title, sub, info, actions, id, children }: { n?: string; title: ReactNode; sub?: ReactNode; info?: string; actions?: ReactNode; id?: string; children?: ReactNode }) {
  return (
    <section className="sec" id={id} aria-label={typeof title === "string" ? title : undefined}>
      <div className="sec-head">
        {n && <span className="eyebrow accent">{n}</span>}
        <h2>{title}</h2>
        {sub && <span className="sub">{sub}</span>}
        {info && <InfoTip label={about(title)} text={info} />}
        {actions && <div className="actions">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function Panel({ title, sub, info, actions, foot, children, className }: { title?: ReactNode; sub?: ReactNode; info?: string; actions?: ReactNode; foot?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={["panel", className].filter(Boolean).join(" ")}>
      {(title || actions) && (
        <div className="panel-head">{title && <h3>{title}</h3>}{sub && <span className="sub">{sub}</span>}{info && <InfoTip label={about(title)} text={info} />}{actions && <div className="actions">{actions}</div>}</div>
      )}
      {children}
      {foot && <div className="panel-foot">{foot}</div>}
    </div>
  );
}

export function Tile({ label, value, small }: { label: string; value: ReactNode; small?: ReactNode }) {
  return <div className="tile"><span className="eyebrow">{label}</span><span className="v">{value}{small && <> <small>{small}</small></>}</span></div>;
}

export function Callout({ tone, icon, children, onDismiss }: { tone?: "warn" | "pos" | "neg"; icon?: IconName; children: ReactNode; onDismiss?: () => void }) {
  return (
    <div className={tone ? `callout ${tone}` : "callout"}>
      {icon && <Icon name={icon} />}
      <div className="grow">{children}</div>
      {onDismiss && <button type="button" className="link-btn" onClick={onDismiss} aria-label="Dismiss"><Icon name="x" size="sm" /></button>}
    </div>
  );
}

/** The one waiting state: a running pill (with an optional short line) on a row of fixed height,
 *  so the panel does not jump when the data arrives. */
export function Loading({ children, line, className }: { children: ReactNode; line?: ReactNode; className?: string }) {
  return <div className={["loading", className].filter(Boolean).join(" ")} role="status"><Pill tone="run">{children}</Pill>{line && <span className="caption">{line}</span>}</div>;
}

/** The one error state: a red callout with the alert icon, holding the server's sentence as it came. */
export function ErrorNote({ children, className, role }: { children: ReactNode; className?: string; role?: "alert" | "status" }) {
  return <div className={["note error iconed", className].filter(Boolean).join(" ")} role={role}><Icon name="alert" />{children}</div>;
}

/** A note in its tone; an error one is the ErrorNote. */
export function ToneNote({ tone, children, role }: { tone: string; children: ReactNode; role?: "status" }) {
  return tone === "error" ? <ErrorNote role={role}>{children}</ErrorNote> : <div className={`note ${tone}`} role={role}>{children}</div>;
}

/** Match % in green at 100, light green at 95 or more, amber below; plain accent otherwise. */
export function Bar({ pct, tone, label }: { pct: number; tone?: "accent" | "ok" | "good" | "warn" | "match"; label?: ReactNode }) {
  const t = tone === "match" ? (pct >= 100 ? "ok" : pct >= 95 ? "good" : "warn") : tone === "accent" ? undefined : tone;
  const w = Math.max(0, Math.min(100, pct));
  const bar = <span className="bar" role="presentation"><i className={t} style={{ width: `${w}%` }} /></span>;
  return label === undefined ? bar : <span className="barcell">{bar}<span className="v">{label}</span></span>;
}

export function DiffCell({ a, b }: { a: ReactNode; b: ReactNode }) {
  return <span className="diff"><span className="a">{a}</span><Icon name="arrow" size="sm" /><span className="b">{b}</span></span>;
}

export type TabItem<T extends string> = { label: ReactNode; value: T; count?: number | string };
/** Results tabs: a tablist of buttons, the chosen one aria-selected. */
export function Tabs<T extends string>({ items, value, onChange, label }: { items: TabItem<T>[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((t) => (
        <button key={t.value} type="button" role="tab" aria-selected={t.value === value} className={t.value === value ? "on" : undefined} onClick={() => onChange(t.value)}>
          {t.label}{t.count !== undefined && <span className="count">{typeof t.count === "number" ? num(t.count) : t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function OutcomeBar({ segments, sub }: { segments: { label: ReactNode; n: number; cls: "c-full" | "c-diff" | "c-onlya" | "c-onlyb" | "c-dup" }[]; sub?: ReactNode }) {
  const total = segments.reduce((s, x) => s + x.n, 0) || 1;
  return (
    <div className="outcome">
      <div className="head"><span className="eyebrow">Row outcome</span>{sub && <span className="sub">{sub}</span>}</div>
      <div className="stack" role="img" aria-label={segments.map((s) => `${typeof s.label === "string" ? s.label : ""} ${num(s.n)}`).join(", ")}>
        {segments.filter((s) => s.n > 0).map((s, i) => <span key={i} className={s.cls} style={{ width: `${(100 * s.n) / total}%`, minWidth: 3 }} />)}
      </div>
      <ul className="legend">{segments.map((s, i) => <li key={i}><i className={s.cls} />{s.label} <strong>{num(s.n)}</strong></li>)}</ul>
    </div>
  );
}

/** A dashed drop area that is the file picker as a whole: a label round a hidden file input, so a
 *  click or a tap anywhere on it opens the picker, and a focus ring shows when it is tabbed to. */
export function Dropzone({ accept, onFile, title, hint, label }: { accept?: string; onFile: (f: File) => void; title: ReactNode; hint?: ReactNode; label: string }) {
  const [over, setOver] = useState(false);
  return (
    <label className={over ? "drop over" : "drop"}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}>
      <input type="file" className="drop-input" accept={accept} aria-label={label} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
      <Icon name="upload" />
      <span>{title}</span>
      <span className="or">or <span className="pick">choose a file</span>{hint && <> · {hint}</>}</span>
    </label>
  );
}

/** True while the media query holds - false where there is no matchMedia (tests). */
function useMedia(query: string): boolean {
  const mq = typeof matchMedia === "function" ? matchMedia(query) : null;
  const [on, setOn] = useState(!!mq?.matches);
  useEffect(() => {
    if (!mq) return;
    const hear = () => setOn(mq.matches);
    mq.addEventListener("change", hear);
    return () => mq.removeEventListener("change", hear);
  }, []);
  return on;
}
/** At least 1100 px wide: a drawer docks beside the page. */
const useDocked = () => useMedia("(min-width: 1100px)");
/** A phone, the width where styles.css switches to its phone layout - for the few places where the
 *  order or the shape of the markup changes, not only its look. */
export const usePhone = () => useMedia("(max-width: 600px)");

/** A right-hand panel: Esc and × close it, focus moves into it and back out. From 1100 px up it docks
 *  as a column beside the page, which stays readable and usable; narrower it is a modal over the
 *  page, which is inert behind a scrim, so Tab and a screen reader stay inside. `label` names it
 *  when the title is not plain text. */
export function Drawer({ title, label, onClose, children }: { title: ReactNode; label?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;            // a caller's inline arrow must not refocus the drawer each render
  const docked = useDocked();
  const dockedNow = useRef(docked);
  dockedNow.current = docked;
  // first, so that on close the page behind is usable again before focus goes back to the opener
  useEffect(() => {
    if (docked) return;
    const behind = [...(ref.current?.parentElement?.children ?? [])]
      .filter((el): el is HTMLElement => el instanceof HTMLElement && el !== ref.current && !el.classList.contains("drawer-scrim") && !el.inert);
    behind.forEach((el) => { el.inert = true; });
    return () => behind.forEach((el) => { el.inert = false; });
  }, [docked]);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    // docked, the page stays usable: an Esc meant for a menu or a box on the page leaves the drawer open
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const at = document.activeElement;
      if (!dockedNow.current || !at || at === document.body || ref.current?.contains(at)) close.current();
    };
    addEventListener("keydown", key);
    return () => { removeEventListener("keydown", key); back?.focus?.(); };
  }, []);
  // drawn as a child of the page's .app wherever it is opened from (a source card, say), so it docks as a
  // column beside the page and, undocked, makes the whole page behind it inert
  const [host] = useState(() => (typeof document === "undefined" ? null : document.querySelector<HTMLElement>(".app")));
  const drawer = (
    <>
      {!docked && <div className="drawer-scrim" aria-hidden="true" onClick={onClose} />}
      <div ref={ref} className={docked ? "drawer docked" : "drawer"} role="dialog" aria-modal={!docked}
           aria-label={label ?? (typeof title === "string" ? title : undefined)} tabIndex={-1}>
        <header><h2>{title}</h2><button type="button" className="icon-btn x" onClick={onClose} aria-label="Close"><Icon name="x" /></button></header>
        {children}
      </div>
    </>
  );
  return host ? createPortal(drawer, host) : drawer;
}

export function StatGrid({ stats }: { stats: { label: string; value: ReactNode; sub?: ReactNode }[] }) {
  return <div className="stat-grid">{stats.map((s) => <div key={s.label} className="stat"><span className="eyebrow">{s.label}</span><span className="v">{s.value}</span>{s.sub && <span className="caption">{s.sub}</span>}</div>)}</div>;
}

/** A command to paste, on one unbroken line that scrolls inside its box, and an icon button that copies it. */
export function Command({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState<"" | "yes" | "no">("");
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(""), 2000); return () => clearTimeout(t); }, [copied]);
  return (
    <div className="cmdline">
      <pre className="cmd" tabIndex={0} aria-label={label}><code>{text}</code></pre>
      <button type="button" className="icon-btn" aria-label="Copy command" title="Copy command"
              onClick={async () => setCopied((await copyText(text)) ? "yes" : "no")}>
        <Icon name={copied === "yes" ? "check" : "copy"} />
      </button>
      <span className="sr-only" role="status">{copied === "yes" ? "Copied" : copied === "no" ? "Could not copy - select the text instead" : ""}</span>
    </div>
  );
}
