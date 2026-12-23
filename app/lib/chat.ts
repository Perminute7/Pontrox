export type ChatMsg = { role: "user" | "model"; text: string };
export type ChatReply = { reply: string; options: string[]; brief: string | null };

export async function sendChat(messages: ChatMsg[], token: string | null): Promise<ChatReply> {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ messages }),
    signal: AbortSignal.timeout(45000),
  });
  const j = await res.json().catch(() => null);
  if (!res.ok || !j || typeof j.reply !== "string") {
    throw new Error(j?.error ?? "The assistant is unavailable right now. Please try again.");
  }
  return {
    reply: j.reply,
    options: Array.isArray(j.options) ? j.options.map(String) : [],
    brief: typeof j.brief === "string" && j.brief.trim() ? j.brief : null,
  };
}