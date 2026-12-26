"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { CadClient, validateParams, type Built, type Spec } from "@/lib/cadClient";
import { DEFAULT_PRINTER, PRINTERS, type Bed } from "@/lib/printers";
import { saveBlob, saveBuffer, saveText, saveZip } from "@/lib/download";
import { to3mf, toObj } from "@/lib/exporters";
import {
  clearSession,
  loadSession,
  makeBase,
  saveSession,
  type ImportedBase,
  type Msg,
  type Part,
  type Snapshot,
  type Version,
} from "@/lib/session";
import { getSupabase, supabaseConfigured } from "@/lib/supabase";
import { useAuth } from "@/lib/useAuth";
import { createProject, loadProject, saveProject, summaryOf, titleFrom } from "@/lib/projects";
import { captureThumb } from "@/lib/thumb";
import { composeText, fetchQuestions, type Question } from "@/lib/clarify";
import { buildDrawing, printSvg } from "@/lib/drawing";
import type { Unit } from "@/lib/units";
import type { ViewName } from "@/lib/views";
import { TEMPLATES } from "@/cad/templates.mjs";
import { AuthPanel, type SaveState } from "@/components/Account";
import { ClarifyPanel } from "@/components/Clarify";
import { DesignChat } from "@/components/DesignChat";
import { ExportMenuPlus, type ExportFmt } from "@/components/ExportMenuPlus";
import { ImportPanel, type ImportInfo } from "@/components/ImportPanel";
import { PaperPanel } from "@/components/PaperPanel";
import { PlannerPanel } from "@/components/PlannerPanel";
import { ProjectGrid } from "@/components/ProjectGrid";
import { BedPicker, ChecksList, ParamSliders, PartsList, Stepper, ViewBar, type Stage } from "@/components/ui";

const StlViewer = dynamic(() => import("@/components/StlViewer"), { ssr: false });

type Frame = { part: Part; values: Record<string, number> };
type Clar = { original: string; questions: Question[]; answers: Record<string, string> };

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
  const features: string[] = Array.isArray(parsed.features)
    ? parsed.features.map((x: unknown) => String(x).trim().slice(0, 120)).filter(Boolean).slice(0, 12)
    : [];
  return { name, notes: String(parsed.notes ?? "").slice(0, 400), params, code, features };
}

function abortError() {
  const e = new Error("Cancelled");
  e.name = "AbortError";
  return e;
}

export default function PontroxApp() {
  const auth = useAuth();
  const signedIn = !!auth.user;
  const needSignIn = LOGIN_REQUIRED && !signedIn;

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
  const heroRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const [hydrated, setHydrated] = useState(false);
  const [home, setHome] = useState(true);
  const [prompt, setPrompt] = useState("");
  const [generating, setGenerating] = useState(false);
  const [clarifying, setClarifying] = useState(false);
  const [tool, setTool] = useState<"chat" | "paper" | "import" | "plan" | null>(null);
  const [importedBase, setImportedBase] = useState<ImportedBase | null>(null);
  const [clar, setClar] = useState<Clar | null>(null);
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
        ? { first, part, values, versions: versions.slice(-20), activeId, versionSeq: versionSeq.current, base: importedBase }
        : null,
    [first, part, values, versions, activeId, importedBase]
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
      setImportedBase(s.snap.base ?? null);
      setPart(s.snap.part);
      setValues(s.snap.values);
      setVersions(s.snap.versions);
      setActiveId(s.snap.activeId);
      setProjectId(s.projectId);
      resetHistory({ part: s.snap.part, values: s.snap.values });
      setHome(false);
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    if (!built || !thumbPending.current || !projectId || !signedIn || home) return;
    const sb = getSupabase();
    if (!sb) return;
    const t = setTimeout(() => {
      const thumb = captureThumb();
      thumbPending.current = false;
      if (thumb) saveProject(sb, projectId, { thumb }).catch(() => {});
    }, 1200);
    return () => clearTimeout(t);
  }, [built, projectId, signedIn, home]);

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
      let j: { text?: string; error?: string; usage?: { used: number; limit: number } | null };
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
        await cad().validate(parsed.code, parsed.params, bed, importedBase?.data ?? null);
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

  function applyDesign(
    parsed: { name: string; notes: string; params: Spec[]; code: string; features?: string[] },
    firstPrompt: string,
    label: string
  ) {
    const p: Part = {
      name: parsed.name,
      notes: parsed.notes,
      code: parsed.code,
      params: parsed.params,
      features: parsed.features ?? [],
    };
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
    setHome(false);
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

  async function submit(forceStrong = false, fresh = false, textOverride?: string) {
    const text = (textOverride ?? prompt).trim();
    if (!text || generating) return;
    const isRefine = !fresh && refining;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setGenerating(true);
    setError("");
    setLog([]);
    try {
      const firstPrompt = isRefine && first ? first : text;
      const history: Msg[] =
        isRefine && part && first
          ? [
              ...makeBase(importedBase ? `${first}\n\n${importedBase.context}` : first, part),
              { role: "user", text: refineText(text) },
            ]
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
    setImportedBase(null);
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
    setClar(null);
    setClarifying(false);
  }

  // Start a brand-new design from the home screen. Short requests are checked first
  // in case an important detail is missing.
  async function startFromHome(strong = false) {
    const text = prompt.trim();
    if (!text || generating || clarifying || needSignIn) return;
    newDesign();
    setPrompt(text);
    if (!strong && text.length <= 400) {
      setClarifying(true);
      const token = await auth.getToken();
      const questions = await fetchQuestions(text, token);
      setClarifying(false);
      if (questions.length > 0) {
        setClar({ original: text, questions, answers: {} });
        return;
      }
    }
    await submit(strong, true);
  }

  async function continueWithAnswers(skip = false) {
    if (!clar) return;
    const text = skip ? clar.original : composeText(clar.original, clar.questions, clar.answers);
    setClar(null);
    setPrompt(text);
    await submit(false, true, text);
  }

  function focusHero() {
    scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => heroRef.current?.focus(), 300);
  }

  function startNew() {
    newDesign();
    setHome(true);
    focusHero();
  }

  function pickExample(ex: string) {
    setClar(null);
    setPrompt(ex);
    focusHero();
  }

  // Opens a STEP file the user wants to continue working on
  function openImported(info: ImportInfo) {
    setTool(null);
    newDesign();
    const params: Spec[] = [
      { key: "rot_x", label: "Rotate about X (angle)", min: -180, max: 180, step: 15, default: 0 },
      { key: "rot_y", label: "Rotate about Y (angle)", min: -180, max: 180, step: 15, default: 0 },
      { key: "rot_z", label: "Rotate about Z (angle)", min: -180, max: 180, step: 15, default: 0 },
    ];
    const code =
      "let part = imported;\n" +
      "if (p.rot_x) part = part.rotate(p.rot_x, [0, 0, 0], [1, 0, 0]);\n" +
      "if (p.rot_y) part = part.rotate(p.rot_y, [0, 0, 0], [0, 1, 0]);\n" +
      "if (p.rot_z) part = part.rotate(p.rot_z, [0, 0, 0], [0, 0, 1]);\n" +
      "return { part };";
    setImportedBase({ name: info.fileName, data: info.data, context: info.context });
    applyDesign(
      {
        name: info.fileName.replace(/\.(step|stp)$/i, "").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 40) || "imported_part",
        notes: "Imported from a STEP file. Rotate it for printing, or describe what to add in the box on the left.",
        params,
        code,
        features: ["Imported solid from a STEP file (original feature history is not available)"],
      },
      `Imported: ${info.fileName}`,
      `Imported ${info.fileName}`
    );
  }

  // Starts a new design from a brief written in the chat or taken from a paper
  async function generateFromBrief(text: string) {
    setTool(null);
    const t = text.trim().slice(0, 1000);
    if (!t || generating || needSignIn) return;
    newDesign();
    setPrompt(t);
    await submit(false, true, t);
  }

  // Opens a ready-made template: no AI call and no credits. It is still checked first.
  async function openTemplate(id: string) {
    const t = TEMPLATES.find((x) => x.id === id);
    if (!t || generating) return;
    setError("");
    setLog([]);
    setGenerating(true);
    setStage("check");
    setStatus(`Checking the ${t.title} template...`);
    try {
      const params = validateParams(t.params);
      await cad().validate(t.code, params, bed);
      newDesign();
      applyDesign({ name: t.name, notes: t.notes, params, code: t.code }, `Template: ${t.title}`, `Template: ${t.title}`);
      setStage("done");
    } catch (e) {
      setError(`This template didn't pass its checks: ${(e as Error).message}`);
      setStage("idle");
    } finally {
      setGenerating(false);
      setStatus("");
    }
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
      setImportedBase(state.base ?? null);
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
      setHome(false);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleSignOut() {
    await auth.signOut();
    clearSession();
    newDesign();
    setHome(true);
    setUsage(null);
  }

  // Rebuild shortly after a slider (or the printer) changes
  useEffect(() => {
    if (!part) return;
    const mine = ++buildSeq.current;
    const timer = setTimeout(async () => {
      setRebuilding(true);
      try {
        const r = await cad().build(part.code, values, bed, importedBase?.data ?? null);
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
  }, [part, values, bedKey, importedBase]);

  // ---- Exports ----
  async function exportAs(fmt: ExportFmt) {
    if (!part || !built) return;
    const base = part.name;
    const parts = built.parts;
    try {
      if (fmt === "svg" || fmt === "dxf" || fmt === "pdf") {
        const title = part.name.replace(/_/g, " ");
        const d = buildDrawing(
          parts.map((p) => p.stl),
          { title, unit }
        );
        if (fmt === "svg") saveText(d.svg, `${base}-drawing.svg`);
        else if (fmt === "dxf") saveText(d.dxf, `${base}-drawing.dxf`);
        else printSvg(d.svg, title);
        return;
      }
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
  const statusText = signedIn
    ? { idle: "", saving: "Saving...", saved: "Saved", error: "Couldn't save" }[saveState]
    : part
      ? "Saved on this device"
      : "";

  if (!hydrated) return <div className="h-screen bg-deep" />;

  // ================= HOME =================
  if (home) {
    return (
      <div ref={scrollRef} className="h-screen overflow-y-auto bg-cream text-ink">
        <section className="relative overflow-hidden bg-deep text-cream">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-24 -top-24 h-[34rem] w-[34rem] rounded-full border border-white/10"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute right-16 top-24 h-[22rem] w-[22rem] rounded-full border border-white/10"
          />

          <header className="relative mx-auto flex max-w-6xl items-center gap-3 border-b border-white/10 px-6 py-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal/25 text-lg font-bold text-gold">P</div>
            <div>
              <p className="text-sm font-bold tracking-[0.2em]">PONTROX</p>
              <p className="font-mono text-[10px] uppercase tracking-widest text-white/60">Maker workspace</p>
            </div>
            {signedIn && (
              <div className="ml-auto flex items-center gap-3 text-xs text-white/70">
                <span className="hidden sm:inline">{auth.user?.email}</span>
                {usage && (
                  <span className="font-mono">
                    {usage.used}/{usage.limit} credits
                  </span>
                )}
                <button onClick={handleSignOut} className="underline">
                  Sign out
                </button>
              </div>
            )}
          </header>

          <div className="relative mx-auto grid max-w-6xl gap-10 px-6 py-14 md:grid-cols-[1.25fr_0.75fr] md:py-20">
            <div>
              <p className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-widest text-gold">
                <span className="inline-block h-px w-10 bg-gold" />
                Ideas into objects
              </p>
              <h1 className="mt-5 text-5xl font-bold leading-[1.05] tracking-tight md:text-6xl">
                Build the thing
                <span className="block text-gold">you have in mind.</span>
              </h1>
              <p className="mt-5 max-w-md text-base text-white/75">
                Describe a part. Shape a real, editable 3D model. No CAD experience required.
              </p>

              <div className="mt-8 max-w-xl rounded-2xl bg-cream p-4 text-ink shadow-2xl">
                <textarea
                  ref={heroRef}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) startFromHome();
                  }}
                  disabled={clarifying || !!clar}
                  maxLength={1000}
                  placeholder="Try “a wall bracket for a 25 mm pipe, holds 2 kg”"
                  className="h-24 w-full resize-none bg-transparent text-base text-ink outline-none placeholder:text-ink-soft disabled:opacity-60"
                />
                <div className="mt-2 flex items-center justify-between gap-3">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-ink-soft">
                    AI design · checked across every slider
                  </span>
                  {generating ? (
                    <button
                      onClick={() => abortRef.current?.abort()}
                      className="rounded-xl border border-red-500 px-5 py-2.5 text-sm font-medium text-red-600"
                    >
                      Cancel
                    </button>
                  ) : (
                    <button
                      onClick={() => startFromHome()}
                      disabled={!prompt.trim() || needSignIn || clarifying || !!clar}
                      className="rounded-xl bg-teal px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {needSignIn ? "Sign in to start" : clarifying ? "Checking..." : "Start a part"}
                    </button>
                  )}
                </div>

                {clarifying && <p className="mt-3 border-t border-line pt-3 text-sm text-ink-soft">Checking your request...</p>}

                {clar && (
                  <ClarifyPanel
                    questions={clar.questions}
                    answers={clar.answers}
                    onAnswer={(id, v) => setClar((c) => (c ? { ...c, answers: { ...c.answers, [id]: v } } : c))}
                    onContinue={() => continueWithAnswers(false)}
                    onSkip={() => continueWithAnswers(true)}
                    onBack={() => setClar(null)}
                  />
                )}

                {(generating || error) && (
                  <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
                    {generating && <Stepper stage={stage} />}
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
                          <button
                            onClick={() => startFromHome(true)}
                            className="rounded-lg border border-line bg-white px-3 py-1 text-sm"
                          >
                            Try again with the stronger model
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-4 flex max-w-xl flex-wrap gap-2">
                {(
                  [
                    ["chat", "💬 Talk it through first"],
                    ["paper", "📄 Start from a paper or photo"],
                    ["import", "📂 Continue an existing design"],
                    ["plan", "🧩 Plan a bigger build"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setTool(key)}
                    disabled={generating || needSignIn}
                    className="rounded-xl border border-white/25 px-4 py-2 text-sm font-medium text-cream hover:bg-white/10 disabled:opacity-50"
                  >
                    {label}
                  </button>
                ))}
              </div>

              {part && (
                <button onClick={() => setHome(false)} className="mt-4 text-sm font-medium text-gold underline">
                  Continue editing “{part.name.replace(/_/g, " ")}” →
                </button>
              )}

              {!signedIn && (
                <div className="mt-6 max-w-xl text-ink">
                  <AuthPanel auth={auth} usage={usage} saveState={saveState} onSignOut={handleSignOut} />
                </div>
              )}
            </div>

            <div className="relative hidden md:block">
              <div className="absolute right-0 top-8 w-72 rounded-2xl border border-white/15 bg-white/5 p-5">
                <p className="font-mono text-[10px] uppercase tracking-widest text-[#7fd9c1]">Preview 01</p>
                <p className="mt-2 text-lg font-semibold">From words to geometry</p>
                <ul className="mt-3 space-y-1.5 text-sm text-white/75">
                  <li>✓ Real, editable CAD files</li>
                  <li>✓ A slider for every dimension</li>
                  <li>✓ Checked across the whole range</li>
                  <li>✓ STEP, STL, 3MF and OBJ export</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        <main className="mx-auto max-w-6xl px-6 py-12">
          {signedIn ? (
            <ProjectGrid
              currentId={projectId}
              onOpen={openProject}
              onNew={startNew}
              onDeleted={(id) => {
                if (id === projectId) newDesign();
              }}
            />
          ) : (
            <div className="rounded-xl border border-line bg-card p-6">
              <p className="font-mono text-[11px] uppercase tracking-widest text-teal">Your workspace</p>
              <h2 className="mt-1 text-2xl font-bold">Projects</h2>
              <p className="mt-2 text-sm text-ink-soft">Sign in to save your designs and reopen them here.</p>
            </div>
          )}

          <section className="mt-14">
            <p className="font-mono text-[11px] uppercase tracking-widest text-teal">Ready-made · instant · no credits</p>
            <h3 className="mt-1 text-xl font-bold">Start from a template</h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 md:grid-cols-3">
              {TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  onClick={() => openTemplate(t.id)}
                  disabled={generating}
                  className="flex flex-col gap-2 rounded-xl border border-line bg-card p-4 text-left hover:border-teal disabled:opacity-60"
                >
                  <span className="font-semibold">{t.title}</span>
                  <span className="text-sm text-ink-soft">{t.blurb}</span>
                  <span className="flex flex-wrap gap-1">
                    {t.params.slice(0, 3).map((s) => (
                      <span key={s.key} className="rounded bg-cream px-2 py-0.5 font-mono text-[10px] text-ink-soft">
                        {s.label} {s.default}
                      </span>
                    ))}
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section className="mt-14">
            <p className="font-mono text-[11px] uppercase tracking-widest text-ink-soft">Quick start</p>
            <h3 className="mt-1 text-xl font-bold">Start from a known shape</h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 md:grid-cols-3">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  onClick={() => pickExample(ex)}
                  className="rounded-xl border border-line bg-card p-4 text-left text-sm hover:border-teal"
                >
                  {ex}
                </button>
              ))}
            </div>
          </section>

          <footer className="mt-14 flex flex-wrap items-center gap-4 border-t border-line pt-4 text-xs text-ink-soft">
            <span>Geometry needs engineering review before manufacture.</span>
            <Link href="/terms" className="underline">
              Terms
            </Link>
            <Link href="/privacy" className="underline">
              Privacy
            </Link>
            <a href="mailto:YOUR-EMAIL@example.com?subject=Pontrox%20feedback" className="underline">
              Send feedback
            </a>
          </footer>
        </main>

        {tool === "chat" && (
          <DesignChat
            initial={prompt}
            getToken={auth.getToken}
            disabled={generating || needSignIn}
            onGenerate={generateFromBrief}
            onClose={() => setTool(null)}
          />
        )}
        {tool === "paper" && (
          <PaperPanel
            getToken={auth.getToken}
            disabled={generating || needSignIn}
            onGenerate={generateFromBrief}
            onUsage={setUsage}
            onClose={() => setTool(null)}
          />
        )}
        {tool === "import" && <ImportPanel getCad={cad} onImported={openImported} onClose={() => setTool(null)} />}
        {tool === "plan" && (
          <PlannerPanel
            getToken={auth.getToken}
            disabled={generating || needSignIn}
            onGenerate={generateFromBrief}
            onUsage={setUsage}
            onClose={() => setTool(null)}
          />
        )}
      </div>
    );
  }

  // ================= WORKSPACE =================
  return (
    <div className="flex h-screen flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-line bg-card px-4 py-2">
        <button
          onClick={() => setHome(true)}
          className="rounded-lg border border-line bg-white px-3 py-2 text-sm hover:bg-cream"
        >
          ← Home
        </button>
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
          <ExportMenuPlus disabled={!built} onExport={exportAs} />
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
                onClick={startNew}
                disabled={generating}
                className="rounded-lg border border-line bg-white px-3 py-2 text-sm disabled:opacity-50"
              >
                New design
              </button>
            )}
          </div>
          <p className="text-xs text-ink-soft">Tip: press Ctrl+Enter to send.</p>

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
              {part.features && part.features.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-xs text-ink-soft">How it&apos;s built (the AI&apos;s description)</summary>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-xs">
                    {part.features.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ol>
                </details>
              )}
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
                  <p className="mt-1 whitespace-pre-line text-sm">&ldquo;{first}&rdquo;</p>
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
    </div>
  );
}