"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

const StlViewer = dynamic(() => import("@/components/StlViewer"), { ssr: false });

const CODE = `
const body = drawRoundedRectangle(p.length, p.width, 3).sketchOnPlane("XY").extrude(p.height);
const hole = drawCircle(p.hole / 2).sketchOnPlane("XY").extrude(p.height + 2).translateZ(-1);
return { plate: body.cut(hole) };
`;

const SLIDERS = [
  { key: "length", label: "Length", min: 30, max: 120, step: 5 },
  { key: "width", label: "Width", min: 20, max: 80, step: 5 },
  { key: "height", label: "Height", min: 5, max: 40, step: 1 },
  { key: "hole", label: "Hole diameter", min: 4, max: 16, step: 1 },
];

type Reply =
  | { id: number; ok: true; parts: Record<string, { stl: ArrayBuffer; step: ArrayBuffer }>; initMs: number; buildMs: number }
  | { id: number; ok: false; error: string };

function save(buf: ArrayBuffer, name: string) {
  const url = URL.createObjectURL(new Blob([buf]));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Spike() {
  const worker = useRef<Worker | null>(null);
  const pending = useRef(new Map<number, (m: Reply) => void>());
  const counter = useRef(0);
  const [values, setValues] = useState<Record<string, number>>({ length: 60, width: 40, height: 20, hole: 10 });
  const [built, setBuilt] = useState<{ stl: ArrayBuffer; step: ArrayBuffer } | null>(null);
  const [status, setStatus] = useState("Loading CAD engine...");

  useEffect(() => {
    const w = new Worker("/cad/worker.js", { type: "module" });
    w.onmessage = (e: MessageEvent<Reply>) => {
      pending.current.get(e.data.id)?.(e.data);
      pending.current.delete(e.data.id);
    };
    w.onerror = (e) => setStatus("Worker error: " + e.message);
    worker.current = w;
    return () => w.terminate();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!worker.current) return;
      const id = ++counter.current;
      const t0 = performance.now();
      setStatus("Building...");
      pending.current.set(id, (m) => {
        if (id !== counter.current) return;
        if (!m.ok) {
          setStatus("Error: " + m.error);
          return;
        }
        setBuilt(m.parts.plate);
        setStatus(`Engine load ${m.initMs} ms, build + export ${m.buildMs} ms, total ${Math.round(performance.now() - t0)} ms`);
      });
      worker.current.postMessage({ id, code: CODE, values });
    }, 250);
    return () => clearTimeout(timer);
  }, [values]);

  return (
    <main className="flex h-screen flex-col md:flex-row">
      <aside className="flex w-full flex-col gap-3 overflow-y-auto border-b p-4 md:w-96 md:border-b-0 md:border-r [&>*]:shrink-0">
        <h1 className="text-xl font-bold">In-browser CAD test</h1>
        <p className="text-sm text-gray-500">{status}</p>
        {SLIDERS.map((s) => (
          <label key={s.key} className="text-sm">
            <div className="flex justify-between">
              <span>{s.label}</span>
              <span>{values[s.key]}</span>
            </div>
            <input
              type="range"
              className="w-full"
              min={s.min}
              max={s.max}
              step={s.step}
              value={values[s.key]}
              onChange={(e) => setValues({ ...values, [s.key]: Number(e.target.value) })}
            />
          </label>
        ))}
        <button
          disabled={!built}
          onClick={() => built && save(built.step, "plate.step")}
          className="rounded border px-3 py-2 disabled:opacity-40"
        >
          Download STEP
        </button>
        <button
          disabled={!built}
          onClick={() => built && save(built.stl, "plate.stl")}
          className="rounded border px-3 py-2 disabled:opacity-40"
        >
          Download STL
        </button>
      </aside>
      <section className="flex-1 bg-gray-100">
        <StlViewer data={built?.stl ?? null} />
      </section>
    </main>
  );
}