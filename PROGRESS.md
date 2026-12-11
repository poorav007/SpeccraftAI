# Progress

**Checkpoint, 11 December 2026.** Phase 6A landed in e38e3a6 on main.

| Phase | Evidence and status |
| --- | --- |
| 1 | Draft persistence and browser reliability landed in `ac4fa45` and `c7f6ff7`. |
| 2 | Workspace UI, Explorer and CodeMirror landed in `17237f1`. |
| 3–4 | AI, history, drift, graph, verification and PR comparison landed in `5351932`. Existing feature coverage does not establish full roadmap acceptance. |
| 5 | `5d47881` explicitly records **partial** completion. Device-local workspaces exist. Authenticated shared projects and publishing remain open. |
| 6A | **Local implementation and automated verification finished.** Local changes cover preview-only GitHub comments, public reads, overlay isolation, persistence/recovery, revision-aware edits and exports, structural diff evidence, and import verification. No phase signoff or deployment. |
| 6M | **Local implementation and automated verification finished (6M.1–6M.6).** Implemented shared v1 `speccraft.review_package` & `speccraft.review_decisions` contract (`mobileReviewContract.js`) with deterministic `change_id`s, secret redaction, and stale/demo isolation; wired desktop `Review on mobile` package export, decision import reconciliation, and `ProjectOverview` review status; refactored `mobile/App.js` & `mobile/src/cardUtils.js` with Inbox/Review/History views, AsyncStorage session persistence, swipe + button semantics with required reasons/risk ack, undo, summary export, and bounded AI questions. Pending owner review, physical device test, and approval before 6E. |

## Verification on record

- Baseline at HEAD: 121 backend and 78 frontend tests passed.
- Latest completed unit runs before setup: 124 backend tests passed with `python -m pytest -q -p no:cacheprovider` from `backend/` using its venv. All 82 frontend tests passed with `npm.cmd --prefix frontend test`.
- Final browser lifecycle: 21 checks passed, zero uncaught exceptions. Covered visual edits, stale export acknowledgement, re-import, workspace isolation and recovery. Vite production build passed with a chunk-size warning. Expo offline export passed for Android and iOS. Both shipped logo files match the supplied WebP byte for byte.
- Native-device behavior, deployed Render parity and authenticated writes are unverified. Shared GitHub writing stays disabled. Multi-file FastAPI evidence includes nested model extraction and an explicit diagnostic for an unexpanded authentication dependency.

## Current setup

The complete master and its nine ordered slices are in `roadmap/`. Reassembly matched all 78,769 original bytes, SHA-256 `f62f679aa3589753e158bc5ab7630e8b7aa670d8cef70228da321afc955f071e`.

Ponytail setup was attempted. GitHub returned “Repository not found” for `dietrichayala/ponytail`; Codex could not find `ponytail@ponytail`. Installation and invocation remain pending a valid accessible marketplace or connection.
