export type PaperTask = {
  number: string;
  type: string;
  text: string;
  given: string[];
  asked: string;
  design_brief: string | null;
};
export type Calc = { task: string; label: string; expr: string; unit: string; ai_answer: number | null };
export type ReadResult = { kind: string; transcript: string; tasks: PaperTask[]; dimensions: string[]; unclear: string[] };
export type SolveItem = {
  task: string;
  summary: string;
  steps: string[];
  final: string;
  formulas: string[];
  caveats: string[];
  calculations: Calc[];
};
export type SolveResult = { items: SolveItem[]; notes: string };

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error("Couldn't read that file."));
    r.readAsDataURL(file);
  });
}

// Shrinks a photo so it uploads quickly. PDFs pass through unchanged.
export async function prepareFile(file: File): Promise<{ mime: string; data: string; preview: string | null }> {
  if (file.type === "application/pdf") {
    if (file.size > 3.5 * 1024 * 1024) {
      throw new Error("That PDF is larger than 3.5 MB. Try a smaller scan, or take a photo of the page.");
    }
    return { mime: "application/pdf", data: await readBase64(file), preview: null };
  }
  if (!file.type.startsWith("image/")) throw new Error("Please choose a photo (JPG or PNG) or a PDF.");
  if (file.size > 25 * 1024 * 1024) throw new Error("That image is too large.");
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error("Couldn't open that image. Try a JPG or PNG.");
  }
  const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't process that image.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const url = canvas.toDataURL("image/jpeg", 0.85);
  return { mime: "image/jpeg", data: url.split(",")[1] ?? "", preview: url };
}

export async function callPaper(
  body: unknown,
  token: string | null
): Promise<{ result: unknown; usage: { used: number; limit: number } | null }> {
  const res = await fetch("/api/paper", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(150000),
  });
  const raw = await res.text();
  let j: { result?: unknown; error?: string; usage?: { used: number; limit: number } | null };
  try {
    j = JSON.parse(raw);
  } catch {
    throw new Error("The connection dropped before the answer arrived. Please try again.");
  }
  if (!res.ok || j.error || !j.result) throw new Error(j.error ?? "Something went wrong. Please try again.");
  return { result: j.result, usage: j.usage ?? null };
}

// Calculates an arithmetic expression written by the AI. Only numbers, operators and Math functions are allowed.
const MATH_NAMES = new Set(Object.getOwnPropertyNames(Math));
export function evalExpr(expr: string): number | null {
  const names = expr.match(/Math\.[A-Za-z0-9_]+/g) ?? [];
  if (names.some((n) => !MATH_NAMES.has(n.slice(5)))) return null;
  const stripped = expr.replace(/Math\.[A-Za-z0-9_]+/g, "0");
  if (!/^[0-9\s+\-*/().,eE]*$/.test(stripped)) return null;
  try {
    const v = Function("Math", `"use strict"; return (${expr});`)(Math);
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

export function checkCalc(c: Calc): { v: number | null; ok: boolean } {
  const v = evalExpr(c.expr);
  const ok = v !== null && c.ai_answer !== null && Math.abs(v - c.ai_answer) <= 0.01 * Math.max(1, Math.abs(v));
  return { v, ok };
}

export const fmtNum = (v: number) => String(Number(v.toPrecision(6)));