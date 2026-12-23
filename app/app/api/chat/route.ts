import { createClient } from "@supabase/supabase-js";

const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SB_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const AUTH_ON = !!SB_URL && !!SB_KEY && process.env.NEXT_PUBLIC_REQUIRE_LOGIN !== "false";

type Msg = { role: "user" | "model"; text: string };

const SYSTEM = `You are the design assistant of Pontrox, a tool that turns a description into an editable, 3D-printable part.
Your job is to talk with the user until you know what they really want, then write a short design brief for the generator.

How to talk:
- Be friendly and brief. Ask ONE question at a time, and at most 4 questions in total.
- Many words mean different things. A "chair" can be a dining chair, a stool, a child's chair, a doll's chair, or a desk organiser shaped like a chair. When the request is broad, offer 3 or 4 concrete options.
- A hobby 3D printer prints at most about 220 mm in each direction. When the real object is larger (furniture, helmets, big enclosures), ask whether they want a scaled-down model, or a part made in pieces to assemble.
- Ask about what it is for, its size (or what it must fit), how it is used or mounted, and must-have features. Do not ask about things with sensible defaults (wall thickness, rounded corners, colour, material).
- If the user is unsure, suggest a sensible choice and move on. If they already gave enough detail, do not ask more: write the brief.
- Write in the same language as the user.

Return ONLY a JSON object:
{"reply": "your message to the user, under 450 characters", "options": ["short answer", "short answer"], "brief": null}
"options" holds 0 to 4 short tappable answers (under 35 characters each) to your question, or an empty list.
When you have enough information, put the final design brief in "brief" and say in "reply" that it is ready, with "options" as an empty list. The brief is one paragraph under 700 characters, written as an instruction to a designer: what to make, its overall size in mm, the key features and their sizes, how it is used or mounted, and the assumptions you made.`;

const MODELS = [
  ...new Set([
    process.env.GEMINI_MODEL ?? "gemini-3.1-flash-lite-preview",
    "gemini-3.1-flash-lite",
    "gemini-flash-lite-latest",
  ]),
];

const hits = new Map<string, number[]>();
function limited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 10 * 60 * 1000);
  if (recent.length >= 60) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  return false;
}

function clean(parsed: unknown) {
  const r = (parsed ?? {}) as { reply?: unknown; options?: unknown; brief?: unknown };
  const reply = String(r.reply ?? "").trim().slice(0, 600);
  const options = Array.isArray(r.options)
    ? r.options.map((x) => String(x).trim().slice(0, 40)).filter(Boolean).slice(0, 4)
    : [];
  const b = typeof r.brief === "string" ? r.brief.trim().slice(0, 900) : "";
  return { reply, options, brief: b || null };
}

export async function POST(req: Request) {
  const fail = (error: string, status: number) => Response.json({ error }, { status });
  try {
    const body = await req.json().catch(() => null);
    const msgs = body?.messages as Msg[] | undefined;
    const valid =
      Array.isArray(msgs) &&
      msgs.length >= 1 &&
      msgs.length <= 14 &&
      msgs.every(
        (m, i) =>
          m?.role === (i % 2 === 0 ? "user" : "model") &&
          typeof m.text === "string" &&
          m.text.trim().length > 0 &&
          m.text.length <= (m.role === "user" ? 700 : 2500)
      ) &&
      msgs[msgs.length - 1].role === "user";
    if (!valid) return fail("Bad request", 400);
    const history = msgs as Msg[];

    if (AUTH_ON) {
      const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
      if (!token) return fail("Please sign in first.", 401);
      const sb = createClient(SB_URL!, SB_KEY!, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await sb.auth.getUser(token);
      if (error || !data.user) return fail("Your session expired. Please sign in again.", 401);
    }

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (limited(ip)) return fail("Too many messages. Please wait a few minutes.", 429);

    const key = process.env.GEMINI_API_KEY;
    if (!key) return fail("The assistant is not set up (missing API key).", 500);

    for (const model of MODELS) {
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            contents: history.map((m, i) => ({
              role: m.role,
              parts: [{ text: i === 0 ? `${SYSTEM}\n\nThe conversation starts here. The user says:\n${m.text}` : m.text }],
            })),
            generationConfig: { maxOutputTokens: 1200, responseMimeType: "application/json" },
          }),
          signal: AbortSignal.timeout(20000),
        });
        if (!res.ok) {
          console.log(`chat: ${model} answered ${res.status}`);
          continue;
        }
        const json = await res.json();
        const parts: { text?: string }[] = json?.candidates?.[0]?.content?.parts ?? [];
        const raw = parts.map((p) => p.text ?? "").join("");
        const s = raw.indexOf("{");
        const e = raw.lastIndexOf("}");
        if (s < 0 || e <= s) continue;
        const out = clean(JSON.parse(raw.slice(s, e + 1)));
        if (!out.reply) continue;
        const u = json?.usageMetadata ?? {};
        console.log(`chat ${model}: ${u.promptTokenCount ?? "?"} in, ${u.candidatesTokenCount ?? "?"} out, brief ${out.brief ? "ready" : "not yet"}`);
        return Response.json(out);
      } catch {
        continue;
      }
    }
    return fail("The assistant is busy right now. Please try again in a moment.", 503);
  } catch {
    return fail("Unexpected server error", 500);
  }
}