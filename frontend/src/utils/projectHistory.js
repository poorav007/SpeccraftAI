/**
 * SpecCraft AI — Project Version History Utilities (Task 4.1)
 *
 * Stores explicit validated OpenAPI snapshots with source/spec revision metadata.
 * Never stores BYOK keys or sensitive runtime test credentials.
 */

export const MAX_VERSIONS_PER_PROJECT = 15;

export function createVersionSnapshot({
  spec,
  project = null,
  label = "",
  authorSource = "human",
  reason = "manual",
  parentId = null,
} = {}) {
  if (!spec || typeof spec !== "object" || (!spec.paths && !spec.openapi)) {
    return null;
  }

  const now = new Date().toISOString();
  const cleanSpec = JSON.parse(JSON.stringify(spec));
  const serialized = JSON.stringify(cleanSpec);
  let hash = 2166136261;
  for (let i = 0; i < serialized.length; i += 1) {
    hash ^= serialized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const fingerprint = (hash >>> 0).toString(16).padStart(8, "0");
  const versionStr = cleanSpec?.info?.version ? `v${cleanSpec.info.version}` : "snapshot";
  const shortTime = now.slice(11, 19);
  const resolvedLabel = String(label || "").trim() || `${versionStr} (${shortTime} UTC)`;

  return {
    id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `ver-${Date.now()}`,
    label: resolvedLabel,
    spec: cleanSpec,
    fingerprint,
    reason,
    sourceOrigin: project?.origin || null,
    sourceRevision: project?.specSourceRevision ?? null,
    specRevision: Number(project?.specRevision || 1),
    authorSource,
    parentId,
    createdAt: now,
  };
}

export function appendVersionSnapshot(
  versions = [],
  snapshot,
  maxVersions = MAX_VERSIONS_PER_PROJECT
) {
  if (!snapshot || typeof snapshot !== "object") {
    return { versions: Array.isArray(versions) ? versions : [], trimmedCount: 0 };
  }
  const existing = Array.isArray(versions) ? versions : [];
  const next = [snapshot, ...existing];
  if (next.length <= maxVersions) {
    return { versions: next, trimmedCount: 0 };
  }
  return {
    versions: next.slice(0, maxVersions),
    trimmedCount: next.length - maxVersions,
  };
}

export function normalizeVersions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item) =>
        item &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        item.spec &&
        typeof item.spec === "object"
    )
    .slice(0, MAX_VERSIONS_PER_PROJECT)
    .map((item) => ({
      id: item.id,
      label: typeof item.label === "string" && item.label.trim() ? item.label : "Saved version",
      spec: item.spec,
      sourceOrigin: typeof item.sourceOrigin === "string" ? item.sourceOrigin : null,
      sourceRevision: typeof item.sourceRevision === "string" ? item.sourceRevision : null,
      specRevision: Number(item.specRevision || 1),
      authorSource: typeof item.authorSource === "string" ? item.authorSource : "human",
      reason: typeof item.reason === "string" ? item.reason : "manual",
      fingerprint: typeof item.fingerprint === "string" ? item.fingerprint : null,
      parentId: typeof item.parentId === "string" ? item.parentId : null,
      createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date(0).toISOString(),
    }));
}
