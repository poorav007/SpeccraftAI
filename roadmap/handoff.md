## 3. Mandatory Git handoff — after EVERY subphase (6A, 6B, 6C, 6D, 6M, 6E, 6F)

No automatic commit or push; no `git add .`, force push, reset, clean or stash of user changes. Use actual branch and actual filenames. Before report inspect `git status --short`, `git diff --stat`, `git diff --check`, and staged changes. Include only phase-owned files; if a file contains unrelated edits, explain and isolate hunks or ask owner to resolve before staging. Do not stage secrets, untracked generated caches, build artifacts or sample credentials. Lockfiles only if truly changed by approved work.

For every subphase, output:

1. Status COMPLETE / PARTIAL / BLOCKED, task checkboxes, acceptance criteria met and exact outstanding items. No check for unverified work.
2. Behavior changes and actual user flow; screenshots/manual reproduction where possible.
3. Added, modified, deleted, renamed file paths individually, with purpose. Identify files already dirty before work.
4. Commands run and actual results, failures and environment limits; native/deployment testing clearly separated. Dependencies and infrastructure changes (expected none unless explicitly approved).
5. Security, data migration and known regression risks, next subphase prerequisites.
6. Copy-paste-ready Git commands with actual paths and actual remote/branch. If nothing changed, do not fabricate a commit. If tests fail, do not present a release-ready commit without explaining failure. Do not execute these commands unless owner explicitly requests.

Template (replace placeholders; do not output generic paths in actual report):

```bash
git status --short
git diff --check
# Stage exact files added/modified/deleted by this phase (git add -A -- also handles deletions).
git add -A -- "actual/phase-file-1" "actual/phase-file-2"
git diff --cached --stat
git diff --cached --check
git diff --cached --name-status
# Verify no unrelated staged files or secrets before committing.
git commit -m "fix: stabilize project state and API contract review"
git push -u origin HEAD
```

Use `git add -p -- <actual-path>` for mixed user/agent edits when safe and clearly documented. If unrelated files already staged, stop and report; plain commit includes all staged changes. Suggested messages (adjust to actual scope):

- 6A: `fix: stabilize project state and contract comparison`
- 6B: `feat: introduce project-centered API workflows`
- 6C: `style: adopt Scalar-style workspace and neutral theme`
- 6D: `feat: deepen API verification and contextual assistance`
- 6M: `feat: connect API Swipe with revision-bound review sessions`
- 6E: `test: verify end-to-end API review lifecycle`
- 6F: `docs: prepare self-service commercial validation and distribution`

Stop after the report. Ask for approval to start the next subphase only after this handoff. No hidden work, no automatic progression.

## 4. Initial agent prompt

Read this file and the previous phased instructions completely. Inspect the actual repository and baseline tests. Begin Phase 6A ONLY. Preserve existing technology constraints, exact logo, AI Assistant name, and useful features. Prioritize the public GitHub write safety issue and canonical project reliability. Do not start later subphases yet. After finishing, provide the exact changed files, verification results, actual Git commit/push commands and stop for approval. API Swipe is now part of the core workflow, not a separate decorative demo. The Scalar-style application shell and neutral-gray theme replace both Obsidian and the earlier purple-heavy theme. Do not claim any functionality that is not demonstrated. The first ten paying customers are a validation objective, not an implementation claim. Do not introduce new billing, marketplace, analytics or cloud dependencies.
