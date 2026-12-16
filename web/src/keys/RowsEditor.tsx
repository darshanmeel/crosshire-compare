// web/src/keys/RowsEditor.tsx - the Rows page, reached by Edit rows: how rows pair up (the key, Suggest
// keys, Check key), the rows each side reads, then one row of three cards - filters at compare, profile
// by bucket, profile both files - and the run settings, all visible; the sticky Compare bar under them.
import type { ReactNode } from "react";
import { CompareBar } from "../compare/CompareBar";
import { goToSection } from "../shell/view";
import { Button, InfoTip, Section } from "../ui/kit";
import { FiltersBox } from "../values/FiltersBox";
import { BucketCard } from "./BucketCard";
import { KeyBox } from "./KeyBox";
import { ProfileBox } from "./ProfileBox";
import { RowsToReadCard } from "./RowsToReadCard";
import { RunSettingsCard } from "./RunSettingsCard";
import "./keys.css";

function Sub({ id, title, sub, info, children }: { id: string; title: string; sub?: string; info?: string; children: ReactNode }) {
  return (
    <section className="sec rows-sub" id={id} aria-labelledby={`${id}-h`}>
      <div className="sec-head"><h3 id={`${id}-h`}>{title}</h3>{sub && <span className="sub">{sub}</span>}{info && <InfoTip label={`About ${title}`} text={info} />}</div>
      {children}
    </section>
  );
}

const PARTS = [["rows-match", "Match"], ["rows-read", "Rows to read"], ["rows-filters", "Filters"], ["rows-profile", "Profile"], ["rows-run", "Run settings"]] as const;

export function RowsEditor() {
  return (
    <div className="rows-page" id="rows-page">
      <Section n="03" title="Rows · how they pair up" sub="by key, position or row hash" info="A key when there is one; position or a hash of the compared columns when there is not."
               actions={<Button icon="arrowl" onClick={() => goToSection("rows")}>Back to the setup</Button>}>
        <nav className="rows-nav" aria-label="On this page">
          {PARTS.map(([id, text]) => <a key={id} href={`#${id}`}>{text}</a>)}
        </nav>
        <Sub id="rows-match" title="Match">
          <KeyBox />
        </Sub>
        <Sub id="rows-read" title="Rows to read" sub="DuckDB SQL, applied at load" info="Cut either side down before it is compared.">
          <div className="two"><RowsToReadCard tag="A" /><RowsToReadCard tag="B" /></div>
        </Sub>
        <div className="rows-three">
          <div id="rows-filters" className="rows-cell"><FiltersBox /></div>
          <Sub id="rows-bucket" title="Profile by bucket" sub="optional - groups in the Summary" info="The Summary then shows what each group of rows holds.">
            <BucketCard />
          </Sub>
          <div id="rows-profile" className="rows-cell"><ProfileBox /></div>
        </div>
        <Sub id="rows-run" title="Run settings">
          <RunSettingsCard />
        </Sub>
      </Section>
      <CompareBar />
    </div>
  );
}
