# SpecCraft AI — Phase 6 (Revised): Scalar-style Workspace, API Swipe and Commercial Validation

**Coding-agent execution specification | Revision: 10 December 2026 | Replaces the earlier Phase 6 document**

Repository: https://github.com/poorav007/SpeccraftAI  
Web deployment: https://speccraftai-frontend.onrender.com/#import  
Companion: existing `mobile/` Expo / React Native project  
Previous instructions: `SPECCRAFT_AI_PHASED_AGENT_INSTRUCTIONS.md` (Phases 1–5)

This is a continuation, not a rewrite. Read the previous instructions if present. This revision supersedes both the purple-heavy palette and the earlier Obsidian design. It retains all technical and mobile acceptance requirements, mandates a Scalar-style application shell, and adds a low-cost commercial validation track. All original technology restrictions and phase handoff rules remain in force. Start with Phase 6A only. Complete one subphase at a time, test, report actual files, provide exact Git commands, and stop for owner approval.

## 0. Product direction and non-negotiable constraints

**SpecCraft AI is a code-first API engineering workspace that understands backend source, verifies API contracts, and helps teams maintain specifications as the code evolves. API Swipe is its mobile companion for reviewing individual contract changes and returning accountable decisions to the engineering workflow.**

Desktop is for detailed engineering, inspection, editing, testing and release preparation. Mobile is for focused review, triage, evidence inspection and decisions. Neither should have a disconnected copy of the same API truth. Do not attempt to clone all of Theneo, Scalar or Postman. Do not add unrelated features or gamify approvals.

- Preserve the existing frontend, backend, mobile stack, deployment model and already installed dependencies. Approved additions from the earlier plan remain CodeMirror 6, existing AI provider bridge with validated structured output, and React Flow for API visualization. They are already reflected in the inspected frontend manifest. Do not install additional libraries, frameworks, database systems, parsing/lint/diff engines, test frameworks, storage services, auth providers or notification services without explicit owner approval. Use existing React state/utilities, browser persistence, Python standard library and installed backend libraries, native React Native gesture/animation APIs, AsyncStorage, and existing tests. Do not replace Scalar or Swagger rendering merely for aesthetics.
- Keep **AI Assistant** as the visible name on both platforms. Internal legacy names need not be renamed unless safely scoped. No generic fake AI; existing provider bridge only. Deterministic extraction, classification and validation do not depend on the AI provider.
- Retain useful existing functionality, local fallbacks, exports and light theme. Demo, cached, offline, incomplete, stale, unverified and live states must be distinguishable.
- Keep the exact owner-supplied `speccraft-logo.webp` in the project. Do not recreate or recolor it. If absent, flag the missing asset; use an explicitly temporary mark only until it is supplied. Verify the tracked asset and paths in both web and mobile builds. Do not add conversion tooling. If a native app icon requires unsupported conversion, report it.
- No new production hosting, paid services, or broad architecture changes are implied by approval of this document. Authenticated shared sessions and publishing may be blocked by current deployment/storage capabilities. Provide safe, honest MVP alternatives rather than insecure substitutes.
- Before any edits: inspect `git status --short`, current branch, commit, existing files, package manifests, lockfiles, runtime configuration and tests. Identify user changes and do not overwrite them. Record baseline failures. Source findings below are investigation targets, not guarantees about the current checkout. No secrets in commits, logs, screenshots or fixtures.

## 0A. Commercial objective and implementation priorities (owner direction, 9–10 December 2026)

The owner wants a self-service software product that can reach its first ten paying customers through online discovery/marketplaces, with minimal direct sales calls, support, cash investment or paid AI usage. The earlier roadmap was not explicitly built for this. This is a validation target, not a revenue promise. Do not turn the project into an automation agency or a general-purpose Postman/Scalar clone.

**Primary paid job to validate:** Before shipping an API change, discover what breaks, verify the contract and generate a review-ready evidence report for teammates or clients. A secondary use case is AI automation agencies maintaining webhook/integration contracts (e.g., workflow payload type changes, missing required properties, incompatible responses). Use existing API workflows to serve this audience; do not add n8n/Make/Zapier integrations, workflow editors, generic agents or a separate product at this stage.

| User | Trigger | Value to demonstrate |
|---|---|---|
| Solo developer / small backend team | Updating or handing off an API | Find compatibility issues before release, preserve docs, export correct artifacts |
| Freelance integration developer / AI automation agency | Changing a webhook or client integration | Check request/response payload contracts, compare versions, produce a client-facing change report |
| QA / API maintainer | Reviewing a risky change | Inspect exact evidence, test a response, review on mobile if useful |

Do not monetize the generic API reference viewer: Scalar already provides a free client and reference infrastructure. The paid hypothesis is the combined change-review, verification and handoff workflow; API Swipe is an adoption/retention experiment, not proof of willingness to pay. Do not put baseline correctness, security, essential portability or recovery behind a paywall. Keep a usable no-AI path; use existing BYOK, no default paid model calls, no hidden usage charges. Never transmit private code or real credentials without explicit informed permission.

Suggested validation offer (not approved pricing or billing implementation): free demo and basic import/reference/validation; test a $29–39 one-time early-access Pro offer around enhanced review reports, batch checks and reusable client handoffs, with optional $9–15/month hypothesis only if repeated paid usage is demonstrated. Do not claim features that are unfinished, enforce artificial limits, charge for features already promised free, or implement a payment/license mechanism yet. Check redistribution/license terms and existing project ownership before offering paid distribution. If the project remains publicly available, do not imply the public code is inaccessible or promise a proprietary moat based on hiding frontend flags.

Cost rule: target ≤ ₹2,000 in initial demand-validation cash spend (proposed ceiling, not spending authorization); zero new recurring paid infrastructure until owner approves. Existing free deployment may have cold-start and capacity limits; report them. No unbounded AI requests, paid advertisements or paid marketplace listings without approval. Track hosting, provider, payment fees, refunds, taxes and support minutes separately from revenue; do not claim profitability on gross revenue. No paid customer count unless confirmed completed transactions.

**Execution order:** 6A safety/reliability first; 6B workflow shell (apply 6C structural contract now, no interim dashboard aesthetic); 6C full visual signoff; 6D core paid-job verification and handoff; 6M mobile loop; 6E real acceptance; 6F self-service launch/demand validation. Before each subphase inspect what is already implemented. Do not restart working functionality. The owner may review the 6B/6C shell before additional styling; always stop at the phase handoff. Commercial evidence gates in 6F are not permission to introduce infrastructure.

## 1. Research and source audit (read before implementing)

### 1.1 Competitive benchmarks and what to learn

| Benchmark | Relevant documented capability | Product implication |
|---|---|---|
| Theneo | Imports existing specs/URLs/collections; code-aware documentation agent drafts PR-related updates for review | Make onboarding flexible; offer actionable review of documentation changes; retain human edits and evidence |
| Scalar | OpenAPI-based references, API client, registry synchronization, SDKs and hosted docs | Reuse existing reference infrastructure; make testing and API navigation cohesive |
| GitHub Mobile | Mobile PR reviews, comments, approvals and notifications | Mobile can be a serious review surface; retain links, reviewer context and explicit submission |
| Postman Spec Hub | API design, contract validation and governance | Findings should be actionable, based on rules and attached to exact specification paths |
| LGTM (public GitHub project) | Swipe-based PR review with AI explanations | Swipe is not unique by itself; distinguish SpecCraft through API contract granularity and evidence |

The product differentiation is the combination of deterministic source-to-contract analysis, dependency-aware change review, optional AI explanations, runtime verification and a mobile decision loop. Do not claim to be the first swipe review tool or that no competitor has similar capabilities. No equivalent dedicated API-contract swipe deck was identified in the sources inspected; this is not an exhaustive market study.

Primary reference URLs (for product concepts; see 6C for permitted Scalar design adaptation):

- Theneo AI overview: https://docs.theneo.io/ai-in-theneo/ai-overview
- Theneo import: https://docs.theneo.io/the-editor/api-management/import-your-api
- Scalar OpenAPI documentation: https://scalar.com/solutions/openapi-documentation
- Scalar source: https://github.com/scalar/scalar
- GitHub Mobile: https://github.com/mobile
- GitHub stale review behavior: https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews
- GitHub review semantics: https://docs.github.com/en/pull-requests/reviewing-changes-in-pull-requests/about-pull-request-reviews (if moved, locate the equivalent official docs)
- Postman Spec Hub: https://www.postman.com/product/spec-hub/
- LGTM: https://github.com/Haizzz/LGTM
- Apple gestures: https://developer.apple.com/design/human-interface-guidelines/gestures
- W3C pointer gestures: https://www.w3.org/WAI/WCAG22/Understanding/pointer-gestures
- W3C dragging alternatives: https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements

### 1.2 Repository evidence

Inspected public sources:

- https://raw.githubusercontent.com/poorav007/SpeccraftAI/main/frontend/src/App.jsx
- https://raw.githubusercontent.com/poorav007/SpeccraftAI/main/frontend/package.json
- https://raw.githubusercontent.com/poorav007/SpeccraftAI/main/mobile/App.js
- https://raw.githubusercontent.com/poorav007/SpeccraftAI/main/mobile/src/cardUtils.js
- https://raw.githubusercontent.com/poorav007/SpeccraftAI/main/mobile/src/sampleCards.json
- https://raw.githubusercontent.com/poorav007/SpeccraftAI/main/mobile/package.json
- https://raw.githubusercontent.com/poorav007/SpeccraftAI/main/mobile/README.md
- https://raw.githubusercontent.com/poorav007/SpeccraftAI/main/backend/speccraft/api/routes.py
- https://raw.githubusercontent.com/poorav007/SpeccraftAI/main/backend/speccraft/api/server.py

Findings to reproduce:

1. `App.jsx` recognizes five main hash screens; the empty hash leads to Import and `testing` resolves to the specification editor. Existing projects do not have a distinct actionable overview. The app already has workspace, history, state and patch helpers; extend them instead of adding competing stores.
2. Earlier web audit identified sample-first diff inputs, shallow response drift comparison, hardcoded generation metadata, stale-export warnings, and unresolved runtime verification. Reproduce these in the current code; do not reimplement an already fixed issue.
3. `mobile/App.js` currently initializes from bundled demo cards and its `handleFetchFromLan()` builds the diff payload from that sample. A successful backend call is not evidence of live project data. `mobile/src/cardUtils.js` calls `/api/ai/summarize-diff` and `/api/github/pr-review`.
4. `recordSwipeDecision()` indexes decisions by endpoint, not change ID/revision/session. Distinct field changes to one endpoint can overwrite each other. App hydration restores decisions but not necessarily the deck/session/index; demo and fetched decisions can mix. Error fallback can replace the deck with samples. There is a default PR target. The UI labels all non-breaking cards `SAFE`, has only approve/block, and lacks a deliberate undo/defer/confirmation flow. Verify race conditions and state persistence on actual devices.
5. Existing mobile native `PanResponder`, `Animated`, accessibility reduced-motion handling and action buttons are a good basis; preserve and improve them. The manifest already includes Expo, React Native, AsyncStorage and safe area context. No new gesture library is required.
6. The backend route `/api/github/pr-review` formats supplied decisions and posts to GitHub's issue-comment endpoint when a client or environment token is available. That is a comment, not a formal PR review, branch protection or merge block. The inspected route does not itself establish reviewer identity/authorization. Public write access using a server token is a security concern; verify middleware and deployment permissions, and make preview-only the safe default in Phase 6A. Inspect private repository reads and overlay access too. CORS is not authorization.
7. `/api/diff` is the deterministic comparison route; `/api/github/pr-compare` reads repository/PR comparisons; `/api/ai/summarize-diff` uses the existing AI service for summaries. Preserve each role; never let AI output become the authoritative list of changes or decision records.

Limitations of this audit: public source inspection only; the web reader did not execute the live frontend and no native device was run. Deployment parity, actual backend credentials, complete runtime paths and usability are unverified. The agent must test locally and document what remains unverified. Do not post to real PRs or send write requests to real APIs while testing.

## 2. Target workflow and product architecture

```text
New project → Import source or existing spec → API Explorer → Specification
                ↓                                  ↓               ↓
Returning user → Project Overview ────────────────→ API Testing / validation
                ↓                                                  ↓
          Sync source / compare versions / compare PR → Change Review
                ↓                                          ↓
          Reviewable sync plan                   Create API Swipe session
                ↓                                          ↓
          Preserve authored docs                 Mobile inbox / card deck
                ↓                               Inspect / Ask AI / decide
                └──────────────← Reconcile review decisions ←──────┘
                                      ↓
                           Resolve issues and revalidate
                                      ↓
                       Export & Share (version-aware)
```

Navigation: Overview, Import & Sync (visible label may be Import), API Explorer, Specification, API Testing, Change Review, Export & Share; settings/project switcher separate; contextual AI Assistant available everywhere. API Swipe starts inside Change Review; Overview shows pending reviews. Avoid a separate top-level desktop tool duplicating Change Review. On mobile: Inbox / Review / History (simple internal screen state is fine); details and summary within review. Existing responsive web and native mobile are distinct surfaces; improve both.

Data ownership: source extraction is evidence, canonical valid spec is the current editable contract, raw editor draft can be invalid, version snapshots are immutable, diff reports bind to two revisions, review decisions bind to that exact comparison, runtime test reports bind to environment and spec revision. Keep these separate but connected by IDs. An approval is not validation, a test pass is not approval, a PR comment is not a formal review, and document validity is not source freshness.

## Phase 6A — Functional reliability and safety

**Goal:** Stabilize the existing lifecycle before adding new screens or connecting mobile. Start here only.

### [ ] 6A.1 Reproduce and protect existing state

- Inspect `frontend/src/App.jsx`, `utils/projectState.js`, `utils/localStorage.js`, `utils/workspaces.js`, `utils/projectHistory.js`, `utils/aiPatch.js` and actual page/service implementations. Trace import, generate, edit, restore, workspace switch, validation, export and AI. Map current state and ownership. Keep existing single canonical project state rather than adding a new store.
- Persist source identity, revision/fingerprint, extraction metadata, diagnostics, schema evidence, raw draft, last valid spec, versions and relevant report identities with existing storage. Migration must preserve existing data. Storage errors must show unsaved status and a recovery/export option; do not silently reset.
- Async operations must capture project ID + revision or request sequence and ignore results for a switched project or obsolete draft. Cancel requests where possible. No loss of edits on refresh, format switch or workspace change. Never store API keys or auth headers in project snapshots.

Acceptance: two projects with identical paths remain isolated after switching and refresh; slow request A cannot mutate project B; corrupt storage is handled without silently destroying recoverable data; JSON/YAML round trip keeps authored and extension fields.

### [ ] 6A.2 Make export validity and freshness explicit

- Validate the actual canonical version used by each export. Invalid draft blocks exporting as current; allow deliberate export of a separately selected valid historical version only if clearly labeled. Stale source is not a syntax error: default to review/sync; require explicit acknowledgement to export outdated historical/draft artifacts with warning and revision metadata. Never label them current.
- Distinguish source unavailable, not applicable (spec-only project), stale, synchronized, partial extraction, syntax valid, spec valid, documentation quality, runtime verified and review state. Show independent statuses, not a single green check.
- Use project-supplied title, version, description and servers. No generic title/version override on regeneration.

Acceptance: edits and stale state survive reload; invalid or stale export cannot silently produce a current release; version, source revision and validation results match actual output.

### [ ] 6A.3 Fix comparison and drift depth

- Remove default unrelated demo baselines for real projects. Require explicit project snapshot, PR, current source-vs-spec or external JSON/YAML input. Demo comparison only in explicit demo mode. Use existing parser for both formats.
- Extend existing deterministic comparison utilities/engine, not a new dependency. Compare nested request/response schemas, required properties, types, enums, arrays/items, status codes, media types, path/query/header parameters, security requirements and local `$ref` changes. Use bounded traversal, reference-cycle guards and explicit unknown classification for unsupported constructs. Consider request vs response direction; do not classify all changes identically. Preserve compatibility rules for supported OpenAPI versions; do not claim full support for versions not validated.
- Emit atomic change records with category, method/path or schema scope, exact JSON pointer, old/new typed values (including absent vs null), severity, rule/reason, evidence and affected operations where deterministically known. Group in UI without losing atomic records. Stable IDs bind to baseline/target revision and change content; never use display text or endpoint alone.
- Never mark missing evidence as safe. Use breaking, potential/unknown, non-breaking and documentation-only (or equivalent explicit taxonomy). AI may explain but not reclassify the deterministic output.

Acceptance: fixtures cover nested response changes with unchanged 200 status, two changes to one endpoint, shared schema affecting multiple endpoints, enum direction, required vs optional, local refs and cycles, added/removed routes, doc-only changes, unchanged specs. Run and report actual expected vs observed results.

### [ ] 6A.4 Synchronize metadata and protect authored content

- Audit visual metadata edits, code editor changes, overlay persistence, AI patch application and generation. Use existing overlay helpers where appropriate and one update path for summary/description/tags/examples. Do not let overlay reapplication restore old content over newly saved edits. Distinguish technical source facts from editable docs.
- Preserve all authored fields during re-import and re-generation where operation identity is known. Structural conflicts and ambiguous renames become review items; don't overwrite silently. Stage candidate state before committing; cancel leaves current spec untouched. Full sync plan UI in 6B.

Acceptance: edit an endpoint in visual metadata, inspect same value in code/preview/export, re-import changed source, retain manual docs, explicitly review ambiguity. Reject stale AI patches after a newer edit.

### [ ] 6A.5 Lock down existing external-write surfaces (P0)

- Inspect `/api/github/pr-review`, `/api/parse/github`, `/api/github/pr-compare`, `/api/overlay*`, provider endpoints and any proxy routes. A public client must not exercise shared server credentials for arbitrary repos/PRs or read/write another project's sensitive data. Do not mistake CORS, a user-entered project ID, or a browser ID for authentication.
- Default PR endpoint to local/preview-only; remove or disable use of server token for untrusted arbitrary writes. Restrict any privileged existing reads to verified authorization or public-only access. No production external writes unless authenticated, authorized, bound to an actual verified review target, explicitly confirmed and tested. The mobile app must describe current GitHub bridge as a comment preview, not a branch-blocking mechanism.
- Validate schema/length/count of incoming decisions, allowlisted statuses, revision binding where available, and safely escape all markdown fields, including pipes, backticks, newlines and mentions. Empty or deferred-only input is not approval. Redact secrets, enforce bounded request sizes/timeouts and fail closed. No real GitHub mutation in tests; use existing test mocks or pure format tests.

Acceptance: unauthorized/invalid requests cannot invoke a GitHub write; preview says not posted; unknown statuses rejected; no secrets leaked; real service credentials never returned. If authentication cannot be added under current constraints, leave external writing disabled and report the production blocker.

### [ ] 6A.6 Verify real multi-file source imports

Use representative supported framework fixtures (FastAPI/Flask/Express only as currently supported), multiple routers/prefixes, typed schemas, nested models and authentication. Verify diagnostics, unsupported/dynamic routes, no execution of uploaded code, archive safety and correct revision labeling. Do not claim universal code analysis. Keep non-blocking cold-start UI; cancel/retry and explicit local mode.

**6A exit:** deterministic tests pass, actual failures listed, no unsafe PR writer available to untrusted users, no silent data loss. Supply Git handoff and stop.

## Phase 6B — Workflow refinement

**Goal:** Make the project, not import, the center of the product. Build review entry points without a fake mobile transfer.

### [ ] 6B.1 Project Overview and return flow

- Extend existing navigation/hash mapping, keep old links (`#import`, `#explorer`, `#specification`, `#review`, `#export`) working and add real `#overview` and `#testing`. Respect explicit URLs; empty/default route with a saved project goes to Overview, new users to onboarding/import. Restore sensible project-specific selections and handle browser back/forward. No reset on navigation.
- Overview header: project, source mode/repo/ref/commit if known, selected spec version, last sync, one next action. Summary: endpoint/schema counts, coverage based on transparent denominator, validation, freshness, changes and review progress. Cards/rows link to filtered Explorer, Change Review, validation or API Swipe status. Display real empty states; no fabricated recent activity, counts or live badges.
- Add simple persisted project activity entries for actual import, sync, version save, patch apply and review import/submit events. Avoid a new analytics service.

Acceptance: first visit and returning visit differ appropriately; each metric opens relevant content; multiple workspaces stay isolated and back/forward works.

### [ ] 6B.2 Flexible import and source management

- Preserve GitHub, upload and paste. Add OpenAPI JSON/YAML upload/paste and public OpenAPI URL import using existing parsing/validation. Postman collection import is desirable only if a safe, sufficiently faithful converter is possible with existing tools; if not, show no misleading active control and report blocked/unsupported. No speculative dependency.
- Existing spec becomes spec-only project; no invented source links or AST facts. Existing GitHub project can re-analyze exact branch/commit and optional subfolder if supported. Framework autodetection and unsupported/skipped files explained. Optional AI enrichment happens after verified extraction or explicit consent, not as a prerequisite.
- Public URL fetch must not become an SSRF proxy. Restrict schemes, DNS/IPs, redirects, credentials and ports, deny loopback/private/link-local/metadata destinations for server-side public fetching, bound sizes/timeouts and content; validate every hop and guard DNS rebinding or do not expose server fetching. Browser direct fetch can be offered where CORS permits; report failures honestly. Never execute imported specs or external refs automatically. Local development is explicitly separate.

Acceptance: import valid/invalid JSON/YAML, source archives and public repo; real diagnostics for errors. Existing spec preserves fields. URL denial tests and no unapproved dependency.

### [ ] 6B.3 Explorer and visual specification editing

- Endpoint search/group/filter by resource, method, tag, docs quality, severity and evidence. Inspector tabs Overview, Request, Response, Source, Quality. Each field indicates source-verified, inferred, human-authored, AI-suggested or unknown. Source link only when verified file/ref/line exists. Show full nested schema/ref paths with progressive disclosure.
- Extend existing metadata editor for safe routine edits, and CodeMirror for full raw access. The same canonical state feeds both; no separate copies. Preserve drafts, undo, format switching and resizable preview. Focus selected endpoint on navigation when possible; never discard unsaved edits to jump to a path. Existing preview via Scalar/Swagger.
- Quality findings link to precise endpoint/property and provide next action; no arbitrary AI confidence percentage. Explain unsupported source inference.

Acceptance: click missing field finding, edit and verify in code/preview/export; source and spec-only projects show correct provenance; selection remains intact.

### [ ] 6B.4 Source synchronization review plan and version selection

Create candidate extraction/spec from new source without overwriting current. Display baseline/target identity, additions, removals, changes, retained docs, conflicts and unknowns. Allow explicit review and cancel. For real structural changes, require appropriate review or documented acknowledgement before claiming release-ready. Preserve existing docs through merges. Save snapshots through existing history with reasons and immutable revision/fingerprint. Restore creates a new current revision; it does not rewrite past snapshots. Invalidate outdated validation/diff/review bindings. Change Review can compare saved versions, GitHub PR, source-vs-spec and external specs.

Acceptance: source update with additions/removals and rename ambiguity shows correct proposed plan; cancellation preserves current; accepted plan preserves descriptions; invalid comparisons never become approved.

### [ ] 6B.5 Dedicated API Testing destination and mobile entry point

Add explicit API Testing route reusing existing Scalar request infrastructure where integration allows. Carry selected endpoint and spec revision; keep environment/base URL and auth in appropriate local scope; no duplicate API client engine unless required by existing capability. Clearly separate mock/sample from real request. Contract verification implementation is in 6D. If response hook cannot access real response, do not show fake verified status.

In Change Review add `Review on mobile` entry point only for a valid, complete comparison. Until 6M implementation, expose a labeled nonfunctional roadmap note or hide action; do not pretend a session is created. Overview can show actual local review status after 6M. Desktop review remains usable without phone.

**6B exit:** complete import→overview→explorer→editor→comparison flow, real data and explicit testing surface; no dummy actions presented as working. Git handoff; stop.

## Phase 6C — Scalar-style application layout and color system (mandatory visual redesign)

**Goal:** SpecCraft should feel like the Scalar API Client/modern API Reference, not a purple AI dashboard or an unrelated black-and-white SaaS template. Match its restrained neutral surfaces, compact pane layout, typography and operation-oriented interactions while retaining SpecCraft's own name/logo, features and technical architecture. This replaces Obsidian. Apply the shell contract during 6B; complete and verify every page in 6C. No new design library, standalone Scalar API Client package, theme package or frontend rewrite without owner approval.

### [ ] 6C.0 Reference inspection and licensing

Use these exact public benchmarks, not random Dribbble shots:
- https://client.scalar.com/ — API Client: project/collection tree, tabs, request and response panes.
- https://scalar.com/products/api-client — official feature descriptions and product interface image.
- https://scalar.com/products/api-references/themes — default/modern layout and theme CSS variable guide.
- https://github.com/scalar/scalar/blob/main/documentation/configuration.md — supported layout/theme options.
- https://github.com/scalar/scalar/blob/main/packages/api-client/AGENTS.md — client layout and test surfaces.
- https://github.com/scalar/scalar/blob/main/LICENSE — MIT license for repository code; verify license at the exact version/file used, preserve notices for copied substantial portions and audit third-party assets separately.

Inspect the existing installed Scalar component/version and its CSS tokens before implementing. Record benchmark URLs, version and whether actual rendering was available. If browser access unavailable, use official interface image, docs and installed CSS; explicitly mark visual parity unverified. Do not copy Scalar branding, proprietary hosted product assets or misleading claims of affiliation. Reuse the existing embedded reference and supported configuration instead of cloning it. Do not import a newer dependency just to obtain its styling. Compare actual screenshots side by side with the reference after implementation, not just a list of CSS changes.

### [ ] 6C.1 Exact theme specification

Use Scalar's documented neutral-gray dark direction (not blue-black, purple-black, or pitch-black Obsidian). Scalar's public customization example uses #202020, #272727 and #333333 for its dark surfaces, with a pale blue accent; it is an example, not a claim these are the exact current API Client default tokens. Inspect installed default theme first. The following is the required SpecCraft baseline adapted from that reference, with accessible text pairings. If verified installed Scalar default differs, document the difference and propose a small adjustment; no arbitrary redesign.

| Semantic token | Dark default | Light |
|---|---|---|
| Canvas / main reading surface | `#202020` | `#FFFFFF` |
| Sidebar / secondary surface | `#272727` | `#F6F5F4` |
| Hover / selected / code surface | `#333333` | `#F1EDE9` |
| Border (decorative separators) | `#404040` | `#DEDEDE` |
| Control/focus boundary where necessary | `#737373` | `#767676` |
| Primary text | `#E5E5E5` | `#121212` |
| Secondary text | `#B3B3B3` | `#555555` |
| Muted essential text | `#A0A0A0` | `#666666` |
| Accent / link / selected detail | `#8AB4F8` | `#0A68A5` |
| Accent background | `rgba(138,180,248,0.12)` | `rgba(10,104,165,0.08)` |
| Primary action fill | `#E5E5E5` | `#202020` |
| Primary action text | `#202020` | `#FFFFFF` |
| AI Assistant | Same neutrals + blue accent | Same neutrals + blue accent |
| GET / success | `#6FCF97` | `#167548` |
| POST | `#8AB4F8` | `#1D4ED8` |
| PUT / warning | `#E9B96E` | `#925600` |
| DELETE / error | `#F08A8A` | `#B42339` |
| PATCH | `#C5A6F5` | `#6845B7` |

Use one centralized existing CSS token layer, map existing Bootstrap/custom components, CodeMirror and React Flow to it; set Scalar configuration to supported `theme: 'default'`, `layout: 'modern'` and synchronized dark/light settings for the installed version. Map supported `--scalar-background-*`, `--scalar-color-*`, `--scalar-border-color` and font tokens only when necessary; scope overrides so they do not leak to other components. Do not blanket override embedded component internals. Swagger alternative remains available; use supported theme/configuration or explicitly contain its contrast if it cannot be safely themed. Test actual foreground/background pairs: WCAG AA target 4.5:1 normal text, 3:1 large text and essential non-text UI boundaries. Color never substitutes for labels. Bright means readable and contrasted, not neon.

Remove gradients, conic/rainbow animation, glow, tinted page backgrounds, decorative shadows, oversize pill badges and unrelated glassmorphism. Exact supplied logo is the only pink/purple brand element (apart from semantic PATCH). Use the existing font assets or system UI stack, no new remote font dependency. Code uses existing monospace stack. Scale: 20–24px workspace headings, 14px body and controls, 12–13px sidebar labels/secondary, 12–13px code; line height 1.4–1.6. Grid spacing 4/8/12/16/24; borders 1px; corner radius 4–6px controls, 6–8px dialogs. Typical controls 32–36px tall on desktop; maintain accessible hit area and touch sizing. No large marketing title inside an active project.

### [ ] 6C.2 Persistent application shell (all web routes)

Target a full-height developer workspace, not centered page cards. Use existing React/CSS layout; flex/grid and scoped overflow. Proposed dimensions are SpecCraft adaptation targets, not measured Scalar pixel values.

```text
┌─────────────────────┬───────────────────────────────────────────────────────┐
│ logo + project  ▾   │ breadcrumb / current view       status     actions   │
├─────────────────────┼───────────────────────────────────────────────────────┤
│ Search resources    │ compact view toolbar / tabs                          │
│ OVERVIEW            ├───────────────────────┬───────────────────────────────┤
│ Import & Sync       │ resource/content pane │ contextual detail / preview   │
│ API Explorer        │                       │                               │
│ Specification       │                       │                               │
│ API Testing         │                       │                               │
│ Change Review       │                       │                               │
│ Export & Share      │                       │                               │
│                     │                       │                               │
│ ENDPOINTS ▾         │                       │                               │
│   Users ▾           │                       │                               │
│   GET /users        │                       │                               │
│   POST /users       │                       │                               │
│ Settings / theme    │ revision · saved state · backend state                │
└─────────────────────┴───────────────────────┴───────────────────────────────┘
```

- Global sidebar 232–256px (default 240px); compact/collapsible rail ~48–56px. Header 44–48px. Work area `min-width:0; min-height:0` and independent scrolling. Sidebar tree and editor body scroll within panes; keep controls visible without trapping page navigation. Status footer 24–28px when useful. No page-wide horizontal overflow or nested scroll maze. Persist per-view layout without cross-project content leakage. Keep actual hash navigation, browser history, project switching and keyboard navigation.
- Show project selector, resource search, small grouped navigation and collapsible endpoint tree using existing project data. Only show useful tree when project exists. Method labels are compact text, paths in readable monospace or compact UI font. Selected row uses neutral hover fill, not gradient border. Long paths ellipsize visually with accessible full label or tooltip.
- Clicking a tree operation takes user to active operation in Explorer/Specification/Testing using shared selection; no duplicate copies of endpoint objects. Preserve selection when switching views. Tabs inside workspace reflect real view/selection and retain unsaved draft. Do not introduce fake browser tabs or a second routing framework.
- Right detail / AI panel ~320–380px on large desktop; mutually exclusive when space is limited. AI Assistant collapsed by default; opens from header or contextual action and uses current project/endpoint. At 1366px, collapse global/sidebar or right panel when editor + preview cannot both fit meaningful minimum widths (~360px editor, ~400px preview). At narrow widths switch to single pane with accessible tabs/back actions. Never force three permanent sidebars. Layout thresholds based on actual available width. Reuse existing resizer/focus mode; keyboard adjustable splitter and reset layout action.
- Avoid duplicate title banners, duplicate toolbar buttons, KPI card walls, nested card-in-card, floating chat widgets blocking controls, giant import panels and blank space. Use flat list rows, border dividers, section headings and empty-state hints. One obvious next action. Icon-only buttons need accessible names and tooltips; no inert placeholder controls.

### [ ] 6C.3 Screen-by-screen binding contract

| Route | Required layout and main interaction |
|---|---|
| New project / Import | Narrow readable form (~640–760px) in workspace, compact import type selector and relevant fields, source diagnostics alongside or below. Explicit Try demo; GitHub/source/OpenAPI/URL support from 6B, no unrelated dashboard. Progress and failure remain inside form, never block entire shell. |
| Overview | Project name, source/commit, version and sync action in header; flat status summary and actionable issue list, recent real activity below. Avoid decorative charts or invented scores. Click issue → exact route and finding. |
| API Explorer | Shared sidebar tree or searchable list, selected operation detail as central surface. Tabs Overview/Request/Response/Source/Quality; reusable schema tree and evidence. Graph as alternate view, not always-visible visual clutter. Edit/Test/Ask AI actions use same selection. |
| Specification | Compact toolbar: format, Code/Split/Preview/visual editing, validate status, version/history, regenerate/sync actions in clear menu, download. CodeMirror and actual Scalar modern reference are resizable; use actual installed component rather than a fake preview. Keep Scalar's inner navigation only where useful; avoid simultaneous duplicate operation trees (hide via supported config when outer tree suffices). Invalid draft warning is prominent, last valid preview labeled. No large header taking editor height. |
| API Testing | Scalar-client-like request work area: selected method and URL row with Send; environment/base URL and Request Params/Headers/Auth/Body tabs; response below or beside, status/time/headers/body and contract findings; use existing testing and renderer capabilities. Reuse selection and environment; no auto-send or production mutations. Clearly separate actual response and example. |
| Change Review | Compact baseline/target selectors, severity filter/counts, list of atomic changes and selected before/after inspector. Right pane impact/evidence/AI, prominent Review on mobile entry point; preserve real severity and review state. No automatic demo baseline in real project. |
| Export & Share | Flat categorized artifact list, selected version/readiness, explicit configuration and preview of selected artifact, download/handoff actions; unsupported hosted publish clearly unavailable. No wall of brightly colored cards. |
| AI Assistant | Shared collapsible contextual panel with header, selected context, Ask/Edit/Audit actions, message area and composer at bottom. Neutral surfaces and blue focus, structured patch review and source evidence. No gradient, extra floating chat button or auto-open. |

Use actual source/data/status, not static visual mockups. Preserve existing features and keyboard/route state. Keep semantic button hierarchy: filled primary, neutral secondary, icon/ghost tertiary, explicit danger only for destructive actions. Label all statuses and error recovery paths. Loading skeleton only for unavailable data, not entire app; empty screens show next useful action.

### [ ] 6C.4 Mobile visual consistency

Apply same neutral token hierarchy to React Native, retaining the exact logo and API Swipe identity. Mobile is a review app, not a miniature Scalar client. Use safe areas, readable endpoint path, compact revision and progress bar, stacked diff snippets, risk text and large explicit actions. Keep current gestures until 6M replaces behavior. No card glow or decorative gradient. Native touch target design goals ≥44pt iOS / 48dp Android; verify font scaling, long paths, scroll, reduced-motion and screen reader. Existing Expo SDK/device compatibility must be verified, not silently upgraded; use compatible development runtime or report blocker and request approval before dependency upgrades. No claim of installed APK or store-ready app without testing.

### [ ] 6C.5 Visual signoff / regression matrix

- Capture actual before/after screenshots (if browser/device tooling available) at 1366×768, 1440×900, 1920×1080, 390×844 and 320px width. Include every route, empty/loaded/error/invalid states, dark/light, editor split, AI closed/open, selected diff, mobile review. Store only non-sensitive screenshots. If cannot render, mark visual signoff pending; give exact owner screenshot checklist, never substitute mockup as evidence.
- Verify typography, spacing, borders, no purple-tinted surfaces, consistent toolbar alignment, contrast, stable header and left nav, keyboard traversal, splitter, theme persistence, no horizontal overflow, no hidden actions or duplicate endpoint trees. Verify same project selection and spec across pages, valid JSON/YAML, no reload workaround, actual Scalar reference/Swagger switch and full previous functionality. Test narrow/mobile layout without assuming native app is same as mobile web.
- Report actual changed files, theme-token locations, exact Scalar reference/version, deviations, test/build and unresolved issues. Owner visual approval is required before marking this redesign final. A build passing alone does not prove UI quality.

**6C exit:** full shell and visual requirements implemented; actual visual evidence or clearly declared limitation; no new dependencies; no regression; Git handoff and stop.

## Phase 6D — Competitive functionality

**Goal:** Strengthen actual API understanding and verification so mobile decisions have trustworthy evidence.

### [ ] 6D.1 Runtime contract verification

Use existing Scalar integration or existing request service. Validate the actual received status, content type and response body against the selected OpenAPI operation/version, resolving supported local refs. Handle non-JSON/empty bodies, arrays, required properties, nested types/enums, nullable and unsupported schema constructs explicitly. Show actual value vs expected constraint at JSON pointer, not just compare generated examples. Validate requests where feasible. Separate pass, mismatch, unsupported/unknown, network/CORS/auth error, timeout and not tested. No AI required for pass/fail. Record environment label and spec revision, not credentials or sensitive response contents by default. Bound/redact stored evidence. Never send destructive requests automatically; explicit confirmation for write/delete in non-sandbox environments and no production write calls in automated tests. No arbitrary public server proxy; if actual response access is unsupported, implement honest manual response validation and label it manual, report live integration as blocked.

Acceptance: local fixture API with correct response, changed type, missing property, unexpected status/content type, empty response, network failure. Verify report invalidation after spec change and clear mock vs real labels.

### [ ] 6D.2 Dependency graph as impact analysis

Extend existing React Flow graph to show endpoints, request/response schemas, local schema refs and known source/security relationships with labeled edges and provenance. Selecting a changed schema highlights dependent operations; cross-link to Explorer, Change Review and evidence. Group/filter by resource and node kind; search, isolate neighbors, avoid giant graph by default. Handle shared refs and cycles. Do not invent service/database edges. Affected consumers only if known; otherwise affected API operations.

Acceptance: shared schema fixture reveals correct incoming/outgoing paths, changes highlight dependent operations, unknown relationships omitted or labeled; accessible list alternative.

### [ ] 6D.3 AI Assistant: Ask, Edit, Audit

Keep one assistant with explicit current endpoint / selected operations / project / review-card context. Ask = explanation only; Edit = reviewable field-level patches; Audit = deterministic findings plus optional AI explanations/suggestions. Contextual buttons on real findings, validation errors, runtime mismatches and diff cards. Batch suggestions preserve per-field evidence and individual approval. Show before/after and allowed fields; reject structural or stale patches by default; validate all accepted changes, undo and version them. Use existing provider bridge and structured output; constrain IDs to real context. Repository text is untrusted data, not instructions; don't send secrets or full source by default. AI offline fallback is labeled deterministic and does not claim LLM output. No autonomous approve, publish or commit.

Acceptance: genuine provider call only when configured; test malformed output, unknown change ID, stale patch, provider failure, batch partial acceptance; all core workflows usable without AI.

### [ ] 6D.4 Version-aware export and handoff

Group outputs into Download (OpenAPI JSON/YAML, SDKs, Postman, mock), Handoff (reports/bundles), Publish (only if actual authorized hosting exists). Show exact version/revision/validation/freshness/review status and contents. Existing SDK/mock output should compile/run for supported fixtures. Export review summary and unresolved items where appropriate, redact credentials and sensitive data. Do not treat local HTML as hosted publication. Block release-ready claims for unresolved required review or breaking issues; allow explicit non-release draft export with visible status. Preserve old formats.

**6D exit:** demonstrable source→spec→runtime test→impact graph→AI explanation→versioned handoff. Git handoff; stop.

## Phase 6M — API Swipe: first-class cross-device review MVP

**Goal:** Turn the existing swipe prototype into a functional review companion using real project changes. Implement this after 6D, before the final acceptance phase. The web-to-mobile-to-web loop is the primary deliverable. Do not wait for account systems or paid hosting to demonstrate it safely.

### [ ] 6M.1 Define a shared review contract

Use existing FastAPI/Pydantic and JS helpers to validate a small, versioned data contract. The following is a conceptual shape; choose actual field names consistent with existing code and document them. Do not add a cross-platform build system merely to share types.

```json
{
  "schema_version": 1,
  "session_id": "opaque-unique-id",
  "project_id": "existing-project-id",
  "project_name": "Checkout API",
  "created_at": "ISO-8601 timestamp",
  "source_mode": "project",
  "baseline": {"revision": "immutable-baseline-id", "fingerprint": "content-hash"},
  "target": {"revision": "immutable-target-id", "fingerprint": "content-hash"},
  "comparison_fingerprint": "canonical-comparison-hash",
  "github_target": null,
  "changes": [{
    "change_id": "stable-id-within-comparison",
    "method": "POST",
    "path": "/orders",
    "pointer": "/paths/~1orders/post/requestBody/...",
    "category": "required_property_added",
    "severity": "breaking",
    "before": {"present": true, "value": false},
    "after": {"present": true, "value": true},
    "rule_reason": "Previously optional request field became required",
    "affected_operations": ["POST /orders"],
    "evidence": [],
    "explanation": null
  }]
}
```

This is illustrative, not a fixture to display as a real review. JSON pointers must be complete in actual data. A verified GitHub target contains owner/repo, PR number, base SHA and head SHA; otherwise null. Include exact spec snapshots or relevant bounded snippets only when needed and approved for transfer; default to minimum necessary evidence. Never transfer keys, auth headers, full repositories or unredacted runtime payloads. An unknown impact is not a safe change. Define schema version migration/rejection and canonical serialization; validate count/size/depth. Generate one deterministic card per atomic diff change; grouping can be navigational only. Use hash of canonical revision IDs, operation/scope, pointer, change kind and before/after data, using existing/standard capabilities. Disambiguate actual duplicate records; stability across re-renders and devices is mandatory. IDs must not be generated by AI.

A decision contains session ID, comparison fingerprint, change ID, decision ID, status (`approved`, `changes_requested`, `deferred`), reason/comment, timestamp and revision binding. Device timestamps are advisory; identity is unverified in manual transfer mode. Use explicit `pending` state for missing decisions. Support multiple changes on one endpoint without collision. Do not call a local nickname an authenticated reviewer.

Acceptance: same comparison yields stable IDs; two changes to same route remain distinct; wrong fingerprint, malformed record, unknown ID, duplicate/conflicting decisions and oversized input are rejected or explicitly resolved; no sample data appears in real package.

### [ ] 6M.2 Build the desktop-to-phone transfer, then return decisions

Start with a dependency-free transport. In Change Review, select a valid real comparison and click `Review on mobile`. Preview the exact project, revisions, number of changes, risk breakdown and evidence included. Create and persist a local review package and session record using existing web storage. Offer download JSON and copyable JSON text. On mobile, provide a multiline paste/import review package screen using existing native controls; no new file picker or clipboard dependency. If existing platform capability permits, support file sharing; otherwise manual copy/paste is sufficient. Include clear instructions to transfer data to a trusted device securely. Do not upload packages to public file-sharing services. Sample mode is a distinct explicit entry point with a demo session namespace; cannot post or attach demo decisions to a real PR.

Mobile accepts the package, validates it, and shows actual changes, even when backend and AI are unavailable. At review summary, export/copy selectable decision JSON via existing controls. On desktop, import that JSON into the original session, validate IDs and exact comparison revision, display the proposed imported decisions, and require confirmation. Save review status to project state and surface it in Overview and Change Review. Imported decisions are advisory and locally recorded, not authenticated authorizations. If target changed, mark session stale and retain its history; do not automatically apply any decision to current change list. An empty comparison should not open a misleading approval deck. Partial review can be saved/returned but remains pending.

Optional transport enhancement only if demonstrably safe with existing infrastructure: small backend-mediated, short-lived capability-token session exchange using Python standard library randomness, digest comparison and scoped read/write permissions, explicit expiration/revocation, rate limits and bounded storage. Do not put secrets in URL query strings/logs, expose global review lists, trust raw project IDs, use predictable codes or imply durable persistence from process memory. A capability link is not an authenticated identity. If current deployment cannot safely enforce permissions/expiry or is ephemeral, keep manual transfer as the supported MVP and report online synchronization as blocked. No QR library, new auth, database or cloud service without approval. Never force the user to transfer private source to a hosted service.

Acceptance: create real comparison on web, transfer to phone, review multiple changes, return decisions and see exact status in original web project. Works without provider or network after transfer. Wrong-project and stale imports never overwrite current decisions. Demo and real sessions never mix. Report actual device/transport verification; if only tested locally, say so.

### [ ] 6M.3 Rework native app state and review inbox

Refactor existing `mobile/App.js` and `mobile/src/cardUtils.js` incrementally; use small native components/helpers if appropriate. Preserve existing Expo configuration and dependencies. Build three primary views: Inbox, active review, History. Details and summary are subviews of review. No full desktop editor, generic API client, notification SDK or new router required. Inbox shows locally available packages (not a claim of server assignments), project, revisions, risk counts, progress, freshness-known/unknown and last activity. Empty state: Import review package or Try demo; settings for backend URL/theme remain secondary. Remove default hardcoded PR target for real sessions. Remove sample-based `Fetch Live Diff` behavior; if a real backend retrieval is supported, require actual session identity. Demo fetch must be called demo.

Persist each package, decisions, current change ID, view/progress and unsubmitted state in AsyncStorage. Resume exact pending card on restart, not index zero. Use migration that keeps legacy sample decisions isolated, never attaches them to real comparisons. If storage fails, show unsaved state and allow safe manual export. Prevent duplicated submissions from rapid taps/gestures; use functional state updates and a transition lock. Session reset requires confirmation and scopes only the selected draft. Offline connection failure preserves real data, never replaces it with demo.

Acceptance: two sessions with same endpoint independently persist; app kill/relaunch resumes progress; rapid gesture/tap records one decision; storage/connection failure preserves current deck; demo decisions cannot enter live review.

### [ ] 6M.4 Swipe experience, detail view and decision semantics

Use existing PanResponder/Animated, or existing native capabilities. Determine dimensions on layout/window change, horizontal intent threshold with vertical scroll allowance, cancel/termination returns card to origin, no accidental velocity-only commit on tiny movement. Animate briefly, respect reduced motion; provide tactile visual feedback without adding dependencies. Use Scalar-style neutral gray surfaces, explicit severity/risk, accessible action buttons and screen reader labels. Avoid swipe-only functionality and dating-app gamification.

Proposed card hierarchy:

```text
SpecCraft AI                  Review inbox
Checkout API / PR #42 (only if real target)
Baseline → Target       3/8 decided · 2 deferred
------------------------------------------------
POST /orders                  BREAKING CHANGE
Required field added
Impact: older callers may omit shipping_tier.
Request body / shipping_tier / required
BEFORE: false                 AFTER: true
[View evidence and impact]
[Ask AI Assistant] (when configured)
------------------------------------------------
[Request changes]   [Defer]   [Approve]
Swipe left to request changes; right to approve
[Undo]                          [View all]
```

- Right swipe creates draft approval for this change only; left opens request-changes reason flow (cancel restores card); Defer is a separate visible action leaving unresolved item. Tap opens details without triggering gesture. Buttons perform same semantics and validation as gestures. Breaking/potential/unknown changes require explicit acknowledgement and written rationale for approval; no automatic approval or bulk approve of risky changes. Request changes requires a reason. Never silently apply an API patch, merge, block a GitHub PR, send a request, or publish from a swipe.
- Show concise actual change summary, exact pointer and before/after including missing vs null. Details: full relevant request/response fragment, rule reason, source file/line/revision if known, affected operations, migration suggestion clearly labeled AI or human/deterministic, test evidence only when actually available. Long paths/code scroll inside detail without horizontal gesture conflict. No fabricated consumer names. Safe label replaced with non-breaking or unknown. Separate method, severity, and decision colors. Grouping and severity filters do not hide undecided items from counts.
- Add undo for unsubmitted action; edit previous decision from summary; after a submitted/imported record, preserve an explicit superseding record rather than quietly rewriting history. Progress shows decided, deferred, pending, approved, changes requested separately; completion is not approval. Empty deck and zero changes have distinct states. For stale/offline freshness unknown, display clear status and prevent authoritative current approval claims.
- Keep one-hand controls reachable above bottom safe area. Test long text, font scaling, screen reader, both platform orientations supported by current app, gestures during scroll, keyboard in reason dialog, reduced motion. Use no swipe carousel dependency.

Acceptance: correct gesture/button actions, reason cancellation, high-risk confirm, defer and revisit, undo, summary edit, no action during rapid double taps, correct counts, screen reader labels and no clipped action controls. On a 320–390 width device all controls usable.

### [ ] 6M.5 AI Assistant inside API Swipe

Use existing backend `/api/ai/summarize-diff` and `/api/ai/assistant` only after checking payload compatibility. Deterministic cards remain authoritative even if the LLM omits, adds, mislabels or reorders them. Map validated optional explanation to known change IDs; if existing provider response lacks stable IDs, extend structured bridge with allowed IDs rather than fuzzy matching by endpoint. Do not send entire package automatically. Ask only on explicit action; use bounded change context and selected relevant evidence; redact credentials and sensitive values. Existing provider settings apply only where safely available; do not transfer web BYOK credentials to phone. If provider requires configuration and mobile lacks safe support, offer deterministic explanation or desktop handoff, report AI unavailable. Label AI output and provider failure. Suggested questions: Why is this breaking? What callers may be affected? How could this be migrated? What evidence is missing? No hallucinated source, test or consumer evidence; no approval decision by model. Mobile AI may suggest a reviewer note but user explicitly edits/accepts it.

Acceptance: real AI response attached to correct change ID, two changes same route don't collide, invalid model output ignored, provider outage leaves core review usable, no secrets in logs/package.

### [ ] 6M.6 Review summary, reconciliation and GitHub integration boundaries

Summary displays exact project and revisions; per-change decision/reason, unresolved counts, risk acknowledgements, stale/unknown status and actual submission state. User can revise drafts. Submit/export explicitly confirms destination and content. Manual transfer label `Export decisions` / `Import decisions`, not `Synced` until verified. Desktop reconciliation only accepts matching session/comparison IDs and allows reviewer to inspect conflicts; repeat import idempotent. Keep history and link decisions to exact endpoint and pointer; requests for changes become actionable desktop items, not automatic code edits. Fixing a change creates a new candidate comparison; prior decisions remain historical. Stale check compares current spec/source revision as appropriate; if GitHub head changed or cannot be verified, do not claim current approval. Review status is independent from diff severity and runtime validation.

GitHub: reuse existing preview route after 6A security fix, show markdown preview with review counts, baseline/head SHA, reasons and unresolved items. Do not post to hardcoded PR or use a shared server token. If verified authenticated posting is unavailable, provide copyable comment preview and explicit manual paste instructions. A posted comment is not formal approval or merge blocking. Actual formal reviews require separately verified permissions and current head revision; do not implement unauthorized infrastructure or auto-merge. Repeated attempts must not duplicate external writes; without safe idempotence/reconciliation, leave posting disabled. If user approves production authentication later, use explicit reviewer identity/authorization, secure credential storage, revision and permission checks, audit trail; do not claim this functionality in the current MVP.

Acceptance: one real session round trip; unresolved items visible; duplicate import no double counts; changed target invalidates review; preview-only path cannot issue external writes; actual PR linkage only when verified; report what's not supported.

**6M exit:** native or clearly scoped emulator/device tests, full real package round trip, two changes per endpoint, undo/defer, stale and offline behavior, no external mutation, no unapproved deps. Update mobile README, web help and API contract docs. Git handoff and stop.

## Phase 6E — End-to-end acceptance and product evidence

**Goal:** Verify the entire lifecycle, not just that UI components build. Do not move to more features before this is demonstrated.

### [ ] 6E.1 Realistic lifecycle fixture

Use an existing or locally authored non-sensitive backend project with multiple routers, 30–50 endpoints if feasible, shared nested schemas and auth. Include baseline + candidate with added required field, removed response property, type change with same HTTP 200, doc-only edit, new optional filter and two distinct changes on same route. Record supported/unsupported constructs. Test this sequence:

1. New user imports source; overview reflects actual endpoints/schemas/diagnostics; save version A.
2. Inspect evidence; add manual descriptions and optional AI patches; approve selected patches; JSON↔YAML round trip; refresh and verify content. Import existing OpenAPI as a second isolated project.
3. Test fixture API actual correct and mismatched responses; navigate directly to findings; graph identifies affected operations.
4. Modify source; stage sync plan; preserve authored docs; compare versions A/B and verify expected atomic change list and severities. Cancel once and retry; no data loss.
5. Open API Swipe from real comparison; import package into native app; review with two same-endpoint changes, high-risk acknowledgement, request reason, defer and undo; restart app; finish partial/full decisions; transfer back to web.
6. Web attaches decisions to exact changes and marks unresolved items; create a newer target and verify old approvals do not apply. Generate safe PR comment preview (no live write).
7. Resolve issues in a new candidate, revalidate, select release version, export JSON/YAML, Postman, supported SDK/mock, handoff. Verify contents and compile/run outputs in safe local environment where tooling exists.
8. Repeat with AI provider unavailable, backend cold start/disconnect, storage quota/failure and browser refresh. Document feature-specific fallback and limitations.

### [ ] 6E.2 Test and security matrix

Use current package test scripts and backend tests; inspect actual commands rather than assume pytest or node tooling is configured. Frontend manifest observed `npm test` (Vitest) and `npm run build`; mobile manifest observed `npm start` / Expo Go, with no dedicated test script. Use existing utilities/pure tests and manual device checklist; do not install test frameworks. Test native app on actual phone if available; if not, provide reproducible instructions and mark unverified. Verify web theme responsive widths, keyboard, loading, focus, actual logo. Test secret redaction, unsafe URL fetch, unsupported refs, archive limits, project isolation, public write denial, package tampering, oversized input, offline and stale state, duplicate decisions, and review/approval distinction. Test only controlled fixture endpoints and mocked GitHub responses; never use production mutations. Measure actual load/operation time where possible; don't invent benchmark data.

### [ ] 6E.3 Product validation, not just implementation

Compare actual demonstrated workflows against competitive benchmarks: import flexibility vs Theneo, reference/testing UX vs Scalar, mobile review handoff vs GitHub Mobile and LGTM. Mark each capability `verified`, `partial`, `blocked`, `not tested` or `out of scope`; never treat code presence as proof. Run a small usability pilot if actual participants available (backend developer, QA, tech lead, technical writer): review same fixture using normal diff and API Swipe, record time, correct decisions, missed breaking changes, undo/defer use, transfer friction and whether they would use again. Suggested targets, not measured claims: no lost decisions, no unsafe approvals, zero stale decision applications, no invented change evidence; compare median review time and accuracy without sacrificing correctness. Do not require speed at expense of risk review. If participants unavailable, give owner test script and empty result table. Capture screenshots only from real builds; label mockups as such. Document remaining production requirements: auth, durable storage, collaboration, private repo and hosted docs, any blocked SDK/platform upgrades. Update docs with actual feature scope and manual transfer steps.

**6E exit:** complete evidence matrix with test commands/results, recorded unresolved gaps, no fake success claims. Provide Git handoff and stop. Do not begin 6F or production expansion without owner approval.

## Phase 6F — Self-service commercial validation and distribution readiness

**Goal:** Learn whether real users will pay for API contract verification and review with minimal manual selling. Implement only after the owner approves 6E. This is a commercial experiment, not a new billing/auth/marketplace integration phase. Preserve all prior free workflows and security gates.

### [ ] 6F.1 Make the paid job demonstrable in under three minutes

Prepare a non-sensitive demo with two API revisions and a changed webhook payload that breaks an existing integration. A visitor must be able to discover the product, open the example without signup or AI key, inspect the evidence, see which clients/operations may be affected (only if known), run a safe contract check or inspect a clearly labeled sample result, and generate a redacted handoff report. Mobile review is optional, not required to obtain value. Use a real deterministic diff, not prerecorded fabricated results. Show what is free, what is a proposed paid offer and what is not built. Build a short README/quickstart, copyable sample requests and troubleshooting for common errors. Make onboarding useful even when Render is sleeping or AI is unavailable. Measure actual time to first meaningful result; target ≤3 minutes for demo, ≤5 minutes for first supported import+comparison; record actual timing and blockers. No forced account or sales call.

### [ ] 6F.2 Define the product offer before writing billing code

Test the 0A pricing hypotheses with a clear offer page or existing README/landing content: who it is for, specific problem, outputs, example report, actual limitations, proposed early-access price, and a truthful interest/checkout action only if an owner-approved payment service exists and terms/eligibility are verified. Otherwise provide copy and manual owner setup steps; no fake checkout, collection of card data, client-side fake licenses or misrepresented purchase. No subscription until recurring usage is evidenced; BYOK avoids subsidizing unlimited model costs. Verify what support, refunds, update period and access a one-time price would include. Keep the paid offer distinct from free Scalar rendering and from any existing open-source license obligations.

### [ ] 6F.3 Marketplace-first distribution feasibility

| Channel | Initial use | Gate / caveat |
|---|---|---|
| GitHub repo + existing hosted app | Searchable demo, example OpenAPI fixtures, quickstart and release notes | Discovery channel, not a paid marketplace; no guaranteed traffic |
| GitHub Actions Marketplace | Later free discovery via a narrowly scoped contract-check action if existing engine can be called safely | Requires a separately approved packaging/action task; no new app architecture now; Actions listing does not automatically provide paid checkout |
| GitHub Marketplace paid app | Potential later paid distribution if the product becomes a GitHub App | Paid publisher/listing verification and installation requirements apply; official docs currently cite 100 installations for GitHub Apps. Not an immediate path to 10 paid customers; verify current requirements before implementation |
| External digital-product marketplace | Explore an early-access package/license or supported distribution | Owner must verify seller eligibility in India, software terms, delivery/entitlement, payouts, fees/taxes/refunds and licensing; do not assume approval or add checkout dependencies |

Official GitHub references (checked 10 Dec 2026): https://docs.github.com/en/apps/github-marketplace/creating-apps-for-github-marketplace/requirements-for-listing-an-app and https://docs.github.com/en/apps/github-marketplace/github-marketplace-overview/about-github-marketplace-for-apps. Do not create marketplace listings, spend money, publish external content or register accounts without owner authorization. Prepare only copy, screenshots from real build, tagged release instructions, demo assets, and feasibility notes. Do not pivot to a Shopify/Zid/Salla app without separate evidence that this developer tool fits that marketplace; yesterday's regional marketplace discussion was about other micro-SaaS opportunities.

### [ ] 6F.4 Measure actual conversion and support cost

Track, using owner-maintained aggregate counts or existing privacy-safe capabilities (no new analytics service): qualified visits, demo starts, first successful comparisons, generated reports, price/checkout clicks, confirmed paid orders, refunds, repeated use, support requests/minutes, AI/hosting/payment cost. No fabricated users, reviews, traffic, conversion or events. Do not capture private payloads/credentials. Separate interest clicks from payment. If telemetry is unavailable, provide a simple manual measurement table and mark unknown values rather than add dependencies. Proposed initial demand target: 10 distinct paying customers, not 10 signups; measure actual conversion over an owner-chosen test window. Example: at hypothetical 2% visitor-to-paid conversion, 500 qualified visitors would be needed for ten purchases; at 5%, 200. These are scenarios, not forecasts. Example gross revenue 10 × $29 = $290 before fees, refunds, taxes, infrastructure and support. No guarantee.

Decision gate: if visitors cannot finish the demo, fix onboarding; if they finish but do not want to pay, test a sharper offer or audience before adding features; if people pay and reuse, consider recurring plans and authenticated sync only with owner approval. API Swipe is measured for repeat review utility and transfer friction, not presumed revenue driver. Collect optional feedback without requiring calls. Do not implement enterprise SSO, cloud database, automatic paid billing or extra integrations merely to appear production-ready.

**6F exit:** real demo and honest positioning, distribution feasibility report, pricing hypothesis and validation tracker, actual measured results if available (otherwise pending), known limitations, exact Git handoff. Stop; no automatic launch or billing.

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
