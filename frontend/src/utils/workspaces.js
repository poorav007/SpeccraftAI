/**
 * SpecCraft AI — Multiple Device-Local Project Workspaces (Task 5.2)
 *
 * Manages isolated workspaces in localStorage (`speccraft_workspaces_v1`) while
 * keeping the active workspace mirrored in `speccraft` for backwards compatibility
 * and single-project migration. Workspaces are device-local (not account-synced).
 */

import {
  createDefaultState,
  loadState,
  normalizeState,
  saveState,
} from "./localStorage.js";

export const WORKSPACES_STORAGE_KEY = "speccraft_workspaces_v1";

function getStorage() {
  try {
    return typeof globalThis !== "undefined" ? globalThis.localStorage : undefined;
  } catch {
    return undefined;
  }
}

function makeWorkspaceId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `ws-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

function readStoreRaw() {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(WORKSPACES_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStoreRaw(store) {
  const storage = getStorage();
  if (!storage) return { ok: false, error: "localStorage is unavailable." };
  try {
    storage.setItem(WORKSPACES_STORAGE_KEY, JSON.stringify(store));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to persist workspace index.",
    };
  }
}

function ensureInitialized() {
  const existing = readStoreRaw();
  if (existing && existing.items.length > 0) {
    return existing;
  }
  const activeState = loadState();
  const id = activeState?.project?.projectId || makeWorkspaceId();
  const seededState = {
    ...activeState,
    project: { ...activeState.project, projectId: id },
  };
  const seeded = {
    activeWorkspaceId: id,
    items: [
      {
        id,
        title: activeState?.project?.name || "Default Workspace",
        updatedAt: new Date().toISOString(),
        state: seededState,
      },
    ],
  };
  writeStoreRaw(seeded);
  return seeded;
}

export function listWorkspaces() {
  const store = ensureInitialized();
  return store.items.map((item) => ({
    id: item.id,
    title: item.title,
    updatedAt: item.updatedAt,
    isActive: item.id === store.activeWorkspaceId,
    endpointCount: Array.isArray(item.state?.endpoints) ? item.state.endpoints.length : 0,
    origin: item.state?.project?.origin || null,
  }));
}

export function syncActiveWorkspaceState(nextState) {
  const store = ensureInitialized();
  const normalized = normalizeState(nextState);
  const activeId = store.activeWorkspaceId || normalized.project?.projectId || makeWorkspaceId();
  const title =
    normalized.project?.workspaceTitle ||
    normalized.project?.name ||
    "Untitled Workspace";
  const now = new Date().toISOString();

  const idx = store.items.findIndex((item) => item.id === activeId);
  const entry = {
    id: activeId,
    title,
    updatedAt: now,
    state: {
      ...normalized,
      project: {
        ...normalized.project,
        projectId: activeId,
      },
    },
  };
  const nextItems =
    idx >= 0
      ? store.items.map((item, i) => (i === idx ? entry : item))
      : [entry, ...store.items];
  return writeStoreRaw({ activeWorkspaceId: activeId, items: nextItems });
}

export function createWorkspace(title = "New Workspace") {
  const store = ensureInitialized();
  const id = makeWorkspaceId();
  const cleanTitle = String(title || "").trim() || "New Workspace";
  const fresh = createDefaultState();
  fresh.project = {
    ...fresh.project,
    projectId: id,
    name: cleanTitle,
    workspaceTitle: cleanTitle,
  };
  const entry = {
    id,
    title: cleanTitle,
    updatedAt: new Date().toISOString(),
    state: fresh,
  };
  const nextStore = {
    activeWorkspaceId: id,
    items: [entry, ...store.items],
  };
  const res = writeStoreRaw(nextStore);
  if (!res.ok) return { ok: false, error: res.error };
  saveState(fresh);
  return { ok: true, workspaceId: id, state: fresh };
}

export function switchWorkspace(workspaceId) {
  const store = ensureInitialized();
  const target = store.items.find((item) => item.id === workspaceId);
  if (!target) {
    return { ok: false, error: "Workspace not found." };
  }
  const normalized = normalizeState(target.state);
  normalized.project = {
    ...normalized.project,
    projectId: target.id,
    workspaceTitle: target.title,
  };
  const nextStore = {
    activeWorkspaceId: target.id,
    items: store.items.map((item) =>
      item.id === target.id ? { ...item, updatedAt: new Date().toISOString(), state: normalized } : item
    ),
  };
  const res = writeStoreRaw(nextStore);
  if (!res.ok) return { ok: false, error: res.error };
  saveState(normalized);
  return { ok: true, workspaceId: target.id, state: normalized };
}

export function renameWorkspace(workspaceId, newTitle) {
  const store = ensureInitialized();
  const clean = String(newTitle || "").trim();
  if (!clean) return { ok: false, error: "Workspace name cannot be empty." };
  let updatedState = null;
  const nextItems = store.items.map((item) => {
    if (item.id !== workspaceId) return item;
    const nextState = {
      ...item.state,
      project: { ...item.state.project, workspaceTitle: clean, name: clean },
    };
    if (item.id === store.activeWorkspaceId) updatedState = nextState;
    return { ...item, title: clean, updatedAt: new Date().toISOString(), state: nextState };
  });
  const res = writeStoreRaw({ ...store, items: nextItems });
  if (!res.ok) return { ok: false, error: res.error };
  if (updatedState) saveState(updatedState);
  return { ok: true, activeState: updatedState };
}

export function duplicateWorkspace(workspaceId) {
  const store = ensureInitialized();
  const source = store.items.find((item) => item.id === workspaceId);
  if (!source) return { ok: false, error: "Workspace not found." };
  const id = makeWorkspaceId();
  const copyTitle = `${source.title} (Copy)`;
  const cloned = normalizeState(JSON.parse(JSON.stringify(source.state)));
  cloned.project = {
    ...cloned.project,
    projectId: id,
    workspaceTitle: copyTitle,
    name: copyTitle,
  };
  const entry = {
    id,
    title: copyTitle,
    updatedAt: new Date().toISOString(),
    state: cloned,
  };
  const res = writeStoreRaw({ activeWorkspaceId: id, items: [entry, ...store.items] });
  if (!res.ok) return { ok: false, error: res.error };
  saveState(cloned);
  return { ok: true, workspaceId: id, state: cloned };
}

export function deleteWorkspace(workspaceId) {
  const store = ensureInitialized();
  if (store.items.length <= 1) {
    return { ok: false, error: "Cannot delete the last remaining workspace." };
  }
  const remaining = store.items.filter((item) => item.id !== workspaceId);
  if (remaining.length === store.items.length) {
    return { ok: false, error: "Workspace not found." };
  }
  const nextActive =
    store.activeWorkspaceId === workspaceId ? remaining[0] : remaining.find((i) => i.id === store.activeWorkspaceId) || remaining[0];
  const res = writeStoreRaw({ activeWorkspaceId: nextActive.id, items: remaining });
  if (!res.ok) return { ok: false, error: res.error };
  const activeState = normalizeState(nextActive.state);
  saveState(activeState);
  return { ok: true, activeWorkspaceId: nextActive.id, activeState };
}
