"use client";

import { useState, type ChangeEvent } from "react";
import { callPaper, checkCalc, fmtNum, prepareFile, type PaperTask, type ReadResult, type SolveResult } from "@/lib/paper";

type Stage = "pick" | "reading" | "confirm" | "solving" | "result";
type Action = "explain" | "solve" | "check";
type Picked = { name: string; mime: string; data: string; preview: string | null };

const ACTION_LABEL: Record<Action, string> = {
  explain: "Explanation",
  solve: "Step-by-step solution",
  check: "Check of your answers",
};

export function PaperPanel({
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
  const [stage, setStage] = useState<Stage>("pick");
  const [file, setFile] = useState<Picked | null>(null);
  const [read, setRead] = useState<ReadResult | null>(null);
  const [transcript, setTranscript] = useState("");
  const [tasks, setTasks] = useState<PaperTask[]>([]);
  const [showAnswers, setShowAnswers] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<SolveResult | null>(null);
  const [action, setAction] = useState<Action>("solve");
  const [error, setError] = useState("");

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setError("");
    try {
      const p = await prepareFile(f);
      setFile({ name: f.name, ...p });
    } catch (err) {
      setFile(null);
      setError((err as Error).message);
    }
  }

  async function doRead() {
    if (!file) return;
    setError("");
    setStage("reading");
    try {
      const token = await getToken();
      const { result: r, usage } = await callPaper({ mode: "read", mime: file.mime, data: file.data }, token);
      if (usage) onUsage(usage);
      const rr = r as ReadResult;
      setRead(rr);
      setTranscript(rr.transcript);
      setTasks(rr.tasks);
      setShowAnswers(false);
      setAnswers({});
      setStage("confirm");
    } catch (err) {
      setError((err as Error).message);
      setStage("pick");
    }
  }

  async function doSolve(act: Action) {
    setError("");
    setAction(act);
    setStage("solving");
    try {
      const token = await getToken();
      const { result: r, usage } = await callPaper(
        { mode: "solve", action: act, transcript, tasks, answers: act === "check" ? answers : undefined },
        token
      );
      if (usage) onUsage(usage);
      setResult(r as SolveResult);
      setStage("result");
    } catch (err) {
      setError((err as Error).message);
      setStage("confirm");
    }
  }

  function startOver() {
    setStage("pick");
    setFile(null);
    setRead(null);
    setResult(null);
    setTasks([]);
    setTranscript("");
    setAnswers({});
    setShowAnswers(false);
    setError("");
  }

  const mismatch = !!result && result.items.some((it) => it.calculations.some((c) => !checkCalc(c).ok));
  const busy = stage === "reading" || stage === "solving";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3" onClick={onClose}>
      <div
        className="flex h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-cream text-ink shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line bg-card px-4 py-3">
          <div>
            <p className="font-semibold">Start from a paper or photo</p>
            <p className="text-xs text-ink-soft">Reading costs 2 credits. Explaining or solving costs 2 more.</p>
          </div>
          <button onClick={onClose} className="rounded-lg border border-line bg-white px-3 py-1 text-sm">
            Close
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {error && <p className="text-sm text-red-600">{error}</p>}

          {(stage === "pick" || stage === "reading") && (
            <>
              <p className="text-sm">
                Upload a photo, scan or PDF of an assignment, worksheet, drawing or sketch. I&apos;ll read it and show you what I
                understood so you can correct it. Then I can explain it, solve it step by step, check your answers, or help
                you model it.
              </p>
              <input
                type="file"
                accept="image/*,application/pdf"
                disabled={busy}
                onChange={onPick}
                className="block text-sm"
              />
              {file?.preview && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={file.preview} alt="Your upload" className="max-h-64 rounded border border-line" />
              )}
              {file && !file.preview && <p className="text-sm">PDF selected: {file.name}</p>}
              <button
                onClick={doRead}
                disabled={!file || disabled || busy}
                className="rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {stage === "reading" ? "Reading... this can take up to a minute" : "Read it (2 credits)"}
              </button>
              <ul className="space-y-1 text-xs text-ink-soft">
                <li>Your file is sent to Google&apos;s AI service to be read. Don&apos;t upload anything private. Pontrox does not keep it.</li>
                <li>The AI can misread handwriting and make mistakes. You will see what it read before anything is solved.</li>
                <li>Follow your school&apos;s or employer&apos;s rules on AI help with graded work.</li>
              </ul>
            </>
          )}

          {(stage === "confirm" || stage === "solving") && read && (
            <>
              <div className="rounded-lg border border-line bg-card p-3">
                <p className="font-mono text-[11px] uppercase tracking-widest text-ink-soft">What I read · {read.kind}</p>
                <p className="mt-1 text-xs text-ink-soft">Correct anything that is wrong before going on.</p>
                <textarea
                  value={transcript}
                  onChange={(e) => setTranscript(e.target.value)}
                  className="mt-2 h-32 w-full rounded-lg border border-line bg-white p-2 text-sm"
                />
              </div>

              {read.unclear.length > 0 && (
                <div className="rounded-lg border border-amber-500 bg-amber-50 p-3 text-sm">
                  <p className="font-medium">Please check these. I wasn&apos;t sure:</p>
                  <ul className="mt-1 list-disc pl-5">
                    {read.unclear.map((u, i) => (
                      <li key={i}>{u}</li>
                    ))}
                  </ul>
                </div>
              )}

              {read.dimensions.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {read.dimensions.map((d, i) => (
                    <span key={i} className="rounded bg-card px-2 py-0.5 font-mono text-[11px]">
                      {d}
                    </span>
                  ))}
                </div>
              )}

              <div className="space-y-3">
                {tasks.map((t, i) => (
                  <div key={i} className="rounded-lg border border-line bg-card p-3">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">Task {t.number}</span>
                      <span className="rounded bg-cream px-2 py-0.5 font-mono text-[10px] text-ink-soft">{t.type}</span>
                    </div>
                    <textarea
                      value={t.text}
                      onChange={(e) => setTasks(tasks.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                      className="mt-2 h-20 w-full rounded-lg border border-line bg-white p-2 text-sm"
                    />
                    {showAnswers && (
                      <input
                        value={answers[t.number] ?? ""}
                        onChange={(e) => setAnswers({ ...answers, [t.number]: e.target.value.slice(0, 400) })}
                        placeholder="Your answer to this task"
                        className="mt-2 w-full rounded-lg border border-line bg-white px-2 py-1 text-sm"
                      />
                    )}
                    {t.design_brief && (
                      <button
                        onClick={() => onGenerate(t.design_brief as string)}
                        disabled={disabled}
                        className="mt-2 rounded-lg border border-teal px-3 py-1 text-sm font-medium text-teal disabled:opacity-50"
                      >
                        Make a 3D model of this (1 credit)
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => doSolve("explain")}
                  disabled={stage === "solving" || disabled}
                  className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  Explain it
                </button>
                <button
                  onClick={() => doSolve("solve")}
                  disabled={stage === "solving" || disabled}
                  className="rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  Solve it step by step
                </button>
                <button
                  onClick={() => (showAnswers ? doSolve("check") : setShowAnswers(true))}
                  disabled={stage === "solving" || disabled}
                  className="rounded-lg border border-line bg-white px-4 py-2 text-sm disabled:opacity-50"
                >
                  {showAnswers ? "Send my answers for checking" : "Check my answers"}
                </button>
                <button onClick={startOver} className="rounded-lg border border-line bg-white px-4 py-2 text-sm">
                  Use a different file
                </button>
              </div>
              {stage === "solving" && <p className="text-sm text-ink-soft">Working on it... this can take up to a minute.</p>}
            </>
          )}

          {stage === "result" && result && (
            <>
              <p className="font-mono text-[11px] uppercase tracking-widest text-ink-soft">{ACTION_LABEL[action]}</p>
              {mismatch && (
                <div className="rounded-lg border border-amber-500 bg-amber-50 p-3 text-sm">
                  Some numbers disagreed with the AI&apos;s own figures. The values marked ⚠ below were calculated by Pontrox. Check
                  the working before you rely on them.
                </div>
              )}
              {result.items.map((it, i) => (
                <div key={i} className="rounded-lg border border-line bg-card p-3">
                  <p className="font-semibold">Task {it.task}</p>
                  {it.summary && <p className="mt-1 text-sm text-ink-soft">{it.summary}</p>}
                  {it.steps.length > 0 && (
                    <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
                      {it.steps.map((s, k) => (
                        <li key={k}>{s}</li>
                      ))}
                    </ol>
                  )}
                  {it.final && <p className="mt-2 rounded bg-cream p-2 text-sm font-medium">Answer: {it.final}</p>}
                  {it.calculations.length > 0 && (
                    <div className="mt-2 space-y-0.5 text-sm">
                      <p className="font-mono text-[11px] uppercase tracking-widest text-ink-soft">Numbers checked by Pontrox</p>
                      {it.calculations.map((c, k) => {
                        const r = checkCalc(c);
                        return (
                          <p key={k} className={r.ok ? "" : "text-amber-700"}>
                            {r.ok ? "✓" : "⚠"} {c.label}: {r.v === null ? "could not be calculated" : `${fmtNum(r.v)} ${c.unit}`}
                            {!r.ok && c.ai_answer !== null ? ` (the AI said ${fmtNum(c.ai_answer)})` : ""}
                          </p>
                        );
                      })}
                    </div>
                  )}
                  {it.formulas.length > 0 && (
                    <p className="mt-2 text-xs text-ink-soft">Formulas used: {it.formulas.join(" · ")}</p>
                  )}
                  {it.caveats.length > 0 && (
                    <ul className="mt-2 list-disc pl-5 text-xs text-amber-700">
                      {it.caveats.map((c, k) => (
                        <li key={k}>{c}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
              {result.notes && <p className="text-sm text-ink-soft">{result.notes}</p>}
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setStage("confirm")} className="rounded-lg border border-line bg-white px-4 py-2 text-sm">
                  Back to what I read
                </button>
                <button onClick={startOver} className="rounded-lg border border-line bg-white px-4 py-2 text-sm">
                  Start over
                </button>
              </div>
              <p className="text-xs text-ink-soft">
                AI can make mistakes. Check the working, and follow your school&apos;s rules on AI help.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}