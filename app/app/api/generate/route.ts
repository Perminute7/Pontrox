import { analyzeStl, checkParts } from "@/lib/stl";
import { validateScad, validateParams, renderScad } from "@/lib/openscad";

type Msg = { role: "user" | "model"; text: string };

const SYSTEM = `You are a CAD assistant that writes OpenSCAD (version 2021.01 syntax, no experimental features) for 3D-printable parts.

Return ONLY a JSON object, no markdown, in this exact shape:
{
  "name": "short_snake_case_name",
  "notes": "one or two sentences: assumptions you made",
  "pieces": 2,
  "scad": "the complete OpenSCAD code as a string",
  "params": [
    { "key": "wall", "label": "Wall thickness", "min": 1, "max": 6, "step": 0.5, "default": 2 }
  ]
}

Rules:
- Units are millimetres.
- Every entry in "params" must be a plain numeric variable assigned at the TOP of the scad code with the same default, e.g. "wall = 2;". Use 3 to 10 params for the dimensions a user would want to adjust.
- Choose sensible min/max ranges; default must lie inside them. The part must stay valid at every value in the range.
- Minimum wall thickness 1.2 mm. Add 0.2 mm clearance where printed parts fit together.
- Design for printing: the part sits flat on the build plate, avoid needing supports where possible.
- Use $fn = 64 for round shapes (never above 96).
- Do NOT use import, include, use, or surface.
- "pieces" is the number of separate printable parts the design produces (1 for a gear, 2 for a box plus its lid).
- Each printable part must be ONE connected solid. Overlap joined shapes by at least 0.5 mm inside union() so they fuse (for example, gear teeth must overlap the gear body).
- Every part must lie flat on the build plate with its lowest point at z = 0.
- Never drop a feature the user asked for just to satisfy these rules. An adjustable stand must keep a real adjustment mechanism, a snap-on lid must have a snap lip, a pipe bracket must actually wrap the pipe, a hook must have a hook shape. Keep every part a sensible, printable thickness (at least 2 mm for structural parts).
- If the description is vague, make reasonable assumptions and state them in "notes".
- If a previous attempt failed, fix the problem and return the full JSON again.`;

async function askGemini(history: Msg[]): Promise<string> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not set");
  const model = process.env.GEMINI_MODEL ?? "gemini-2.5-flash-lite";
  const t0 = Date.now();

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: history.map((m, i) => ({
          role: m.role,
          parts: [
            {
              text:
                i === 0
                  ? `${SYSTEM}\n\nUser request:\n${m.text}`
                  : m.text,
            },
          ],
        })),
        generationConfig: {
  maxOutputTokens: 16384,
  responseMimeType: "application/json",
  ...(process.env.GEMINI_THINKING_LEVEL
    ? { thinkingConfig: { thinkingLevel: process.env.GEMINI_THINKING_LEVEL } }
    : {}),
},
      }),
      signal: AbortSignal.timeout(45000),
    }
  );

  if (!res.ok) {
    console.error("Gemini error", res.status, await res.text());
    throw new Error(`AI service error (${res.status}). Check the terminal.`);
  }
  const json = await res.json();
  const candidate = json?.candidates?.[0];
  const parts: { text?: string }[] = candidate?.content?.parts ?? [];
  const out = parts.map((p) => p.text ?? "").join("");

  console.log(
    `Gemini ${model}: ${((Date.now() - t0) / 1000).toFixed(1)}s, ` +
      `${json?.usageMetadata?.candidatesTokenCount ?? "?"} output tokens, ` +
      `${json?.usageMetadata?.thoughtsTokenCount ?? 0} thinking tokens`
  );

  if (!out.trim()) {
    console.error("Empty AI reply:", candidate?.finishReason);
    throw new Error("The AI returned an empty reply. Check the terminal.");
  }
  return out;
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt || prompt.length > 1000) {
    return Response.json(
      { error: "Describe your part in 1 to 1000 characters" },
      { status: 400 }
    );
  }

  const history: Msg[] = [{ role: "user", text: prompt }];
  const failures: string[] = [];

  // Up to 3 attempts: if the code doesn't build, feed the error back to the AI.
  for (let attempt = 0; attempt < 3; attempt++) {
    let text: string;
    try {
      text = await askGemini(history);
    } catch (e) {
      return Response.json({ error: (e as Error).message }, { status: 502 });
    }

    try {
      const start = text.indexOf("{");
const end = text.lastIndexOf("}");
if (start < 0 || end <= start) throw new Error("Reply was not valid JSON");
const parsed = JSON.parse(text.slice(start, end + 1));
      const scad = validateScad(parsed.scad);
      const params = validateParams(parsed.params);

      // Prove it builds at the default values before showing it to the user
      const stl = await renderScad(scad, params, {});
const expected = Math.round(Number(parsed.pieces));
if (!Number.isInteger(expected) || expected < 1 || expected > 6) {
  throw new Error('"pieces" must be a whole number from 1 to 6');
}
const problem = checkParts(analyzeStl(stl), expected);
if (problem) throw new Error(problem);
      return Response.json({
        name: String(parsed.name ?? "part").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "part",
        notes: String(parsed.notes ?? "").slice(0, 400),
        scad, attempts: attempt + 1,
        params,
      });
       } catch (e) {
      console.log(`Attempt ${attempt + 1} failed:`, (e as Error).message);
      failures.push((e as Error).message);
      history.push(
        { role: "model", text },
        {
          role: "user",
          text: `That attempt failed: ${(e as Error).message}\nFix it and return the full JSON again.`,
        }
      );
    }
  }

    return Response.json(
    {
      error: "Could not build that part. Try describing it more simply.",
      detail: failures,
    },
    { status: 422 }
  );
}