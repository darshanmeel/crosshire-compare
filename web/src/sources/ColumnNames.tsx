// web/src/sources/ColumnNames.tsx - what the compact card's "Columns (N)" opens: the side's column
// names, searchable, in a 160 px list.
import { useState } from "react";
import { num } from "../ui/kit";

export function ColumnNames({ id, side, names }: { id: string; side: string; names: string[] }) {
  const [q, setQ] = useState("");
  const low = q.trim().toLowerCase();
  const shown = low ? names.filter((n) => n.toLowerCase().includes(low)) : names;
  return (
    <div id={id} className="col-names">
      <input type="search" className="in" aria-label={`Search the column names of ${side}`} placeholder={`Search ${num(names.length)} columns`}
             value={q} onChange={(e) => setQ(e.target.value)} />
      {shown.length > 0
        ? <ul className="col-names-list" aria-label={`Column names of ${side}`}>{shown.map((n, i) => <li key={i}>{n}</li>)}</ul>
        : <p className="caption">No column matches “{q.trim()}”.</p>}
    </div>
  );
}
