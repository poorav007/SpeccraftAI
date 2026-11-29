import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  MapPin,
  Search,
  Sparkles,
} from "lucide-react";
import { summarizeSpecDiff } from "../../services/apiClient.js";
import { buildOfflineDiffSummary, getProviderBadge } from "../../utils/aiHelpers.js";
import { getBreakingBadge, getChangeBadge } from "../../utils/diffHelpers.js";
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

/**
 * SpecDiffViewer renders an accessible, responsive diff comparison table
 * plus sleek AI Diff Review Cards (method pill + path, 1-line impact,
 * side-by-side before -> after strip) matching the Expo Go mobile card design.
 */
export default function SpecDiffViewer({ changes = [] }) {
  const [expandedRows, setExpandedRows] = useState({});
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSummary, setAiSummary] = useState(null);
  const [showCardsPreview, setShowCardsPreview] = useState(true);
  const abortRef = useRef(null);

  useEffect(() => {
    abortRef.current?.abort();
    setAiLoading(false);
    setAiSummary(null);
    setShowCardsPreview(true);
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
      setShowCardsPreview(true);
    } else if (!res.aborted) {
      setAiSummary(buildOfflineDiffSummary(payload));
      setShowCardsPreview(true);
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
                                <span>{isBreaking ? "Breaking" : "Safe"}</span>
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
              const breakingBadge = getBreakingBadge(change.is_breaking);
              const changeBadge = getChangeBadge(change.change_type);
              const methodClass = getMethodBadgeClass(change.method);
              const isExpanded = Boolean(expandedRows[idx]);

              return (
                <React.Fragment key={`${change.location || "loc"}-${change.change_type}-${idx}`}>
                  <tr className={change.is_breaking ? "table-danger-subtle" : ""}>
                    <td>
                      <span
                        className={`badge d-inline-flex align-items-center gap-1 py-1 px-2 ${
                          change.is_breaking
                            ? "bg-danger-subtle text-danger border border-danger-subtle"
                            : "bg-success-subtle text-success border border-success-subtle"
                        }`}
                        aria-label={breakingBadge.ariaLabel}
                        title={breakingBadge.ariaLabel}
                      >
                        {change.is_breaking ? (
                          <AlertTriangle size={11} aria-hidden="true" />
                        ) : (
                          <CheckCircle2 size={11} aria-hidden="true" />
                        )}
                        <span>{change.is_breaking ? "BREAKING" : "NON-BREAKING"}</span>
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
                      {change.old_value !== null || change.new_value !== null ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary py-1 px-2"
                          onClick={() => toggleRow(idx)}
                          aria-expanded={isExpanded}
                          title="Toggle before/after JSON snapshot"
                        >
                          {isExpanded ? "Hide" : "Diff"}
                        </button>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                  </tr>

                  {isExpanded && (
                    <tr style={{ background: "var(--sc-elevated)" }}>
                      <td colSpan={5} className="p-3">
                        <div className="row g-2">
                          <div className="col-12 col-md-6">
                            <div className="text-secondary fw-semibold small mb-1">
                              Baseline (S1) Value
                            </div>
                            <pre
                              className="sc-diff-before mb-0 font-monospace"
                              style={{ maxHeight: "160px", overflow: "auto", fontSize: "11px" }}
                            >
                              {change.old_value !== null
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
                              {change.new_value !== null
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
