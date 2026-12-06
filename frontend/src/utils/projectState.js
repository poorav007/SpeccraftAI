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
  return {
    ...state,
    schemaVersion: 2,
    project: {
      ...(same ? state.project : {}),
      projectId: same ? state.project.projectId : (incoming.projectId || revision),
      name: incoming.origin,
      origin: incoming.origin,
      ref: incoming.ref || null,
      importId: revision,
      sourceRevision: revision,
      specSourceRevision: same ? state.project.specSourceRevision : null,
    },
    endpoints: incoming.endpoints || [],
    specs: same ? state.specs : {},
    draft: same ? state.draft : null,
    versions: same && Array.isArray(state.versions) ? state.versions : [],
    reviews: [],
    diff: null,
    parseMetadata: {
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
    ...state, draft, diff: documentChanged || draftChanged ? null : state.diff,
    project: { ...state.project, specRevision: documentChanged ? (state.project.specRevision || 0) + 1 : state.project.specRevision },
    specs: document ? { ...state.specs, "parsed-preview": document } : state.specs,
  };
}
