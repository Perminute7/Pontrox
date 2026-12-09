"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import { createProject, deleteProject, listProjects, loadProject, saveProject, type ProjectRow } from "@/lib/projects";

export function ProjectGrid({
  currentId,
  onOpen,
  onNew,
  onDeleted,
}: {
  currentId: string | null;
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
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-teal">Your workspace</p>
          <h2 className="mt-1 text-3xl font-bold text-ink">
            Projects{" "}
            <span className="font-mono text-sm font-normal text-ink-soft">{String(rows?.length ?? 0).padStart(2, "0")}</span>
          </h2>
          <p className="text-sm text-ink-soft">Your designs, saved to your account.</p>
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
        </div>
      </div>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      {rows === null && !error && <p className="mt-4 text-sm text-ink-soft">Loading...</p>}
      {rows && rows.length === 0 && (
        <p className="mt-4 text-sm text-ink-soft">No saved projects yet. Describe a part above and it appears here.</p>
      )}
      {rows && rows.length > 0 && shown.length === 0 && <p className="mt-4 text-sm text-ink-soft">Nothing matches that search.</p>}

      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
        {shown.map((r) => (
          <div
            key={r.id}
            className={`flex flex-col overflow-hidden rounded-xl border bg-card ${r.id === currentId ? "border-teal" : "border-line"}`}
          >
            <button onClick={() => onOpen(r.id)} className="text-left">
              {r.thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.thumb} alt="" className="grid-bg h-36 w-full object-cover" />
              ) : (
                <div className="grid-bg flex h-36 w-full items-center justify-center text-xs text-ink-soft">No preview yet</div>
              )}
              <div className="p-3">
                <p className="truncate font-semibold text-ink">{r.name}</p>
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
            <div className="mt-auto flex gap-3 border-t border-line px-3 py-2 text-xs text-ink">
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
    </section>
  );
}