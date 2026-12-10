# Current task

**Waiting for owner approval.** Project-memory setup is complete. The next implementation task is to finish and verify the existing **Phase 6A reliability and safety** changes. Continue the local diff against `5d47881`. Start with the outstanding checks below. Detailed acceptance criteria are in [6A](roadmap/6A.md).

| Requirement | Relevant entry points and acceptance check |
| --- | --- |
| 6A.1 State | `App.jsx`, `projectState.js`, `workspaces.js`, `localStorage.js`. Verify identical paths in two workspaces, refresh, slow request A after switching to B, invalid drafts, quota failures and original corrupt bytes. |
| 6A.2 Export | `SpecificationEditorPage.jsx`, `ExportCenterPage.jsx`, `projectHistory.js`. Verify actual document validation, title/version/servers, stale acknowledgement and distinct historical output. Check editor and embedded downloads as well as Export Center. |
| 6A.3 Comparison | `SpecificationDiffPage.jsx`, `diff_engine.py`, `diffHelpers.js`, `driftDetector.js`. Verify explicit inputs, stable revision-bound IDs, typed absent/null evidence, nested changes, shared/cyclic refs, directional rules and honest offline coverage. |
| 6A.4 Authored content | `AstAnalysisPage.jsx`, `specSynchronization.js`, `aiPatch.js`. Verify visual edit → code → export → re-import, cancel on ambiguity, stale patch rejection and validated restore. Inspect synthetic validation flags on AI apply and restore in `App.jsx`. |
| 6A.5 External access | `backend/speccraft/api/routes.py`, `server.py`, `mobile/src/cardUtils.js`. Verify preview-only behavior, bounded input, redaction, public-only reads and absence of cross-project overlay access. Use local mocks. |
| 6A.6 Source imports | `ProjectUploader.jsx`, `route_extractor.py`, `backend/tests/test_real_world_multifile.py`. Verify representative FastAPI, Flask and Express cases, source revision, diagnostics, archive safety and cold-start/local fallback. |

Use PROJECT_MAP.md for full paths. First recover any available final test results, then run missing checks on the actual tree. Recheck the final web build, extended browser lifecycle, mobile bundles and asset bytes. Report exact changed paths, tests, limitations and Git commands per [handoff](roadmap/handoff.md). Stop for approval before 6B.
