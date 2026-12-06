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


## Phase 1 continuation handoff — PARTIAL / BLOCKED ON LOGO (2026-12-07)

All Phase 1 reliability checks, live GitHub import, print/PDF trigger check, and
multi-screen keyboard/contrast/responsive audits have been completed. Phase 2 has
not started and awaits owner approval plus the supplied `speccraft-logo.webp`.

### Changes in this continuation

- Block Scalar's embedded document downloads while the editor draft is invalid.
- Restore the sole AI Assistant launcher on mobile, keyboard focus on open,
  Escape-to-close, focus restoration and keyboard resizing.
- Preserve completed comparisons and specification revision IDs when an unchanged
  draft is revalidated; actual edits still invalidate the comparison.
- Collapse `.sc-export-grid` to a single column below `992px` in `main.css` to
  eliminate `768px` tablet horizontal overflow on the Export Center screen.
- Darken light-mode `--sc-accent-text-ui` (`#1D4ED8`) and `--sc-put` / `--sc-patch` /
  `--sc-warning` (`#92400E`) tokens in `variables.css` so light-mode pills and
  diagnostic badges meet WCAG AA 4.5:1 contrast.
- Add dependency-free Edge/Chromium acceptance automation in
  `tests/browserAcceptance.mjs`, plus a state regression test.

### Verification

- PASS: 66 frontend unit tests (`npm.cmd --prefix frontend test`).
- PASS: 75 backend tests (`backend/.venv/Scripts/python.exe -m unittest discover -s tests -q`, run from backend).
- PASS: production build (`npm.cmd --prefix frontend run build`), with existing
  large-bundle and third-party annotation warnings.
- PASS in browser (`LIVE_GITHUB=1 node frontend/tests/browserAcceptance.mjs`): all 15
  checks pass with 0 uncaught exceptions, including live public GitHub import
  (`https://github.com/poorav007/SpeccraftAI` @ `main`), JSON/YAML round-trip,
  invalid-draft export guards, refresh recovery, schemas, comparison
  persistence/invalidation, AI diff context, same-source re-import and
  synchronization, late-response rejection, all nine downloadable artifact types,
  file/ZIP replacement and cancellation, project/AI isolation, local regex fallback,
  persisted coverage warnings, full 50-second cold-start timeout fixture, and
  single-launcher / keyboard Escape / theme checks.
- PASS in multi-screen browser audit: 0 horizontal overflow across all 5 screens at
  390px, 768px, and 1366px; Print / Save Handoff PDF opens the print window and
  invokes `window.print()`; keyboard resize (`ArrowLeft`) and Escape focus
  restoration verified on the AI Assistant drawer; 0 light-mode contrast failures on
  all app-owned screens (1 third-party Scalar `Deploy API` element excluded); dark-mode
  `.btn-primary` white-on-`#3B82F6` remains `3.68:1` (deferred to Phase 2 Section 1.2
  palette update).
- BLOCKED (external asset): owner-supplied `speccraft-logo.webp` is not present in
  the checkout (`frontend/index.html` still points to `/favicon.svg`).

### Resume the browser checks

Use an isolated test browser profile, never a personal browser profile. The test
runner clears browser storage for the local app and accepts its confirmation
prompts. Start backend on 127.0.0.1:8011 and Vite on 127.0.0.1:5173 with
`VITE_API_BASE_URL=http://127.0.0.1:8011/api`; start installed Edge/Chromium with
`--headless=new --remote-debugging-port=9222` and an isolated `--user-data-dir`.
Run from the repository root:

```powershell
$env:LIVE_GITHUB = '1'
node frontend/tests/browserAcceptance.mjs
# SKIP_COLD_START=1 skips only the 50-second failure fixture.
```

### Exact changed files and Git handoff

Modified: `frontend/README.md`, `frontend/src/App.jsx`,
`frontend/src/components/common/AiCopilotDrawer.jsx`,
`frontend/src/components/viewer/SwaggerPreview.jsx`,
`frontend/src/pages/SpecificationEditorPage.jsx`, `frontend/src/styles/main.css`,
`frontend/src/styles/variables.css`, `frontend/src/utils/projectState.js`,
`frontend/tests/projectState.test.js`.
Added: `frontend/tests/browserAcceptance.mjs`.
No dependencies, manifests or lockfiles changed. Prior Phase 1 work is already in
commit `ac4fa45`. Review this continuation before committing on `main`.

Run commands individually; stop on any failure. Inspect the staged diff before
committing. No commit/push has been performed by the agent.

```powershell
git status --short
git add -- "frontend/README.md" "frontend/src/App.jsx" "frontend/src/components/common/AiCopilotDrawer.jsx" "frontend/src/components/viewer/SwaggerPreview.jsx" "frontend/src/pages/SpecificationEditorPage.jsx" "frontend/src/styles/main.css" "frontend/src/styles/variables.css" "frontend/src/utils/projectState.js" "frontend/tests/projectState.test.js" "frontend/tests/browserAcceptance.mjs"
git diff --cached --stat
git diff --cached --check
git diff --cached
git commit -m "fix: close phase one browser reliability gaps"
git push -u origin HEAD
```

Next: place `speccraft-logo.webp` for Section 1.1 and approve starting Phase 2.
