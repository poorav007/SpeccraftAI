export const emptyMetadata = () => ({
  schemas: {},
  metrics: null,
  diagnostics: [],
  orphanedOverlayKeys: [],
  previousEndpoints: [],
  lastDriftCheckAt: null,
});

export function applyImport(state, incoming, revision) {
  const same = state.project?.origin === incoming.origin;
  const nextRevision = Number(state.project?.specRevision || 1) + 1;
  const isSpecOnly = Boolean(incoming.openApiSpec);
  const nextSpecs = isSpecOnly
    ? { ...(same ? state.specs : {}), "parsed-preview": incoming.openApiSpec }
    : same
      ? state.specs
      : {};
  const nextDraft = isSpecOnly
    ? {
        text: incoming.openApiText || JSON.stringify(incoming.openApiSpec, null, 2),
        format: incoming.openApiFormat || "json",
        status: "valid",
        report: incoming.validationReport || { is_valid: true, errors: [], warnings: [] },
        validatedRevision: nextRevision,
      }
    : same
      ? state.draft
      : null;

  return {
    ...state,
    schemaVersion: 2,
    project: {
      ...(same ? state.project : { workspaceTitle: state.project?.workspaceTitle }),
      projectId: same ? state.project.projectId : (incoming.projectId || revision),
      name: incoming.origin,
      origin: incoming.origin,
      ref: incoming.ref || null,
      subfolder: incoming.subfolder ?? (same ? state.project?.subfolder || null : null),
      importId: revision,
      sourceKind:
        incoming.sourceKind ||
        (isSpecOnly
          ? "openapi-spec"
          : incoming.origin?.startsWith("https://")
            ? "github"
            : incoming.origin?.startsWith("file:")
              ? "file"
              : "snippet"),
      specRevision: nextRevision,
      sourceFingerprint: incoming.fingerprint || null,
      sourceRevision: incoming.fingerprint || revision,
      specSourceRevision: isSpecOnly ? (incoming.fingerprint || revision) : same ? state.project.specSourceRevision : null,
    },
    endpoints: same && !isSpecOnly ? mergeEndpointDocs(incoming.endpoints || [], state.specs?.["parsed-preview"], state.endpoints) : incoming.endpoints || [],
    specs: nextSpecs,
    draft: nextDraft,
    versions: same && Array.isArray(state.versions) ? state.versions : [],
    reviews: [],
    diff: null,
    parseMetadata: {
      generatedSpec: same && !isSpecOnly ? state.parseMetadata?.generatedSpec : null,
      schemas: incoming.schemas || {},
      metrics: incoming.metrics || null,
      diagnostics: incoming.diagnostics || [],
      orphanedOverlayKeys: incoming.orphanedOverlayKeys || [],
      previousEndpoints: same ? state.endpoints || [] : [],
      lastDriftCheckAt: same ? new Date().toISOString() : null,
    },
  };
}

export function applyDraft(state, draft, document) {
  const documentChanged = Boolean(document) && JSON.stringify(document) !== JSON.stringify(state.specs?.["parsed-preview"]);
  const draftChanged = draft.text !== state.draft?.text || draft.format !== state.draft?.format;
  return {
    ...state, draft: document && draft.report?.is_valid
      ? { ...draft, validatedRevision: documentChanged || draftChanged ? (state.project.specRevision || 1) + 1 : state.project.specRevision }
      : draft, diff: documentChanged || draftChanged ? null : state.diff,
    project: { ...state.project, specRevision: documentChanged || draftChanged ? (state.project.specRevision || 1) + 1 : state.project.specRevision },
    endpoints: documentChanged ? mergeEndpointDocs(state.endpoints, document) : state.endpoints,
    specs: document ? { ...state.specs, "parsed-preview": document } : state.specs,
  };
}


const docFields = ["summary", "description", "tags", "examples"];
function mergeEndpointDocs(endpoints, document, previous = []) {
  const byKey = new Map(previous.map(ep => [ep.method + " " + ep.path, ep]));
  return endpoints.map(ep => {
    const op = document?.paths?.[ep.path]?.[ep.method.toLowerCase()];
    const old = byKey.get(ep.method + " " + ep.path);
    const authored = old && ["human-authored", "ai-suggested"].includes(old.provenance?.origin_type);
    if (old?.operation_id && ep.operation_id && old.operation_id !== ep.operation_id) return ep;
    const docs = op || (authored && old);
    if (!docs) return ep;
    const next = { ...ep };
    for (const key of docFields) {
      if (Object.hasOwn(docs, key)) next[key] = docs[key];
      else if (op) delete next[key];
    }
    if (authored) next.provenance = { ...ep.provenance, ...old.provenance };
    return next;
  });
}

export function applyEndpointDocs(state, endpoints) {
  if (state.draft && state.draft.status !== "valid") throw new Error("Validate or recover the active draft before editing metadata.");
  const document = state.specs?.["parsed-preview"];
  const next = { ...state, endpoints, diff: null };
  if (!document) return { ...next, project: { ...state.project, specRevision: (state.project.specRevision || 1) + 1 } };
  const paths = { ...document.paths };
  for (const ep of endpoints) {
    const method = ep.method.toLowerCase();
    const op = paths[ep.path]?.[method];
    if (!op) continue;
    const original = state.endpoints.find(item => item.method === ep.method && item.path === ep.path);
    if (ep === original) continue;
    const updated = { ...op };
    for (const key of docFields) {
      if (ep[key] !== undefined && ep[key] !== original?.[key]) updated[key] = ep[key];
    }
    if (ep.operation_id && ep.operation_id !== original?.operation_id) updated.operationId = ep.operation_id;
    paths[ep.path] = { ...paths[ep.path], [method]: updated };
  }
  const spec = { ...document, paths };
  const text = JSON.stringify(spec, null, 2);
  return applyDraft(next, { text, format: "json", status: "pending" }, spec);
}
