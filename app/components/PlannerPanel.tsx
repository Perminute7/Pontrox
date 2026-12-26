"use client";

import { useState } from "react";
import { callPlan, planToMarkdown, type Plan } from "@/lib/plan";
import { saveText } from "@/lib/download";

const IDEAS = ["A small desktop CNC mill", "A motorised camera slider", "A vertical hydroponic plant tower", "A desk robot arm"];

export function PlannerPanel({
  getToken,
  disabled,
  onGenerate,
  onUsage,
  onClose,
}: {
  getToken: () => Promise<string | null>;
  disabled: boolean;
  onGenerate: (brief: string) => void;
  onUsage: (u: { used: number; limit: number }) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);

  async function run() {
    const t = text.trim();
    if (t.length < 8 || busy) return;
    setBusy(true);
    setError("");
    try {
      const token = await getToken();
      const r = await callPlan(t, token);
      if (r.usage) onUsage(r.usage);
      setPlan(r.plan);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3" onClick={onClose}>
      <div
        className="flex h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-cream text-ink shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line bg-card px-4 py-3">
          <div>
            <p className="font-semibold">Plan a bigger build</p>
            <p className="text-xs text-ink-soft">Planning costs 2 credits. Each printable part you generate costs 1.</p>
          </div>
          <button onClick={onClose} className="rounded-lg border border-line bg-white px-3 py-1 text-sm">
            Close
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, 800))}
            placeholder="Describe what you want to build, how big it should be, and what it must do..."
            className="h-24 w-full rounded-lg border border-line bg-white p-2 text-sm"
          />
          <div className="flex flex-wrap gap-2">
            {IDEAS.map((i) => (
              <button key={i} onClick={() => setText(i)} className="rounded-full border border-line bg-card px-3 py-1 text-xs hover:bg-white">
                {i}
              </button>
            ))}
          </div>
          <button
            onClick={run}
            disabled={busy || disabled || text.trim().length < 8}
            className="rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? "Planning... this can take up to a minute" : "Plan it (2 credits)"}
          </button>
          {error && <p className="text-sm text-red-600">{error}</p>}

          {plan && (
            <div className="space-y-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold">{plan.title}</h2>
                  <span className="rounded bg-card px-2 py-0.5 font-mono text-[10px] text-ink-soft">{plan.difficulty}</span>
                </div>
                <p className="mt-1 text-sm text-ink-soft">{plan.summary}</p>
              </div>

              {plan.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-500 bg-amber-50 p-3 text-sm">
                  <p className="font-medium">Before you start</p>
                  <ul className="mt-1 list-disc pl-5">
                    {plan.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-2">
                <p className="font-mono text-[11px] uppercase tracking-widest text-ink-soft">Components</p>
                {plan.components.map((c, i) => (
                  <div key={i} className="rounded-lg border border-line bg-card p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">
                        {c.name} × {c.qty}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[10px] ${
                          c.kind === "custom" ? "bg-teal/15 text-teal" : "bg-cream text-ink-soft"
                        }`}
                      >
                        {c.kind === "custom" ? "3D-print it" : "buy it"}
                      </span>
                    </div>
                    {c.spec && <p className="mt-1">{c.spec}</p>}
                    {c.notes && <p className="mt-1 text-xs text-ink-soft">{c.notes}</p>}
                    {c.design_brief && (
                      <button
                        onClick={() => onGenerate(c.design_brief as string)}
                        disabled={disabled}
                        className="mt-2 rounded-lg border border-teal px-3 py-1 text-sm font-medium text-teal disabled:opacity-50"
                      >
                        Generate this part (1 credit)
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div>
                <p className="font-mono text-[11px] uppercase tracking-widest text-ink-soft">Assembly steps</p>
                <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm">
                  {plan.assembly_steps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
              </div>

              {plan.tools.length > 0 && <p className="text-sm text-ink-soft">Tools: {plan.tools.join(", ")}</p>}

              <button
                onClick={() => saveText(planToMarkdown(plan), `${plan.title.replace(/[^a-zA-Z0-9]+/g, "_").slice(0, 40)}-plan.md`)}
                className="rounded-lg border border-line bg-white px-4 py-2 text-sm"
              >
                Download the plan (.md)
              </button>
              <p className="text-xs text-ink-soft">
                AI plans can be wrong. Parts and sizes need checking, and anything that moves, heats or carries load needs
                engineering review.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}