import { validateParams, type Spec } from "./cadClient";

export type Msg = { role: "user" | "model"; text: string };
export type Part = { name: string; notes: string; code: string; params: Spec[]; features?: string[] };
export type Version = { id: number; label: string; part: Part; values: Record<string, number> };
export type ImportedBase = { name: string; data: string; context: string };
export type Snapshot = {
  first: string;
  part: Part;
  values: Record<string, number>;
  versions: Version[];
  activeId: number | null;
  versionSeq: number;
  base?: ImportedBase | null;
};

export const SESSION_KEY = "pontrox-session-v2";

// The conversation the AI needs in order to edit a design is rebuilt from the saved design itself
export function makeBase(first: string, part: Part): Msg[] {
  return [
    { role: "user", text: first },
    {
      role: "model",
      text: JSON.stringify({ name: part.name, notes: part.notes, params: part.params, code: part.code }),
    },
  ];
}

function cleanPart(p: unknown): Part | null {
  try {
    const r = p as Part;
    if (typeof r?.code !== "string" || !r.code.trim()) return null;
    return {
      name: String(r.name ?? "part").slice(0, 40),
      notes: String(r.notes ?? "").slice(0, 400),
      code: r.code,
      params: validateParams(r.params),
      features: Array.isArray(r.features) ? r.features.map((x) => String(x).slice(0, 120)).slice(0, 12) : [],
    };
  } catch {
    return null;
  }
}

function cleanValues(v: unknown, part: Part): Record<string, number> {
  const src = (v ?? {}) as Record<string, unknown>;
  return Object.fromEntries(
    part.params.map((s) => {
      const n = Number(src[s.key]);
      return [s.key, Number.isFinite(n) ? Math.min(s.max, Math.max(s.min, n)) : s.default];
    })
  );
}

function optNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function cleanBase(b: unknown): ImportedBase | null {
  const r = (b ?? null) as Record<string, unknown> | null;
  if (!r || typeof r.data !== "string" || r.data.length < 100 || r.data.length > 360000) return null;
  if (!/^[A-Za-z0-9+/=]+$/.test(r.data)) return null;
  return {
    name: String(r.name ?? "imported.step").slice(0, 120),
    data: r.data,
    context: String(r.context ?? "").slice(0, 4000),
  };
}

// Validates a saved design, whether it came from this browser or from the database
export function cleanSnapshot(s: unknown): Snapshot | null {
  try {
    const r = s as Record<string, unknown>;
    const first = typeof r?.first === "string" ? r.first.trim().slice(0, 1000) : "";
    const part = cleanPart(r?.part);
    if (!first || !part) return null;
    const versions: Version[] = [];
    const list = Array.isArray(r.versions) ? r.versions : [];
    for (const v of list.slice(-20)) {
      const vr = v as Record<string, unknown>;
      const vp = cleanPart(vr?.part);
      const id = optNumber(vr?.id);
      if (!vp || id === null) continue;
      versions.push({ id, label: String(vr.label ?? "").slice(0, 120), part: vp, values: cleanValues(vr.values, vp) });
    }
    return {
      first,
      part,
      values: cleanValues(r.values, part),
      versions,
      activeId: optNumber(r.activeId),
      versionSeq: optNumber(r.versionSeq) ?? versions.length,
      base: cleanBase(r.base),
    };
  } catch {
    return null;
  }
}

export function loadSession(): { snap: Snapshot; projectId: string | null } | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    const snap = cleanSnapshot(s?.snap);
    if (!snap) return null;
    const projectId = typeof s.projectId === "string" && /^[0-9a-f-]{36}$/i.test(s.projectId) ? s.projectId : null;
    return { snap, projectId };
  } catch {
    return null;
  }
}

export function saveSession(snap: Snapshot, projectId: string | null) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ snap, projectId }));
  } catch {
    /* storage full or blocked: ignore */
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}