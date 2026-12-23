"use client";

import { useEffect, useRef, useState } from "react";
import { sendChat, type ChatMsg } from "@/lib/chat";

type Turn = { role: "user" | "model"; text: string; options?: string[]; raw?: string; local?: boolean };

const GREETING: Turn = {
  role: "model",
  local: true,
  text: "Tell me what you want to make or fix, even roughly. I'll ask a few questions, then write a design brief you can send to the generator.",
  options: ["A phone stand", "A holder or organiser", "A replacement part", "A box with a lid"],
};

function toApi(turns: Turn[]): ChatMsg[] {
  return turns
    .filter((t) => !t.local)
    .map((t) => ({ role: t.role, text: t.role === "model" ? (t.raw ?? t.text) : t.text }));
}

export function DesignChat({
  initial,
  getToken,
  disabled,
  onGenerate,
  onClose,
}: {
  initial: string;
  getToken: () => Promise<string | null>;
  disabled: boolean;
  onGenerate: (brief: string) => void;
  onClose: () => void;
}) {
  const [turns, setTurns] = useState<Turn[]>([GREETING]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [brief, setBrief] = useState<string | null>(null);
  const [briefText, setBriefText] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  async function send(text: string, base: Turn[]) {
    const t = text.trim().slice(0, 400);
    if (!t || loading) return;
    if (toApi(base).length >= 12) {
      setError("That's a long conversation. Close this window and start a new one, or generate from the brief above.");
      return;
    }
    const next: Turn[] = [...base, { role: "user", text: t }];
    setTurns(next);
    setInput("");
    setBrief(null);
    setError("");
    setLoading(true);
    try {
      const token = await getToken();
      const r = await sendChat(toApi(next), token);
      const raw = JSON.stringify({ reply: r.reply, options: r.options, brief: r.brief });
      setTurns([...next, { role: "model", text: r.reply, options: r.options, raw }]);
      if (r.brief) {
        setBrief(r.brief);
        setBriefText(r.brief);
      }
    } catch (e) {
      setTurns(base);
      setInput(t);
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  // If the user already typed something on the home page, start from that
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (initial.trim()) send(initial, [GREETING]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns, loading, brief]);

  const last = turns[turns.length - 1];
  const options = !loading && !brief && last?.role === "model" ? (last.options ?? []) : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3" onClick={onClose}>
      <div
        className="flex h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-cream text-ink shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line bg-card px-4 py-3">
          <div>
            <p className="font-semibold">Talk it through</p>
            <p className="text-xs text-ink-soft">Chatting is free. Only generating the design uses a credit.</p>
          </div>
          <button onClick={onClose} className="rounded-lg border border-line bg-white px-3 py-1 text-sm">
            Close
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {turns.map((t, i) => (
            <div key={i} className={t.role === "user" ? "flex justify-end" : "flex justify-start"}>
              <div
                className={`max-w-[85%] whitespace-pre-line rounded-2xl px-3 py-2 text-sm ${
                  t.role === "user" ? "bg-ink text-white" : "border border-line bg-card"
                }`}
              >
                {t.text}
              </div>
            </div>
          ))}

          {options.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {options.map((o) => (
                <button
                  key={o}
                  onClick={() => send(o, turns)}
                  className="rounded-full border border-line bg-white px-3 py-1 text-sm hover:border-teal"
                >
                  {o}
                </button>
              ))}
            </div>
          )}

          {loading && <p className="text-sm text-ink-soft">Thinking...</p>}

          {brief && (
            <div className="rounded-xl border border-teal bg-card p-3">
              <p className="font-mono text-[11px] uppercase tracking-widest text-teal">Your design brief</p>
              <p className="mt-1 text-xs text-ink-soft">You can edit it before generating.</p>
              <textarea
                value={briefText}
                onChange={(e) => setBriefText(e.target.value.slice(0, 900))}
                className="mt-2 h-32 w-full rounded-lg border border-line bg-white p-2 text-sm"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  onClick={() => onGenerate(briefText.trim())}
                  disabled={disabled || !briefText.trim()}
                  className="rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  Generate this design
                </button>
                <button onClick={() => setBrief(null)} className="rounded-lg border border-line bg-white px-4 py-2 text-sm">
                  Keep talking
                </button>
              </div>
            </div>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}
          <div ref={endRef} />
        </div>

        <div className="flex gap-2 border-t border-line bg-card p-3">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input, turns);
              }
            }}
            maxLength={400}
            placeholder="Type your answer or describe what you want..."
            className="min-w-0 flex-1 rounded-lg border border-line bg-white px-3 py-2 text-sm"
          />
          <button
            onClick={() => send(input, turns)}
            disabled={loading || !input.trim()}
            className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}