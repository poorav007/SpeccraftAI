/**
 * Pure utilities for the SpecCraft Expo Go Swipe Reviewer:
 * - LAN IP normalization (phones cannot use localhost:8000)
 * - Decision state persistence helpers
 * - Live /api/ai/summarize-diff fetcher with timeout & offline fallback
 */

export const STORAGE_KEYS = {
  LAN_URL: "speccraft_mobile_lan_url",
  DECISIONS: "speccraft_mobile_decisions",
  SESSIONS: "speccraft_mobile_sessions_v2",
};

/**
 * Normalize user-entered laptop LAN address (e.g. "192.168.1.42" -> "http://192.168.1.42:8000").
 */
export function normalizeLanBaseUrl(rawInput) {
  const trimmed = String(rawInput || "").trim().replace(/\/+$/, "");
  if (!trimmed) return "";

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (!parsed.port && parsed.protocol === "http:") {
      parsed.port = "8000";
    }
    return parsed.origin;
  } catch {
    return "";
  }
}

/**
 * Record an Approve or Block swipe outcome for a single diff card.
 */
export function recordSwipeDecision(decisionsMap, card, decision, timestamp = new Date().toISOString()) {
  const next = { ...(decisionsMap || {}) };
  if (!card || !card.endpoint) return next;
  next[card.endpoint] = {
    endpoint: card.endpoint,
    severity: card.severity || "unknown",
    one_line_impact: card.one_line_impact || "",
    decision: decision === "approved" ? "approved" : "blocked",
    decided_at: timestamp,
  };
  return next;
}

/**
 * Compute aggregate counts from persisted swipe decisions.
 */
export function summarizeDecisions(decisionsMap) {
  const entries = Object.values(decisionsMap || {});
  const approved = entries.filter((d) => d.decision === "approved").length;
  const blocked = entries.filter((d) => d.decision === "blocked").length;
  return {
    total: entries.length,
    approved,
    blocked,
  };
}

/**
 * Fetch diff cards directly from the laptop backend `/api/ai/summarize-diff` over LAN.
 */
export async function fetchDiffCardsFromLan(lanInput, diffPayload, timeoutMs = 25000) {
  const baseUrl = normalizeLanBaseUrl(lanInput);
  if (!baseUrl) {
    return { ok: false, error: "Invalid LAN IP or URL (example: 192.168.1.42:8000)." };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${baseUrl}/api/ai/summarize-diff`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(diffPayload),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      return { ok: false, error: `Backend returned HTTP ${res.status}` };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      error: err?.name === "AbortError" ? "LAN connection timed out." : err?.message || "Unreachable",
    };
  }
}

/**
 * Parse shorthand PR reference like "poorav007/SpeccraftAI#12".
 */
export function parsePrTarget(rawInput) {
  const match = String(rawInput || "")
    .trim()
    .match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#(\d+)$/);
  if (!match) return null;
  return {
    owner: match[1],
    repo: match[2],
    prNumber: Number(match[3]),
  };
}

/**
 * Format a comment preview without posting to GitHub.
 */
export async function previewGithubComment(
  lanInput,
  { owner, repo, prNumber, decisions, timeoutMs = 25000 }
) {
  const baseUrl = normalizeLanBaseUrl(lanInput);
  if (!baseUrl) {
    return { ok: false, error: "Configure a valid Backend URL / LAN IP first." };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${baseUrl}/api/github/comment-preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner,
        repo,
        pr_number: prNumber,
        decisions: Object.values(decisions || {}),
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `Comment preview failed (${res.status})` };
    }
    return { ok: true, data: body };
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: err?.message || "Failed to reach backend PR bridge." };
  }
}

export const REVIEW_CONTRACT_VERSION = 1;

export function validateReviewPackage(raw) {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "Review package must be a JSON object." };
  }
  if (raw.schema_version !== REVIEW_CONTRACT_VERSION) {
    return { ok: false, error: `Unsupported review package schema_version: ${raw.schema_version}` };
  }
  if (!raw.session_id || !raw.comparison_fingerprint || !Array.isArray(raw.changes)) {
    return { ok: false, error: "Review package is missing session_id, comparison_fingerprint, or changes." };
  }
  if (raw.changes.length === 0) {
    return { ok: false, error: "Review package has zero changes to review." };
  }
  if (raw.changes.length > 500) {
    return { ok: false, error: "Review package exceeds 500 change limit." };
  }
  const seen = new Set();
  for (const ch of raw.changes) {
    if (!ch || !ch.change_id || !ch.method || !ch.path) {
      return { ok: false, error: "Review package contains an invalid change record." };
    }
    if (seen.has(ch.change_id)) {
      return { ok: false, error: `Duplicate change_id '${ch.change_id}' in review package.` };
    }
    seen.add(ch.change_id);
  }
  return { ok: true, pkg: raw };
}

export function buildDemoReviewPackage(sampleData) {
  const cards = Array.isArray(sampleData?.cards) ? sampleData.cards : [];
  return {
    schema_version: REVIEW_CONTRACT_VERSION,
    kind: "speccraft.review_package",
    session_id: "demo-sample-session",
    project_id: "demo-project",
    project_name: "Demo Shop API (Sample)",
    created_at: new Date().toISOString(),
    source_mode: "demo",
    baseline: { revision: "v1.0.0-demo", fingerprint: "demo-base" },
    target: { revision: "v1.1.0-demo", fingerprint: "demo-target" },
    comparison_fingerprint: "cmp-demo-sample",
    github_target: null,
    changes: cards.map((c, idx) => {
      const parts = String(c.endpoint || "GET /").trim().split(" ");
      const method = (parts[0] || "GET").toUpperCase();
      const path = parts.slice(1).join(" ") || "/";
      return {
        change_id: `demo-chg-${idx + 1}`,
        method,
        path,
        pointer: `/paths/${path.replace(/\//g, "~1")}/${method.toLowerCase()}`,
        category: c.severity === "breaking" ? "breaking_change" : "contract_change",
        severity: c.severity || "unknown",
        before: { present: c.before !== undefined, value: c.before ?? null },
        after: { present: c.after !== undefined, value: c.after ?? null },
        rule_reason: c.one_line_impact || "Demo change",
        affected_operations: [`${method} ${path}`],
        evidence: [],
        explanation: null,
      };
    }),
  };
}

export function requiresApprovalRationale(change) {
  return ["breaking", "potentially_breaking", "unknown"].includes(change?.severity || "unknown");
}

export function recordReviewDecision(
  decisionsByChangeId,
  pkg,
  change,
  { status, reason = "", riskAcknowledged = false, timestamp = new Date().toISOString() }
) {
  if (!pkg || !change?.change_id) {
    return { ok: false, error: "Missing package or change record." };
  }
  if (!["approved", "changes_requested", "deferred"].includes(status)) {
    return { ok: false, error: `Invalid decision status '${status}'.` };
  }
  const cleanReason = String(reason || "").trim();
  if (status === "changes_requested" && !cleanReason) {
    return { ok: false, error: "A written reason is required when requesting changes." };
  }
  if (status === "approved" && requiresApprovalRationale(change) && (!riskAcknowledged || !cleanReason)) {
    return { ok: false, error: "Breaking, potentially breaking, or unknown changes require explicit risk acknowledgement and rationale." };
  }

  const prev = decisionsByChangeId?.[change.change_id] || null;
  const decId = `dec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const entry = {
    decision_id: decId,
    session_id: pkg.session_id,
    comparison_fingerprint: pkg.comparison_fingerprint,
    change_id: change.change_id,
    status,
    reason: cleanReason,
    risk_acknowledged: Boolean(riskAcknowledged),
    decided_at: timestamp,
    revision: pkg.target?.revision || "unknown",
    supersedes_decision_id: prev?.decision_id || null,
  };

  return {
    ok: true,
    entry,
    decisionsByChangeId: {
      ...(decisionsByChangeId || {}),
      [change.change_id]: entry,
    },
  };
}

export function summarizeSessionProgress(pkg, decisionsByChangeId = {}) {
  const changes = Array.isArray(pkg?.changes) ? pkg.changes : [];
  const total = changes.length;
  let approved = 0;
  let changes_requested = 0;
  let deferred = 0;
  for (const ch of changes) {
    const dec = decisionsByChangeId?.[ch.change_id];
    if (dec?.status === "approved") approved += 1;
    else if (dec?.status === "changes_requested") changes_requested += 1;
    else if (dec?.status === "deferred") deferred += 1;
  }
  const decided = approved + changes_requested + deferred;
  const pending = Math.max(0, total - decided);
  return { total, approved, changes_requested, deferred, decided, pending };
}

export function exportDecisionBundle(pkg, decisionsByChangeId = {}) {
  return {
    schema_version: REVIEW_CONTRACT_VERSION,
    kind: "speccraft.review_decisions",
    session_id: pkg.session_id,
    project_id: pkg.project_id,
    comparison_fingerprint: pkg.comparison_fingerprint,
    target_revision: pkg.target?.revision || "unknown",
    source_mode: pkg.source_mode || "project",
    exported_at: new Date().toISOString(),
    decisions: Object.values(decisionsByChangeId || {}),
  };
}

export async function askMobileAiAboutChange(lanInput, change, question, timeoutMs = 20000) {
  const deterministic = `Deterministic summary: ${change.method} ${change.path} (${change.severity}). ${change.rule_reason}. Inspect pointer ${change.pointer} and confirm callers before approving.`;
  const baseUrl = normalizeLanBaseUrl(lanInput);
  if (!baseUrl) {
    return { ok: false, usedFallback: true, text: deterministic, error: "Backend URL not configured." };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/api/ai/assistant`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: String(question || "Why is this breaking and how should callers migrate?"),
        screen: "diff",
        endpoint: { method: change.method, path: change.path },
        diff_change: {
          change_id: change.change_id,
          severity: change.severity,
          category: change.category,
          pointer: change.pointer,
          rule_reason: change.rule_reason,
        },
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      return { ok: false, usedFallback: true, text: deterministic, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return {
      ok: true,
      usedFallback: Boolean(data.used_fallback),
      text: data.answer || data.explanation || deterministic,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      usedFallback: true,
      text: deterministic,
      error: err?.message || "AI backend unreachable",
    };
  }
}

