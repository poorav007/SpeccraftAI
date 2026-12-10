/**
 * SpecCraft AI — Deterministic Documentation Drift Detection (Task 4.2)
 *
 * Compares previous extracted endpoints, current extracted endpoints, and current
 * specification operations using stable identity (HTTP method + normalized path).
 * Never auto-guesses renames; surfaces ambiguous matches for human review.
 */

function normalizePath(p = "/") {
  const s = String(p || "/").trim();
  if (s.length > 1 && s.endsWith("/")) return s.slice(0, -1);
  return s || "/";
}

function opIdentity(ep) {
  return `${String(ep?.method || "GET").toUpperCase()} ${normalizePath(ep?.path || "/")}`;
}

function summarizeParams(params = []) {
  return (Array.isArray(params) ? params : [])
    .map((p) => `${p.name}:${p.location || p.in || "query"}:${Boolean(p.required)}:${JSON.stringify(p.schema || p.type || null)}`)
    .sort();
}

export function detectDocumentationDrift({
  previousEndpoints = [],
  currentEndpoints = [],
  currentSpec = null,
  sourceRevision = null,
  diagnostics = [],
  hasExtractionError = false,
} = {}) {
  const prevList = Array.isArray(previousEndpoints) ? previousEndpoints : [];
  const currList = Array.isArray(currentEndpoints) ? currentEndpoints : [];
  const checkedAt = new Date().toISOString();

  // Guard: never treat an extraction failure returning 0 routes as mass deletion
  const extractionIncomplete =
    Boolean(hasExtractionError) ||
    (prevList.length > 0 && currList.length === 0 && diagnostics.some((d) => d?.severity === "error"));

  if (extractionIncomplete) {
    return {
      checkedAt,
      sourceRevision,
      extractionIncomplete: true,
      added: [],
      removed: [],
      contractChanged: [],
      docDiverged: [],
      ambiguousMatches: [],
      unknowns: diagnostics.map((d) => d?.message || String(d)).filter(Boolean),
      summary: {
        added: 0,
        removed: 0,
        contractChanged: 0,
        docDiverged: 0,
        ambiguous: 0,
        unknowns: diagnostics.length,
        hasDrift: true,
      },
    };
  }

  const prevMap = new Map(prevList.map((ep) => [opIdentity(ep), ep]));
  const currMap = new Map(currList.map((ep) => [opIdentity(ep), ep]));

  const added = [];
  const removed = [];
  const contractChanged = [];
  const docDiverged = [];

  for (const [key, ep] of currMap.entries()) {
    if (!prevMap.has(key)) {
      added.push({ key, endpoint: ep });
    } else {
      const oldEp = prevMap.get(key);
      const oldParams = JSON.stringify(summarizeParams(oldEp.parameters));
      const newParams = JSON.stringify(summarizeParams(ep.parameters));
      const oldBody = JSON.stringify(oldEp.request_body || null);
      const newBody = JSON.stringify(ep.request_body || null);
      const oldResp = JSON.stringify(oldEp.responses || {});
      const newResp = JSON.stringify(ep.responses || {});

      if (oldParams !== newParams || oldBody !== newBody || oldResp !== newResp || JSON.stringify(oldEp.security) !== JSON.stringify(ep.security)) {
        contractChanged.push({
          key,
          previous: oldEp,
          current: ep,
          reasons: [
            oldParams !== newParams ? "parameters changed" : null,
            oldBody !== newBody ? "request body changed" : null,
            JSON.stringify(oldEp.security) !== JSON.stringify(ep.security) ? "security changed" : null,
            oldResp !== newResp ? "responses changed" : null,
          ].filter(Boolean),
        });
      }
    }

    // Check divergence between extracted route docs and current OpenAPI spec / manual overrides
    const methodLower = String(ep.method || "get").toLowerCase();
    const specOp = currentSpec?.paths?.[ep.path]?.[methodLower] || null;
    if (ep.provenance?.diverged_from_code) {
      docDiverged.push({
        key,
        endpoint: ep,
        reason: "Manual metadata override differs from extracted code docstring.",
      });
    } else if (
      specOp &&
      ((ep.summary && specOp.summary && ep.summary.trim() !== specOp.summary.trim()) ||
        (ep.description && specOp.description && ep.description.trim() !== specOp.description.trim()))
    ) {
      docDiverged.push({
        key,
        endpoint: ep,
        reason: "Specification summary/description differs from extracted source.",
      });
    }
  }

  for (const [key, ep] of prevMap.entries()) {
    if (!currMap.has(key)) {
      removed.push({ key, endpoint: ep });
    }
  }

  // Flag potential rename candidates for human review without auto-merging
  const ambiguousMatches = [];
  for (const rem of removed) {
    const remMethod = String(rem.endpoint.method || "").toUpperCase();
    const remOpId = String(rem.endpoint.operation_id || "");
    for (const add of added) {
      const addMethod = String(add.endpoint.method || "").toUpperCase();
      const addOpId = String(add.endpoint.operation_id || "");
      if (remMethod === addMethod && ((remOpId && remOpId === addOpId) || rem.endpoint.source_file === add.endpoint.source_file)) {
        ambiguousMatches.push({
          removedKey: rem.key,
          addedKey: add.key,
          reason: remOpId && remOpId === addOpId
            ? `Same operationId '${remOpId}' moved path — review manually.`
            : `Removed and added ${remMethod} routes in same file (${add.endpoint.source_file || "source"}) — possible rename.`,
        });
      }
    }
  }

  const unknowns = diagnostics
    .filter((d) => d && (d.severity === "warning" || d.severity === "info"))
    .map((d) => d.message)
    .filter(Boolean);

  return {
    checkedAt,
    sourceRevision,
    extractionIncomplete: false,
    added,
    removed,
    contractChanged,
    docDiverged,
    ambiguousMatches,
    unknowns,
    summary: {
      added: added.length,
      removed: removed.length,
      contractChanged: contractChanged.length,
      docDiverged: docDiverged.length,
      ambiguous: ambiguousMatches.length,
      unknowns: unknowns.length,
      hasDrift:
        added.length > 0 ||
        removed.length > 0 ||
        contractChanged.length > 0 ||
        docDiverged.length > 0,
    },
  };
}
