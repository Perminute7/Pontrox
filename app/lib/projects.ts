import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanSnapshot, type Snapshot } from "./session";

export type ProjectRow = { id: string; name: string; thumb: string | null; updated_at: string };

export function titleFrom(first: string) {
  return first.replace(/\s+/g, " ").trim().slice(0, 60) || "Untitled design";
}

export async function listProjects(sb: SupabaseClient): Promise<ProjectRow[]> {
  const { data, error } = await sb
    .from("projects")
    .select("id,name,thumb,updated_at")
    .order("updated_at", { ascending: false })
    .limit(60);
  if (error) throw new Error(error.message);
  return (data ?? []) as ProjectRow[];
}

export async function createProject(
  sb: SupabaseClient,
  name: string,
  state: Snapshot,
  thumb: string | null
): Promise<string> {
  const { data, error } = await sb.from("projects").insert({ name, state, thumb }).select("id").single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

export async function saveProject(
  sb: SupabaseClient,
  id: string,
  patch: { state?: Snapshot; name?: string; thumb?: string | null }
) {
  const { error } = await sb
    .from("projects")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

export async function loadProject(sb: SupabaseClient, id: string): Promise<{ name: string; state: Snapshot }> {
  const { data, error } = await sb.from("projects").select("name,state").eq("id", id).single();
  if (error) throw new Error(error.message);
  const state = cleanSnapshot(data.state);
  if (!state) throw new Error("This project is damaged and can't be opened");
  return { name: String(data.name), state };
}

export async function deleteProject(sb: SupabaseClient, id: string) {
  const { error } = await sb.from("projects").delete().eq("id", id);
  if (error) throw new Error(error.message);
}