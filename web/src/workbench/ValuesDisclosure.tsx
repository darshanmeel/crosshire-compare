// web/src/workbench/ValuesDisclosure.tsx - How values are read, in the setup's left column between
// Rows and Run settings: tolerance, case, trim and nulls visible before a run, not only per pair.
import { useSetup, type Settings } from "../setup/api";
import { HowValuesRead } from "../values/HowValuesRead";
import { Disclosure } from "./Disclosure";
import { LOAD_BOTH } from "./RowsDisclosure";

export function valuesAnswer(s: Settings | undefined): string {
  if (!s) return LOAD_BOTH;
  return `tolerance ${s.tolerance} · case ${s.ignore_case ? "ignore" : "exact"} · trim ${s.trim ? "on" : "off"} · empty is null ${s.empty_as_null ? "on" : "off"}`;
}

export function ValuesDisclosure() {
  const s = useSetup().data;
  const settings = s?.ready ? s.settings : undefined;
  return (
    <Disclosure name="values" n="04" title="How values are read" answer={valuesAnswer(settings)}>
      {settings ? <HowValuesRead settings={settings} /> : <p className="wb-line">{LOAD_BOTH}.</p>}
    </Disclosure>
  );
}
