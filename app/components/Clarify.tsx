"use client";

import type { Question } from "@/lib/clarify";

export function ClarifyPanel({
  questions,
  answers,
  onAnswer,
  onContinue,
  onSkip,
  onBack,
}: {
  questions: Question[];
  answers: Record<string, string>;
  onAnswer: (id: string, value: string) => void;
  onContinue: () => void;
  onSkip: () => void;
  onBack: () => void;
}) {
  const answered = questions.some((q) => (answers[q.id] ?? "").trim().length > 0);
  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3 text-ink">
      <p className="text-sm font-medium">A quick question or two, so the part fits what you need:</p>
      {questions.map((q) => (
        <div key={q.id} className="flex flex-col gap-1.5">
          <p className="text-sm">{q.text}</p>
          {q.options.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {q.options.map((o) => (
                <button
                  key={o}
                  onClick={() => onAnswer(q.id, o)}
                  className={`rounded-full border px-3 py-1 text-xs ${
                    answers[q.id] === o ? "border-teal bg-teal/15 font-medium" : "border-line bg-white hover:border-teal"
                  }`}
                >
                  {o}
                </button>
              ))}
            </div>
          )}
          <input
            value={answers[q.id] ?? ""}
            onChange={(e) => onAnswer(q.id, e.target.value.slice(0, 80))}
            placeholder={q.placeholder || "Or type your own answer"}
            className="rounded-lg border border-line bg-white px-2 py-1 text-sm"
          />
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={onContinue}
          disabled={!answered}
          className="rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          Continue
        </button>
        <button onClick={onSkip} className="rounded-lg border border-line bg-white px-4 py-2 text-sm">
          Skip, use sensible defaults
        </button>
        <button onClick={onBack} className="text-sm underline">
          Edit my request
        </button>
      </div>
    </div>
  );
}