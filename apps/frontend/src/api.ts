import {remembered,forget} from "./storage";
import type { AppState, QueueEntry } from "./types";

export function getAdminToken() {
  const current=remembered(sessionStorage,"singup-admin-token");
  if(current)return current;
  const legacy=remembered(localStorage,"singup-admin-token");
  if(legacy)sessionStorage.setItem("singup-admin-token",legacy);
  return legacy;
}
export function saveAdminToken(token:string) {sessionStorage.setItem("singup-admin-token",token);}
export function logoutAdmin() {forget(sessionStorage,"singup-admin-token");forget(localStorage,"singup-admin-token");}

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const token = getAdminToken();
  const headers = new Headers(options?.headers);
  headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`/api${path}`, { ...options, headers });
  if (response.status === 401 && path !== "/auth/login") {
    logoutAdmin();
    window.dispatchEvent(new Event("singup:admin-logged-out"));
  }
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.detail || "Error de conexión");
  return response.json();
}
export const getState = () => api<AppState>("/state");
export async function sendCommand(command: string, positionMs?: number, expectedRevision?: number) {
  try { return await api("/playback/command", { method: "POST", body: JSON.stringify({ command, positionMs, expectedRevision, commandId: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}` }) }); }
  catch (error) { window.dispatchEvent(new CustomEvent("singup:command-error", { detail: (error as Error).message })); throw error; }
}
export const setOffset = (entry: QueueEntry, offsetMs: number) => api(`/queue/${entry.id}/lyrics-offset`, { method: "PATCH", body: JSON.stringify({ offsetMs }) });
export const cancelEntry = (entry: QueueEntry) => api(`/queue/${entry.id}/cancel`, { method: "POST" });
export const login = (password: string) => api<{ accessToken: string }>("/auth/login", { method: "POST", body: JSON.stringify({ password }) });
export const getDiagnostics = () => api<any>("/diagnostics");
export const updateLyricsPreset = (lyricsPreset: string) => api("/stage-settings", { method: "PATCH", body: JSON.stringify({ lyricsPreset }) });
