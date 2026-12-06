export const emptyMetadata = () => ({ schemas: {}, metrics: null, diagnostics: [], orphanedOverlayKeys: [] });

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
    reviews: [],
    diff: null,
    parseMetadata: {
      schemas: incoming.schemas || {},
      metrics: incoming.metrics || null,
      diagnostics: incoming.diagnostics || [],
      orphanedOverlayKeys: incoming.orphanedOverlayKeys || [],
    },
  };
}

export function applyDraft(state, draft, document) {
  return {
    ...state, draft, diff: null,
    project: { ...state.project, specRevision: document ? (state.project.specRevision || 0) + 1 : state.project.specRevision },
    specs: document ? { ...state.specs, "parsed-preview": document } : state.specs,
  };
}
