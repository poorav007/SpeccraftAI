# Working in SpecCraft AI

Start with CURRENT_TASK.md and PROGRESS.md. Consult PROJECT_MAP.md for the relevant entry point and DECISIONS.md for constraints. Read only the active section of the phase file linked in CURRENT_TASK.md. These five files are the handoff between sessions.

## Context budget

- Inspect branch, HEAD, working tree and staged paths before editing. Existing uncommitted Phase 6A work belongs to the owner. Preserve it across sessions.
- Search by symbol or exact path. Read the smallest useful range around a match. Skip dependencies, build outputs, caches, temporary browser profiles and secrets. Capture long test logs locally and report counts plus the first actionable failure.
- The December 2026 revised master is authoritative. Its verbatim slices live in `roadmap/`. Consult `context.md` for cross-phase constraints and `handoff.md` at a phase boundary. Consult the archived master only to resolve a discrepancy. Order is 6A, 6B, 6C, 6D, 6M, 6E, 6F.

## Implementation

- Follow the owner's current scope and approval gates. Extend the existing React/Vite web app, FastAPI backend and Expo/React Native companion. Keep current persistence, rendering, deployment and dependencies. CodeMirror 6, React Flow and the existing AI provider bridge are already approved for their specified roles. Ask before adding technology or infrastructure.
- Reproduce the issue through its normal entry point. Check existing tests and callers, then make the smallest complete change. Preserve authored data, workspace isolation, recovery, offline fallbacks and light theme. Keep secret values out of snapshots, logs and fixtures. Use mocks for external services and writes.
- At task completion, use the requested **Ponytail** skill when installed and available. Read its instructions on first use. If unavailable, record that in the handoff and perform the repository checks below. Plugin setup is separate from application dependencies.
- Verify relevant tests and acceptance criteria. Replace obsolete entries in PROGRESS.md and CURRENT_TASK.md. Update PROJECT_MAP.md for changed boundaries and DECISIONS.md for owner-approved decisions. Keep each file short.
- Report COMPLETE, PARTIAL or BLOCKED, the actual files and their purposes, tests and results, migration/security risks and outstanding checks. Check unstaged and staged changes. Give exact file-scoped Git commands for the actual branch and remote. Leave commits and pushes to the owner unless explicitly requested. Stop for approval before starting another task.
