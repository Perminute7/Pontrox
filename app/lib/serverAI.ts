export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const names = (v: string | undefined, fallback: string[]) =>
  v ? v.split(",").map((s) => s.trim()).filter(Boolean) : fallback;

const MODELS = [
  ...new Set([
    process.env.GEMINI_STRONG_MODEL ?? "gemini-3.6-flash",
    ...names(process.env.GEMINI_STRONG_FALLBACKS, ["gemini-3.5-flash", "gemini-3.1-flash-lite"]),
  ]),
];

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
      console.error(`ai: ${model} error ${res.status}:`, (await res.text()).slice(0, 200));
      throw new HttpError(res.status, `AI service error (${res.status})`);
    }
    const json = await res.json();
    const out: { text?: string }[] = json?.candidates?.[0]?.content?.parts ?? [];
    const text = out.map((p) => p.text ?? "").join("");
    const u = json?.usageMetadata ?? {};
    console.log(`ai ${model}: ${((Date.now() - t0) / 1000).toFixed(1)}s, ${u.promptTokenCount ?? "?"} in`);
    if (!text.trim()) throw new HttpError(502, "The AI returned an empty reply");
    return text;
  } finally {
    clearTimeout(timer);
    outer.removeEventListener("abort", onAbort);
  }
}

// Tries each model in turn; busy or slow ones are skipped
export async function generateText(parts: unknown[], outer: AbortSignal): Promise<{ text: string } | { error: string }> {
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

export function extractJson(text: string): unknown {
  const s = text.indexOf("{");
  const e = text.lastIndexOf("}");
  if (s < 0 || e <= s) throw new Error("no JSON found");
  return JSON.parse(text.slice(s, e + 1));
}

const buckets = new Map<string, Map<string, number[]>>();
export function limited(bucket: string, ip: string, max: number): boolean {
  let b = buckets.get(bucket);
  if (!b) {
    b = new Map();
    buckets.set(bucket, b);
  }
  const now = Date.now();
  const recent = (b.get(ip) ?? []).filter((t) => now - t < 10 * 60 * 1000);
  if (recent.length >= max) {
    b.set(ip, recent);
    return true;
  }
  recent.push(now);
  b.set(ip, recent);
  return false;
}

export function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

// Starts answering at once and sends a blank heartbeat so slow requests aren't dropped by proxies
export function streamResult(work: () => Promise<unknown>): Response {
  const enc = new TextEncoder();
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
        const out = await work();
        try {
          controller.enqueue(enc.encode(JSON.stringify(out)));
        } catch {
          /* client is gone */
        }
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