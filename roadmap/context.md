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

