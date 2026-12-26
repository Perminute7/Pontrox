"use client";

import { useState, type ChangeEvent } from "react";
import type { CadClient, InspectInfo } from "@/lib/cadClient";

export type ImportInfo = { fileName: string; data: string; context: string };

const MAX_BYTES = 250 * 1024;

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error("Couldn't read that file."));
    r.readAsDataURL(file);
  });
}

function buildContext(fileName: string, r: InspectInfo): string {
  const [w, d, h] = r.size.map((n) => Math.round(n * 100) / 100);
  const types = Object.entries(r.faceTypes)
    .map(([k, v]) => `${v} ${k.toLowerCase()}`)
    .join(", ");
  const cyl = r.cylinders
    .map(
      (c, i) =>
        `  ${i + 1}. x ${c.min[0].toFixed(1)} to ${c.max[0].toFixed(1)}, y ${c.min[1].toFixed(1)} to ${c.max[1].toFixed(1)}, z ${c.min[2].toFixed(1)} to ${c.max[2].toFixed(1)}`
    )
    .join("\n");
  return [
    `IMPORTED PART "${fileName}" (a STEP file the user wants to continue working on).`,
    `Size: ${w} x ${d} x ${h} mm (X x Y x Z). It has been moved so its lowest corner is at the origin, and Z is up.`,
    r.faceCount ? `It has ${r.faceCount} faces${types ? ` (${types})` : ""}.` : "",
    cyl ? `Cylindrical faces (probably holes, bosses or rounded edges), as bounding boxes in mm:\n${cyl}` : "",
    "HOW TO USE IT: the code receives a variable named imported (a replicad solid). Start from it, for example: let part = imported; then add or remove material with fuse, cut and fillet, and return { part }. Never rebuild the original shape yourself, and keep every original feature unless the user asks to change it. Make parameters only for the NEW features you add (sizes, positions, counts), with at least one parameter. Keep new features inside the part's bounding box unless the user asks for more.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function ImportPanel({
  getCad,
  onImported,
  onClose,
}: {
  getCad: () => CadClient;
  onImported: (i: ImportInfo) => void;
  onClose: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null;
    setError("");
    if (f && f.size > MAX_BYTES) {
      setFile(null);
      setError(`That file is ${(f.size / 1024).toFixed(0)} KB. For now the limit is ${MAX_BYTES / 1024} KB, so it can be saved with your project.`);
      return;
    }
    setFile(f);
  }

  async function open() {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const data = await readBase64(file);
      const info = await getCad().inspectStep(data);
      const fileName = file.name.slice(0, 100);
      onImported({ fileName, data, context: buildContext(fileName, info) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3" onClick={onClose}>
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl bg-cream text-ink shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line bg-card px-4 py-3">
          <div>
            <p className="font-semibold">Continue an existing design</p>
            <p className="text-xs text-ink-soft">Opening a file is free. Asking for changes uses 1 credit each.</p>
          </div>
          <button onClick={onClose} className="rounded-lg border border-line bg-white px-3 py-1 text-sm">
            Close
          </button>
        </div>
        <div className="space-y-3 p-4 text-sm">
          <p>
            In SolidWorks (or any CAD program) choose <b>File → Save As → STEP</b>, then open that file here. You can rotate it for
            printing, then describe what to add, such as holes, cuts, ribs or fillets.
          </p>
          <input type="file" accept=".step,.stp" onChange={onPick} disabled={busy} className="block" />
          <button
            onClick={open}
            disabled={!file || busy}
            className="rounded-lg bg-teal px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            {busy ? "Reading the file..." : "Open it"}
          </button>
          {error && <p className="text-red-600">{error}</p>}
          <ul className="space-y-1 text-xs text-ink-soft">
            <li>The file is read in your browser. It is not uploaded, except as part of your saved project.</li>
            <li>A STEP file holds the finished shape, not the feature history. Pontrox keeps a history of what you add from here.</li>
            <li>Files up to {MAX_BYTES / 1024} KB. Other formats (SLDPRT, DWG, STL) need to be exported to STEP first.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}