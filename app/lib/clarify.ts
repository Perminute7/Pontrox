export type Question = { id: string; text: string; options: string[]; placeholder: string };

// Asks the intake step whether anything important is missing. Any failure means "no questions".
export async function fetchQuestions(text: string, token: string | null): Promise<Question[]> {
  try {
    const res = await fetch("/api/clarify", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return [];
    const j = await res.json();
    return Array.isArray(j?.questions) ? (j.questions as Question[]).slice(0, 3) : [];
  } catch {
    return [];
  }
}

// Adds the user's answers to the original request
export function composeText(original: string, questions: Question[], answers: Record<string, string>): string {
  const parts = questions
    .map((q) => {
      const a = (answers[q.id] ?? "").trim().slice(0, 80);
      return a ? `${q.text.replace(/[?\s]+$/, "")}: ${a}` : "";
    })
    .filter(Boolean);
  return (parts.length ? `${original}\n\nDetails: ${parts.join("; ")}` : original).slice(0, 1000);
}