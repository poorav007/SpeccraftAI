import initialState from "../../../data/initial-state.json";
import { normalizeVersions } from "./projectHistory.js";

export const STORAGE_KEY = "speccraft";

/** Deep-clone plain JSON-compatible objects without mutating the seed template. */
function cloneState(value) {
  return JSON.parse(JSON.stringify(value));
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function getStorage() {
  try {
    return typeof globalThis !== "undefined" ? globalThis.localStorage : undefined;
  } catch {
    return undefined;
  }
}

export const defaultState = Object.freeze(createDefaultState());
let storageWarning = null;
export function setStorageWarning(message) { storageWarning = message; }
export function getStorageWarning() { return storageWarning; }

/** Return a fresh mutable copy of the initial seed state. */
export function createDefaultState() {
  return {
    ...cloneState(initialState),
    schemaVersion: 2,
    parseMetadata: { generatedSpec: null, schemas: {}, metrics: null, diagnostics: [], orphanedOverlayKeys: [], previousEndpoints: [], lastDriftCheckAt: null },
    draft: null,
    diff: null,
    versions: [],
  };
}

/** Merge persisted partial objects safely into the default state shape. */
export function normalizeState(parsed) {
  const base = createDefaultState();
  if (!isPlainObject(parsed)) {
    return base;
  }

  const specs = isPlainObject(parsed.specs) ? { ...parsed.specs } : base.specs;
  let draft = isPlainObject(parsed.draft) && typeof parsed.draft.text === "string" ? parsed.draft : null;
  if (typeof specs["parsed-preview"] === "string") {
    const text = specs["parsed-preview"];
    draft = draft || { text, format: text.trim().startsWith("{") ? "json" : "yaml", status: "pending" };
    delete specs["parsed-preview"];
  }
  return {
    schemaVersion: 2,
    project: isPlainObject(parsed.project)
      ? { ...base.project, ...parsed.project }
      : base.project,
    endpoints: Array.isArray(parsed.endpoints) ? parsed.endpoints : base.endpoints,
    specs,
    reviews: Array.isArray(parsed.reviews) ? parsed.reviews : base.reviews,
    parseMetadata: isPlainObject(parsed.parseMetadata) ? {
      generatedSpec: isPlainObject(parsed.parseMetadata.generatedSpec) ? parsed.parseMetadata.generatedSpec : null,
      schemas: isPlainObject(parsed.parseMetadata.schemas) ? parsed.parseMetadata.schemas : {},
      metrics: isPlainObject(parsed.parseMetadata.metrics) ? parsed.parseMetadata.metrics : null,
      diagnostics: Array.isArray(parsed.parseMetadata.diagnostics) ? parsed.parseMetadata.diagnostics : [],
      orphanedOverlayKeys: Array.isArray(parsed.parseMetadata.orphanedOverlayKeys) ? parsed.parseMetadata.orphanedOverlayKeys : [],
      previousEndpoints: Array.isArray(parsed.parseMetadata.previousEndpoints) ? parsed.parseMetadata.previousEndpoints : [],
      lastDriftCheckAt: typeof parsed.parseMetadata.lastDriftCheckAt === "string" ? parsed.parseMetadata.lastDriftCheckAt : null,
    } : { generatedSpec: null, schemas: {}, metrics: null, diagnostics: [], orphanedOverlayKeys: [], previousEndpoints: [], lastDriftCheckAt: null },
    draft,
    diff: isPlainObject(parsed.diff) ? parsed.diff : null,
    versions: normalizeVersions(parsed.versions),
  };
}

/** Load persisted SpecCraft state from localStorage, falling back to defaultState. */
export function loadState() {
  storageWarning = null;
  const storage = getStorage();
  if (!storage) {
    storageWarning = "Browser storage is unavailable. Keep this tab open and download work before leaving.";
    return createDefaultState();
  }

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw == null) {
      return createDefaultState();
    }
    const parsed = JSON.parse(raw);
    if (!isPlainObject(parsed)) throw new Error("Invalid workspace record");
    return normalizeState(parsed);
  } catch {
    storageWarning = "Stored workspace could not be read. The original storage was left intact. Back it up before importing or resetting.";
    return createDefaultState();
  }
}

// Reject recognizable credential values before writing the mirror or workspace index.
// Schema definitions for auth headers and security schemes remain valid project data.
export function credentialWarning(value) {
  const credentials = /\b(?:Bearer|Basic)\s+[A-Za-z0-9_~+/=.-]{5,}|\b(?:github_pat_|gh[pousr]_|sk-|AIza)[A-Za-z0-9_-]{12,}/i;
  const assignments = /(?:^|[\s{"'])(?:api[_-]?key|authorization|access[_-]?token|password)["']?\s*[:=]\s*["']([^"'\n]{4,})["']/i;
  function contains(node) {
    if (typeof node === "string") return credentials.test(node) || assignments.test(node);
    if (!node || typeof node !== "object") return false;
    return Object.entries(node).some(([key, item]) =>
      (typeof item === "string" && /^(authorization|proxy-authorization|api[_-]?key|x-api-key|access[_-]?token|password)$/i.test(key) && item.trim()) ||
      contains(item));
  }
  return contains(value) ? "Possible credential detected. Remove its value before saving this workspace." : null;
}

/** Persist SpecCraft state to localStorage safely, catching quota/serialization errors. */
export function saveState(state) {
  const storage = getStorage();
  if (!storage) {
    return { ok: false, error: "localStorage is not available in this environment." };
  }

  try {
    const credential = credentialWarning(state);
    if (credential) return { ok: false, error: credential };
    const raw = storage.getItem(STORAGE_KEY);
    if (raw !== null && !isPlainObject(JSON.parse(raw))) {
      throw new Error("Unreadable workspace retained for recovery.");
    }
    const normalized = normalizeState(state);
    storage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to persist state to localStorage.";
    return { ok: false, error: message };
  }
}

/** Reset localStorage back to the initial seed state and return the fresh copy. */
export function resetState() {
  const fresh = createDefaultState();
  saveState(fresh);
  return fresh;
}

/** Remove the persisted 'speccraft' key from localStorage. */
export function clearState() {
  const storage = getStorage();
  if (!storage) {
    return { ok: false, error: "localStorage is not available in this environment." };
  }

  try {
    storage.removeItem(STORAGE_KEY);
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to clear localStorage.";
    return { ok: false, error: message };
  }
}

