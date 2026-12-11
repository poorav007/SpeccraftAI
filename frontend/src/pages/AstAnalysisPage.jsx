import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Code2,
  Compass,
  GitBranch,
  Layers,
  LayoutList,
  Network,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import ApiDependencyGraph from "../components/analysis/ApiDependencyGraph.jsx";
import EndpointInspector from "../components/analysis/EndpointInspector.jsx";
import MetadataEditor from "../components/analysis/MetadataEditor.jsx";
import ParameterInspector from "../components/analysis/ParameterInspector.jsx";
import RouteTable from "../components/analysis/RouteTable.jsx";
import { enrichEndpointDocs } from "../services/apiClient.js";
import { bulkEnrichEndpoints, getEndpointKey, getUndocumentedEndpoints } from "../utils/aiHelpers.js";
import { analyzeDocumentationQuality } from "../utils/docQuality.js";
import { detectDocumentationDrift } from "../utils/driftDetector.js";
import {
  computeMethodStats,
  extractAllTags,
  filterEndpoints,
  getMethodBadgeClass,
} from "../utils/routeHelpers.js";

function groupEndpoints(endpoints = [], groupBy = "tag") {
  const groups = new Map();
  for (const ep of endpoints) {
    let groupName = "General";
    if (groupBy === "module") {
      groupName = ep.source_file || "inline";
    } else if (groupBy === "resource") {
      const segment = String(ep.path || "").split("/").filter(Boolean)[0];
      groupName = segment ? `/${segment}` : "Root";
    } else if (groupBy === "tag") {
      if (Array.isArray(ep.tags) && ep.tags.length > 0) {
        groupName = ep.tags[0];
      } else {
        const segment = String(ep.path || "").split("/").filter(Boolean)[0];
        groupName = segment ? `/${segment}` : "Root";
      }
    } else {
      groupName = "All Endpoints";
    }
    if (!groups.has(groupName)) groups.set(groupName, []);
    groups.get(groupName).push(ep);
  }
  return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
}

/**
 * Screen 2: API Explorer & Endpoint Inspector.
 * Preserves advanced AST metrics/diagnostics while focusing on developer API exploration.
 */
export default function AstAnalysisPage({
  endpoints = [],
  schemas = {},
  spec = null,
  project = null,
  metrics = null,
  diagnostics = [],
  orphanedOverlayKeys = [],
  previousEndpoints = [],
  lastDriftCheckAt = null,
  onDismissDrift,
  explorerState: controlledExplorerState,
  onExplorerStateChange,
  onDismissOrphanedKey,
  onUpdateEndpoint,
  onBulkUpdateEndpoints,
  onInspectInSpec,
  onTestInReference,
  onAskAiAboutEndpoint,
  onAskAiAboutQualityIssue,
  onNavigate,
}) {
  const [localExplorerState, setLocalExplorerState] = useState({
    selectedKey: endpoints[0] ? getEndpointKey(endpoints[0]) : null,
    search: "",
    method: "ALL",
    tag: "ALL",
    hasWarningsOnly: false,
    groupBy: "tag",
    activeTab: "overview",
    layoutMode: "explorer",
  });
  const explorerState = controlledExplorerState ?? localExplorerState;
  const setExplorerState = (updater) => {
    const next = typeof updater === "function" ? updater(explorerState) : { ...explorerState, ...updater };
    if (onExplorerStateChange) onExplorerStateChange(next);
    else setLocalExplorerState(next);
  };

  const [tableInspectingEndpoint, setTableInspectingEndpoint] = useState(null);
  const [editingEndpoint, setEditingEndpoint] = useState(null);
  const [lastEditingEndpoint, setLastEditingEndpoint] = useState(null);
  const [saveToast, setSaveToast] = useState(null);
  const [bulkEnriching, setBulkEnriching] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({ completed: 0, total: 0 });
  const [showQualityPanel, setShowQualityPanel] = useState(true);
  const [qualitySeverityFilter, setQualitySeverityFilter] = useState("all");
  const [qualityCategoryFilter, setQualityCategoryFilter] = useState("all");
  const openerRef = useRef(null);
  const bulkAbortRef = useRef(null);

  useEffect(() => () => bulkAbortRef.current?.abort(), []);

  const methodStats = useMemo(() => computeMethodStats(endpoints), [endpoints]);
  const allTags = useMemo(() => extractAllTags(endpoints), [endpoints]);
  const undocumentedCount = useMemo(() => getUndocumentedEndpoints(endpoints).length, [endpoints]);
  const qualityReport = useMemo(() => analyzeDocumentationQuality(spec, endpoints), [spec, endpoints]);
  const driftReport = useMemo(() => {
    if (!Array.isArray(previousEndpoints) || previousEndpoints.length === 0) return null;
    return detectDocumentationDrift({
      previousEndpoints,
      currentEndpoints: endpoints,
      currentSpec: spec,
      sourceRevision: project?.sourceRevision || null,
      diagnostics,
    });
  }, [previousEndpoints, endpoints, spec, project?.sourceRevision, diagnostics]);
  const filteredQualityIssues = useMemo(
    () =>
      qualityReport.issues.filter((issue) => {
        if (qualitySeverityFilter !== "all" && issue.severity !== qualitySeverityFilter) return false;
        if (qualityCategoryFilter !== "all" && issue.category !== qualityCategoryFilter) return false;
        return true;
      }),
    [qualityReport.issues, qualitySeverityFilter, qualityCategoryFilter]
  );

  const filteredEndpoints = useMemo(() => {
    const issueKeys = new Set(
      qualityReport.issues
        .filter((i) => i.method && i.path)
        .map((i) => `${String(i.method).toUpperCase()} ${i.path}`)
    );
    let base = explorerState.documentedOnly ? endpoints.filter((ep) => ep.description?.trim()) : endpoints;
    if (explorerState.evidence && explorerState.evidence !== "ALL") {
      base = base.filter((ep) => {
        const origin = ep?.provenance?.origin_type || (ep?._aiDrafted ? "ai-suggested" : ep?.source_file ? "code-derived" : "unknown");
        const normalized =
          origin === "code-derived"
            ? ep?.source_file && ep?.line_number >= 1
              ? "source-verified"
              : "inferred"
            : origin === "fallback-derived"
              ? "inferred"
              : origin;
        return normalized === explorerState.evidence;
      });
    }
    if (explorerState.qualityFilter === "has-issues") {
      base = base.filter((ep) => issueKeys.has(`${String(ep.method || "").toUpperCase()} ${ep.path}`));
    } else if (explorerState.qualityFilter === "clean") {
      base = base.filter((ep) => !issueKeys.has(`${String(ep.method || "").toUpperCase()} ${ep.path}`));
    }
    return filterEndpoints(base, {
      search: explorerState.search,
      method: explorerState.method,
      tag: explorerState.tag,
      hasWarningsOnly: explorerState.hasWarningsOnly,
    });
  }, [
    endpoints,
    qualityReport.issues,
    explorerState.documentedOnly,
    explorerState.evidence,
    explorerState.qualityFilter,
    explorerState.search,
    explorerState.method,
    explorerState.tag,
    explorerState.hasWarningsOnly,
  ]);

  const groupedEndpoints = useMemo(
    () => groupEndpoints(filteredEndpoints, explorerState.groupBy),
    [filteredEndpoints, explorerState.groupBy]
  );

  const selectedEndpoint = useMemo(() => {
    if (endpoints.length === 0) return null;
    const match = endpoints.find((ep) => getEndpointKey(ep) === explorerState.selectedKey);
    return match || filteredEndpoints[0] || endpoints[0];
  }, [endpoints, filteredEndpoints, explorerState.selectedKey]);

  const selectedEndpointQualityIssues = useMemo(() => {
    if (!selectedEndpoint) return [];
    const m = String(selectedEndpoint.method || "").toUpperCase();
    return qualityReport.issues.filter(
      (issue) => String(issue.method || "").toUpperCase() === m && issue.path === selectedEndpoint.path
    );
  }, [qualityReport.issues, selectedEndpoint]);

  const totalEndpointWarnings = useMemo(
    () => endpoints.reduce((sum, ep) => sum + ((ep.warnings && ep.warnings.length) || 0), 0),
    [endpoints]
  );

  async function handleBulkEnrich() {
    if (bulkEnriching || undocumentedCount === 0) return;
    bulkAbortRef.current?.abort();
    const controller = new AbortController();
    bulkAbortRef.current = controller;

    setBulkEnriching(true);
    setBulkProgress({ completed: 0, total: undocumentedCount });

    const res = await bulkEnrichEndpoints({
      endpoints,
      enrichFn: enrichEndpointDocs,
      concurrency: 2,
      signal: controller.signal,
      onProgress: ({ completed, total }) => setBulkProgress({ completed, total }),
    });

    setBulkEnriching(false);
    bulkAbortRef.current = null;

    if (res.enrichedCount > 0) {
      const saved = await onBulkUpdateEndpoints?.(res.updatedEndpoints);
      if (saved && !saved.ok) return setSaveToast(saved.error);
      setSaveToast(
        res.cancelled
          ? `Cancelled enrichment. Saved ${res.enrichedCount} AI-drafted route(s) for review.`
          : `AI-drafted documentation for ${res.enrichedCount} route(s). Review in Metadata Editor.`
      );
      setTimeout(() => setSaveToast(null), 5000);
    } else if (res.cancelled) {
      setSaveToast("Bulk AI enrichment cancelled.");
      setTimeout(() => setSaveToast(null), 3000);
    }
  }

  function restoreOpenerFocus() {
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener && typeof opener.focus === "function") {
      requestAnimationFrame(() => opener.focus());
    }
  }

  function openEditor(ep) {
    if (!openerRef.current && document.activeElement instanceof HTMLElement) {
      openerRef.current = document.activeElement;
    }
    setLastEditingEndpoint(ep);
    setEditingEndpoint(ep);
  }

  async function handleSaveMetadata(updatedEndpoint) {
    const saved = await onUpdateEndpoint?.(updatedEndpoint);
    if (saved && !saved.ok) return setSaveToast(saved.error);
    setEditingEndpoint(null);
    restoreOpenerFocus();
    setSaveToast(`Updated metadata for ${updatedEndpoint.path}`);
    setTimeout(() => setSaveToast(null), 3500);
  }

  const totalWarnings = diagnostics.length || 0;
  const schemasCount = Object.keys(schemas || {}).length;

  return (
    <div>
      {/* Studio Page Header */}
      <div className="sc-page-header">
        <div>
          <h1 className="sc-page-title">API Explorer</h1>
          <p className="sc-page-subtitle">
            Browse extracted endpoints by tag or source module, inspect schemas and parameters, and jump directly to specification editing or testing.
          </p>
        </div>

        <div className="d-flex align-items-center gap-2 flex-wrap">
          {endpoints.length > 0 && (
            <div className="sc-segmented" role="group" aria-label="Explorer layout mode">
              <button
                type="button"
                className={`sc-segmented-btn ${explorerState.layoutMode !== "table" ? "active" : ""}`}
                aria-pressed={explorerState.layoutMode !== "table"}
                onClick={() => setExplorerState({ ...explorerState, layoutMode: "explorer" })}
              >
                <Compass size={13} aria-hidden="true" />
                <span>Inspector</span>
              </button>
              <button
                type="button"
                className={`sc-segmented-btn ${explorerState.layoutMode === "table" ? "active" : ""}`}
                aria-pressed={explorerState.layoutMode === "table"}
                onClick={() => setExplorerState({ ...explorerState, layoutMode: "table" })}
              >
                <LayoutList size={13} aria-hidden="true" />
                <span>Table</span>
              </button>
              <button
                type="button"
                className={`sc-segmented-btn ${explorerState.layoutMode === "graph" ? "active" : ""}`}
                aria-pressed={explorerState.layoutMode === "graph"}
                onClick={() => setExplorerState({ ...explorerState, layoutMode: "graph" })}
              >
                <Network size={13} aria-hidden="true" />
                <span>Dependency Graph</span>
              </button>
            </div>
          )}

          {undocumentedCount > 0 && !bulkEnriching && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={handleBulkEnrich}
            >
              <Sparkles size={14} aria-hidden="true" />
              <span>Enrich All Undocumented Routes ({undocumentedCount})</span>
            </button>
          )}
          {bulkEnriching && (
            <div className="d-inline-flex align-items-center gap-2">
              <div className="ai-border-beam is-generating">
                <div className="ai-border-beam-inner px-3 py-1 d-inline-flex align-items-center gap-2 small sc-tabular-nums" role="status">
                  <span
                    className="spinner-border spinner-border-sm text-primary"
                    style={{ width: "11px", height: "11px", borderWidth: "1.5px" }}
                    aria-hidden="true"
                  />
                  <span>Enriching {bulkProgress.completed}/{bulkProgress.total}...</span>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline-danger"
                onClick={() => bulkAbortRef.current?.abort()}
              >
                <X size={13} aria-hidden="true" />
                <span>Cancel</span>
              </button>
            </div>
          )}
          {onNavigate && (
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => onNavigate("import")}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Back to Import</span>
            </button>
          )}
          {endpoints.length > 0 && onNavigate && (
            <button
              type="button"
              className="btn btn-sm btn-outline-primary"
              onClick={() => onNavigate("editor")}
            >
              <span>Open Specification</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Save Notification Banner */}
      {saveToast && (
        <div
          className="alert alert-success alert-dismissible fade show py-2 px-3 small mb-3 d-flex align-items-center gap-2"
          role="status"
        >
          <CheckCircle2 size={15} aria-hidden="true" />
          <span>{saveToast}</span>
          <button
            type="button"
            className="btn-close py-2"
            aria-label="Dismiss save notice"
            onClick={() => setSaveToast(null)}
          />
        </div>
      )}

      {/* Orphaned Overlay Warning */}
      {orphanedOverlayKeys.length > 0 && (
        <div className="alert alert-warning py-2 px-3 small mb-3" role="alert">
          <div className="fw-bold mb-1 d-flex align-items-center gap-2">
            <AlertTriangle size={15} aria-hidden="true" />
            <span>
              {orphanedOverlayKeys.length} saved doc(s) in <code>speccraft.overlay.json</code> no longer match an extracted route:
            </span>
          </div>
          <div className="d-flex flex-wrap gap-2 mt-2">
            {orphanedOverlayKeys.map((key) => (
              <span
                key={key}
                className="badge bg-secondary border d-inline-flex align-items-center gap-2 py-1 px-2"
              >
                <code>{key}</code>
                {onDismissOrphanedKey && (
                  <button
                    type="button"
                    className="btn-close"
                    style={{ fontSize: "9px" }}
                    aria-label={`Remove stale overlay ${key}`}
                    onClick={() => onDismissOrphanedKey(key)}
                  />
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Metrics Row */}
      {endpoints.length > 0 && (
        <div className="row g-3 mb-4">
          <div className="col-6 col-md-3">
            <div className="sc-metric-card">
              <div className="sc-metric-label">
                <GitBranch size={13} aria-hidden="true" />
                <span>Endpoints</span>
              </div>
              <div className="sc-metric-value text-primary">{endpoints.length}</div>
            </div>
          </div>
          <div className="col-6 col-md-3">
            <div className="sc-metric-card">
              <div className="sc-metric-label">
                <Layers size={13} aria-hidden="true" />
                <span>Schemas</span>
              </div>
              <div className="sc-metric-value text-success">{schemasCount}</div>
            </div>
          </div>
          <div className="col-6 col-md-3">
            <div className="sc-metric-card">
              <div className="sc-metric-label">
                <Code2 size={13} aria-hidden="true" />
                <span>Scanned Code</span>
              </div>
              <div className="sc-metric-value">
                {metrics?.totalLoc ? `${metrics.totalLoc} LOC` : "—"}
              </div>
            </div>
          </div>
          <div className="col-6 col-md-3">
            <div className="sc-metric-card">
              <div className="sc-metric-label">
                <AlertTriangle size={13} aria-hidden="true" />
                <span>Diagnostics</span>
              </div>
              <div className={`sc-metric-value ${totalWarnings > 0 ? "text-warning" : ""}`}>
                {totalWarnings}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Task 4.2: Documentation Drift Detection Summary */}
      {driftReport && (
        <section className="sc-card p-3 mb-4 border-warning" aria-label="Documentation drift detection">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
            <div className="d-flex flex-wrap align-items-center gap-2">
              <h2 className="h6 mb-0 fw-bold">Documentation Drift Check</h2>
              <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle sc-tabular-nums">
                +{driftReport.summary.added} added · -{driftReport.summary.removed} removed · ~{driftReport.summary.contractChanged} contract · {driftReport.summary.docDiverged} doc overrides
              </span>
              {lastDriftCheckAt && (
                <span className="text-muted small">Checked {new Date(lastDriftCheckAt).toLocaleTimeString()}</span>
              )}
            </div>
            <div className="d-flex gap-2">
              {onNavigate && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-primary py-0 px-2"
                  onClick={() => onNavigate("editor")}
                >
                  Review &amp; Sync Spec
                </button>
              )}
              {onDismissDrift && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary py-0 px-2"
                  onClick={onDismissDrift}
                >
                  Keep Current Docs
                </button>
              )}
            </div>
          </div>

          {driftReport.extractionIncomplete && (
            <div className="alert alert-danger py-2 px-3 small mb-2">
              Extraction returned errors or zero routes; existing documentation was preserved to prevent mass deletion.
            </div>
          )}

          {driftReport.ambiguousMatches.length > 0 && (
            <div className="alert alert-warning py-2 px-3 small mb-0">
              <strong>Ambiguous route matches (human review required):</strong>{" "}
              {driftReport.ambiguousMatches.map((m) => `${m.removedKey} -> ${m.addedKey} (${m.reason})`).join("; ")}
            </div>
          )}
        </section>
      )}

      {/* Task 3.4: Deterministic Documentation Quality Panel */}
      {(endpoints.length > 0 || spec) && (
        <section className="sc-card p-3 mb-4" aria-label="Documentation quality report">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
            <div className="d-flex flex-wrap align-items-center gap-2">
              <h2 className="h6 mb-0 fw-bold">Documentation Quality</h2>
              <span className="badge bg-primary-subtle text-primary border border-primary-subtle sc-tabular-nums">
                {qualityReport.passedChecks}/{qualityReport.totalApplicable} applicable checks ({qualityReport.completenessPercent}%)
              </span>
              <span className="badge bg-secondary-subtle text-secondary border border-secondary-subtle">
                Completeness only · separate from OpenAPI validity
              </span>
            </div>
            <div className="d-flex align-items-center gap-2 flex-wrap">
              {showQualityPanel && (
                <>
                  <select
                    className="form-select form-select-sm"
                    style={{ width: "auto" }}
                    aria-label="Filter quality issues by severity"
                    value={qualitySeverityFilter}
                    onChange={(e) => setQualitySeverityFilter(e.target.value)}
                  >
                    <option value="all">All Severities ({qualityReport.issues.length})</option>
                    <option value="error">Errors</option>
                    <option value="warning">Warnings</option>
                    <option value="info">Info</option>
                  </select>
                  <select
                    className="form-select form-select-sm"
                    style={{ width: "auto" }}
                    aria-label="Filter quality issues by category"
                    value={qualityCategoryFilter}
                    onChange={(e) => setQualityCategoryFilter(e.target.value)}
                  >
                    <option value="all">All Categories</option>
                    <option value="missing-doc">Missing Endpoint Docs</option>
                    <option value="missing-param-doc">Missing Param Docs</option>
                    <option value="missing-schema-doc">Missing Schema Docs</option>
                    <option value="missing-example">Missing Examples</option>
                    <option value="missing-response-doc">Missing Response Docs</option>
                    <option value="duplicate-operation-id">Duplicate operationId</option>
                    <option value="undocumented-auth">Undocumented Auth</option>
                  </select>
                </>
              )}
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                aria-expanded={showQualityPanel}
                onClick={() => setShowQualityPanel((v) => !v)}
              >
                {showQualityPanel ? "Hide Details" : `Show Issues (${qualityReport.issues.length})`}
              </button>
            </div>
          </div>

          {showQualityPanel && (
            <div className="mt-3">
              {filteredQualityIssues.length === 0 ? (
                <div className="small text-success d-flex align-items-center gap-2">
                  <CheckCircle2 size={14} aria-hidden="true" />
                  <span>
                    {qualityReport.issues.length === 0
                      ? "All applicable documentation completeness checks passed."
                      : "No issues match the selected filters."}
                  </span>
                </div>
              ) : (
                <div className="d-flex flex-column gap-2" style={{ maxHeight: "220px", overflowY: "auto" }}>
                  {filteredQualityIssues.map((issue) => {
                    const sevBadge =
                      issue.severity === "error"
                        ? "bg-danger-subtle text-danger border-danger-subtle"
                        : issue.severity === "warning"
                          ? "bg-warning-subtle text-warning-emphasis border-warning-subtle"
                          : "bg-info-subtle text-info-emphasis border-info-subtle";
                    const targetEp =
                      issue.method && issue.path
                        ? endpoints.find(
                            (ep) =>
                              String(ep.method || "").toUpperCase() === String(issue.method).toUpperCase() &&
                              ep.path === issue.path
                          )
                        : null;
                    return (
                      <div
                        key={issue.id}
                        className="p-2 rounded border d-flex flex-wrap justify-content-between align-items-center gap-2 small"
                        style={{ background: "var(--sc-elevated)" }}
                      >
                        <div className="d-flex flex-wrap align-items-center gap-2">
                          <span className={`badge border text-uppercase ${sevBadge}`}>{issue.severity}</span>
                          <span className="badge bg-secondary-subtle text-secondary border">{issue.category}</span>
                          {issue.path && (
                            <code>
                              {issue.method ? `${issue.method} ` : ""}
                              {issue.path}
                            </code>
                          )}
                          <span>{issue.reason || issue.message}</span>
                        </div>
                        <div className="d-flex align-items-center gap-1">
                          {targetEp ? (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-secondary py-0 px-2"
                              onClick={() =>
                                setExplorerState({
                                  ...explorerState,
                                  layoutMode: "explorer",
                                  selectedKey: getEndpointKey(targetEp),
                                  activeTab: "quality",
                                })
                              }
                            >
                              Inspect
                            </button>
                          ) : (
                            onInspectInSpec && (
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-secondary py-0 px-2"
                                onClick={() => onInspectInSpec(null)}
                              >
                                Open Spec
                              </button>
                            )
                          )}
                          {(onAskAiAboutQualityIssue || onAskAiAboutEndpoint) && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-primary py-0 px-2"
                              onClick={() =>
                                onAskAiAboutQualityIssue
                                  ? onAskAiAboutQualityIssue(issue, targetEp || null)
                                  : onAskAiAboutEndpoint?.(targetEp || null, `Help fix quality issue: ${issue.reason || issue.message}`)
                              }
                            >
                              <Sparkles size={11} aria-hidden="true" />
                              <span className="ms-1">Fix with AI</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Empty State */}
      {endpoints.length === 0 ? (
        <div className="sc-card sc-dropzone text-center p-5">
          <div className="mb-3 text-muted" aria-hidden="true">
            <Compass size={32} strokeWidth={1.5} />
          </div>
          <h2 className="h5 fw-bold mb-2">No Project Imported Yet</h2>
          <p className="text-secondary small mx-auto mb-4" style={{ maxWidth: "460px" }}>
            Import a public GitHub repository, upload a project archive, or paste FastAPI/Flask/Express code to explore endpoints, parameters, and schemas.
          </p>
          {onNavigate && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("import")}>
              <span>Go to Import</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      ) : explorerState.layoutMode === "graph" ? (
        /* Task 4.3: React Flow API Dependency Visualization */
        <ApiDependencyGraph
          endpoints={endpoints}
          spec={spec}
          schemas={schemas}
          onInspectEndpoint={(ep) => {
            const match = endpoints.find(
              (item) =>
                String(item.method || "").toUpperCase() === String(ep.method || "").toUpperCase() &&
                item.path === ep.path
            );
            setExplorerState({
              ...explorerState,
              layoutMode: "explorer",
              selectedKey: match ? getEndpointKey(match) : explorerState.selectedKey,
              activeTab: "overview",
            });
          }}
          onAskAiAboutNode={(node) => {
            onAskAiAboutEndpoint?.(
              null,
              `Explain the dependencies and relationships for ${node.data.kind} '${node.data.label}'.`
            );
          }}
        />
      ) : explorerState.layoutMode === "table" ? (
        /* Preserved AST Route Table View */
        <RouteTable
          endpoints={endpoints}
          onInspectEndpoint={(ep) => {
            setTableInspectingEndpoint(ep);
            setExplorerState({ ...explorerState, selectedKey: getEndpointKey(ep) });
          }}
          onEditEndpoint={openEditor}
          onNavigateToImport={() => onNavigate?.("import")}
        />
      ) : (
        /* Developer-First 2-Pane API Explorer + Endpoint Inspector */
        <div className="sc-explorer-grid">
          {/* Left Filterable Grouped Endpoint List */}
          <aside className="sc-card overflow-hidden sc-explorer-list-panel" aria-label="Endpoints list">
            <div className="p-3 border-bottom d-flex flex-column gap-2" style={{ background: "var(--sc-elevated)" }}>
              <div className="input-group input-group-sm">
                <span className="input-group-text" aria-hidden="true">
                  <Search size={13} />
                </span>
                <label htmlFor="explorer-search-input" className="visually-hidden">
                  Search endpoints
                </label>
                <input
                  id="explorer-search-input"
                  type="text"
                  className="form-control"
                  placeholder="Search path, summary, tag..."
                  value={explorerState.search}
                  onChange={(e) => setExplorerState({ ...explorerState, search: e.target.value })}
                />
                {explorerState.search && (
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    aria-label="Clear search"
                    onClick={() => setExplorerState({ ...explorerState, search: "" })}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="row g-2">
                <div className="col-6">
                  <select
                    className="form-select form-select-sm"
                    value={explorerState.tag}
                    onChange={(e) => setExplorerState({ ...explorerState, tag: e.target.value })}
                    aria-label="Filter by tag"
                  >
                    <option value="ALL">All Tags ({allTags.length})</option>
                    {allTags.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div className="col-6">
                  <select
                    className="form-select form-select-sm"
                    value={explorerState.groupBy}
                    onChange={(e) => setExplorerState({ ...explorerState, groupBy: e.target.value })}
                    aria-label="Group endpoints"
                  >
                    <option value="tag">Group: Tag</option>
                    <option value="resource">Group: Resource</option>
                    <option value="module">Group: File</option>
                    <option value="flat">Flat List</option>
                  </select>
                </div>
              </div>

              <div className="row g-2">
                <div className="col-6">
                  <select
                    className="form-select form-select-sm"
                    value={explorerState.evidence || "ALL"}
                    onChange={(e) => setExplorerState({ ...explorerState, evidence: e.target.value })}
                    aria-label="Filter by evidence"
                  >
                    <option value="ALL">All Evidence</option>
                    <option value="source-verified">Source-verified</option>
                    <option value="inferred">Inferred</option>
                    <option value="human-authored">Human-authored</option>
                    <option value="ai-suggested">AI-suggested</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>
                <div className="col-6">
                  <select
                    className="form-select form-select-sm"
                    value={explorerState.qualityFilter || "ALL"}
                    onChange={(e) => setExplorerState({ ...explorerState, qualityFilter: e.target.value })}
                    aria-label="Filter by docs quality"
                  >
                    <option value="ALL">All Docs Quality</option>
                    <option value="has-issues">Needs Docs</option>
                    <option value="clean">Docs Complete</option>
                  </select>
                </div>
              </div>

              <div className="d-flex flex-wrap gap-1" role="group" aria-label="Filter by HTTP method">
                {["ALL", "GET", "POST", "PUT", "DELETE", "PATCH"].map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`btn btn-sm py-0 px-2 ${explorerState.method === m ? "btn-primary" : "btn-outline-secondary"}`}
                    style={{ fontSize: "11px" }}
                    aria-pressed={explorerState.method === m}
                    onClick={() => setExplorerState({ ...explorerState, method: m })}
                  >
                    {m} ({methodStats[m] || 0})
                  </button>
                ))}
              </div>

              <label className="form-check-label small">
                <input type="checkbox" checked={Boolean(explorerState.documentedOnly)} onChange={e => setExplorerState({ ...explorerState, documentedOnly: e.target.checked })} /> Has description
              </label>
              {totalEndpointWarnings > 0 && (
                <div className="form-check form-switch mb-0 small d-flex align-items-center gap-2">
                  <input
                    id="explorer-warnings-toggle"
                    className="form-check-input"
                    type="checkbox"
                    checked={explorerState.hasWarningsOnly}
                    onChange={(e) => setExplorerState({ ...explorerState, hasWarningsOnly: e.target.checked })}
                  />
                  <label htmlFor="explorer-warnings-toggle" className="form-check-label text-warning small">
                    Warnings only ({totalEndpointWarnings})
                  </label>
                </div>
              )}
            </div>

            <div className="px-3 py-2 border-bottom d-flex justify-content-between align-items-center small text-muted sc-tabular-nums">
              <span>
                {filteredEndpoints.length} of {endpoints.length} endpoint(s)
              </span>
              {(explorerState.search || explorerState.method !== "ALL" || explorerState.tag !== "ALL" || explorerState.hasWarningsOnly) && (
                <button
                  type="button"
                  className="btn btn-link btn-sm p-0 text-decoration-none"
                  onClick={() =>
                    setExplorerState({
                      ...explorerState,
                      search: "",
                      method: "ALL",
                      tag: "ALL",
                      hasWarningsOnly: false,
                    })
                  }
                >
                  Clear filters
                </button>
              )}
            </div>

            <div className="sc-explorer-scroll">
              {filteredEndpoints.length === 0 ? (
                <div className="p-4 text-center small text-muted">
                  No endpoints match the current filters.
                </div>
              ) : (
                groupedEndpoints.map(([groupName, items]) => (
                  <div key={groupName}>
                    <div className="sc-group-header">
                      <span className="text-truncate">{groupName}</span>
                      <span className="sc-tabular-nums">{items.length}</span>
                    </div>
                    {items.map((ep, idx) => {
                      const key = getEndpointKey(ep);
                      const isSelected = selectedEndpoint && getEndpointKey(selectedEndpoint) === key;
                      const epWarnings = (ep.warnings || []).length;
                      const paramCount = (ep.parameters || []).length;
                      return (
                        <button
                          key={`${key}-${idx}`}
                          type="button"
                          className={`sc-endpoint-item ${isSelected ? "active" : ""}`}
                          aria-current={isSelected ? "true" : undefined}
                          onClick={() => setExplorerState({ ...explorerState, selectedKey: key })}
                        >
                          <div className="d-flex align-items-center justify-content-between gap-2 mb-1">
                            <span className={`badge ${getMethodBadgeClass(ep.method)}`} style={{ minWidth: "54px" }}>
                              {(ep.method || "").toUpperCase()}
                            </span>
                            <div className="d-flex align-items-center gap-1 small sc-tabular-nums text-muted">
                              {paramCount > 0 && <span>{paramCount}p</span>}
                              {epWarnings > 0 && (
                                <span className="text-warning d-inline-flex align-items-center gap-1" title={`${epWarnings} warning(s)`}>
                                  <AlertTriangle size={11} aria-hidden="true" />
                                  {epWarnings}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="font-monospace fw-semibold small text-break">
                            {ep.path}
                          </div>
                          {ep.summary && (
                            <div className="small text-secondary text-truncate mt-1">
                              {ep.summary}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </aside>

          {/* Right Embedded Detail Inspector */}
          <EndpointInspector
            endpoint={selectedEndpoint}
            schemas={schemas}
            spec={spec}
            project={project}
            qualityIssues={selectedEndpointQualityIssues}
            activeTab={explorerState.activeTab}
            onTabChange={(tab) => setExplorerState({ ...explorerState, activeTab: tab })}
            onEditMetadata={openEditor}
            onInspectInSpec={onInspectInSpec}
            onTestInReference={onTestInReference}
            onAskAi={onAskAiAboutEndpoint}
          />
        </div>
      )}

      {/* Table-mode Parameter Inspector Drawer */}
      <ParameterInspector
        endpoint={tableInspectingEndpoint}
        isOpen={Boolean(tableInspectingEndpoint)}
        schemas={schemas}
        onClose={() => {
          setTableInspectingEndpoint(null);
          restoreOpenerFocus();
        }}
        onEdit={(ep) => {
          setTableInspectingEndpoint(null);
          setLastEditingEndpoint(ep);
          setEditingEndpoint(ep);
        }}
      />

      {/* Metadata Editor Drawer */}
      <MetadataEditor
        endpoint={editingEndpoint || lastEditingEndpoint}
        isOpen={Boolean(editingEndpoint)}
        onSave={handleSaveMetadata}
        onClose={() => {
          setEditingEndpoint(null);
          restoreOpenerFocus();
        }}
      />
    </div>
  );
}
