import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  MapPin,
  Search,
  Sparkles,
} from "lucide-react";
import { queryAiAssistant, summarizeSpecDiff } from "../../services/apiClient.js";
import { buildOfflineDiffSummary, getProviderBadge } from "../../utils/aiHelpers.js";
import { getChangeBadge, getSeverityBadge } from "../../utils/diffHelpers.js";
import { getMethodBadgeClass } from "../../utils/routeHelpers.js";

function parseCardEndpoint(endpointStr = "") {
  const trimmed = String(endpointStr).trim();
  const spaceIdx = trimmed.indexOf(" ");
  if (spaceIdx === -1) {
    return { method: "", path: trimmed || "/" };
  }
  return {
    method: trimmed.slice(0, spaceIdx).toUpperCase(),
    path: trimmed.slice(spaceIdx + 1).trim() || "/",
  };
}

function buildDefaultReleaseNotes(summaryObj) {
  if (!summaryObj) return "";
  const lines = [`## API Release Notes`, "", summaryObj.executive_summary || ""];
  if (Array.isArray(summaryObj.migration_steps) && summaryObj.migration_steps.length > 0) {
    lines.push("", "### Migration Steps");
    summaryObj.migration_steps.forEach((step) => lines.push(`- ${step}`));
  }
  return lines.join("\n").trim();
}

function buildOfflineChangeImpact(change) {
  const sev = change.severity || (change.is_breaking ? "breaking" : "non_breaking");
  const endpointLabel = `${change.method ? `${change.method} ` : ""}${change.path || "/"}`;
  if (sev === "breaking") {
    return `Deterministic rule (${sev}): Consumers calling ${endpointLabel} at '${change.location}' may fail or reject payloads. Coordinate versioning or update clients before rollout.`;
  }
  if (sev === "potentially_breaking") {
    return `Deterministic rule (${sev}): Depending on client strictness for ${endpointLabel}, this change (${change.description}) may require client validation updates.`;
  }
  if (sev === "documentation_only") {
    return `Documentation only: Updates human-readable docs on ${endpointLabel} without changing wire contracts.`;
  }
  if (sev === "unknown") {
    return `Unanalyzed construct: Inspect '${change.location}' manually because automated schema composition rules are partial.`;
  }
  return `Backwards-compatible change on ${endpointLabel}: Existing consumers can continue without modification.`;
}

/**
 * SpecDiffViewer renders an accessible, responsive diff comparison table
 * plus sleek AI Diff Review Cards and per-change consumer impact explanations.
 */
export default function SpecDiffViewer({ changes = [], diffReport = null, onAskAiAboutChange }) {
  const [expandedRows, setExpandedRows] = useState({});
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSummary, setAiSummary] = useState(null);
  const [releaseNotesDraft, setReleaseNotesDraft] = useState("");
  const [copiedNotes, setCopiedNotes] = useState(false);
  const [showCardsPreview, setShowCardsPreview] = useState(true);
  const [impactByRow, setImpactByRow] = useState({});
  const [explainingRowIdx, setExplainingRowIdx] = useState(null);
  const abortRef = useRef(null);

  useEffect(() => {
    abortRef.current?.abort();
    setAiLoading(false);
    setAiSummary(null);
    setReleaseNotesDraft("");
    setShowCardsPreview(true);
    setImpactByRow({});
    setExplainingRowIdx(null);
  }, [changes]);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function handleSummarizeDiff() {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const payload = {
      summary: {
        total_changes: changes.length,
        breaking_changes: changes.filter((c) => c.is_breaking).length,
      },
      changes,
    };

    setAiLoading(true);
    const res = await summarizeSpecDiff(payload, { signal: controller.signal });
    if (controller.signal.aborted) return;

    setAiLoading(false);
    if (res.ok && res.report) {
      setAiSummary(res.report);
      setReleaseNotesDraft(buildDefaultReleaseNotes(res.report));
      setShowCardsPreview(true);
    } else if (!res.aborted) {
      const offline = buildOfflineDiffSummary(payload);
      setAiSummary(offline);
      setReleaseNotesDraft(buildDefaultReleaseNotes(offline));
      setShowCardsPreview(true);
    }
  }

  async function handleExplainChange(change, idx) {
    setExplainingRowIdx(idx);
    const res = await queryAiAssistant({
      prompt: `Explain the consumer impact and migration steps for this deterministic API change: ${change.method || ""} ${change.path || ""} (${change.severity || (change.is_breaking ? "breaking" : "non_breaking")}) — ${change.description}. Keep the deterministic classification authoritative.`,
      screen: "diff",
      diff_summary: diffReport?.summary || { total_changes: changes.length },
      diff_changes: [change],
      diff_baseline_id: diffReport?.baselineId || null,
      diff_target_id: diffReport?.targetId || null,
    });
    setExplainingRowIdx(null);
    if (res.ok && res.data?.message) {
      setImpactByRow((prev) => ({
        ...prev,
        [idx]: {
          text: res.data.message,
          provider: res.data.provider || "offline",
        },
      }));
    } else {
      setImpactByRow((prev) => ({
        ...prev,
        [idx]: {
          text: buildOfflineChangeImpact(change),
          provider: "offline",
        },
      }));
    }
  }

  function toggleRow(idx) {
    setExpandedRows((prev) => ({
      ...prev,
      [idx]: !prev[idx],
    }));
  }

  if (!changes || changes.length === 0) {
    return (
      <div className="sc-card sc-dropzone text-center py-5 my-3">
        <div className="mb-2 text-muted" aria-hidden="true">
          <Search size={28} strokeWidth={1.6} />
        </div>
        <h2 className="h5 fw-bold mt-2">No Specification Changes Found</h2>
        <p className="text-secondary small mb-0">
          No changes match the active filters, or the two specifications are identical.
        </p>
      </div>
    );
  }

  const providerBadge = aiSummary ? getProviderBadge(aiSummary.provider) : null;

  return (
    <div>
      {/* Hero AI Release Summary & Mobile Review Cards Callout */}
      {!aiSummary && (
        <div
          className="sc-card p-3 mb-4 d-flex justify-content-between align-items-center flex-wrap gap-3"
          style={{
            background: "var(--sc-accent-subtle)",
            borderColor: "var(--sc-post-border)",
          }}
        >
          <div className="d-flex align-items-start gap-2">
            <Sparkles size={17} className="text-primary mt-1 flex-shrink-0" aria-hidden="true" />
            <div>
              <div className="fw-bold small">AI Release Summary &amp; Mobile Review Cards</div>
              <div className="text-secondary small sc-tabular-nums">
                Summarize {changes.length} structural change(s) into plain-English consumer impact &amp; Expo Go swipe review cards.
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-sm fw-semibold"
            onClick={handleSummarizeDiff}
            disabled={aiLoading}
          >
            <Sparkles size={14} aria-hidden="true" />
            <span>
              {aiLoading
                ? "Generating Release Summary..."
                : "Generate AI Release Summary & Review Cards"}
            </span>
          </button>
        </div>
      )}

      {/* AI Migration & Diff Review Cards */}
      {aiSummary && (
        <div className="card mb-4 ai-proposal-card">
          <div className="card-header py-2 px-3 d-flex justify-content-between align-items-center flex-wrap gap-2">
            <div className="d-flex align-items-center gap-2 flex-wrap">
              <span className="small fw-bold text-primary d-inline-flex align-items-center gap-1">
                <Sparkles size={13} aria-hidden="true" />
                <span>AI Migration &amp; Release Summary</span>
              </span>
              <span
                className={`badge ${
                  aiSummary.risk_level === "high"
                    ? "badge-method-delete"
                    : aiSummary.risk_level === "medium"
                    ? "badge-method-put"
                    : "badge-method-get"
                }`}
              >
                Risk: {String(aiSummary.risk_level || "low").toUpperCase()}
              </span>
              {aiSummary.truncated && (
                <span className="badge bg-secondary border">Capped (Top 50)</span>
              )}
            </div>
            <div className="d-flex align-items-center gap-2">
              <span className={`badge ${providerBadge.badgeClass}`}>
                {providerBadge.label}
              </span>
              <button
                type="button"
                className="btn-close btn-sm"
                aria-label="Dismiss AI diff summary"
                onClick={() => setAiSummary(null)}
              />
            </div>
          </div>

          <div className="card-body p-3 small">
            <p className="mb-2 fw-medium">{aiSummary.executive_summary}</p>
            {aiSummary.migration_steps?.length > 0 && (
              <ul className="mb-3 ps-3 text-secondary">
                {aiSummary.migration_steps.map((step, i) => (
                  <li key={i} className="mb-1">{step}</li>
                ))}
              </ul>
            )}

            <div className="mb-3 p-2 rounded border" style={{ background: "var(--sc-elevated)" }}>
              <div className="d-flex justify-content-between align-items-center mb-1">
                <label htmlFor="sc-release-notes-draft" className="fw-semibold text-secondary mb-0">
                  Release Notes Draft (Editable)
                </label>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary py-0 px-2 d-inline-flex align-items-center gap-1"
                  onClick={() => {
                    navigator.clipboard?.writeText(releaseNotesDraft);
                    setCopiedNotes(true);
                    setTimeout(() => setCopiedNotes(false), 1800);
                  }}
                >
                  <Copy size={11} aria-hidden="true" />
                  <span>{copiedNotes ? "Copied" : "Copy Notes"}</span>
                </button>
              </div>
              <textarea
                id="sc-release-notes-draft"
                className="form-control form-control-sm font-monospace"
                rows={4}
                value={releaseNotesDraft}
                onChange={(e) => setReleaseNotesDraft(e.target.value)}
              />
            </div>

            {aiSummary.cards?.length > 0 && (
              <div>
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <span className="fw-semibold text-secondary sc-tabular-nums">
                    Diff Review Cards ({aiSummary.cards.length})
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary py-1 px-2"
                    onClick={() => setShowCardsPreview((v) => !v)}
                  >
                    {showCardsPreview ? "Collapse Cards" : "Show Review Cards"}
                  </button>
                </div>

                {showCardsPreview && (
                  <div className="row g-3 mt-1">
                    {aiSummary.cards.slice(0, 8).map((card, i) => {
                      const { method, path } = parseCardEndpoint(card.endpoint);
                      const isBreaking = card.severity === "breaking";
                      return (
                        <div key={i} className="col-12 col-lg-6">
                          <div
                            className={`sc-diff-card h-100 d-flex flex-column justify-content-between gap-2 ${
                              isBreaking ? "sc-diff-breaking" : "sc-diff-safe"
                            }`}
                          >
                            {/* Method Pill + Path + Severity */}
                            <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap">
                              <div className="d-flex align-items-center gap-2 min-width-0">
                                {method && (
                                  <span className={`badge ${getMethodBadgeClass(method)}`}>
                                    {method}
                                  </span>
                                )}
                                <code className="fw-semibold text-break" style={{ background: "transparent", padding: 0 }}>
                                  {path}
                                </code>
                              </div>
                              <span
                                className={`badge d-inline-flex align-items-center gap-1 ${
                                  isBreaking
                                    ? "bg-danger-subtle text-danger border border-danger-subtle"
                                    : "bg-success-subtle text-success border border-success-subtle"
                                }`}
                              >
                                {isBreaking ? (
                                  <AlertTriangle size={11} aria-hidden="true" />
                                ) : (
                                  <CheckCircle2 size={11} aria-hidden="true" />
                                )}
                                <span>{getSeverityBadge(card.severity || "unknown", isBreaking).label}</span>
                              </span>
                            </div>

                            {/* 1-Line Plain-English Impact */}
                            <div className="text-secondary small">{card.one_line_impact}</div>

                            {/* Side-by-Side Red/Green Before -> After Strip */}
                            <div className="sc-diff-strip mt-1">
                              <div className="sc-diff-before" title="Before (S1)">
                                <span className="opacity-75 me-1">-</span>
                                {card.before}
                              </div>
                              <div className="sc-diff-arrow d-flex align-items-center justify-content-center text-muted" aria-hidden="true">
                                <ArrowRight size={13} />
                              </div>
                              <div className="sc-diff-after" title="After (S2)">
                                <span className="opacity-75 me-1">+</span>
                                {card.after}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Detailed Diff Table */}
      <div
        className="table-responsive sc-card overflow-auto"
        tabIndex={0}
        role="region"
        aria-labelledby="diff-viewer-heading"
        style={{ maxHeight: "620px" }}
      >
        <h2 id="diff-viewer-heading" className="visually-hidden">
          API Specification Differences Table
        </h2>

        <table className="table table-hover align-middle mb-0" style={{ minWidth: "820px" }}>
          <thead
            className="table-light user-select-none"
            style={{ position: "sticky", top: 0, zIndex: 2 }}
          >
            <tr>
              <th scope="col" style={{ width: "160px" }}>Classification</th>
              <th scope="col" style={{ width: "120px" }}>Change Type</th>
              <th scope="col" style={{ width: "240px" }}>Endpoint / Operation</th>
              <th scope="col">Description &amp; Path Location</th>
              <th scope="col" className="text-end" style={{ width: "100px" }}>Details</th>
            </tr>
          </thead>
          <tbody className="small">
            {changes.map((change, idx) => {
              const severityBadge = getSeverityBadge(change.severity, change.is_breaking);
              const changeBadge = getChangeBadge(change.change_type);
              const methodClass = getMethodBadgeClass(change.method);
              const rowId = change.id || idx;
              const oldEvidence = change.details?.previous;
              const newEvidence = change.details?.current;
              const isExpanded = Boolean(expandedRows[rowId]);
              const impactNote = impactByRow[rowId];

              return (
                <React.Fragment key={rowId}>
                  <tr className={change.is_breaking ? "table-danger-subtle" : ""}>
                    <td>
                      <span
                        className={`badge d-inline-flex align-items-center gap-1 py-1 px-2 ${severityBadge.bgClass}`}
                        aria-label={severityBadge.ariaLabel}
                        title={severityBadge.ariaLabel}
                      >
                        {change.is_breaking ? (
                          <AlertTriangle size={11} aria-hidden="true" />
                        ) : (
                          <CheckCircle2 size={11} aria-hidden="true" />
                        )}
                        <span>{severityBadge.label}</span>
                      </span>
                    </td>

                    <td>
                      <span
                        className={`badge py-1 px-2 ${
                          change.change_type === "added"
                            ? "badge-method-get"
                            : change.change_type === "removed"
                            ? "badge-method-delete"
                            : "badge-method-put"
                        }`}
                      >
                        {changeBadge.label}
                      </span>
                    </td>

                    <td>
                      <div className="d-flex align-items-center gap-2">
                        {change.method && (
                          <span className={`badge ${methodClass}`}>
                            {change.method}
                          </span>
                        )}
                        <span className="font-monospace fw-semibold text-break" title={change.path}>
                          {change.path || "/"}
                        </span>
                      </div>
                    </td>

                    <td>
                      <div className="fw-semibold">{change.description}</div>
                      <div className="text-muted font-monospace mt-1 d-flex align-items-center gap-1" style={{ fontSize: "11px" }}>
                        <MapPin size={11} className="flex-shrink-0" aria-hidden="true" />
                        <code>{change.location}</code>
                      </div>
                    </td>

                    <td className="text-end">
                      <div className="d-inline-flex align-items-center gap-1 justify-content-end">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-primary py-1 px-2"
                          onClick={() => handleExplainChange(change, rowId)}
                          disabled={explainingRowIdx === rowId}
                          title="Generate consumer impact explanation"
                        >
                          <Sparkles size={11} aria-hidden="true" />
                          <span className="ms-1">{explainingRowIdx === rowId ? "..." : "Explain"}</span>
                        </button>
                        {(change.old_value !== null || change.new_value !== null) && (
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary py-1 px-2"
                            onClick={() => toggleRow(rowId)}
                            aria-expanded={isExpanded}
                            title="Toggle before/after JSON snapshot"
                          >
                            {isExpanded ? "Hide" : "Diff"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>

                  {impactNote && (
                    <tr style={{ background: "var(--sc-elevated)" }}>
                      <td colSpan={5} className="px-3 py-2">
                        <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 small">
                          <div>
                            <span className="badge bg-primary-subtle text-primary border border-primary-subtle me-2">
                              Impact Explanation ({getProviderBadge(impactNote.provider).label})
                            </span>
                            <span className="text-secondary">{impactNote.text}</span>
                          </div>
                          {onAskAiAboutChange && (
                            <button
                              type="button"
                              className="btn btn-sm btn-link p-0 text-decoration-none"
                              onClick={() => onAskAiAboutChange(change)}
                            >
                              Discuss in AI Assistant →
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}

                  {isExpanded && (
                    <tr style={{ background: "var(--sc-elevated)" }}>
                      <td colSpan={5} className="p-3">
                        {change.affected_operations?.length > 0 && <p>Affected operations: {change.affected_operations.join(", ")}</p>}
                        <div className="row g-2">
                          <div className="col-12 col-md-6">
                            <div className="text-secondary fw-semibold small mb-1">
                              Baseline (S1) Value
                            </div>
                            <pre
                              className="sc-diff-before mb-0 font-monospace"
                              style={{ maxHeight: "160px", overflow: "auto", fontSize: "11px" }}
                            >
                              {oldEvidence ? (oldEvidence.present ? JSON.stringify(oldEvidence.value, null, 2) : "<absent>") : change.old_value !== null
                                ? JSON.stringify(change.old_value, null, 2)
                                : "<none / not present>"}
                            </pre>
                          </div>
                          <div className="col-12 col-md-6">
                            <div className="text-secondary fw-semibold small mb-1">
                              Target (S2) Value
                            </div>
                            <pre
                              className="sc-diff-after mb-0 font-monospace"
                              style={{ maxHeight: "160px", overflow: "auto", fontSize: "11px" }}
                            >
                              {newEvidence ? (newEvidence.present ? JSON.stringify(newEvidence.value, null, 2) : "<absent>") : change.new_value !== null
                                ? JSON.stringify(change.new_value, null, 2)
                                : "<deleted / not present>"}
                            </pre>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
