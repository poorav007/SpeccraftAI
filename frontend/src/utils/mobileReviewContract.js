/**
 * SpecCraft AI — Shared Cross-Device Mobile Review Contract (Phase 6M)
 *
 * Canonical schema v1 for desktop-to-mobile review packages and
 * mobile-to-desktop decision bundles.
 */

export const REVIEW_CONTRACT_VERSION = 1;
export const MAX_REVIEW_CHANGES = 500;
export const MAX_REVIEW_PACKAGE_BYTES = 512 * 1024;

function fnv1aHex(input) {
  const str = String(input || "");
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function redactSensitiveText(value) {
  if (value === null || value === undefined) return value;
  if (typeof value !== "string") return value;
  return value
    .replace(/(bearer\s+)[A-Za-z0-9._-]+/gi, "$1[REDACTED]")
    .replace(/(?:sk-|github_pat_|gh[pousr]_|AIza)[A-Za-z0-9_-]+/g, "[REDACTED]")
    .replace(/(["']?(?:api[_-]?key|token|secret|password|authorization)["']?\s*[:=]\s*["']?)[^"',}\s]+/gi, "$1[REDACTED]");
}

function redactValue(val, depth = 0) {
  if (depth > 5 || val === null || val === undefined) return val;
  if (typeof val === "string") return redactSensitiveText(val);
  if (Array.isArray(val)) return val.slice(0, 25).map((item) => redactValue(item, depth + 1));
  if (typeof val === "object") {
    const out = {};
    for (const [k, v] of Object.entries(val).slice(0, 30)) {
      if (/^(authorization|api[_-]?key|token|secret|password)$/i.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactValue(v, depth + 1);
      }
    }
    return out;
  }
  return val;
}

function escapeJsonPointer(seg) {
  return String(seg || "").replace(/~/g, "~0").replace(/\//g, "~1");
}

function buildPointer(change) {
  if (change.pointer && String(change.pointer).startsWith("/")) {
    return String(change.pointer);
  }
  const method = String(change.method || "get").toLowerCase();
  const path = String(change.path || "/");
  const field = change.field ? `/${escapeJsonPointer(change.field)}` : "";
  return `/paths/${escapeJsonPointer(path)}/${method}${field}`;
}

export function computeComparisonFingerprint({ baselineId, targetId, changes = [] }) {
  const canonical = JSON.stringify({
    baselineId: baselineId || "baseline",
    targetId: targetId || "target",
    changes: changes.map((c) => ({
      method: String(c.method || "").toUpperCase(),
      path: String(c.path || ""),
      pointer: buildPointer(c),
      category: c.change_type || c.category || "change",
      severity: c.severity || "unknown",
      before: c.old_value ?? c.before ?? null,
      after: c.new_value ?? c.after ?? null,
    })),
  });
  return `cmp-${fnv1aHex(canonical)}-${fnv1aHex(canonical.split("").reverse().join(""))}`;
}

export function buildMobileReviewPackage({
  diffReport,
  project = {},
  baselineId = null,
  targetId = null,
  githubTarget = null,
  sessionId = null,
} = {}) {
  const rawChanges = Array.isArray(diffReport?.changes) ? diffReport.changes : [];
  if (rawChanges.length === 0) {
    throw new Error("Cannot create a mobile review package from an empty comparison.");
  }
  if (rawChanges.length > MAX_REVIEW_CHANGES) {
    throw new Error(`Comparison has ${rawChanges.length} changes (max ${MAX_REVIEW_CHANGES} supported per mobile review package).`);
  }

  const resolvedBaselineRev = String(baselineId || diffReport?.baselineId || "baseline");
  const resolvedTargetRev = String(targetId || diffReport?.targetId || `rev-${project?.specRevision || 1}`);
  const comparisonFingerprint = computeComparisonFingerprint({
    baselineId: resolvedBaselineRev,
    targetId: resolvedTargetRev,
    changes: rawChanges,
  });

  const seenIds = new Map();
  const changes = rawChanges.map((raw) => {
    const method = String(raw.method || "GET").toUpperCase();
    const path = String(raw.path || "/");
    const pointer = buildPointer(raw);
    const category = String(raw.change_type || raw.category || "contract_change");
    const severity = ["breaking", "potentially_breaking", "non_breaking", "documentation_only", "unknown"].includes(raw.severity)
      ? raw.severity
      : raw.is_breaking
        ? "breaking"
        : "unknown";
    const beforeVal = raw.old_value !== undefined ? redactValue(raw.old_value) : raw.before !== undefined ? redactValue(raw.before) : null;
    const afterVal = raw.new_value !== undefined ? redactValue(raw.new_value) : raw.after !== undefined ? redactValue(raw.after) : null;

    const baseKey = JSON.stringify([resolvedBaselineRev, resolvedTargetRev, method, path, pointer, category, beforeVal, afterVal]);
    const dupCount = (seenIds.get(baseKey) || 0) + 1;
    seenIds.set(baseKey, dupCount);

    const changeId = `chg-${fnv1aHex(`${baseKey}#${dupCount}`)}`;
    return {
      change_id: changeId,
      method,
      path,
      pointer,
      category,
      severity,
      before: { present: beforeVal !== null && beforeVal !== undefined, value: beforeVal },
      after: { present: afterVal !== null && afterVal !== undefined, value: afterVal },
      rule_reason: redactSensitiveText(raw.description || raw.rule_reason || `${category} on ${method} ${path}`),
      affected_operations: Array.isArray(raw.affected_operations) && raw.affected_operations.length > 0
        ? raw.affected_operations
        : [`${method} ${path}`],
      evidence: [],
      explanation: null,
    };
  });

  const verifiedGithub =
    githubTarget &&
    githubTarget.owner &&
    githubTarget.repo &&
    githubTarget.pr_number &&
    githubTarget.base_sha &&
    githubTarget.head_sha
      ? {
          owner: String(githubTarget.owner),
          repo: String(githubTarget.repo),
          pr_number: Number(githubTarget.pr_number),
          base_sha: String(githubTarget.base_sha),
          head_sha: String(githubTarget.head_sha),
        }
      : null;

  return {
    schema_version: REVIEW_CONTRACT_VERSION,
    kind: "speccraft.review_package",
    session_id: sessionId || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `sess-${Date.now()}`),
    project_id: String(project?.projectId || "workspace"),
    project_name: String(project?.workspaceTitle || project?.name || "SpecCraft API"),
    created_at: new Date().toISOString(),
    source_mode: "project",
    baseline: {
      revision: resolvedBaselineRev,
      fingerprint: resolvedBaselineRev,
    },
    target: {
      revision: resolvedTargetRev,
      fingerprint: resolvedTargetRev,
    },
    comparison_fingerprint: comparisonFingerprint,
    github_target: verifiedGithub,
    changes,
  };
}

export function validateDecisionBundle(raw) {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "Decision payload must be a JSON object." };
  }
  const serialized = JSON.stringify(raw);
  if (serialized.length > MAX_REVIEW_PACKAGE_BYTES) {
    return { ok: false, error: "Decision payload exceeds 512 KB size limit." };
  }
  if (raw.schema_version !== REVIEW_CONTRACT_VERSION) {
    return { ok: false, error: `Unsupported decision schema version: ${raw.schema_version}` };
  }
  if (!raw.session_id || !raw.comparison_fingerprint || !Array.isArray(raw.decisions)) {
    return { ok: false, error: "Decision bundle is missing session_id, comparison_fingerprint, or decisions." };
  }
  const seenDecisionIds = new Set();
  for (const d of raw.decisions) {
    if (!d || !d.decision_id || !d.change_id || !["approved", "changes_requested", "deferred"].includes(d.status)) {
      return { ok: false, error: "Decision bundle contains a malformed decision entry." };
    }
    if (seenDecisionIds.has(d.decision_id)) {
      return { ok: false, error: `Duplicate decision_id '${d.decision_id}' rejected.` };
    }
    seenDecisionIds.add(d.decision_id);
  }
  return { ok: true, bundle: raw };
}

export function reconcileDesktopDecisions({
  session,
  bundleRaw,
  currentComparisonFingerprint = null,
}) {
  if (!session?.package) {
    return { ok: false, error: "No active mobile review session found to reconcile against." };
  }
  const validated = validateDecisionBundle(bundleRaw);
  if (!validated.ok) return validated;
  const bundle = validated.bundle;

  if (session.package.source_mode === "project" && bundle.source_mode === "demo") {
    return { ok: false, error: "Demo review decisions cannot be imported into a real project session." };
  }
  if (bundle.session_id !== session.package.session_id) {
    return { ok: false, error: `Session ID mismatch (expected ${session.package.session_id}, got ${bundle.session_id}).` };
  }
  if (bundle.comparison_fingerprint !== session.package.comparison_fingerprint) {
    return { ok: false, error: "Comparison fingerprint mismatch: these decisions belong to a different diff snapshot." };
  }

  const validChangeIds = new Set(session.package.changes.map((c) => c.change_id));
  const unknownIds = bundle.decisions.filter((d) => !validChangeIds.has(d.change_id)).map((d) => d.change_id);
  if (unknownIds.length > 0) {
    return { ok: false, error: `Decision bundle references unknown change ID(s): ${unknownIds.slice(0, 3).join(", ")}` };
  }

  const existingById = new Map((session.importedDecisions || []).map((d) => [d.decision_id, d]));
  const byChange = new Map((session.decisionsByChangeId ? Object.entries(session.decisionsByChangeId) : []));
  const conflicts = [];
  let newCount = 0;

  for (const dec of bundle.decisions) {
    if (existingById.has(dec.decision_id)) continue; // Idempotent repeat import
    newCount += 1;
    const prevForChange = byChange.get(dec.change_id);
    if (prevForChange && prevForChange.status !== dec.status && dec.supersedes_decision_id !== prevForChange.decision_id) {
      conflicts.push({
        change_id: dec.change_id,
        previous: prevForChange.status,
        incoming: dec.status,
      });
    }
    existingById.set(dec.decision_id, dec);
    byChange.set(dec.change_id, dec);
  }

  const isStale = Boolean(
    currentComparisonFingerprint && currentComparisonFingerprint !== session.package.comparison_fingerprint
  );

  const decisionsList = Array.from(byChange.values());
  const summary = {
    total: session.package.changes.length,
    approved: decisionsList.filter((d) => d.status === "approved").length,
    changes_requested: decisionsList.filter((d) => d.status === "changes_requested").length,
    deferred: decisionsList.filter((d) => d.status === "deferred").length,
  };
  summary.pending = Math.max(0, summary.total - (summary.approved + summary.changes_requested + summary.deferred));

  return {
    ok: true,
    isStale,
    newCount,
    conflicts,
    summary,
    decisionsByChangeId: Object.fromEntries(byChange),
    importedDecisions: Array.from(existingById.values()),
  };
}
