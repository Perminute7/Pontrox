"use client";

import { useRef } from "react";

export type ExportFmt = "step" | "stl" | "3mf" | "obj" | "zip" | "pdf" | "svg" | "dxf";

export function ExportMenuPlus({ disabled, onExport }: { disabled: boolean; onExport: (f: ExportFmt) => void }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const run = (f: ExportFmt) => () => {
    if (ref.current) ref.current.open = false;
    onExport(f);
  };
  const item = "rounded-md px-3 py-2 text-left text-sm hover:bg-cream";
  const head = "px-3 pt-2 font-mono text-[10px] uppercase tracking-widest text-ink-soft";
  return (
    <details ref={ref} className="relative">
      <summary
        className={`list-none cursor-pointer rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white ${
          disabled ? "pointer-events-none opacity-40" : ""
        }`}
      >
        Export
      </summary>
      <div className="absolute right-0 z-30 mt-2 flex w-64 flex-col rounded-lg border border-line bg-card p-1 shadow-lg">
        <p className={head}>3D models</p>
        <button className={item} onClick={run("step")}>STEP: editable in CAD</button>
        <button className={item} onClick={run("stl")}>STL: 3D printing</button>
        <button className={item} onClick={run("3mf")}>3MF: all parts in one file</button>
        <button className={item} onClick={run("obj")}>OBJ: general 3D exchange</button>
        <button className={item} onClick={run("zip")}>Everything (zip)</button>
        <p className={head}>Drawing: front, top, right, isometric</p>
        <button className={item} onClick={run("pdf")}>PDF (opens the print dialog)</button>
        <button className={item} onClick={run("svg")}>SVG</button>
        <button className={item} onClick={run("dxf")}>DXF</button>
      </div>
    </details>
  );
}