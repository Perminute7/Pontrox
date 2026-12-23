import { AUTH_ON, DAILY_LIMIT, charge, gateUser, type Gate } from "@/lib/serverGate";

type Mode = "read" | "solve";
type Action = "explain" | "solve" | "check";
type SolveTask = { number: string; type: string; text: string; given: string[]; asked: string };

const COST: Record<Mode, number> = { read: 2, solve: 2 };
const MIMES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const TYPES = ["math", "calculation", "drawing", "modelling", "theory", "other"];

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const READ_PROMPT = `You are reading a photographed or scanned assignment, worksheet, exam question or technical drawing.
Return ONLY a JSON object:
{
  "kind": "maths | physics | engineering drawing | calculation sheet | theory questions | sketch | mixed | other",
  "transcript": "everything legible, in reading order, in plain text (write maths with unicode symbols, no LaTeX)",
  "tasks": [ { "number": "1a", "type": "math | calculation | drawing | modelling | theory | other", "text": "the task in clear words", "given": ["values and facts supplied"], "asked": "what must be found or produced", "design_brief": null } ],
  "dimensions": ["every dimension or measurement visible, with its unit"],
  "unclear": ["anything hard to read, missing or ambiguous. Never guess; list it here"]
}
For a task of type "drawing" or "modelling" (the user must draw or build a physical part), set "design_brief" to one paragraph, under 600 characters, telling a 3D design tool exactly what part to make: shape, sizes in mm taken from the paper, and features. Only use sizes that are written on the paper, and list anything missing in "unclear". For all other tasks use null.
Do not solve anything yet.`;

const SOLVE_RULES = `Return ONLY a JSON object:
{"items":[{"task":"1a","summary":"one sentence on what is asked","steps":["Step 1 ...","Step 2 ..."],"final":"final answer with units, or empty","formulas":["formulas used, in plain text"],"caveats":["assumptions or anything uncertain"],"calculations":[{"task":"1a","label":"what is calculated","expr":"one self-contained arithmetic expression","unit":"unit of the result","ai_answer":0}]}],"notes":"optional general note"}
Rules:
- Write maths in plain text and unicode (², √, π, °, ×, ÷). No LaTeX.
- Every numeric result you state must also appear in "calculations" as an expression using only numbers, + - * / ** , parentheses and Math functions (Math.sqrt, Math.PI, Math.sin, Math.cos, Math.atan, Math.atan2 ...). Math trigonometry works in radians, so convert degrees with * Math.PI / 180. Do not use variables. "ai_answer" is the value you expect the expression to give.
- If a task lacks information, say what is missing in "caveats" instead of inventing values.
- Be concise. Reply in the language of the transcript.`;

function solvePrompt(action: Action, transcript: string, tasks: SolveTask[], answers: Record<string, string>) {
  const how = {
    explain:
      'For each task explain what is being asked, which concepts and formulas apply, and outline the method in numbered steps WITHOUT giving the final numeric answer. Put hints in "steps" and leave "final" empty.',
    solve: 'For each task give a complete step-by-step solution with working, and the final answer with units in "final".',
    check:
      'The user wrote their own answers (listed below). For each task say whether the answer is right, wrong or partly right, find the first mistake if there is one, and explain the correction in "steps". Put the correct final answer in "final".',
  }[action];
  const userAnswers =
    action === "check" ? `\nUSER ANSWERS (JSON, keyed by task number):\n${JSON.stringify(answers)}\n` : "";
  return `You are a patient tutor for engineering, mathematics and technical coursework.
The user has confirmed the transcript and tasks below (they may have corrected them). Work only from this text.

Action: ${action}. ${how}

TRANSCRIPT:
${transcript}

TASKS (JSON):
${JSON.stringify(tasks)}
${userAnswers}
${SOLVE_RULES}`;
}

const str = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const strList = (v: unknown, count: number, n: number) =>
  Array.isArray(v) ? v.map((x) => str(x, n)).filter(Boolean).slice(0, count) : [];

function cleanRead(p: unknown) {
  const r = (p ?? {}) as Record<string, unknown>;
  const tasks = (Array.isArray(r.tasks) ? r.tasks : [])
    .slice(0, 20)
    .map((t, i) => {
      const o = (t ?? {}) as Record<string, unknown>;
      const brief = str(o.design_brief, 700);
      return {
        number: str(o.number, 12) || String(i + 1),
        type: TYPES.includes(String(o.type)) ? String(o.type) : "other",
        text: str(o.text, 600),
        given: strList(o.given, 8, 120),
        asked: str(o.asked, 300),
        design_brief: brief && brief !== "null" ? brief : null,
      };
    })
    .filter((t) => t.text);
  return {
    kind: str(r.kind, 40) || "other",
    transcript: str(r.transcript, 6000),
    tasks,
    dimensions: strList(r.dimensions, 30, 80),
    unclear: strList(r.unclear, 20, 200),
  };
}

function cleanSolve(p: unknown) {
  const r = (p ?? {}) as Record<string, unknown>;
  const items = (Array.isArray(r.items) ? r.items : [])
    .slice(0, 20)
    .map((it) => {
      const o = (it ?? {}) as Record<string, unknown>;
      const calculations = (Array.isArray(o.calculations) ? o.calculations : [])
        .slice(0, 12)
        .map((c) => {
          const k = (c ?? {}) as Record<string, unknown>;
          const ai = Number(k.ai_answer);
          return {
            task: str(k.task, 12),
            label: str(k.label, 80),
            expr: str(k.expr, 200),
            unit: str(k.unit, 20),
            ai_answer: Number.isFinite(ai) ? ai : null,
          };
        })
        .filter((c) => c.expr);
      return {
        task: str(o.task, 12),
        summary: str(o.summary, 300),
        steps: strList(o.steps, 25, 400),
        final: str(o.final, 300),
        formulas: strList(o.formulas, 10, 160),
        caveats: strList(o.caveats, 8, 240),
        calculations,
      };
    })
    .filter((i) => i.summary || i.steps.length || i.final);
  return { items, notes: str(r.notes, 500) };
}

function readSolveBody(body: Record<string, unknown>) {
  const action: Action = body.action === "explain" || body.action === "check" ? body.action : "solve";
  const transcript = typeof body.transcript === "string" ? body.transcript.slice(0, 6000) : "";
  const tasks: SolveTask[] = (Array.isArray(body.tasks) ? body.tasks : [])
    .slice(0, 20)
    .map((t, i) => {
      const o = (t ?? {}) as Record<string, unknown>;
      return {
        number: str(o.number, 12) || String(i + 1),
        type: TYPES.includes(String(o.type)) ? String(o.type) : "other",
        text: str(o.text, 600),
        given: strList(o.given, 8, 120),
        asked: str(o.asked, 300),
      };
    })
    .filter((t) => t.text);
  const answers: Record<string, string> = {};
  for (const [k, v] of Object.entries((body.answers ?? {}) as Record<string, unknown>).slice(0, 20)) {
    const s = str(v, 400);
    if (s) answers[str(k, 12)] = s;
  }
  if (!tasks.length && !transcript.trim()) return null;
  return { action, transcript, tasks, answers };
}

const names = (v: string | undefined, fallback: string[]) =>
  v ? v.split(",").map((s) => s.trim()).filter(Boolean) : fallback;

const MODELS = [
  ...new Set([
    process.env.PAPER_MODEL ?? process.env.GEMINI_STRONG_MODEL ?? "gemini-3.6-flash",
    ...names(process.env.GEMINI_STRONG_FALLBACKS, ["gemini-3.5-flash", "gemini-3.1-flash-lite"]),
  ]),
];

const hits = new Map<string, number[]>();
function limited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 10 * 60 * 1000);
  if (recent.length >= 30) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  return false;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

async function callModel(model: string, parts: unknown[], timeoutMs: number, outer: AbortSignal): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new HttpError(500, "GEMINI_API_KEY is not set");
  const t0 = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onAbort = () => ctrl.abort();
  outer.addEventListener("abort", onAbort);
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { maxOutputTokens: 16384, responseMimeType: "application/json" },
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      console.error(`paper: ${model} error ${res.status}:`, (await res.text()).slice(0, 200));
      throw new HttpError(res.status, `AI service error (${res.status})`);
    }
    const json = await res.json();
    const out: { text?: string }[] = json?.candidates?.[0]?.content?.parts ?? [];
    const text = out.map((p) => p.text ?? "").join("");
    const u = json?.usageMetadata ?? {};
    console.log(
      `paper ${model}: ${((Date.now() - t0) / 1000).toFixed(1)}s, ${u.promptTokenCount ?? "?"} in, ` +
        `${(Number(u.candidatesTokenCount ?? 0) + Number(u.thoughtsTokenCount ?? 0)) || "?"} out`
    );
    if (!text.trim()) throw new HttpError(502, "The AI returned an empty reply");
    return text;
  } finally {
    clearTimeout(timer);
    outer.removeEventListener("abort", onAbort);
  }
}

async function generate(parts: unknown[], outer: AbortSignal): Promise<{ text: string } | { error: string }> {
  const deadline = Date.now() + 120000;
  let lastStatus = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (const model of MODELS) {
      if (outer.aborted) return { error: "Cancelled" };
      const remaining = deadline - Date.now();
      if (remaining < 5000) break;
      try {
        return { text: await callModel(model, parts, Math.min(remaining, 90000), outer) };
      } catch (e) {
        lastStatus = e instanceof HttpError ? e.status : 0;
        if (outer.aborted) return { error: "Cancelled" };
        const retryable = lastStatus === 0 || lastStatus === 404 || lastStatus === 408 || lastStatus === 429 || lastStatus >= 500;
        console.log(`paper: ${model} failed (${lastStatus || "timeout"}), ${retryable ? "trying the next model" : "stopping"}`);
        if (!retryable) return { error: (e as Error).message };
        await sleep(Math.min(1500, deadline - Date.now() - 5000));
      }
    }
  }
  return {
    error:
      lastStatus === 0
        ? "The AI took too long. Nothing was charged. Please try again."
        : `The AI service is busy or over its limit (code ${lastStatus}). Nothing was charged. Wait a minute and try again.`,
  };
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const mode: Mode | null = body?.mode === "read" ? "read" : body?.mode === "solve" ? "solve" : null;
  if (!body || !mode) return Response.json({ error: "Bad request" }, { status: 400 });

  let parts: unknown[];
  if (mode === "read") {
    const mime = String(body.mime ?? "");
    const data = String(body.data ?? "");
    if (!MIMES.includes(mime) || data.length < 100 || data.length > 6_000_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) {
      return Response.json({ error: "That file type or size isn't supported." }, { status: 400 });
    }
    parts = [{ text: READ_PROMPT }, { inlineData: { mimeType: mime, data } }];
  } else {
    const s = readSolveBody(body);
    if (!s) return Response.json({ error: "Nothing to work on. Go back and check the text." }, { status: 400 });
    parts = [{ text: solvePrompt(s.action, s.transcript, s.tasks, s.answers) }];
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (limited(ip)) return Response.json({ error: "Too many requests. Please wait a few minutes." }, { status: 429 });

  let gate: Extract<Gate, { ok: true }> | null = null;
  if (AUTH_ON) {
    const g = await gateUser(req, COST[mode]);
    if (!g.ok) return Response.json({ error: g.error }, { status: g.status });
    gate = g;
  }

  const finalGate = gate;
  const enc = new TextEncoder();
  // Starts answering at once and sends a blank heartbeat so slow requests aren't dropped
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const beat = setInterval(() => {
        try {
          controller.enqueue(enc.encode(" "));
        } catch {
          /* client is gone */
        }
      }, 8000);
      const send = (o: unknown) => {
        try {
          controller.enqueue(enc.encode(JSON.stringify(o)));
        } catch {
          /* client is gone */
        }
      };
      try {
        const out = await generate(parts, req.signal);
        if ("error" in out) {
          send({ error: out.error });
        } else {
          let result: ReturnType<typeof cleanRead> | ReturnType<typeof cleanSolve> | null = null;
          try {
            const s = out.text.indexOf("{");
            const e = out.text.lastIndexOf("}");
            const parsed = JSON.parse(out.text.slice(s, e + 1));
            result = mode === "read" ? cleanRead(parsed) : cleanSolve(parsed);
          } catch {
            result = null;
          }
          const empty =
            !result ||
            (mode === "read"
              ? !(result as ReturnType<typeof cleanRead>).tasks.length && !(result as ReturnType<typeof cleanRead>).transcript
              : !(result as ReturnType<typeof cleanSolve>).items.length);
          if (empty) {
            send({ error: "The AI's answer couldn't be read. Nothing was charged. Please try again." });
          } else {
            let usage: { used: number; limit: number } | null = finalGate
              ? { used: finalGate.used, limit: DAILY_LIMIT }
              : null;
            if (finalGate) usage = { used: await charge(finalGate.sb, COST[mode], finalGate.used), limit: DAILY_LIMIT };
            send({ result, usage });
          }
        }
      } catch (e) {
        console.error(e);
        send({ error: "Unexpected server error" });
      } finally {
        clearInterval(beat);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}