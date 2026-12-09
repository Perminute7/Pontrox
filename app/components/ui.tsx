"use client";

import { useRef, useState } from "react";
import { PRINTERS, type Bed } from "@/lib/printers";
import type { BuiltPart, Check, Spec } from "@/lib/cadClient";
import { fmtSize, fromDisplay, isLength, toDisplay, type Unit } from "@/lib/units";
import { VIEWS, type ViewName } from "@/lib/views";

export type Stage = "idle" | "design" | "check" | "done";

const STEPS: [Stage, string][] = [
  ["design", "Designing"],
  ["check", "Checking every slider position"],
  ["done", "Ready"],
];

export function Stepper({ stage }: { stage: Stage }) {
  if (stage === "idle") return null;
  const at = STEPS.findIndex(([s]) => s === stage);
  return (
    <ol className="flex flex-col gap-1 text-sm">
      {STEPS.map(([s, label], i) => {
        const done = i < at || stage === "done";
        return (
          <li key={s} className={done ? "text-teal" : i === at ? "font-medium" : "text-ink-soft"}>
            {done ? "✓" : i === at ? "●" : "○"} {label}
          </li>
        );
      })}
    </ol>
  );
}

// Lets you type freely and applies the value (kept inside the range) when you leave the box
function NumberField({
  value,
  min,
  max,
  step,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft);
    if (draft.trim() !== "" && Number.isFinite(n)) onCommit(Math.min(max, Math.max(min, n)));
    setDraft(null);
  };
  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
      className="mt-1 w-full rounded-md border border-line bg-white px-2 py-1.5 font-mono text-sm"
    />
  );
}

export function ParamSliders({
  specs,
  values,
  unit,
  onChange,
  onReset,
}: {
  specs: Spec[];
  values: Record<string, number>;
  unit: Unit;
  onChange: (key: string, value: number) => void;
  onReset: () => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="font-mono text-[11px] uppercase tracking-widest text-ink-soft">Model parameters</h3>
        <button onClick={onReset} className="text-xs text-ink-soft underline">
          Reset dimensions
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {specs.map((s) => {
          const v = values[s.key] ?? s.default;
          const len = isLength(s.label);
          return (
            <div key={s.key} className="rounded-lg border border-line bg-card p-2">
              <div className="flex items-center justify-between gap-1 text-xs text-ink-soft">
                <span className="truncate" title={s.label}>
                  {s.label}
                </span>
                <span className="font-mono">{len ? unit : ""}</span>
              </div>
              <NumberField
                value={toDisplay(v, unit, s.label)}
                min={toDisplay(s.min, unit, s.label)}
                max={toDisplay(s.max, unit, s.label)}
                step={len && unit === "in" ? 0.01 : s.step}
                onCommit={(n) => onChange(s.key, Math.min(s.max, Math.max(s.min, fromDisplay(n, unit, s.label))))}
              />
              <input
                type="range"
                className="mt-2 w-full"
                aria-label={s.label}
                min={s.min}
                max={s.max}
                step={s.step}
                value={v}
                onChange={(e) => onChange(s.key, Number(e.target.value))}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PartsList({
  parts,
  baseName,
  unit,
  onSave,
}: {
  parts: BuiltPart[];
  baseName: string;
  unit: Unit;
  onSave: (buf: ArrayBuffer, filename: string) => void;
}) {
  const totalCm3 = parts.reduce((s, p) => s + (p.volume ?? 0), 0);
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-mono text-[11px] uppercase tracking-widest text-ink-soft">Parts</h3>
      {parts.map((p) => (
        <div key={p.name} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-card p-2 text-sm">
          <span>
            {p.name}{" "}
            <span className="text-ink-soft">
              ({fmtSize(p.size, unit)}, {(p.volume ?? 0).toFixed(1)} cm³)
            </span>
          </span>
          <span className="flex gap-1">
            <button onClick={() => onSave(p.step, `${baseName}-${p.name}.step`)} className="rounded-md border border-line px-2 py-1 text-xs hover:bg-cream">
              STEP
            </button>
            <button onClick={() => onSave(p.stl, `${baseName}-${p.name}.stl`)} className="rounded-md border border-line px-2 py-1 text-xs hover:bg-cream">
              STL
            </button>
          </span>
        </div>
      ))}
      {parts.length > 0 && (
        <p className="text-xs text-ink-soft">
          Rough material estimate: {totalCm3.toFixed(1)} cm³, about {(totalCm3 * 1.24).toFixed(0)} g if printed completely
          solid in PLA. Real prints usually use around a third to a half of that.
        </p>
      )}
      <p className="text-xs text-ink-soft">
        STEP opens as an editable solid in SolidWorks and other CAD programs (without the feature history). STL and 3MF are for
        slicers.
      </p>
    </div>
  );
}

export function ChecksList({ checks }: { checks: Check[] }) {
  const warns = checks.filter((c) => c.status === "warn").length;
  return (
    <div className="flex flex-col gap-1">
      <h3 className="font-mono text-[11px] uppercase tracking-widest text-ink-soft">
        Print checks{" "}
        {checks.length > 0 && (
          <span className={warns ? "text-amber-600" : "text-teal"}>
            {warns ? `(${warns} warning${warns > 1 ? "s" : ""})` : "(all passed)"}
          </span>
        )}
      </h3>
      {checks.map((c, i) => (
        <p key={i} className={`text-sm ${c.status === "warn" ? "text-amber-600" : ""}`}>
          {c.status === "warn" ? "⚠" : "✓"} {c.label}
        </p>
      ))}
      <p className="text-xs text-ink-soft">
        These checks look at overall shape and size. They don&apos;t measure real wall thickness or overhangs yet.
      </p>
    </div>
  );
}

export function ViewBar({ view, onView }: { view: ViewName; onView: (v: ViewName) => void }) {
  return (
    <div className="flex flex-wrap gap-1 rounded-xl border border-line bg-card/95 p-1 shadow-sm">
      {VIEWS.map((v) => (
        <button
          key={v}
          onClick={() => onView(v)}
          className={`rounded-lg px-3 py-1.5 text-sm ${v === view ? "bg-ink text-white" : "text-ink hover:bg-cream"}`}
        >
          {v}
        </button>
      ))}
    </div>
  );
}

export function ExportMenu({
  disabled,
  onStep,
  onStl,
  on3mf,
  onObj,
  onZip,
}: {
  disabled: boolean;
  onStep: () => void;
  onStl: () => void;
  on3mf: () => void;
  onObj: () => void;
  onZip: () => void;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const run = (fn: () => void) => () => {
    if (ref.current) ref.current.open = false;
    fn();
  };
  const item = "rounded-md px-3 py-2 text-left text-sm hover:bg-cream";
  return (
    <details ref={ref} className="relative">
      <summary
        className={`list-none cursor-pointer rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white ${
          disabled ? "pointer-events-none opacity-40" : ""
        }`}
      >
        Export
      </summary>
      <div className="absolute right-0 z-30 mt-2 flex w-60 flex-col rounded-lg border border-line bg-card p-1 shadow-lg">
        <button className={item} onClick={run(onStep)}>
          STEP: editable in CAD
        </button>
        <button className={item} onClick={run(onStl)}>
          STL: 3D printing
        </button>
        <button className={item} onClick={run(on3mf)}>
          3MF: 3D printing, all parts in one file
        </button>
        <button className={item} onClick={run(onObj)}>
          OBJ: general 3D exchange
        </button>
        <button className={item} onClick={run(onZip)}>
          Everything (zip)
        </button>
      </div>
    </details>
  );
}

export function BedPicker({
  printerId,
  custom,
  showBed,
  showEdges,
  unit,
  onPrinter,
  onCustom,
  onShowBed,
  onShowEdges,
  onUnit,
}: {
  printerId: string;
  custom: Bed;
  showBed: boolean;
  showEdges: boolean;
  unit: Unit;
  onPrinter: (id: string) => void;
  onCustom: (b: Bed) => void;
  onShowBed: (v: boolean) => void;
  onShowEdges: (v: boolean) => void;
  onUnit: (u: Unit) => void;
}) {
  const setDim = (i: number, v: string) => {
    const next: Bed = [...custom];
    next[i] = Number(v);
    onCustom(next);
  };
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-line bg-card px-3 py-2 text-sm">
      <label className="flex items-center gap-2">
        <span className="text-ink-soft">Printer</span>
        <select
          value={printerId}
          onChange={(e) => onPrinter(e.target.value)}
          className="max-w-[16rem] rounded-md border border-line bg-white px-1 py-1"
        >
          {PRINTERS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {printerId === "custom" &&
        (["W", "D", "H"] as const).map((l, i) => (
          <label key={l} className="flex items-center gap-1">
            <span className="text-ink-soft">{l}</span>
            <input
              type="number"
              min={20}
              max={2000}
              value={custom[i]}
              onChange={(e) => setDim(i, e.target.value)}
              className="w-16 rounded-md border border-line bg-white px-1 py-1"
            />
          </label>
        ))}
      <label className="flex items-center gap-1">
        <input type="checkbox" checked={showBed} onChange={(e) => onShowBed(e.target.checked)} />
        <span>Print bed</span>
      </label>
      <label className="flex items-center gap-1">
        <input type="checkbox" checked={showEdges} onChange={(e) => onShowEdges(e.target.checked)} />
        <span>Edges</span>
      </label>
      <div className="ml-auto flex overflow-hidden rounded-md border border-line">
        {(["mm", "in"] as const).map((u) => (
          <button
            key={u}
            onClick={() => onUnit(u)}
            className={`px-3 py-1 font-mono text-xs ${unit === u ? "bg-ink text-white" : "bg-white"}`}
          >
            {u}
          </button>
        ))}
      </div>
    </div>
  );
}