import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

type Msg = { role: "user" | "model"; text: string };
type Tier = "fast" | "strong";

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const SYSTEM = `You write replicad (JavaScript on OpenCascade) code for 3D-printable, editable CAD parts.

Return ONLY a JSON object, no markdown:
{
  "name": "short_snake_case_name",
  "notes": "assumptions, one or two sentences",
  "features": ["Base plate 60 x 40 x 4 mm", "Two holes 5 mm diameter"],
  "params": [ { "key": "wall", "label": "Wall thickness", "min": 1, "max": 6, "step": 0.5, "default": 2 } ],
  "code": "JavaScript function BODY as a string"
}

How "code" works:
- It is the body of a function. The numbers from params are available as p.<key> (for example p.wall).
- Every replicad export is already in scope (drawRectangle, drawRoundedRectangle, drawCircle, draw, makeCylinder, makeSphere, compoundShapes, ...). Do not use import, require, or any other globals.
- It must end with: return { partName: shape, ... } with one entry per separate printable part (1 for a gear, 2 for a box and its lid). Each part must be ONE connected solid.
- The software places the parts flat on the build plate itself, so do not position parts for the plate. Positions only matter inside one part.

replicad quick reference (millimetres):
- 2D, centred on the origin: drawRectangle(w, h), drawRoundedRectangle(w, h, radius), drawCircle(r). Polygons: draw([x, y]).lineTo([x, y]).lineTo([x, y]).close().
- Sketch to solid: sketch.sketchOnPlane("XY", zOffset).extrude(height). It extrudes upward (+z) from the plane. Round parts: .revolve().
- Solids: makeCylinder(radius, height, [x, y, z] base position, [0, 0, 1] direction), makeSphere(radius).
- Boolean: a.fuse(b), a.cut(b), a.intersect(b).
- Move: shape.translate([x, y, z]), shape.translateX(d), shape.translateY(d), shape.translateZ(d), shape.rotate(angleDegrees, [px, py, pz], [dx, dy, dz]).
- Edges (optional, can fail on complex shapes): shape.fillet(radius, (e) => e.inDirection("Z")).
- 2D drawings (drawRectangle, drawCircle, ...) are moved with .translate(x, y) and rotated with .rotate(angleDegrees). translateX, translateY and translateZ exist only on 3D solids.

Rules:
- Every param needs min, max, step and a default inside the range. Use at least 4 params (overall length, width, height, hole sizes, wall thickness). Never hardcode a dimension a user might want to change.
- The part must stay valid at every value from min to max.
- Minimum wall 1.2 mm. Add 0.2 mm clearance where printed parts fit together.
- Build each part in the orientation it should be printed, largest flat face down.
- Fuse overlapping shapes by at least 0.5 mm so each part is one solid.
- Never drop a feature the user asked for (snap lip, pipe cradle, adjustment mechanism, hook shape, ...).
- Set each parameter's max so the finished design is still under 200 mm in every direction at maximum values (for all parts laid out side by side).
- Every part must stay ONE connected solid at the minimum AND maximum of every parameter. Overlap fused shapes by at least 1 mm even when the wall thickness is at its minimum.
- "notes" is shown to the end user. Briefly describe the design and your assumptions (sizes, fit, features). Never mention checks, retries or fixes.
- For parts that fit together (a lid on a box, a pin in a hole), compute the mating sizes from shared parameters and leave 0.2 to 0.4 mm clearance. A lid that slips over a box must have an inside size at least the box's outside size plus that clearance.
- "features" is a short ordered list (3 to 10 items) describing how the part is built, like a feature tree. Each item names one operation and its key sizes, for example "Base plate 60 x 40 x 4 mm" or "Fillet 3 mm on the vertical edges". Plain text only, no code.
- If a previous attempt failed, fix the problem and return the full JSON again.`;

function loadExtras(): string {
  const dir = path.join(process.cwd(), "cad");
  let extra = "";
  const api = path.join(dir, "api.txt");
  if (existsSync(api)) {
    extra +=
      "\n\nThe REAL replicad API, extracted from the library. Use ONLY these functions and methods; anything not listed does not exist:\n" +
      readFileSync(api, "utf8").slice(0, 30000);
  }
  const exDir = path.join(dir, "examples");
  if (existsSync(exDir)) {
    const ex = readdirSync(exDir)
      .filter((f) => f.endsWith(".json"))
      .map((f) => readFileSync(path.join(exDir, f), "utf8"))
      .join("\n\n");
    if (ex) extra += "\n\nWORKING EXAMPLES: complete, verified answers to other requests. Copy their patterns:\n" + ex;
  }
  return extra;
}
const EXTRA = loadExtras();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

// ---- Sign-in and daily credits (fast call = 1 credit, stronger call = 3). Credits are charged only after a call succeeds. ----
const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SB_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const AUTH_ON = !!SB_URL && !!SB_KEY && process.env.NEXT_PUBLIC_REQUIRE_LOGIN !== "false";
const DAILY_LIMIT = Number(process.env.DAILY_CALL_LIMIT ?? 30);
const COST: Record<Tier, number> = { fast: 1, strong: 3 };

type Gate = { ok: true; sb: SupabaseClient; used: number } | { ok: false; status: number; error: string };

async function gateUser(req: Request, tier: Tier): Promise<Gate> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return { ok: false, status: 401, error: "Please sign in to generate designs." };

  const sb = createClient(SB_URL!, SB_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: who, error: whoError } = await sb.auth.getUser(token);
  if (whoError || !who.user) {
    return { ok: false, status: 401, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await sb.rpc("get_usage");
  if (error) {
    console.error("get_usage failed:", error.message);
    return {
      ok: false,
      status: 500,
      error: "Could not check your daily limit. Has the database setup (the SQL) been run?",
    };
  }
  const used = Number(data ?? 0);
  if (used + COST[tier] > DAILY_LIMIT) {
    return {
      ok: false,
      status: 429,
      error: `You've used today's AI credits (${used} of ${DAILY_LIMIT}). They reset at midnight UTC (02:00 in South Africa).`,
    };
  }
  return { ok: true, sb, used };
}

async function charge(sb: SupabaseClient, tier: Tier, fallbackUsed: number): Promise<number> {
  const { data, error } = await sb.rpc("consume_usage", { units: COST[tier], daily_limit: DAILY_LIMIT });
  if (error) {
    console.error("consume_usage failed:", error.message);
    return fallbackUsed;
  }
  const r = data as { used?: number } | null;
  return Number(r?.used ?? fallbackUsed);
}

// ---- Stopgap protection. In memory only: resets on restart and is not shared between server instances. ----
const hits = new Map<string, number[]>();
function limited(ip: string): boolean {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const max = Number(process.env.RATE_LIMIT_PER_10_MIN ?? 40);
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
  }
  return false;
}

let capDay = new Date().toISOString().slice(0, 10);
let capCalls = 0;
function overDailyCap(): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== capDay) {
    capDay = today;
    capCalls = 0;
  }
  if (capCalls >= Number(process.env.AI_DAILY_CAP ?? 400)) return true;
  capCalls++;
  return false;
}

// ---- Models: if one is busy, missing or too slow, the next one in the list is tried ----
const names = (v: string | undefined, fallback: string[]) =>
  v ? v.split(",").map((s) => s.trim()).filter(Boolean) : fallback;

const MODELS: Record<Tier, string[]> = {
  fast: [
    ...new Set([
      process.env.GEMINI_MODEL ?? "gemini-3.1-flash-lite-preview",
      ...names(process.env.GEMINI_FAST_FALLBACKS, ["gemini-3.1-flash-lite", "gemini-flash-lite-latest"]),
    ]),
  ],
  strong: [
    ...new Set([
      process.env.GEMINI_STRONG_MODEL ?? "gemini-3.6-flash",
      ...names(process.env.GEMINI_STRONG_FALLBACKS, ["gemini-3.5-flash", "gemini-3.1-flash-lite"]),
    ]),
  ],
};

// ---- Token accounting for working out real costs ----
const totals = { calls: 0, input: 0, output: 0 };

async function callModel(model: string, history: Msg[], timeoutMs: number, outer: AbortSignal): Promise<string> {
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
        contents: history.map((m, i) => ({
          role: m.role,
          parts: [{ text: i === 0 ? `${SYSTEM}${EXTRA}\n\nUser request:\n${m.text}` : m.text }],
        })),
        generationConfig: { maxOutputTokens: 16384, responseMimeType: "application/json" },
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      console.error(`Gemini ${model} error ${res.status}:`, (await res.text()).slice(0, 300));
      throw new HttpError(res.status, `AI service error (${res.status})`);
    }
    const json = await res.json();
    const parts: { text?: string }[] = json?.candidates?.[0]?.content?.parts ?? [];
    const text = parts.map((p) => p.text ?? "").join("");

    const u = json?.usageMetadata ?? {};
    const tin = Number(u.promptTokenCount ?? 0);
    const tout = Number(u.candidatesTokenCount ?? 0) + Number(u.thoughtsTokenCount ?? 0);
    totals.calls++;
    totals.input += tin;
    totals.output += tout;
    console.log(
      `Gemini ${model}: ${((Date.now() - t0) / 1000).toFixed(1)}s, ${tin} in, ${tout} out | ` +
        `totals since start: ${totals.calls} calls, ${totals.input} in, ${totals.output} out`
    );

    if (!text.trim()) throw new HttpError(502, "The AI returned an empty reply");
    return text;
  } finally {
    clearTimeout(timer);
    outer.removeEventListener("abort", onAbort);
  }
}

async function design(
  history: Msg[],
  tier: Tier,
  outer: AbortSignal
): Promise<{ text: string; model: string } | { error: string }> {
  const models = MODELS[tier];
  const deadline = Date.now() + (tier === "strong" ? 115000 : 60000);
  const perCall = tier === "strong" ? 90000 : 30000;
  let lastStatus = 0;

  for (let pass = 0; pass < 2; pass++) {
    for (const model of models) {
      if (outer.aborted) return { error: "Cancelled" };
      const remaining = deadline - Date.now();
      if (remaining < 4000) break;
      try {
        const text = await callModel(model, history, Math.min(remaining, perCall), outer);
        return { text, model };
      } catch (e) {
        lastStatus = e instanceof HttpError ? e.status : 0;
        if (outer.aborted) return { error: "Cancelled" };
        const retryable = lastStatus === 0 || lastStatus === 404 || lastStatus === 408 || lastStatus === 429 || lastStatus >= 500;
        console.log(`${model} failed (${lastStatus || "timeout"}), ${retryable ? "trying the next model" : "stopping"}`);
        if (!retryable) return { error: (e as Error).message };
        await sleep(Math.min(1500, deadline - Date.now() - 4000));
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
  const body = await req.json().catch(() => null);
  const history = body?.history as Msg[] | undefined;
  const tier: Tier = body?.tier === "strong" ? "strong" : "fast";

  const valid =
    Array.isArray(history) &&
    history.length >= 1 &&
    history.length <= 10 &&
    history.every(
      (m, i) => m?.role === (i % 2 === 0 ? "user" : "model") && typeof m.text === "string" && m.text.length <= 20000
    ) &&
    history[history.length - 1].role === "user" &&
    history[0].text.trim().length > 0 &&
    history[0].text.length <= 4000;
  if (!valid) return Response.json({ error: "Bad request" }, { status: 400 });

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (limited(ip)) {
    return Response.json({ error: "Too many requests. Please wait a few minutes." }, { status: 429 });
  }

  let gate: Extract<Gate, { ok: true }> | null = null;
  if (AUTH_ON) {
    const g = await gateUser(req, tier);
    if (!g.ok) return Response.json({ error: g.error }, { status: g.status });
    gate = g;
  }

  if (overDailyCap()) {
    return Response.json({ error: "The daily AI limit has been reached. Try again tomorrow." }, { status: 429 });
  }

  const hist = history as Msg[];
  const finalGate = gate;
  const enc = new TextEncoder();
  // The response starts at once and sends a blank heartbeat every 8 s, so proxies don't drop a
  // slow AI call. The client reads the whole body and parses the JSON that follows the blanks.
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const beat = setInterval(() => {
        try {
          controller.enqueue(enc.encode(" "));
        } catch {
          /* client is gone */
        }
      }, 8000);
      try {
        const result = await design(hist, tier, req.signal);
        let usage: { used: number; limit: number } | null = finalGate
          ? { used: finalGate.used, limit: DAILY_LIMIT }
          : null;
        if (finalGate && "text" in result) {
          usage = { used: await charge(finalGate.sb, tier, finalGate.used), limit: DAILY_LIMIT };
        }
        controller.enqueue(enc.encode(JSON.stringify({ ...result, usage })));
      } catch (e) {
        console.error(e);
        try {
          controller.enqueue(enc.encode(JSON.stringify({ error: "Unexpected server error" })));
        } catch {
          /* client is gone */
        }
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