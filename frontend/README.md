# Frontend (React + Vite + Bootstrap 5)
Interactive API documentation viewer and spec editor for SpecCraft AI.

Phase 1 reliability changes use the existing React state, browser storage, Python
validator and PyYAML. No dependency changes are required. Deploy the backend and
frontend together: the editor requires the new `POST /api/spec/parse` endpoint.

The workspace stores a last-valid specification separately from its editor draft.
Drafts survive navigation and refresh. Invalid or unvalidated drafts block normal
exports; the editor offers an explicitly unvalidated raw download. YAML parsing
and validation require the backend. Conversion retains document fields but does
not preserve YAML comments or formatting.

Re-importing a source requires review and retains its specification as a stale
snapshot. Synchronize updates source contracts while retaining documentation at
matching named locations; ambiguous operation IDs or changed documented arrays
require manual review. Full regeneration explicitly replaces authored content.
Source revision IDs identify local analyses, not Git commits or content hashes.

Storage records migrate to version 2 on save. Legacy string specifications become
pending drafts; old object specifications and other existing records are retained.
Corrupt storage is left intact until an explicit write. Save failures show recovery
guidance and keep work in memory. Workspace data remains device-local.

Backend overlays now accept an optional project ID and use a hashed filename
beside the existing overlay file. Legacy clients keep the original overlay file;
new projects do not automatically inherit global legacy overlays. Existing local
endpoint/specification data is retained, but owners should review and resave legacy
overrides in their intended project. This isolates project context, not user access;
authentication and authorization remain later production work.

Verification (Windows PowerShell):

```powershell
npm.cmd --prefix frontend test
npm.cmd --prefix frontend run build
Push-Location backend
.\.venv\Scripts\python.exe -m unittest discover -s tests -q
Pop-Location
```

Browser acceptance checklist (see the latest verified results and remaining gaps below):

- Edit JSON descriptions/examples/extensions, convert to YAML, edit YAML and
  convert back; confirm preview and exports match. Enter malformed text and check
  stale preview, blocked exports, raw download and refresh recovery.
- Import A, edit it, re-import A with changed routes and review stale state.
  Synchronize safe matches; reject ambiguous matches. Replace with B and verify
  no A metadata or AI conversation survives. Navigate/reset during a pending import.
- Compare two specs, navigate away/back, inspect AI Assistant context, then edit
  the specification and confirm the comparison is invalidated.
- Exercise normal, delayed and offline backend startup, Retry and recovery while
  retaining import input. Verify file import requires the backend; local snippet
  fallback remains explicitly limited.
- Check paste, GitHub, file and sample flows, all export formats, keyboard access,
  one AI Assistant launcher, responsive widths, and both themes.

The owner-supplied `speccraft-logo.webp` was not present beside the instruction
file or in the checkout. Branding integration and visual acceptance remain open;
no substitute asset or redesign was introduced.


## Phase 2 UI/UX handoff — PARTIAL / BLOCKED ON LOGO (2026-12-07)

Phase 2 UI/UX redesign is implemented and verified across desktop, tablet, and
mobile widths; Phase 3 has not started. The only remaining Section 1.1 / 2.2 item
is replacing the temporary `<Zap>` icon and `/favicon.svg` once the owner places
`speccraft-logo.webp` (500×500 WebP) in the repository.

### Phase 2 changes

- Updated Section 1.2 dark-default (`#0B0B13` / `#12121E` / `#1B1A2B` / `#7C3AED` /
  `#FF75C8`) and light-alternate (`#FAF9FD` / `#FFFFFF` / `#F1EFF7` / `#6930C3`)
  tokens in `src/styles/variables.css` and `src/styles/main.css`.
- Updated task-oriented navigation (`Import`, `API Explorer`, `Specification`,
  `Change Review`, `Export & Share`), hash deep links (`#import`, `#explorer`,
  `#specification`, `#review`, `#export` plus legacy aliases), active project card,
  and collapsible desktop sidebar in `Navbar.jsx` and `App.jsx`.
- Upgraded `CodebaseImportPage.jsx`, `ProjectUploader.jsx`, and `apiClient.js` with
  observable import stages, real `AbortController` cancellation, labeled demo
  sample loading, inline field validation, and primary API Explorer CTA.
- Built the two-pane API Explorer (`AstAnalysisPage.jsx`, `EndpointInspector.jsx`)
  with tag/file grouping, persisted selection/filter state, separated Overview /
  Parameters / Request Body / Responses / Authentication / Source & AST tabs, and
  direct Specification / Interactive Reference / AI Assistant actions.
- Integrated CodeMirror 6 (`CodeMirrorEditor.jsx`, `specEditorHelpers.js`,
  `ValidationPanel.jsx`, `SpecificationEditorPage.jsx`) using minimal `@codemirror/*`
  modules with JSON/YAML highlighting, folding, search, lint diagnostics, clickable
  Go-to-line navigation, focus mode, and pointer + keyboard-resizable split panes.


## Phase 3 Intelligence handoff (2026-12-07)

Phase 3 — Intelligence (Tasks 3.1–3.5) is implemented and verified; Phase 4 has
not started. Branded `speccraft-logo.webp` integration from Section 1.1 / 2.2
remains open awaiting the owner-supplied asset.

### Phase 3 changes

- **3.1 Real Contextual AI Assistant (`POST /api/ai/assistant`, `AiCopilotDrawer.jsx`, `apiClient.js`, `aiHelpers.js`)**:
  Replaced keyword-only client answers with bounded, secret-redacted requests to
  `POST /api/ai/assistant` supporting server/Gemini/OpenAI/Local BYOK headers,
  prompt-injection boundaries, explicit `fallback_reason` notices, `AbortController`
  Cancel/Retry, project-scoped history, clickable evidence links, and a
  collapsible **What's shared** context disclosure.
- **3.2 Reviewable AI Patch Approval (`aiPatch.js`, `AiCopilotDrawer.jsx`, `App.jsx`)**:
  Added Before/After patch review cards with per-edit checkboxes, allowlist
  enforcement (`summary`, `description`, `tags`, `examples`), `baseRevision` stale
  checks, prototype-key guards, atomic spec/endpoint commit + validation re-run,
  and one-click Undo.
- **3.3 Code-Source Traceability (`route_extractor.py`, `EndpointInspector.jsx`, `MetadataEditor.jsx`)**:
  Attached bounded `provenance` (`origin_type`, `source_file`, `line_number`,
  `extraction_method`, secret-redacted `snippet_excerpt`) without polluting
  OpenAPI output; surfaced origin badges, divergence indicators on manual
  overrides, and local snippet vs GitHub source viewers.
- **3.4 Deterministic Documentation Quality (`docQuality.js`, `AstAnalysisPage.jsx`)**:
  Implemented completeness checks separated from OpenAPI structural validity
  with `passedChecks/totalApplicable` denominators, severity/category filters,
  inspector navigation, and AI Assistant fix triggers.
- **3.5 Breaking-Change Explanations (`diff_engine.py`, `diffHelpers.js`, `SpecificationDiffPage.jsx`, `SpecDiffViewer.jsx`)**:
  Added local `$ref` resolution, direction-aware enum/schema/security/doc rules,
  explicit `unknown` composition warnings + `coverage_notes`, report binding to
  `baselineId`/`targetId`/`specRevision`, per-change consumer impact explanations,
  and editable release-note drafts while keeping deterministic severities
  authoritative.


## Phase 4 Differentiation handoff (2026-12-07)

Phase 4 — Differentiation (Tasks 4.1–4.5) is implemented and verified; Phase 5
has not started.

### Phase 4 changes

- **4.1 Project Version History (`projectHistory.js`, `localStorage.js`, `projectState.js`, `SpecificationEditorPage.jsx`, `SpecificationDiffPage.jsx`, `App.jsx`)**:
  Added explicit valid-spec snapshots (`MAX_VERSIONS_PER_PROJECT = 15`),
  History panel with Restore (creates new revision without overwriting prior
  history) and Compare actions, and saved-version selectors in Change Review.
- **4.2 Documentation Drift Detection (`driftDetector.js`, `AstAnalysisPage.jsx`, `projectState.js`)**:
  Added deterministic drift checks across re-imports (`added`, `removed`,
  `contractChanged`, `docDiverged`, ambiguous rename review candidates, and
  `extractionIncomplete` mass-deletion guard).
- **4.3 API Dependency Visualization (`reactflow`, `dependencyGraph.js`, `ApiDependencyGraph.jsx`, `AstAnalysisPage.jsx`)**:
  Added approved `reactflow` dependency to `frontend/package.json` and built a
  static AST/OpenAPI `$ref` graph with search, focus neighborhood, node facts
  inspector, and an accessible text/list view.
- **4.4 Runtime Contract Verification (`contractVerifier.js`, `RuntimeVerifierPanel.jsx`, `EndpointInspector.jsx`)**:
  Added explicit user-triggered `Verify Contract` tab with mutation
  confirmation, ephemeral in-memory auth header, and schema matching reporting
  `matched`, `mismatched` (with JSON paths), `undocumented_status`, or
  `inconclusive`.
- **4.5 Read-Only GitHub PR Review (`POST /api/github/pr-compare`, `apiClient.js`, `SpecificationDiffPage.jsx`)**:
  Added read-only PR / base-vs-head comparison returning commit SHAs, diff
  reports, and copyable Markdown review comments without posting externally.


## Phase 5 Production handoff — PARTIAL / BLOCKED (2026-12-07)

Phase 5 implementation completed all capabilities supported by the approved
architecture (**5.2 Multiple device-local workspaces** and **5.5 Security &
performance hardening/tests**). Tasks **5.1**, **5.3**, and **5.4** remain
explicitly **BLOCKED** pending server-side authentication, database/object
storage, and cross-device hosting infrastructure.

### Implemented in Phase 5

- **5.2 Multiple Device-Local Workspaces (`workspaces.js`, `localStorage.js`, `Navbar.jsx`, `App.jsx`)**:
  Added `speccraft_workspaces_v1` with automatic single-project migration,
  Create / Switch / Rename / Duplicate / Confirm-Delete isolation, per-workspace
  AI Assistant context, and explicit device-local storage disclosure.
- **5.5 Security & Performance Hardening (`reader.py`, `test_security_and_perf.py`, `ExportCenterPage.jsx`)**:
  Hardened raw ZIP size and `BadZipFile` handling in `read_zip_archive`, verified
  Zip-Slip traversal, GitHub URL SSRF validation, XSS escaping in
  `to_handoff_html`, and multi-route AST extraction speed.

### Blocked Production Items (Architecture Decisions Required)

- **5.1 Private repository authorization**: Blocked on GitHub OAuth / App
  credentials and server-side encrypted session/token storage.
- **5.3 Shareable documentation hosting**: Blocked on server-side persistent
  storage/CDN and private access enforcement (local downloadable artifacts remain
  explicitly labeled).
- **5.4 Team collaboration**: Blocked on user accounts, persistent database, and
  backend RBAC enforcement.
