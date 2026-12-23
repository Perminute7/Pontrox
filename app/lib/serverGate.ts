import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SB_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const AUTH_ON = !!SB_URL && !!SB_KEY && process.env.NEXT_PUBLIC_REQUIRE_LOGIN !== "false";
export const DAILY_LIMIT = Number(process.env.DAILY_CALL_LIMIT ?? 30);

export type Gate =
  | { ok: true; sb: SupabaseClient; used: number }
  | { ok: false; status: number; error: string };

// Checks the signed-in user and that enough credits are left. Nothing is charged here.
export async function gateUser(req: Request, cost: number): Promise<Gate> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return { ok: false, status: 401, error: "Please sign in first." };

  const sb = createClient(SB_URL!, SB_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: who, error: whoError } = await sb.auth.getUser(token);
  if (whoError || !who.user) {
    return { ok: false, status: 401, error: "Your session expired. Please sign in again." };
  }

  const { data, error } = await sb.rpc("get_usage");
  if (error) {
    console.error("get_usage failed:", error.message);
    return {
      ok: false,
      status: 500,
      error: "Could not check your daily limit. Has the database setup (the SQL) been run?",
    };
  }
  const used = Number(data ?? 0);
  if (used + cost > DAILY_LIMIT) {
    return {
      ok: false,
      status: 429,
      error: `You've used today's AI credits (${used} of ${DAILY_LIMIT}). They reset at midnight UTC (02:00 in South Africa).`,
    };
  }
  return { ok: true, sb, used };
}

// Called only after a request succeeded
export async function charge(sb: SupabaseClient, cost: number, fallbackUsed: number): Promise<number> {
  const { data, error } = await sb.rpc("consume_usage", { units: cost, daily_limit: DAILY_LIMIT });
  if (error) {
    console.error("consume_usage failed:", error.message);
    return fallbackUsed;
  }
  const r = data as { used?: number } | null;
  return Number(r?.used ?? fallbackUsed);
}