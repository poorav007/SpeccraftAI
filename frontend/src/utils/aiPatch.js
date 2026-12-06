/**
 * SpecCraft AI — Safe, Reversible, Revision-Checked AI Patch Helpers (Task 3.2)
 *
 * Enforces:
 * - Strict allowlist of editable documentation fields (summary, description, tags, examples)
 * - Base revision match so stale AI proposals cannot overwrite newer human edits
 * - Unsafe key rejection (__proto__, constructor, prototype)
 * - Snapshot capture for one-click undo
 */

export const ALLOWED_DOC_PATCH_FIELDS = ["summary", "description", "tags", "examples"];
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function hasUnsafeKey(value) {
  if (!value || typeof value !== "object") return false;
  for (const key of Object.keys(value)) {
    if (UNSAFE_KEYS.has(key)) return true;
    if (typeof value[key] === "object" && hasUnsafeKey(value[key])) return true;
  }
  return false;
}

export function validateAiPatch(
  patch,
  { currentRevision = 0, currentSpec = null, currentEndpoints = [] } = {}
) {
  if (!patch || typeof patch !== "object" || hasUnsafeKey(patch)) {
    return { ok: false, stale: false, error: "Malformed or unsafe AI patch payload." };
  }

  const expectedRevision = Number(patch.baseRevision ?? 0);
  const actualRevision = Number(currentRevision ?? 0);
  if (expectedRevision !== actualRevision) {
    return {
      ok: false,
      stale: true,
      error: `Patch is stale (proposed against revision ${expectedRevision}, current revision is ${actualRevision}). Regenerate proposal against the latest state.`,
    };
  }

  const method = String(patch.method || "").toLowerCase();
  const path = String(patch.path || "");
  if (!method || !path) {
    return { ok: false, stale: false, error: "Patch is missing target method or path." };
  }

  const hasEndpoint = (currentEndpoints || []).some(
    (ep) => ep.path === path && String(ep.method || "").toLowerCase() === method
  );
  const hasSpecOp = Boolean(currentSpec?.paths?.[path]?.[method]);
  if (!hasEndpoint && !hasSpecOp) {
    return {
      ok: false,
      stale: true,
      error: `Target operation ${method.toUpperCase()} ${path} no longer exists in the active project.`,
    };
  }

  const edits = Array.isArray(patch.edits) ? patch.edits : [];
  if (edits.length === 0) {
    return { ok: false, stale: false, error: "Patch contains no edits to apply." };
  }

  const validEdits = [];
  for (const edit of edits) {
    if (!edit || typeof edit !== "object" || hasUnsafeKey(edit)) {
      return { ok: false, stale: false, error: "Patch edit contains unsafe keys." };
    }
    if (!ALLOWED_DOC_PATCH_FIELDS.includes(edit.field)) {
      return {
        ok: false,
        stale: false,
        error: `Field "${String(edit.field)}" is outside the documentation allowlist (${ALLOWED_DOC_PATCH_FIELDS.join(", ")}).`,
      };
    }
    if (edit.field === "tags" && !Array.isArray(edit.after)) {
      return { ok: false, stale: false, error: "Tags patch edit must provide an array of tag strings." };
    }
    if ((edit.field === "summary" || edit.field === "description") && typeof edit.after !== "string") {
      return { ok: false, stale: false, error: `Field "${edit.field}" patch edit must be a string.` };
    }
    validEdits.push(edit);
  }

  return { ok: true, stale: false, validEdits };
}

export function applySelectedAiPatchEdits({
  patch,
  selectedEditIds = null,
  currentRevision = 0,
  spec = null,
  endpoints = [],
}) {
  const check = validateAiPatch(patch, {
    currentRevision,
    currentSpec: spec,
    currentEndpoints: endpoints,
  });
  if (!check.ok) return check;

  const chosenEdits = selectedEditIds
    ? check.validEdits.filter((e) => selectedEditIds.includes(e.id))
    : check.validEdits;

  if (chosenEdits.length === 0) {
    return { ok: false, stale: false, error: "Select at least one edit to apply." };
  }

  const snapshot = {
    spec: spec ? structuredClone(spec) : null,
    endpoints: structuredClone(endpoints || []),
    revision: currentRevision,
  };

  const method = String(patch.method).toLowerCase();
  const path = String(patch.path);

  const nextEndpoints = (endpoints || []).map((ep) => {
    if (ep.path !== path || String(ep.method || "").toLowerCase() !== method) {
      return ep;
    }
    const updated = { ...ep };
    const nextProv = { ...(ep.provenance || {}), origin_type: "ai-suggested" };
    for (const edit of chosenEdits) {
      if (edit.field === "summary") updated.summary = edit.after.trim();
      else if (edit.field === "description") updated.description = edit.after.trim();
      else if (edit.field === "tags") updated.tags = edit.after.map((t) => String(t).trim()).filter(Boolean);
      else if (edit.field === "examples") {
        updated.enrichment_metadata = {
          ...(updated.enrichment_metadata || {}),
          ai_examples: edit.after,
        };
      }
    }
    updated._aiDrafted = true;
    updated.is_customized = true;
    updated.provenance = nextProv;
    return updated;
  });

  let nextSpec = spec ? structuredClone(spec) : null;
  if (nextSpec?.paths?.[path]?.[method]) {
    const op = nextSpec.paths[path][method];
    for (const edit of chosenEdits) {
      if (edit.field === "summary") op.summary = edit.after.trim();
      else if (edit.field === "description") op.description = edit.after.trim();
      else if (edit.field === "tags") op.tags = edit.after.map((t) => String(t).trim()).filter(Boolean);
      else if (edit.field === "examples" && op.responses?.["200"]?.content?.["application/json"]) {
        op.responses["200"].content["application/json"].example = edit.after;
      }
    }
  }

  return {
    ok: true,
    nextSpec,
    nextEndpoints,
    snapshot,
    appliedCount: chosenEdits.length,
    appliedFields: chosenEdits.map((e) => e.field),
  };
}
