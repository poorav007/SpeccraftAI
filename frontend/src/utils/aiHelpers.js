/**
 * SpecCraft AI — Frontend AI Helpers, Provider Badges & Offline Fallbacks
 */

export function getEndpointKey(endpoint) {
  if (!endpoint) return "";
  return `${String(endpoint.method || "").toLowerCase()}:${String(endpoint.path || "")}`;
}

export function isResponseForActiveEndpoint(requestKey, activeEndpoint) {
  if (!requestKey || !activeEndpoint) return false;
  return requestKey === getEndpointKey(activeEndpoint);
}

export function getProviderBadge(provider) {
  const normalized = String(provider || "offline").toLowerCase();
  if (normalized === "gemini") {
    return {
      label: "Gemini",
      badgeClass: "bg-primary-subtle text-primary border border-primary-subtle",
    };
  }
  if (normalized === "openai") {
    return {
      label: "OpenAI",
      badgeClass: "bg-success-subtle text-success border border-success-subtle",
    };
  }
  if (normalized === "local") {
    return {
      label: "Local",
      badgeClass: "bg-info-subtle text-info-emphasis border border-info-subtle",
    };
  }
  return {
    label: "Offline",
    badgeClass: "bg-secondary-subtle text-secondary border border-secondary-subtle",
  };
}

function humanize(name = "") {
  return (
    String(name)
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/[_-]+/g, " ")
      .trim() || "resource"
  );
}

/**
 * Deterministic client-side fallback when backend AI bridge is offline.
 */
export function buildOfflineEndpointSuggestion(endpoint) {
  const method = String(endpoint?.method || "get").toUpperCase();
  const path = String(endpoint?.path || "/");
  const segments = path
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter((s) => s && !s.startsWith("{"));
  const resource = humanize(segments[segments.length - 1] || "root");

  const verbMap = {
    GET: path.includes("{") ? "Retrieve" : "List",
    POST: "Create",
    PUT: "Replace",
    PATCH: "Update",
    DELETE: "Delete",
  };
  const verb = verbMap[method] || "Handle";

  const summary = (
    endpoint?.summary?.trim() ||
    (endpoint?.operation_id ? humanize(endpoint.operation_id) : `${verb} ${resource}`)
  ).slice(0, 60);

  const paramNames = (endpoint?.parameters || []).map((p) => p.name).filter(Boolean);
  const paramText = paramNames.length > 0 ? ` Accepts parameters: ${paramNames.join(", ")}.` : "";
  const bodyText = endpoint?.request_body ? " Expects a validated JSON request payload." : "";

  return {
    summary,
    description: endpoint?.description?.trim() || `${verb} \`${path}\` via \`${method}\`.${paramText}${bodyText}`,
    suggested_tags:
      Array.isArray(endpoint?.tags) && endpoint.tags.length > 0
        ? endpoint.tags
        : [segments[0] || "general"],
    provider: "offline",
    ast_facts_locked: true,
  };
}

/**
 * Deterministic client-side field explanation fallback.
 */
export function buildOfflineFieldExplanation(fieldPayload) {
  const name = String(fieldPayload?.field_name || "field");
  const type = String(fieldPayload?.field_type || "string").toLowerCase();
  const location = String(fieldPayload?.location || "body");
  const reqText = fieldPayload?.required ? "Required" : "Optional";

  let example = `sample_${name}`;
  if (type.includes("int")) example = 1;
  else if (type.includes("float") || type.includes("number")) example = 19.99;
  else if (type.includes("bool")) example = true;
  else if (type.includes("array") || type.includes("list")) example = ["example_item"];
  else if (name.toLowerCase().includes("email")) example = "user@example.com";

  return {
    field_name: name,
    explanation:
      fieldPayload?.existing_description?.trim() ||
      `${reqText} ${location} field representing ${humanize(name)} (${type}).`,
    example,
    provider: "offline",
  };
}

function previewText(val) {
  if (val === null || val === undefined || val === "") return "none";
  const text = typeof val === "object" ? JSON.stringify(val) : String(val);
  return text.length <= 140 ? text : `${text.slice(0, 137)}...`;
}

/**
 * Deterministic client-side diff summary + mobile cards fallback.
 */
export function buildOfflineDiffSummary(diffReport) {
  const changes = Array.isArray(diffReport?.changes) ? diffReport.changes : [];
  const prioritized = [...changes].sort(
    (a, b) => (a.is_breaking ? 0 : 1) - (b.is_breaking ? 0 : 1)
  );
  const capped = prioritized.slice(0, 50);
  const truncated = prioritized.length > 50;

  const breakingCount = changes.filter((c) => c.is_breaking).length;
  const nonBreakingCount = Math.max(0, changes.length - breakingCount);
  const risk_level = breakingCount >= 3 ? "high" : breakingCount > 0 ? "medium" : "low";

  const executive_summary =
    breakingCount > 0
      ? `Detected ${changes.length} API changes including ${breakingCount} breaking change(s) and ${nonBreakingCount} other update(s).`
      : changes.length > 0
      ? `Detected ${changes.length} API change(s) with no confirmed breaking classification. Review coverage.`
      : "No specification differences detected.";

  const migration_steps =
    breakingCount > 0
      ? capped
          .filter((c) => c.is_breaking)
          .slice(0, 5)
          .map((c) => `Review ${String(c.method || "").toUpperCase()} ${c.path || "/"}: ${c.description || ""}`)
      : [];

  const cards = capped.map((c) => ({
    endpoint: `${String(c.method || "").toUpperCase()} ${c.path || "/"}`.trim(),
    severity: c.severity || (c.is_breaking ? "breaking" : "unknown"),
    one_line_impact: String(c.description || "API specification updated"),
    before: previewText(c.old_value ?? c.details?.previous ?? c.details?.old ?? c.details?.old_type),
    after: previewText(c.new_value ?? c.details?.current ?? c.details?.new ?? c.details?.new_type),
  }));

  return {
    executive_summary,
    risk_level,
    migration_steps,
    cards,
    truncated,
    provider: "offline",
  };
}

export const BYOK_SESSION_KEY = "speccraft_byok_config";

export function readByokConfig() {
  const defaults = { provider: "server", apiKey: "", ollamaUrl: "" };
  try {
    if (typeof sessionStorage === "undefined") return defaults;
    const raw = sessionStorage.getItem(BYOK_SESSION_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      provider: typeof parsed?.provider === "string" ? parsed.provider : "server",
      apiKey: typeof parsed?.apiKey === "string" ? parsed.apiKey : "",
      ollamaUrl: typeof parsed?.ollamaUrl === "string" ? parsed.ollamaUrl : "",
    };
  } catch {
    return defaults;
  }
}

export function saveByokConfig(config) {
  try {
    if (typeof sessionStorage === "undefined") return false;
    sessionStorage.setItem(
      BYOK_SESSION_KEY,
      JSON.stringify({
        provider: config?.provider || "server",
        apiKey: config?.apiKey || "",
        ollamaUrl: config?.ollamaUrl || "",
      })
    );
    return true;
  } catch {
    return false;
  }
}

export function clearByokConfig() {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.removeItem(BYOK_SESSION_KEY);
  } catch {
    // Ignore restricted sessionStorage errors
  }
}

export function getUndocumentedEndpoints(endpoints = []) {
  return (endpoints || []).filter(
    (ep) => !String(ep?.summary || "").trim() || !String(ep?.description || "").trim()
  );
}

/**
 * Enriches undocumented endpoints with bounded concurrency (default 2 at a time),
 * live progress callbacks, AbortController cancellation, and AI-drafted review flags.
 */
export async function bulkEnrichEndpoints({
  endpoints = [],
  enrichFn,
  concurrency = 2,
  signal,
  onProgress,
}) {
  const targets = getUndocumentedEndpoints(endpoints);
  const total = targets.length;
  if (total === 0) {
    return { updatedEndpoints: endpoints, enrichedCount: 0, total: 0, cancelled: false };
  }

  const limit = Math.max(1, Math.min(3, concurrency));
  const targetKeys = new Map();
  targets.forEach((ep) => targetKeys.set(getEndpointKey(ep), ep));

  const proposalsByKey = new Map();
  let nextIndex = 0;
  let completed = 0;

  async function worker() {
    while (nextIndex < targets.length) {
      if (signal?.aborted) return;
      const idx = nextIndex++;
      const ep = targets[idx];
      const key = getEndpointKey(ep);

      let proposal = null;
      try {
        const res = enrichFn ? await enrichFn(ep, { signal }) : null;
        if (signal?.aborted) return;
        if (res?.ok && res?.proposal) {
          proposal = res.proposal;
        } else if (!res?.aborted) {
          proposal = buildOfflineEndpointSuggestion(ep);
        }
      } catch {
        if (signal?.aborted) return;
        proposal = buildOfflineEndpointSuggestion(ep);
      }

      if (proposal) {
        proposalsByKey.set(key, proposal);
      }
      completed += 1;
      onProgress?.({ completed, total, currentEndpoint: ep });
    }
  }

  const workers = Array.from({ length: Math.min(limit, total) }, () => worker());
  await Promise.all(workers);

  const updatedEndpoints = endpoints.map((ep) => {
    const key = getEndpointKey(ep);
    const proposal = proposalsByKey.get(key);
    if (!proposal) return ep;

    const nextTags =
      Array.isArray(ep.tags) && ep.tags.length > 0
        ? ep.tags
        : Array.isArray(proposal.suggested_tags)
        ? proposal.suggested_tags
        : [];

    return {
      ...ep,
      summary: String(ep.summary || "").trim() || proposal.summary || ep.summary,
      description: String(ep.description || "").trim() || proposal.description || ep.description,
      tags: nextTags,
      _aiDrafted: true,
      _aiProvider: proposal.provider || "offline",
    };
  });

  return {
    updatedEndpoints,
    enrichedCount: proposalsByKey.size,
    total,
    cancelled: Boolean(signal?.aborted),
  };
}

const SECRET_PATTERNS = [
  { re: /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, replace: "Bearer [REDACTED]" },
  { re: /\bsk-[A-Za-z0-9_-]{12,}\b/g, replace: "[REDACTED_OPENAI_KEY]" },
  { re: /\bAIza[0-9A-Za-z\-_]{12,}\b/g, replace: "[REDACTED_GEMINI_KEY]" },
  { re: /\bgh[pousr]_[A-Za-z0-9_]{12,}\b/g, replace: "[REDACTED_GITHUB_TOKEN]" },
  { re: /\bgithub_pat_[A-Za-z0-9_]{16,}\b/g, replace: "[REDACTED_GITHUB_PAT]" },
  { re: /((?:api[_-]?key|secret|token|password|authorization)\s*[:=]\s*["']?)[^\s"',;]{6,}/gi, replace: "$1[REDACTED]" },
];

export function redactSecretsForAi(input) {
  if (typeof input === "string") {
    let text = input;
    for (const { re, replace } of SECRET_PATTERNS) {
      text = text.replace(re, replace);
    }
    return text;
  }
  if (Array.isArray(input)) {
    return input.map((item) => redactSecretsForAi(item));
  }
  if (input && typeof input === "object") {
    const out = {};
    for (const [k, v] of Object.entries(input)) {
      if (["apiKey", "api_key", "secret", "password", "token"].includes(k)) {
        out[k] = v ? "[REDACTED]" : "";
      } else {
        out[k] = redactSecretsForAi(v);
      }
    }
    return out;
  }
  return input;
}

export function buildBoundedAssistantContext({
  prompt = "",
  project = null,
  screen = "import",
  selectedEndpoint = null,
  endpoints = [],
  schemas = {},
  spec = null,
  validationReport = null,
  diffReport = null,
  qualityReport = null,
  history = [],
} = {}) {
  const safeEndpoints = Array.isArray(endpoints) ? endpoints : [];
  const safeSchemas = schemas && typeof schemas === "object" ? schemas : {};
  const undocumented = getUndocumentedEndpoints(safeEndpoints);

  let specFragment = null;
  if (spec && typeof spec === "object" && selectedEndpoint) {
    const pathItem = spec.paths?.[selectedEndpoint.path] || {};
    const opObj = pathItem?.[String(selectedEndpoint.method || "").toLowerCase()] || null;
    if (opObj) {
      specFragment = {
        path: selectedEndpoint.path,
        method: String(selectedEndpoint.method || "get").toLowerCase(),
        operation: opObj,
      };
    }
  } else if (spec && typeof spec === "object") {
    specFragment = {
      info: spec.info || {},
      paths_sample: Object.keys(spec.paths || {}).slice(0, 12),
      schemas_sample: Object.keys(spec.components?.schemas || {}).slice(0, 12),
    };
  }

  const rawSnippet = selectedEndpoint?.provenance?.snippet_excerpt;
  const formattedSnippet = Array.isArray(rawSnippet)
    ? rawSnippet
        .map((row) =>
          row && typeof row === "object"
            ? `${row.line != null ? `L${row.line}: ` : ""}${row.text ?? ""}`
            : String(row ?? "")
        )
        .join("\n")
    : String(rawSnippet || "");

  const sourceEvidence = [];
  if (formattedSnippet || selectedEndpoint?.source_file) {
    sourceEvidence.push({
      sourceId: `${selectedEndpoint.source_file || "source"}:${selectedEndpoint.line_number || 1}`,
      description: `${String(selectedEndpoint.method || "GET").toUpperCase()} ${selectedEndpoint.path}`,
      file: selectedEndpoint.source_file || selectedEndpoint.provenance?.source_file || "",
      line: selectedEndpoint.line_number || selectedEndpoint.provenance?.line_number || null,
      origin_type: selectedEndpoint.provenance?.origin_type || "code-derived",
      snippet_excerpt: formattedSnippet.slice(0, 800),
    });
  } else {
    safeEndpoints.slice(0, 5).forEach((ep) => {
      if (ep?.source_file || ep?.provenance?.source_file) {
        sourceEvidence.push({
          sourceId: `${ep.source_file || ep.provenance?.source_file}:${ep.line_number || ep.provenance?.line_number || 1}`,
          description: `${String(ep.method || "GET").toUpperCase()} ${ep.path}`,
          file: ep.source_file || ep.provenance?.source_file || "",
          line: ep.line_number || ep.provenance?.line_number || null,
          origin_type: ep.provenance?.origin_type || "code-derived",
        });
      }
    });
  }

  const trimmedHistory = (Array.isArray(history) ? history : [])
    .slice(-6)
    .map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      text: String(m.text || "").slice(0, 600),
    }));

  const payload = redactSecretsForAi({
    prompt: String(prompt || "").slice(0, 2000),
    project_id: project?.id || null,
    project_origin: project?.origin || "codebase",
    base_spec_revision: project?.specRevision || 1,
    screen: String(screen || "import"),
    selected_endpoint: selectedEndpoint
      ? {
          method: selectedEndpoint.method,
          path: selectedEndpoint.path,
          operation_id: selectedEndpoint.operation_id || null,
          summary: selectedEndpoint.summary || "",
          description: selectedEndpoint.description || "",
          tags: selectedEndpoint.tags || [],
          parameters: (selectedEndpoint.parameters || []).slice(0, 20),
          request_body: selectedEndpoint.request_body || null,
          source_file: selectedEndpoint.source_file || null,
          line_number: selectedEndpoint.line_number || null,
          origin_type: selectedEndpoint.provenance?.origin_type || null,
        }
      : null,
    spec_fragment: specFragment,
    project_summary: {
      title: spec?.info?.title || project?.title || "SpecCraft Project",
      version: spec?.info?.version || "1.0.0",
      endpoint_count: safeEndpoints.length,
      schema_names: Object.keys(safeSchemas).slice(0, 25),
      undocumented_count: undocumented.length,
      endpoints_overview: safeEndpoints.slice(0, 25).map((ep) => ({
        method: String(ep.method || "get").toUpperCase(),
        path: ep.path,
        summary: ep.summary || "",
        documented: Boolean(String(ep.summary || "").trim() && String(ep.description || "").trim()),
        origin_type: ep.provenance?.origin_type || "unknown",
      })),
    },
    diagnostics: (validationReport?.warnings || []).slice(0, 12),
    validation_errors: (validationReport?.errors || []).slice(0, 12),
    diff_summary: diffReport?.summary || null,
    diff_changes: (diffReport?.changes || []).slice(0, 20),
    diff_baseline_id: diffReport?.baselineId || null,
    diff_target_id: diffReport?.targetId || null,
    quality_issues: (qualityReport?.issues || []).slice(0, 15),
    source_evidence: sourceEvidence,
    history: trimmedHistory,
  });

  const sharedSummary = {
    projectName: project?.title || spec?.info?.title || "Active project",
    screen,
    endpointCount: safeEndpoints.length,
    selectedEndpointLabel: selectedEndpoint
      ? `${String(selectedEndpoint.method || "GET").toUpperCase()} ${selectedEndpoint.path}`
      : null,
    hasSpecFragment: Boolean(specFragment),
    hasDiffReport: Boolean(diffReport?.changes?.length),
    qualityIssueCount: qualityReport?.issues?.length || 0,
    sourceEvidenceCount: sourceEvidence.length,
    historyTurns: trimmedHistory.length,
    secretsRedacted: true,
  };

  return { payload, sharedSummary };
}

/**
 * Generates an AST-grounded Assistant response for sidebar quick chips & questions (offline fallback).
 */
export function answerCopilotPrompt({
  prompt = "",
  endpoints = [],
  schemas = {},
  spec = null,
  diffReport = null,
}) {
  const q = String(prompt || "").trim().toLowerCase();
  const undocumented = getUndocumentedEndpoints(endpoints);
  const schemaNames = Object.keys(schemas || {});

  if (q.includes("undocumented")) {
    if (endpoints.length === 0) {
      return "No routes are loaded yet. Import a GitHub repo, archive, or code snippet in Screen 1 first.";
    }
    if (undocumented.length === 0) {
      return `All ${endpoints.length} extracted route(s) already have both a summary and a description.`;
    }
    const list = undocumented
      .slice(0, 8)
      .map((ep) => `• ${String(ep.method || "GET").toUpperCase()} ${ep.path}`)
      .join("\n");
    const extra = undocumented.length > 8 ? `\n…and ${undocumented.length - 8} more.` : "";
    return `Found ${undocumented.length} undocumented route(s) missing a summary or description:\n${list}${extra}\n\nUse "Enrich All Undocumented Routes" in AST Analysis to draft docs (marked AI-drafted for review).`;
  }

  if (q.includes("breaking")) {
    const changes = diffReport?.changes || [];
    const breaking = changes.filter((c) => c.is_breaking);
    if (changes.length === 0) {
      return "No spec diff has been run yet, or zero differences were detected. Open Screen 4 (Spec Diff) to compare two versions and generate Breaking-Change Review Cards.";
    }
    if (breaking.length === 0) {
      return `Scanned ${changes.length} change(s) — 0 breaking changes detected. All updates are backwards compatible.`;
    }
    const list = breaking
      .slice(0, 5)
      .map((c) => `• ${String(c.method || "").toUpperCase()} ${c.path}: ${c.description}`)
      .join("\n");
    return `Detected ${breaking.length} breaking change(s) out of ${changes.length} total:\n${list}`;
  }

  // Default / "Summarize this API"
  if (endpoints.length === 0 && !spec) {
    return "No API loaded yet. Paste a GitHub repo URL or code snippet in Screen 1 to extract routes, schemas, and OpenAPI docs.";
  }

  const methods = endpoints.reduce((acc, ep) => {
    const m = String(ep.method || "OTHER").toUpperCase();
    acc[m] = (acc[m] || 0) + 1;
    return acc;
  }, {});
  const methodSummary = Object.entries(methods)
    .map(([m, count]) => `${m}: ${count}`)
    .join(", ");

  const specTitle = typeof spec === "object" && spec?.info?.title ? spec.info.title : "Current API";
  return `${specTitle} overview:\n• ${endpoints.length} route(s) (${methodSummary || "none"})\n• ${schemaNames.length} schema(s)${schemaNames.length ? ` (${schemaNames.slice(0, 4).join(", ")})` : ""}\n• ${undocumented.length} route(s) missing full docs\n\nAll route paths, HTTP methods, and parameter types remain AST-fact locked.`;
}

