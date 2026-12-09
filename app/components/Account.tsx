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
  onProjects,
  onSignOut,
}: {
  auth: ReturnType<typeof useAuth>;
  usage: { used: number; limit: number } | null;
  saveState: SaveState;
  onProjects: () => void;
  onSignOut: () => void;
}) {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  if (!supabaseConfigured) {
    return <p className="text-xs text-gray-500">Accounts aren&apos;t set up yet (Supabase settings are missing).</p>;
  }
  if (!auth.ready) return <p className="text-xs text-gray-500">Loading account...</p>;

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
      <div className="flex flex-col gap-2 rounded border p-3 text-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate" title={auth.user.email ?? ""}>
            {auth.user.email ?? "Signed in"}
          </span>
          <button onClick={onSignOut} className="text-xs text-gray-500 underline">
            Sign out
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-gray-500">
          <span>{usage ? `AI credits today: ${usage.used} / ${usage.limit}` : "AI credits: ..."}</span>
          <span>
            {saveState === "saving" && "Saving..."}
            {saveState === "saved" && "Saved to your account"}
            {saveState === "error" && "Couldn't save"}
          </span>
        </div>
        <button onClick={onProjects} className="rounded border px-3 py-1">
          My projects
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded border p-3 text-sm">
      <p className="font-medium">Sign in to generate and save designs</p>
      <button onClick={google} className="rounded border px-3 py-2">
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
          className="min-w-0 flex-1 rounded border bg-transparent px-2 py-1"
        />
        <button onClick={emailLink} disabled={busy || !email.trim()} className="rounded border px-3 py-1 disabled:opacity-50">
          Email me a link
        </button>
      </div>
      {msg && <p className="text-xs text-green-500">{msg}</p>}
      {err && <p className="text-xs text-red-500">{err}</p>}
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
      await createProject(sb, `${name} (copy)`.slice(0, 80), state, r.thumb);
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-lg bg-white p-4 text-black dark:bg-neutral-900 dark:text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">My projects</h2>
          <div className="flex gap-2">
            <button onClick={onNew} className="rounded bg-blue-600 px-3 py-1 text-sm text-white">
              New design
            </button>
            <button onClick={onClose} className="rounded border px-3 py-1 text-sm">
              Close
            </button>
          </div>
        </div>
        {error && <p className="mb-2 text-sm text-red-500">{error}</p>}
        {rows === null && !error && <p className="text-sm text-gray-500">Loading...</p>}
        {rows && rows.length === 0 && <p className="text-sm text-gray-500">No saved projects yet. Generate a design and it appears here.</p>}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {rows?.map((r) => (
            <div key={r.id} className={`flex flex-col gap-2 rounded border p-2 ${r.id === currentId ? "border-blue-500" : ""}`}>
              <button onClick={() => onOpen(r.id)} className="text-left">
                {r.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.thumb} alt="" className="h-24 w-full rounded bg-gray-100 object-cover" />
                ) : (
                  <div className="flex h-24 w-full items-center justify-center rounded bg-gray-100 text-xs text-gray-500">
                    No preview yet
                  </div>
                )}
                <p className="mt-1 truncate text-sm font-medium">{r.name}</p>
                <p className="text-xs text-gray-500">{new Date(r.updated_at).toLocaleString()}</p>
              </button>
              <div className="flex gap-2 text-xs">
                <button onClick={() => rename(r)} className="underline">
                  Rename
                </button>
                <button onClick={() => copy(r)} className="underline">
                  Duplicate
                </button>
                <button onClick={() => remove(r)} className="text-red-500 underline">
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