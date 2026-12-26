import { AUTH_ON, DAILY_LIMIT, charge, gateUser, type Gate } from "@/lib/serverGate";
import { clientIp, extractJson, generateText, limited, streamResult } from "@/lib/serverAI";

const COST = 2;

const PROMPT = `You are a mechanical design planner for makers and students.
The user describes a larger object or machine they want to build (for example a small CNC mill, a camera slider, a plant tower). Break it into components.
Return ONLY a JSON object:
{
  "title": "short project title",
  "summary": "2 or 3 sentences: the concept and how it works",
  "components": [ { "name": "...", "kind": "custom or purchased", "qty": 1, "spec": "key sizes, or the purchase specification", "design_brief": "for custom parts only: one paragraph under 600 characters telling a 3D design tool what single printable part to make (sizes in mm, features, how it connects to its neighbours); null for purchased parts", "notes": "..." } ],
  "assembly_steps": ["Step 1 ...", "Step 2 ..."],
  "tools": ["tools and consumables needed"],
  "warnings": ["safety, strength, accuracy or sourcing issues. Be honest about what 3D-printed parts cannot do."],
  "difficulty": "beginner | intermediate | advanced"
}
Rules:
- "custom" parts must be things a hobby 3D printer can make (under about 200 mm in each direction), one part per entry.
- Standard items (motors, bearings, linear rails, screws, nuts, electronics, aluminium extrusion, sheet metal) are "purchased": give specifications, not designs.
- At most 25 components. Use millimetres. Reply in the language of the request.
- Never claim the design is safe or accurate enough for real use. A real machine needs engineering review.`;

const str = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const strList = (v: unknown, count: number, n: number) =>
  Array.isArray(v) ? v.map((x) => str(x, n)).filter(Boolean).slice(0, count) : [];

function cleanPlan(p: unknown) {
  const r = (p ?? {}) as Record<string, unknown>;
  const components = (Array.isArray(r.components) ? r.components : [])
    .slice(0, 25)
    .map((c) => {
      const o = (c ?? {}) as Record<string, unknown>;
      const kind: "custom" | "purchased" = o.kind === "custom" ? "custom" : "purchased";
      const brief = str(o.design_brief, 700);
      const qty = Math.round(Number(o.qty));
      return {
        name: str(o.name, 80),
        kind,
        qty: Number.isFinite(qty) && qty > 0 ? Math.min(qty, 999) : 1,
        spec: str(o.spec, 240),
        design_brief: kind === "custom" && brief && brief !== "null" ? brief : null,
        notes: str(o.notes, 240),
      };
    })
    .filter((c) => c.name);
  return {
    title: str(r.title, 80) || "Project plan",
    summary: str(r.summary, 600),
    components,
    assembly_steps: strList(r.assembly_steps, 30, 300),
    tools: strList(r.tools, 15, 80),
    warnings: strList(r.warnings, 10, 300),
    difficulty: str(r.difficulty, 20) || "intermediate",
  };
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (text.length < 8 || text.length > 800) {
    return Response.json({ error: "Describe what you want to build in 8 to 800 characters." }, { status: 400 });
  }
  if (limited("plan", clientIp(req), 20)) {
    return Response.json({ error: "Too many requests. Please wait a few minutes." }, { status: 429 });
  }
  let gate: Extract<Gate, { ok: true }> | null = null;
  if (AUTH_ON) {
    const g = await gateUser(req, COST);
    if (!g.ok) return Response.json({ error: g.error }, { status: g.status });
    gate = g;
  }
  const finalGate = gate;
  return streamResult(async () => {
    const out = await generateText([{ text: `${PROMPT}\n\nUSER REQUEST:\n${text}` }], req.signal);
    if ("error" in out) return { error: out.error };
    let plan: ReturnType<typeof cleanPlan>;
    try {
      plan = cleanPlan(extractJson(out.text));
    } catch {
      return { error: "The AI's answer couldn't be read. Nothing was charged. Please try again." };
    }
    if (!plan.components.length) return { error: "The plan came back empty. Nothing was charged. Please try again." };
    let usage: { used: number; limit: number } | null = finalGate ? { used: finalGate.used, limit: DAILY_LIMIT } : null;
    if (finalGate) usage = { used: await charge(finalGate.sb, COST, finalGate.used), limit: DAILY_LIMIT };
    return { result: plan, usage };
  });
}