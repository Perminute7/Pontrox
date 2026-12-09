import { createClient } from "@supabase/supabase-js";

export async function GET(req: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const limit = Number(process.env.DAILY_CALL_LIMIT ?? 30);
  if (!url || !key) return Response.json({ used: 0, limit });

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return Response.json({ error: "Not signed in" }, { status: 401 });

  const sb = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: who, error } = await sb.auth.getUser(token);
  if (error || !who.user) return Response.json({ error: "Session expired" }, { status: 401 });

  const { data, error: rpcError } = await sb.rpc("get_usage");
  if (rpcError) return Response.json({ error: rpcError.message }, { status: 500 });
  return Response.json({ used: Number(data ?? 0), limit });
}