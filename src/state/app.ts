import { create } from "zustand";
import { useEffect, useState } from "react";
import { api, getWorkspaceId, setWorkspaceId } from "@/lib/api";
import { invalidate } from "@/lib/resource";
import { languagePref, setLanguage, type Lang } from "@/i18n";
import type { Environment } from "../../shared/environment";

export interface User { id: string; email: string; displayName: string }
export interface AiStatus { provider: "anthropic" | "openai" | "none"; model: string | null; webSearch: boolean; embeddings: string }
export type Role = "owner" | "admin" | "member" | "viewer";
export interface Workspace { id: string; name: string; kind: "personal" | "business"; role: Role; /** Set for a department workspace: its company workspace. */ parent_id?: string | null }
export interface Preferences {
  reducedMotion?: "system" | "on" | "off"; particleDensity?: "auto" | "low" | "medium" | "high"; defaultMode?: string; autoExtractMemories?: boolean;
  speakAnswers?: boolean; voiceName?: string; voiceRate?: number; focusMinutes?: 25 | 50 | 90; nudges?: boolean; language?: "auto" | Lang;
  environment?: Environment;
  clock?: ClockPrefs;
  weather?: WeatherPrefs;
}
export interface ClockPrefs { show: boolean; hour12: "auto" | "12" | "24" }
export interface WeatherPlace { name: string; region: string; country: string; lat: number; lon: number }
export interface WeatherPrefs { place: WeatherPlace | null; unit: "c" | "f"; source?: "typed" | "device" | "timezone"; tz?: string }
export interface ServerInfo { version: string; database: "embedded" | "postgres"; transcription: boolean; turn: boolean; maxParticipants: number }

interface AppStore {
  loaded: boolean;
  user: User | null;
  ai: AiStatus | null;
  prefs: Preferences;
  workspaces: Workspace[];
  /** True after sign-in when the account has several workspaces and this device hasn't chosen one yet. */
  chooseWorkspace: boolean;
  doneChoosing(): void;
  workspace: Workspace | null;
  desktop: boolean;
  /** Desktop app with no accounts yet. */
  firstRun: boolean;
  downloadUrl: string;
  serverAdmin: boolean;
  server: ServerInfo | null;
  setUser(patch: Partial<User>): void;
  switchWorkspace(id: string): void;
  refreshWorkspaces(): Promise<void>;
  signupAllowed: boolean;
  /** Sign in with Google/Apple offered on this server (hosted web version only). */
  oauth: OAuthProvider[];
  /** False for an account made with Google/Apple that hasn't set a password. */
  hasPassword: boolean;
  /** The account's email is confirmed (needed to join a company workspace by domain). */
  emailVerified: boolean;
  /** Two-factor sign-in is on for this account. */
  twoFactor: boolean;
  rightPanel: boolean;
  sidebarCollapsed: boolean;
  paletteOpen: boolean;
  load(): Promise<void>;
  setPrefs(p: Partial<Preferences>): Promise<void>;
  toggleRightPanel(v?: boolean): void;
  toggleSidebar(v?: boolean): void;
  setPalette(v: boolean): void;
}

export type OAuthProvider = "google" | "apple";

const stored = (k: string, d: boolean) => {
  try { const v = localStorage.getItem(k); return v === null ? d : v === "1"; } catch { return d; }
};
const store = (k: string, v: boolean) => { try { localStorage.setItem(k, v ? "1" : "0"); } catch { /* private mode */ } };

export const useApp = create<AppStore>((set, get) => ({
  loaded: false,
  user: null,
  ai: null,
  prefs: {},
  workspaces: [],
  chooseWorkspace: false,
  doneChoosing() { set({ chooseWorkspace: false }); },
  workspace: null,
  desktop: false,
  firstRun: false,
  downloadUrl: "",
  serverAdmin: false,
  server: null,
  setUser(patch) { const u = get().user; if (u) set({ user: { ...u, ...patch } }); },
  signupAllowed: true,
  oauth: [],
  hasPassword: true,
  emailVerified: false,
  twoFactor: false,
  rightPanel: stored("orbital.rightPanel", true),
  sidebarCollapsed: stored("orbital.sidebarCollapsed", false),
  paletteOpen: false,
  async load() {
    const me = await api.get("/auth/me");
    const workspaces: Workspace[] = me.workspaces ?? [];
    const remembered = workspaces.find((w) => w.id === getWorkspaceId());
    const current = remembered ?? workspaces[0] ?? null;
    const chooseWorkspace = workspaces.length > 1 && !remembered;
    setWorkspaceId(current?.id ?? null);
    // The account's language wins over this device's: switch and reload once if they differ (e.g. a new device).
    const lang = me.preferences?.language;
    if (lang && lang !== languagePref()) { setLanguage(lang); location.reload(); return; }
    set({ loaded: true, chooseWorkspace, user: me.user, ai: me.ai, prefs: me.preferences ?? {}, signupAllowed: me.signupAllowed, workspaces, workspace: current, desktop: !!me.desktop, firstRun: !!me.firstRun, downloadUrl: me.downloadUrl ?? "", serverAdmin: !!me.serverAdmin, server: me.server ?? null, oauth: me.oauth ?? [], hasPassword: me.hasPassword !== false, emailVerified: !!me.emailVerified, twoFactor: !!me.twoFactor });
  },
  async setPrefs(p) {
    set({ prefs: { ...get().prefs, ...p } });
    const saved = await api.put("/preferences", p);
    set({ prefs: saved });
  },
  toggleRightPanel(v) {
    const next = v ?? !get().rightPanel;
    store("orbital.rightPanel", next);
    set({ rightPanel: next });
  },
  toggleSidebar(v) {
    const next = v ?? !get().sidebarCollapsed;
    store("orbital.sidebarCollapsed", next);
    set({ sidebarCollapsed: next });
  },
  setPalette(v) { set({ paletteOpen: v }); },
  switchWorkspace(id) {
    const w = get().workspaces.find((x) => x.id === id);
    if (!w) return;
    setWorkspaceId(id);
    set({ workspace: w });
    invalidate("/"); // every cached view belongs to the previous workspace
  },
  async refreshWorkspaces() {
    const list: Workspace[] = await api.get("/workspaces");
    const cur = list.find((w) => w.id === get().workspace?.id) ?? list[0];
    setWorkspaceId(cur?.id ?? null);
    set({ workspaces: list, workspace: cur ?? null });
  },
}));

/** Reduced motion honours the user's setting, falling back to the OS preference. */
export function useMotionPrefs() {
  const prefs = useApp((s) => s.prefs);
  const [system, setSystem] = useState(() => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setSystem(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const mode = prefs.reducedMotion ?? "system";
  return { reducedMotion: mode === "on" || (mode === "system" && system), density: prefs.particleDensity ?? "auto" };
}

/** Role-aware UI: hide controls the server would refuse. */
export function useCan() {
  const role = useApp((s) => s.workspace?.role ?? "owner");
  const rank = { viewer: 0, member: 1, admin: 2, owner: 3 }[role];
  return { write: rank >= 1, admin: rank >= 2, owner: rank >= 3, role };
}
