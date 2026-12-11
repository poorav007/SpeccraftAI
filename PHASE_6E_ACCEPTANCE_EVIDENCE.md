# Phase 6E — End-to-End Acceptance & Product Evidence

**Date:** 11 December 2026  
**Branch:** `main` (post-`21159cf`)

## 1. Automated Test & Build Matrix (Observed Results)

| Check | Command | Observed Result | Notes |
|---|---|---|---|
| Backend pytest | `backend\.venv\Scripts\python.exe -m pytest backend/tests -q -p no:cacheprovider --basetemp=backend/.pytest_tmp` | **138 passed**, 0 failed (12.97s) | Includes `test_phase6e_lifecycle_fixture.py` (multi-router FastAPI zip v1→v2, OpenAPI gen/validate, diff, Postman, Python SDK + `ast.parse`, mock server + `ast.parse`, preview-only GitHub comment with secret redaction). |
| Frontend Vitest | `npm.cmd --prefix frontend test` | **15 files, 87 passed**, 0 failed (5.35s) | Includes `phase6eLifecycle.test.js` (import, doc edits, snapshot, runtime check, impact graph, sync plan, mobile review round trip, tampered/demo/stale rejection). |
| Frontend prod build | `npm.cmd --prefix frontend run build` | **Passed** (1m 8s) | `vite build` succeeded; pre-existing chunk-size > 500 kB warning. |
| Expo Android bundle | `npm.cmd --prefix mobile exec -- expo export --platform android --output-dir mobile/.expo-verify` | **Blocked** | `CommandError: No platforms are configured to use the Metro bundler in the project Expo config.` |

## 2. Capability & Competitive Benchmark Matrix

| Capability / Area | Status | Evidence & Honest Gaps |
|---|---|---|
| Flexible import (GitHub + subfolder, `.zip`/`.py`/`.js`/`.ts`, snippet, OpenAPI JSON/YAML/URL) | **Verified (local/mocked)** | SSRF denial & redirect tests pass (`test_import_openapi_and_url_safety.py`); Postman collections explicitly unsupported. Live external GitHub/URL fetch not run in sandbox. |
| Scalar-inspired neutral-gray UI (`#202020` / `#FFFFFF`) | **Partial** | Tokens, workspace shell, sidebar tree, header/footer, and `mobile/App.js` updated & built; multi-viewport screenshots (`1366×768`–`320px`) pending owner visual signoff. |
| Runtime contract verification & manual check | **Verified (unit)** | Request/response schema & empty-body validation + secret redaction tested (`phase4Differentiation.test.js`, `phase6eLifecycle.test.js`); live browser HTTP call to local fixture server not executed here. |
| Impact dependency graph | **Verified (unit)** | Shared `$ref` & cycle-safe `getSchemaDependentOperations` tested; interactive React Flow canvas rendering pending browser click-through. |
| AI Assistant (`Ask`, `Edit`, `Audit`) | **Verified (unit/deterministic)** | Reviewable before/after patches, stale-revision block, undo, and deterministic offline fallback tested; live BYOK LLM call not executed here. |
| API Swipe cross-device review (`6M`) | **Partial** | Desktop↔mobile v1 contract, distinct same-route `change_id`s, breaking rationale gate, demo isolation, and stale invalidation verified in Vitest; physical Expo Go device test not executed here. |
| Versioned export & handoff | **Verified (local)** | JSON/YAML/Postman/SDK/Mock/Report/Handoff HTML verified; hosted `Publish` explicitly disabled/unavailable. |

## 3. Usability Pilot Script & Empty Result Table (For Owner Execution)

1. Import baseline fixture (`v1`), save Snapshot `A`.
2. Edit endpoint description, inspect Quality findings, run runtime verification (`Live HTTP` or `Manual Response`).
3. Import candidate (`v2`), review Sync Plan (cancel once, then accept preserving authored docs), run Change Review (`A` vs `B`).
4. Click **Review on mobile**, transfer Package JSON to **API Swipe** on phone, review all changes (`Request changes` with reason, `Defer`, `Approve` with breaking rationale, `Undo`), export Decisions JSON back to desktop, and confirm reconciliation.

| Participant Role | Tool (Diff vs API Swipe) | Time (min) | Correct Decisions | Missed Breaking Changes | Undo/Defer Used | Friction Notes | Would Use Again |
|---|---|---|---|---|---|---|---|
| Backend Developer | | | | | | | |
| QA Engineer | | | | | | | |
| Tech Lead | | | | | | | |
| Technical Writer | | | | | | | |

## 4. Remaining Production Requirements (Out of Scope for 6E)

- Authenticated user accounts, team roles, and server-side durable workspace persistence (database + object storage).
- Private GitHub repository OAuth/App installation and authorized PR status/comment posting.
- Hosted documentation publishing (`Publish` target) and billing/metering (Phase 6F).
- Expo `app.json` Metro platform configuration and physical iOS/Android device verification.
