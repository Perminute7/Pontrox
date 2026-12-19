import { createClient } from "@supabase/supabase-js";

const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SB_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const AUTH_ON = !!SB_URL && !!SB_KEY && process.env.NEXT_PUBLIC_REQUIRE_LOGIN !== "false";

const SYSTEM = `You are the intake step of a tool that designs 3D-printable parts from a short description.
Decide whether the request has enough information to design a sensible part, or whether you must ask the user first.

Ask ONLY about things that would clearly change the design and cannot be safely assumed:
- a size that depends on something the user owns (which phone, pipe diameter, screw size, board model),
- how or where the part will be used or mounted, when that decides its shape,
- the load, when the part must hold weight and no weight was given.
Never ask about things with sensible defaults (wall thickness, rounded corners, clearances, colour, material).
If the request already contains sizes or enough detail, or it is a simple standard object, do not ask anything.
When in doubt, do not ask. Ask at most 3 questions, and prefer 1 or 2. Never ask more than once.

Return ONLY a JSON object:
{"ready": true}
or
{"ready": false, "questions": [{"text": "short question", "options": ["short answer", "short answer"], "placeholder": "example answer"}]}

Rules: write each question in under 80 characters. Give 2 to 4 short tappable options when the answer is a choice (each under 30 characters), or an empty list when it needs a number or a name. Write in the same language as the request.

Examples:
- "wall bracket for a 25 mm pipe, holds 2 kg" -> {"ready": true}
- "gear with 20 teeth" -> {"ready": true}
- "a phone stand" -> ask which phone or tablet it is for, and the viewing angle.
- "a box for my Arduino" -> ask which board it is, and whether it needs a lid.
- "a holder" -> ask what it should hold, and how it will be mounted.`;

const MODELS = [
  ...new Set([
    process.env.GEMINI_MODEL ?? "gemini-3.1-flash-lite-preview",
    "gemini-3.1-flash-lite",
    "gemini-flash-lite-latest",
  ]),
];

// Simple in-memory limit (resets on restart)
const hits = new Map<string, number[]>();
function limited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 10 * 60 * 1000);
  if (recent.length >= 40) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  return false;
}

function clean(parsed: unknown) {
  const r = parsed as { ready?: boolean; questions?: unknown } | null;
  if (!r || r.ready === true || !Array.isArray(r.questions)) return [];
  return r.questions
    .slice(0, 3)
    .map((q, i) => {
      const o = (q ?? {}) as { text?: unknown; options?: unknown; placeholder?: unknown };
      return {
        id: `q${i + 1}`,
        text: String(o.text ?? "").trim().slice(0, 90),
        options: Array.isArray(o.options)
          ? o.options.map((x) => String(x).trim().slice(0, 30)).filter(Boolean).slice(0, 4)
          : [],
        placeholder: String(o.placeholder ?? "").trim().slice(0, 60),
      };
    })
    .filter((q) => q.text.length > 0);
}

// Everything here fails open: on any problem the answer is "no questions" and the design just starts.
export async function POST(req: Request) {
  const none = () => Response.json({ questions: [] });
  try {
    const body = await req.json().catch(() => null);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text || text.length > 400) return none();

    if (AUTH_ON) {
      const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
      if (!token) return none();
      const sb = createClient(SB_URL!, SB_KEY!, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await sb.auth.getUser(token);
      if (error || !data.user) return none();
    }

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (limited(ip)) return none();

    const key = process.env.GEMINI_API_KEY;
    if (!key) return none();

    for (const model of MODELS.slice(0, 2)) {
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: `${SYSTEM}\n\nRequest:\n${text}` }] }],
            generationConfig: { maxOutputTokens: 600, responseMimeType: "application/json" },
          }),
          signal: AbortSignal.timeout(9000),
        });
        if (!res.ok) {
          console.log(`clarify: ${model} answered ${res.status}`);
          continue;
        }
        const json = await res.json();
        const parts: { text?: string }[] = json?.candidates?.[0]?.content?.parts ?? [];
        const raw = parts.map((p) => p.text ?? "").join("");
        const s = raw.indexOf("{");
        const e = raw.lastIndexOf("}");
        if (s < 0 || e <= s) continue;
        const questions = clean(JSON.parse(raw.slice(s, e + 1)));
        const u = json?.usageMetadata ?? {};
        console.log(`clarify ${model}: ${questions.length} question(s), ${u.promptTokenCount ?? "?"} in, ${u.candidatesTokenCount ?? "?"} out`);
        return Response.json({ questions });
      } catch {
        continue;
      }
    }
    return none();
  } catch {
    return none();
  }
}