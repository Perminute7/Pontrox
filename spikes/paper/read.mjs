// Run from /workspaces/Pontrox/spikes/paper:
//   node --env-file=../../app/.env.local read.mjs samples/yourfile.jpg
// Reads a photo or PDF of an assignment and checks the arithmetic itself.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const file = process.argv[2];
if (!file) {
  console.log("Usage: node --env-file=../../app/.env.local read.mjs samples/file.jpg   (.jpg .png .webp .pdf)");
  process.exit(1);
}
const mime = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
}[path.extname(file).toLowerCase()];
if (!mime) {
  console.log("Use a .jpg, .png, .webp or .pdf file");
  process.exit(1);
}
const MODEL = process.env.PAPER_MODEL ?? process.env.GEMINI_STRONG_MODEL ?? "gemini-3.6-flash";
const key = process.env.GEMINI_API_KEY;
if (!key) {
  console.log("GEMINI_API_KEY missing (run with --env-file=../../app/.env.local)");
  process.exit(1);
}

const PROMPT = `You are reading a photographed or scanned assignment, worksheet or drawing.
Return ONLY a JSON object:
{
  "kind": "maths | engineering drawing | calculation sheet | theory questions | mixed | other",
  "transcript": "everything legible, in reading order",
  "tasks": [ { "number": "1a", "type": "math | calculation | drawing | modelling | theory | other", "text": "the task in your own clear words", "given": ["values and facts supplied"], "asked": "what must be produced or found" } ],
  "dimensions": ["every dimension or measurement visible, with its unit"],
  "unclear": ["anything hard to read, missing or ambiguous. Never guess; list it here"],
  "calculations": [ { "task": "1a", "label": "what is calculated", "expr": "one self-contained arithmetic expression", "unit": "unit of the result", "ai_answer": 0 } ]
}
Rules for "calculations": solve the numeric tasks. Each "expr" must use only numbers, + - * / ** , parentheses and Math functions such as Math.sqrt, Math.PI, Math.sin (angles in radians). Do not use variables. "ai_answer" is the number you expect the expression to give. Leave "calculations" empty when there is nothing numeric to solve.`;

const data = readFileSync(file).toString("base64");
const t0 = Date.now();
const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-goog-api-key": key },
  body: JSON.stringify({
    contents: [{ role: "user", parts: [{ text: PROMPT }, { inlineData: { mimeType: mime, data } }] }],
    generationConfig: { maxOutputTokens: 16384, responseMimeType: "application/json" },
  }),
  signal: AbortSignal.timeout(150000),
});
if (!res.ok) {
  console.log("AI error", res.status, (await res.text()).slice(0, 300));
  process.exit(1);
}
const j = await res.json();
const text = (j?.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
const u = j?.usageMetadata ?? {};
console.log(`Model ${MODEL}: ${((Date.now() - t0) / 1000).toFixed(1)}s, ${u.promptTokenCount ?? "?"} in, ${u.candidatesTokenCount ?? "?"} out\n`);

let out;
try {
  out = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
} catch {
  console.log("The reply was not valid JSON:\n", text.slice(0, 600));
  process.exit(1);
}
const outFile = `out-${path.basename(file)}.json`;
writeFileSync(outFile, JSON.stringify(out, null, 2));

console.log("Kind:", out.kind);
console.log("\nTasks:");
for (const t of out.tasks ?? []) console.log(` ${t.number} [${t.type}] ${String(t.text).slice(0, 90)}`);
console.log("\nDimensions:", (out.dimensions ?? []).join(" | ") || "none");
console.log("\nUnclear:", (out.unclear ?? []).join(" | ") || "nothing flagged");

console.log("\nArithmetic check (this script computes each expression itself):");
const rows = [];
for (const c of out.calculations ?? []) {
  let computed = "invalid";
  const stripped = String(c.expr).replace(/Math\.[A-Za-z0-9_]+/g, "0");
  if (/^[0-9\s+\-*/().,eE]*$/.test(stripped)) {
    try {
      computed = Function("Math", `"use strict"; return (${c.expr});`)(Math);
    } catch {
      computed = "error";
    }
  }
  const ai = Number(c.ai_answer);
  const same =
    typeof computed === "number" && Number.isFinite(ai) && Math.abs(computed - ai) <= 0.01 * Math.max(1, Math.abs(computed));
  rows.push({
    task: c.task,
    what: String(c.label).slice(0, 40),
    computed: typeof computed === "number" ? Number(computed.toPrecision(6)) : computed,
    ai_said: ai,
    unit: c.unit,
    agree: same ? "yes" : "NO",
  });
}
if (rows.length) console.table(rows);
else console.log(" no calculations");
console.log(`\nFull result saved to ${outFile}`);