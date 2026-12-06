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
