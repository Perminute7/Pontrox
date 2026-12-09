"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { CadClient, validateParams, type Built } from "@/lib/cadClient";
import { DEFAULT_PRINTER, PRINTERS, type Bed } from "@/lib/printers";
import { saveBlob, saveBuffer, saveText, saveZip } from "@/lib/download";
import { to3mf, toObj } from "@/lib/exporters";
import { clearSession, loadSession, makeBase, saveSession, type Msg, type Part, type Snapshot, type Version } from "@/lib/session";
import { getSupabase, supabaseConfigured } from "@/lib/supabase";
import { useAuth } from "@/lib/useAuth";
import { createProject, loadProject, saveProject, summaryOf, titleFrom } from "@/lib/projects";
import { captureThumb } from "@/lib/thumb";
import type { Unit } from "@/lib/units";
import type { ViewName } from "@/lib/views";
import { AuthPanel, ProjectsModal, type SaveState } from "@/components/Account";
import {
  BedPicker,
  ChecksList,
  ExportMenu,
  ParamSliders,
  PartsList,
  Stepper,
  ViewBar,
  type Stage,
} from "@/components/ui";

const StlViewer = dynamic(() => import("@/components/StlViewer"), { ssr: false });

type Parsed = ReturnType<typeof parseReply>;
type Frame = { part: Part; values: Record<string, number> };

const LOGIN_REQUIRED = supabaseConfigured && process.env.NEXT_PUBLIC_REQUIRE_LOGIN !== "false";
const MAX_ATTEMPTS = 4;
const EXAMPLES = [
  "Box with a snap-on lid, 80 x 50 x 30 mm",
  "Wall bracket for a 25 mm pipe, holds 2 kg",
  "Cable clip for a 6 mm cable",
  "Gear with 20 teeth",
  "Wall hook that holds 2 kg",
  "Phone stand with adjustable angle",
];
const QUICK_CHANGES = ["Make it 20% smaller", "Make the walls thicker", "Round the corners", "Add two screw holes"];

function parseReply(text: string) {
  const s = text.indexOf("{");
  const e = text.lastIndexOf("}");
  if (s < 0 || e <= s) throw new Error("Reply was not valid JSON");
  const parsed = JSON.parse(text.slice(s, e + 1));
  const params = validateParams(parsed.params);
  const code = String(parsed.code ?? "");
  if (!code.trim()) throw new Error("The code is empty");
  const name = String(parsed.name ?? "part").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "part";
  return { name, notes: String(parsed.notes ?? "").slice(0, 400), params, code };
}

function abortError() {
  const e = new Error("Cancelled");
  e.name = "AbortError";
  return e;
}

export default function Home() {
  const auth = useAuth();
  const signedIn = !!auth.user;

  const cadRef = useRef<CadClient | null>(null);
  const buildSeq = useRef(0);
  const versionSeq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const creating = useRef(false);
  const createBlocked = useRef(false);
  const lastSaved = useRef("");
  const thumbPending = useRef(false);
  const hist = useRef<Frame[]>([]);
  const histIdx = useRef(-1);

  const [hydrated, setHydrated] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [generating, setGenerating] = useState(false);
  const [stage, setStage] = useState<Stage>("idle");
  const [status, setStatus] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState("");

  const [first, setFirst] = useState<string | null>(null);
  const [part, setPart] = useState<Part | null>(null);
  const [values, setValues] = useState<Record<string, number>>({});
  const [built, setBuilt] = useState<Built | null>(null);
  const [rebuilding, setRebuilding] = useState(false);
  const [versions, setVersions] = useState<Version[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [undoState, setUndoState] = useState({ undo: false, redo: false });

  const [projectId, setProjectId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [modalOpen, setModalOpen] = useState(false);
  const [usage, setUsage] = useState<{ used: number; limit: number } | null>(null);

  const [printerId, setPrinterId] = useState(DEFAULT_PRINTER);
  const [custom, setCustom] = useState<Bed>([220, 220, 250]);
  const [showBed, setShowBed] = useState(false);
  const [showEdges, setShowEdges] = useState(true);
  const [unit, setUnit] = useState<Unit>("mm");
  const [view, setView] = useState<ViewName>("Iso");
  const [viewNonce, setViewNonce] = useState(0);

  const bed: Bed = useMemo(() => {
    if (printerId === "custom") return custom;
    return (PRINTERS.find((p) => p.id === printerId) ?? PRINTERS[0]).bed;
  }, [printerId, custom]);
  const bedKey = bed.join("x");
  const refining = part !== null && first !== null;

  const snap: Snapshot | null = useMemo(
    () =>
      part && first
        ? { first, part, values, versions: versions.slice(-20), activeId, versionSeq: versionSeq.current }
        : null,
    [first, part, values, versions, activeId]
  );

  function cad() {
    if (!cadRef.current) cadRef.current = new CadClient();
    return cadRef.current;
  }

  // ---- Undo and redo ----
  function syncUndo() {
    setUndoState({ undo: histIdx.current > 0, redo: histIdx.current < hist.current.length - 1 });
  }
  function resetHistory(f: Frame | null) {
    hist.current = f ? [f] : [];
    histIdx.current = f ? 0 : -1;
    syncUndo();
  }
  function pushFrame(f: Frame) {
    hist.current = hist.current.slice(0, histIdx.current + 1);
    hist.current.push(f);
    if (hist.current.length > 60) hist.current.shift();
    histIdx.current = hist.current.length - 1;
    syncUndo();
  }
  function applyFrame(f: Frame) {
    setPart(f.part);
    setValues(f.values);
    syncUndo();
  }
  function undo() {
    if (histIdx.current <= 0) return;
    histIdx.current--;
    applyFrame(hist.current[histIdx.current]);
  }
  function redo() {
    if (histIdx.current >= hist.current.length - 1) return;
    histIdx.current++;
    applyFrame(hist.current[histIdx.current]);
  }

  // Record slider changes as undo steps once the user pauses
  useEffect(() => {
    if (!part) return;
    const t = setTimeout(() => {
      const top = hist.current[histIdx.current];
      if (!top) {
        resetHistory({ part, values });
        return;
      }
      if (top.part === part && JSON.stringify(top.values) === JSON.stringify(values)) return;
      pushFrame({ part, values });
    }, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [part, values]);

  // Ctrl+Z and Ctrl+Y (ignored while typing in a box)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (k === "y" || (k === "z" && e.shiftKey)) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Restore the printer choice and the last design from this browser
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("pontrox-printer") ?? "null");
      if (saved?.id && PRINTERS.some((p) => p.id === saved.id)) setPrinterId(saved.id);
      if (Array.isArray(saved?.custom) && saved.custom.length === 3) setCustom(saved.custom);
      if (saved?.unit === "in" || saved?.unit === "mm") setUnit(saved.unit);
    } catch {
      /* ignore */
    }
    const s = loadSession();
    if (s) {
      versionSeq.current = s.snap.versionSeq;
      setFirst(s.snap.first);
      setPart(s.snap.part);
      setValues(s.snap.values);
      setVersions(s.snap.versions);
      setActiveId(s.snap.activeId);
      setProjectId(s.projectId);
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("pontrox-printer", JSON.stringify({ id: printerId, custom, unit }));
    } catch {
      /* ignore */
    }
  }, [printerId, custom, unit]);

  // Local autosave after every change
  useEffect(() => {
    if (!hydrated) return;
    if (!snap) {
      clearSession();
      return;
    }
    saveSession(snap, projectId);
  }, [hydrated, snap, projectId]);

  // Signed in with a design on screen but no project yet: save it as a new project
  useEffect(() => {
    if (!hydrated || !signedIn || projectId || !snap) return;
    if (creating.current || createBlocked.current) return;
    const sb = getSupabase();
    if (!sb) return;
    creating.current = true;
    setSaveState("saving");
    createProject(sb, titleFrom(snap.first), snap, null, summaryOf(snap))
      .then((id) => {
        lastSaved.current = JSON.stringify(snap);
        thumbPending.current = true;
        setProjectId(id);
        setSaveState("saved");
      })
      .catch((e) => {
        createBlocked.current = true;
        setSaveState("error");
        setError(`Couldn't save to your account: ${(e as Error).message}`);
      })
      .finally(() => {
        creating.current = false;
      });
  }, [hydrated, signedIn, projectId, snap]);

  // Keep the saved project up to date (a short delay groups slider moves together)
  useEffect(() => {
    if (!hydrated || !signedIn || !projectId || !snap) return;
    const sb = getSupabase();
    if (!sb) return;
    const json = JSON.stringify(snap);
    if (json === lastSaved.current) return;
    setSaveState("saving");
    const t = setTimeout(() => {
      saveProject(sb, projectId, { state: snap, summary: summaryOf(snap) })
        .then(() => {
          lastSaved.current = json;
          setSaveState("saved");
        })
        .catch(() => setSaveState("error"));
    }, 1500);
    return () => clearTimeout(t);
  }, [hydrated, signedIn, projectId, snap]);

  // Take a preview picture for the project grid after a new design has been drawn
  useEffect(() => {
    if (!built || !thumbPending.current || !projectId || !signedIn) return;
    const sb = getSupabase();
    if (!sb) return;
    const t = setTimeout(() => {
      const thumb = captureThumb();
      thumbPending.current = false;
      if (thumb) saveProject(sb, projectId, { thumb }).catch(() => {});
    }, 1200);
    return () => clearTimeout(t);
  }, [built, projectId, signedIn]);

  // Show today's credits when someone signs in
  useEffect(() => {
    if (!signedIn) {
      setUsage(null);
      return;
    }
    let alive = true;
    auth
      .getToken()
      .then((token) => (token ? fetch("/api/usage", { headers: { Authorization: `Bearer ${token}` } }) : null))
      .then((r) => (r && r.ok ? r.json() : null))
      .then((j) => {
        if (alive && j && typeof j.used === "number") setUsage({ used: j.used, limit: j.limit });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.user?.id]);

  // Load the CAD engine while the user is still typing
  useEffect(() => {
    cad().warmup().catch(() => {});
    return () => {
      cadRef.current?.dispose();
      cadRef.current = null;
    };
  }, []);

  // Asks the AI, checks the result in the browser, retries with feedback (stronger model from try 3)
  async function runDesign(history: Msg[], signal: AbortSignal, forceStrong: boolean) {
    const addLog = (l: string) => setLog((x) => [...x, l]);
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      if (signal.aborted) throw abortError();
      const tier = forceStrong || attempt > 2 ? "strong" : "fast";
      setStage("design");
      setStatus(
        `Designing, try ${attempt} of ${MAX_ATTEMPTS}${tier === "strong" ? " (stronger model, this can take a minute)" : ""}...`
      );
      const token = await auth.getToken();
      if (LOGIN_REQUIRED && !token) throw new Error("Please sign in to generate designs.");
      const res = await fetch("/api/design", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ history, tier }),
        signal,
      });
      const raw = await res.text();
      let j: { text?: string; error?: string; usage?: { used: number; limit: number } };
      try {
        j = JSON.parse(raw);
      } catch {
        throw new Error("The connection dropped before the answer arrived. Please try again.");
      }
      if (j.usage) setUsage(j.usage);
      if (!res.ok || !j.text) throw new Error(j.error ?? "The AI service failed");
      const reply = j.text;

      try {
        const parsed = parseReply(reply);
        setStage("check");
        setStatus(`Checking every slider position (try ${attempt})...`);
        await cad().validate(parsed.code, parsed.params, bed);
        if (signal.aborted) throw abortError();
        addLog(`Try ${attempt} (${tier} model): passed all checks`);
        return parsed;
      } catch (err) {
        if (signal.aborted) throw abortError();
        const msg = (err as Error).message;
        addLog(`Try ${attempt} (${tier} model) failed: ${msg.slice(0, 160)}`);
        history.push(
          { role: "model", text: reply },
          { role: "user", text: `That attempt failed: ${msg}\nFix it and return the full JSON again.` }
        );
      }
    }
    throw new Error("Could not build that. Try describing it more simply.");
  }

  function applyDesign(parsed: Parsed, firstPrompt: string, label: string) {
    const p: Part = { name: parsed.name, notes: parsed.notes, code: parsed.code, params: parsed.params };
    const v = Object.fromEntries(parsed.params.map((s) => [s.key, s.default]));
    const id = ++versionSeq.current;
    setBuilt(null);
    setPart(p);
    setValues(v);
    setFirst(firstPrompt);
    setVersions((list) => [...list, { id, label, part: p, values: v }]);
    setActiveId(id);
    pushFrame({ part: p, values: v });
    setViewNonce((n) => n + 1);
    thumbPending.current = true;
  }

  function refineText(change: string) {
    const current = Object.entries(values)
      .map(([k, v]) => `${k} = ${v}`)
      .join(", ");
    return (
      `Change request for the design above: ${change}\n` +
      `The user's sliders are currently set to: ${current}. Use these as the new defaults unless the change request says otherwise (keep every default inside its range).\n` +
      `Return the complete updated JSON (all params and the full code). Keep everything the user did not mention unchanged.`
    );
  }

  async function submit(forceStrong = false) {
    const text = prompt.trim();
    if (!text || generating) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setGenerating(true);
    setError("");
    setLog([]);
    try {
      const firstPrompt = refining && first ? first : text;
      const history: Msg[] =
        refining && part && first
          ? [...makeBase(first, part), { role: "user", text: refineText(text) }]
          : [{ role: "user", text }];
      const parsed = await runDesign(history, ctrl.signal, forceStrong);
      applyDesign(parsed, firstPrompt, text);
      setStage("done");
      setPrompt("");
    } catch (e) {
      const err = e as Error;
      setError(err.name === "AbortError" ? "Cancelled." : err.message);
      setStage("idle");
    } finally {
      abortRef.current = null;
      setGenerating(false);
      setStatus("");
    }
  }

  function newDesign() {
    setPart(null);
    setFirst(null);
    setBuilt(null);
    setVersions([]);
    setActiveId(null);
    setProjectId(null);
    setSaveState("idle");
    createBlocked.current = false;
    lastSaved.current = "";
    resetHistory(null);
    setLog([]);
    setError("");
    setStage("idle");
    setPrompt("");
  }

  function restore(v: Version) {
    setBuilt(null);
    setPart(v.part);
    setValues(v.values);
    setActiveId(v.id);
    pushFrame({ part: v.part, values: v.values });
    setViewNonce((n) => n + 1);
    thumbPending.current = true;
  }

  async function openProject(id: string) {
    const sb = getSupabase();
    if (!sb) return;
    try {
      const { state } = await loadProject(sb, id);
      versionSeq.current = state.versionSeq;
      lastSaved.current = JSON.stringify(state);
      thumbPending.current = true;
      createBlocked.current = false;
      setBuilt(null);
      setFirst(state.first);
      setPart(state.part);
      setValues(state.values);
      setVersions(state.versions);
      setActiveId(state.activeId);
      setProjectId(id);
      setSaveState("saved");
      resetHistory({ part: state.part, values: state.values });
      setViewNonce((n) => n + 1);
      setLog([]);
      setError("");
      setStage("idle");
      setPrompt("");
      setModalOpen(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleSignOut() {
    await auth.signOut();
    clearSession();
    newDesign();
    setUsage(null);
  }

  // Rebuild shortly after a slider (or the printer) changes
  useEffect(() => {
    if (!part) return;
    const mine = ++buildSeq.current;
    const timer = setTimeout(async () => {
      setRebuilding(true);
      try {
        const r = await cad().build(part.code, values, bed);
        if (mine !== buildSeq.current) return;
        setBuilt(r);
        setError("");
      } catch (e) {
        if (mine === buildSeq.current) setError((e as Error).message);
      } finally {
        if (mine === buildSeq.current) setRebuilding(false);
      }
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [part, values, bedKey]);

  // ---- Exports ----
  async function exportAs(fmt: "step" | "stl" | "3mf" | "obj" | "zip") {
    if (!part || !built) return;
    const base = part.name;
    const parts = built.parts;
    try {
      if (fmt === "step" || fmt === "stl") {
        if (parts.length === 1) saveBuffer(parts[0][fmt], `${base}.${fmt}`);
        else {
          await saveZip(
            Object.fromEntries(parts.map((p) => [`${base}-${p.name}.${fmt}`, p[fmt]])),
            `${base}-${fmt}.zip`
          );
        }
      } else if (fmt === "3mf") {
        saveBlob(await to3mf(parts), `${base}.3mf`);
      } else if (fmt === "obj") {
        saveText(toObj(parts), `${base}.obj`);
      } else {
        const files: Record<string, ArrayBuffer | string> = {};
        for (const p of parts) {
          files[`${base}-${p.name}.step`] = p.step;
          files[`${base}-${p.name}.stl`] = p.stl;
        }
        files[`${base}.3mf`] = await (await to3mf(parts)).arrayBuffer();
        files[`${base}.obj`] = toObj(parts);
        files[`${base}-recipe.json`] = JSON.stringify(
          { name: part.name, notes: part.notes, params: part.params, values, code: part.code },
          null,
          2
        );
        await saveZip(files, `${base}.zip`);
      }
    } catch (e) {
      setError(`Export failed: ${(e as Error).message}`);
    }
  }

  const allPass = !!built && built.checks.length > 0 && built.checks.every((c) => c.status === "pass");
  const needSignIn = LOGIN_REQUIRED && !signedIn;
  const statusText = signedIn
    ? { idle: "", saving: "Saving...", saved: "Saved", error: "Couldn't save" }[saveState]
    : part
      ? "Saved on this device"
      : "";

  return (
    <div className="flex h-screen flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-line bg-card px-4 py-2">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-ink font-bold text-gold">P</div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{part ? part.name.replace(/_/g, " ") : "Pontrox"}</p>
          <p className="font-mono text-[10px] uppercase tracking-widest text-ink-soft">
            {part ? "Editable · parametric" : "Maker workspace"}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {statusText && <span className="hidden text-xs text-ink-soft sm:inline">{statusText}</span>}
          <button
            onClick={undo}
            disabled={!undoState.undo}
            title="Undo (Ctrl+Z)"
            className="rounded-lg border border-line bg-white px-3 py-2 text-sm disabled:opacity-35"
          >
            ↶
          </button>
          <button
            onClick={redo}
            disabled={!undoState.redo}
            title="Redo (Ctrl+Y)"
            className="rounded-lg border border-line bg-white px-3 py-2 text-sm disabled:opacity-35"
          >
            ↷
          </button>
          {signedIn && (
            <button onClick={() => setModalOpen(true)} className="rounded-lg border border-line bg-white px-3 py-2 text-sm">
              Projects
            </button>
          )}
          <ExportMenu
            disabled={!built}
            onStep={() => exportAs("step")}
            onStl={() => exportAs("stl")}
            on3mf={() => exportAs("3mf")}
            onObj={() => exportAs("obj")}
            onZip={() => exportAs("zip")}
          />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="flex w-full flex-col gap-3 overflow-y-auto border-b border-line bg-cream p-4 md:w-[24rem] md:shrink-0 md:border-b-0 md:border-r [&>*]:shrink-0">
          <AuthPanel auth={auth} usage={usage} saveState={saveState} onSignOut={handleSignOut} />

          <label className="font-mono text-[11px] uppercase tracking-widest text-ink-soft" htmlFor="prompt">
            {refining ? "Describe a change" : "What do you want to make?"}
          </label>
          <textarea
            id="prompt"
            className="h-24 rounded-lg border border-line bg-white p-2 text-sm"
            placeholder={
              refining
                ? "e.g. Make the lid fit tighter and add two screw holes"
                : "e.g. A box with a snap-on lid, 80 x 50 x 30 mm"
            }
            maxLength={refining ? 500 : 1000}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !needSignIn) submit();
            }}
          />
          <div className="flex gap-2">
            {generating ? (
              <button
                onClick={() => abortRef.current?.abort()}
                className="flex-1 rounded-lg border border-red-500 px-3 py-2 text-red-600"
              >
                Cancel
              </button>
            ) : (
              <button
                onClick={() => submit()}
                disabled={!prompt.trim() || needSignIn}
                className="flex-1 rounded-lg bg-ink px-3 py-2 font-medium text-white disabled:opacity-45"
              >
                {needSignIn ? "Sign in to generate" : refining ? "Apply change" : "Start a part"}
              </button>
            )}
            {refining && (
              <button
                onClick={newDesign}
                disabled={generating}
                className="rounded-lg border border-line bg-white px-3 py-2 text-sm disabled:opacity-50"
              >
                New design
              </button>
            )}
          </div>
          <p className="text-xs text-ink-soft">Tip: press Ctrl+Enter to send.</p>

          {!part && !generating && (
            <div className="flex flex-col gap-2">
              <p className="font-mono text-[11px] uppercase tracking-widest text-ink-soft">Start from a known shape</p>
              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    onClick={() => setPrompt(ex)}
                    className="rounded-full border border-line bg-card px-3 py-1 text-xs hover:bg-white"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          )}
          {part && !generating && (
            <div className="flex flex-col gap-2">
              <p className="font-mono text-[11px] uppercase tracking-widest text-ink-soft">Quick changes</p>
              <div className="flex flex-wrap gap-2">
                {QUICK_CHANGES.map((q) => (
                  <button
                    key={q}
                    onClick={() => setPrompt(q)}
                    className="rounded-full border border-line bg-card px-3 py-1 text-xs hover:bg-white"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          <Stepper stage={stage} />
          {status && <p className="text-sm">{status}</p>}
          {log.length > 0 && (
            <details>
              <summary className="cursor-pointer text-xs text-ink-soft">What happened ({log.length})</summary>
              <ul className="mt-1 space-y-1 text-xs text-ink-soft">
                {log.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </details>
          )}
          {error && (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-red-600">{error}</p>
              {!generating && prompt.trim() && !needSignIn && error !== "Cancelled." && (
                <button onClick={() => submit(true)} className="rounded-lg border border-line bg-white px-3 py-1 text-sm">
                  Try again with the stronger model
                </button>
              )}
            </div>
          )}

          {part && (
            <>
              <hr className="border-line" />
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">{part.name.replace(/_/g, " ")}</h2>
                {allPass && (
                  <span className="rounded-full bg-teal/15 px-2 py-0.5 text-xs font-medium text-teal">Passed print checks</span>
                )}
              </div>
              {part.notes && <p className="text-sm text-ink-soft">{part.notes}</p>}
              <ParamSliders
                specs={part.params}
                values={values}
                unit={unit}
                onChange={(k, v) => setValues((x) => ({ ...x, [k]: v }))}
                onReset={() => setValues(Object.fromEntries(part.params.map((s) => [s.key, s.default])))}
              />
              <p className="min-h-5 text-sm text-ink-soft">{rebuilding ? "Rebuilding..." : ""}</p>

              {first && (
                <div className="rounded-lg border border-line bg-card p-3">
                  <p className="font-mono text-[11px] uppercase tracking-widest text-ink-soft">Source description</p>
                  <p className="mt-1 text-sm">&ldquo;{first}&rdquo;</p>
                </div>
              )}

              {versions.length > 1 && (
                <div className="flex flex-col gap-1">
                  <h3 className="font-mono text-[11px] uppercase tracking-widest text-ink-soft">Versions</h3>
                  {versions.map((v, i) => (
                    <button
                      key={v.id}
                      onClick={() => restore(v)}
                      className={`rounded-lg border bg-card px-2 py-1 text-left text-xs ${v.id === activeId ? "border-teal" : "border-line"}`}
                    >
                      {i + 1}. {v.label.slice(0, 60)}
                    </button>
                  ))}
                </div>
              )}

              <details>
                <summary className="cursor-pointer text-xs text-ink-soft">Show the design code</summary>
                <pre className="mt-1 max-h-64 overflow-auto rounded-lg border border-line bg-card p-2 text-xs">{part.code}</pre>
              </details>
            </>
          )}
        </aside>

        <section className="flex min-h-0 flex-1 flex-col">
          <BedPicker
            printerId={printerId}
            custom={custom}
            showBed={showBed}
            showEdges={showEdges}
            unit={unit}
            onPrinter={setPrinterId}
            onCustom={setCustom}
            onShowBed={setShowBed}
            onShowEdges={setShowEdges}
            onUnit={setUnit}
          />
          <div className="relative min-h-[300px] flex-1">
            <div id="viewer" className="grid-bg absolute inset-0">
              <StlViewer
                data={built ? built.parts.map((p) => p.stl) : null}
                bed={showBed ? { w: bed[0], d: bed[1] } : null}
                edges={showEdges}
                view={view}
                nonce={viewNonce}
              />
            </div>
            {!part && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                <p className="font-mono text-[11px] uppercase tracking-widest text-teal">Ideas into objects</p>
                <p className="mt-2 text-3xl font-bold md:text-5xl">
                  Build the thing
                  <br />
                  <span className="text-teal">you have in mind.</span>
                </p>
                <p className="mt-3 max-w-md text-sm text-ink-soft">
                  Describe a part. Pontrox checks it across every slider position and gives you a real, editable 3D model.
                </p>
              </div>
            )}
            {built && (
              <div className="absolute bottom-3 left-3">
                <ViewBar
                  view={view}
                  onView={(v) => {
                    setView(v);
                    setViewNonce((n) => n + 1);
                  }}
                />
              </div>
            )}
            <p className="pointer-events-none absolute bottom-3 right-3 max-w-[16rem] text-right text-[11px] text-ink-soft">
              Geometry needs engineering review before manufacture.
            </p>
          </div>
          {part && (
            <div className="grid max-h-72 shrink-0 gap-4 overflow-y-auto border-t border-line bg-cream p-3 md:grid-cols-2">
              <PartsList parts={built?.parts ?? []} baseName={part.name} unit={unit} onSave={saveBuffer} />
              <ChecksList checks={built?.checks ?? []} />
            </div>
          )}
        </section>
      </div>

      {modalOpen && (
        <ProjectsModal
          currentId={projectId}
          onClose={() => setModalOpen(false)}
          onOpen={openProject}
          onNew={() => {
            newDesign();
            setModalOpen(false);
          }}
          onDeleted={(id) => {
            if (id === projectId) newDesign();
          }}
        />
      )}
    </div>
  );
}