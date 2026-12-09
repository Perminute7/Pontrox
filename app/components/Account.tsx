"use client";

import { useCallback, useEffect, useState } from "react";
import type { useAuth } from "@/lib/useAuth";
import { getSupabase, supabaseConfigured } from "@/lib/supabase";
import { createProject, deleteProject, listProjects, loadProject, saveProject, type ProjectRow } from "@/lib/projects";

export type SaveState = "idle" | "saving" | "saved" | "error";

export function AuthPanel({
  auth,
  usage,
  saveState,
  onSignOut,
}: {
  auth: ReturnType<typeof useAuth>;
  usage: { used: number; limit: number } | null;
  saveState: SaveState;
  onSignOut: () => void;
}) {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  if (!supabaseConfigured) {
    return <p className="text-xs text-ink-soft">Accounts aren&apos;t set up yet (Supabase settings are missing).</p>;
  }
  if (!auth.ready) return <p className="text-xs text-ink-soft">Loading account...</p>;

  async function google() {
    setErr("");
    try {
      await auth.signInGoogle();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function emailLink() {
    const addr = email.trim();
    if (!addr) return;
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      await auth.signInEmail(addr);
      setMsg("Check your email for the sign-in link.");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (auth.user) {
    return (
      <div className="flex flex-col gap-1 rounded-lg border border-line bg-card p-3 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate" title={auth.user.email ?? ""}>
            {auth.user.email ?? "Signed in"}
          </span>
          <button onClick={onSignOut} className="text-xs text-ink-soft underline">
            Sign out
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-ink-soft">
          <span>{usage ? `AI credits today: ${usage.used} / ${usage.limit}` : "AI credits: ..."}</span>
          <span>{saveState === "error" ? "Couldn't save" : ""}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-card p-3 text-sm">
      <p className="font-medium">Sign in to generate and save designs</p>
      <button onClick={google} className="rounded-lg border border-line bg-white px-3 py-2 hover:bg-cream">
        Continue with Google
      </button>
      <div className="flex gap-2">
        <input
          type="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") emailLink();
          }}
          className="min-w-0 flex-1 rounded-lg border border-line bg-white px-2 py-1"
        />
        <button
          onClick={emailLink}
          disabled={busy || !email.trim()}
          className="rounded-lg border border-line bg-white px-3 py-1 disabled:opacity-50"
        >
          Email me a link
        </button>
      </div>
      {msg && <p className="text-xs text-teal">{msg}</p>}
      {err && <p className="text-xs text-red-600">{err}</p>}
    </div>
  );
}

export function ProjectsModal({
  currentId,
  onClose,
  onOpen,
  onNew,
  onDeleted,
}: {
  currentId: string | null;
  onClose: () => void;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDeleted: (id: string) => void;
}) {
  const sb = getSupabase();
  const [rows, setRows] = useState<ProjectRow[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  const refresh = useCallback(async () => {
    if (!sb) return;
    try {
      setRows(await listProjects(sb));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [sb]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function rename(r: ProjectRow) {
    const name = window.prompt("Rename project", r.name)?.trim();
    if (!name || !sb) return;
    try {
      await saveProject(sb, r.id, { name: name.slice(0, 80) });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function copy(r: ProjectRow) {
    if (!sb) return;
    try {
      const { name, state } = await loadProject(sb, r.id);
      await createProject(sb, `${name} (copy)`.slice(0, 80), state, r.thumb, r.summary ?? { chips: [] });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove(r: ProjectRow) {
    if (!sb || !window.confirm(`Delete "${r.name}"? This can't be undone.`)) return;
    try {
      await deleteProject(sb, r.id);
      onDeleted(r.id);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const shown = (rows ?? []).filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="max-h-[88vh] w-full max-w-4xl overflow-y-auto rounded-xl bg-cream p-5 text-ink"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-widest text-teal">Your workspace</p>
            <h2 className="text-2xl font-bold">
              Projects <span className="font-mono text-sm text-ink-soft">{String(rows?.length ?? 0).padStart(2, "0")}</span>
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search your projects"
              className="rounded-lg border border-line bg-white px-3 py-2 text-sm"
            />
            <button onClick={onNew} className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white">
              + New project
            </button>
            <button onClick={onClose} className="rounded-lg border border-line bg-white px-4 py-2 text-sm">
              Close
            </button>
          </div>
        </div>
        {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
        {rows === null && !error && <p className="text-sm text-ink-soft">Loading...</p>}
        {rows && rows.length === 0 && (
          <p className="text-sm text-ink-soft">No saved projects yet. Generate a design and it appears here.</p>
        )}
        {rows && rows.length > 0 && shown.length === 0 && <p className="text-sm text-ink-soft">Nothing matches that search.</p>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
          {shown.map((r) => (
            <div
              key={r.id}
              className={`flex flex-col overflow-hidden rounded-xl border bg-card ${r.id === currentId ? "border-teal" : "border-line"}`}
            >
              <button onClick={() => onOpen(r.id)} className="text-left">
                {r.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.thumb} alt="" className="grid-bg h-32 w-full object-cover" />
                ) : (
                  <div className="grid-bg flex h-32 w-full items-center justify-center text-xs text-ink-soft">No preview yet</div>
                )}
                <div className="p-3">
                  <p className="truncate font-semibold">{r.name}</p>
                  <p className="text-xs text-ink-soft">Updated {new Date(r.updated_at).toLocaleDateString()}</p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {(r.summary?.chips ?? []).map((c, i) => (
                      <span key={i} className="rounded bg-cream px-2 py-0.5 font-mono text-[10px] text-ink-soft">
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              </button>
              <div className="mt-auto flex gap-3 border-t border-line px-3 py-2 text-xs">
                <button onClick={() => rename(r)} className="underline">
                  Rename
                </button>
                <button onClick={() => copy(r)} className="underline">
                  Duplicate
                </button>
                <button onClick={() => remove(r)} className="text-red-600 underline">
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}