import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  GitCompareArrows,
  Info,
  Play,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import SpecDiffViewer from "../components/diff/SpecDiffViewer.jsx";
import { SAMPLE_SHOP_V1, SAMPLE_SHOP_V2 } from "../config/sampleSpecs.js";
import { compareOpenApiSpecs } from "../services/apiClient.js";
import {
  compareSpecsClientSide,
  computeDiffStats,
  filterChanges,
} from "../utils/diffHelpers.js";

/**
 * Screen 4: Specification Diff Viewer Page.
 * Enables deterministic comparison of two OpenAPI 3.0 specs and
 * surfaces breaking vs non-breaking changes & AI Review Cards.
 */
export default function SpecificationDiffPage({
  currentSpec = null,
  onNavigate,
  savedDiff = null,
  onDiffChange,
}) {
  const [baselineText, setBaselineText] = useState(() =>
    savedDiff?.baselineText || JSON.stringify(SAMPLE_SHOP_V1, null, 2)
  );
  const [targetText, setTargetText] = useState(() =>
    savedDiff?.targetText || JSON.stringify(currentSpec || SAMPLE_SHOP_V2, null, 2)
  );

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [diffReport, setLocalDiffReport] = useState(savedDiff?.report || null);
  const sequence = useRef(0);
  function invalidateComparison(nextBaseline, nextTarget) {
    sequence.current += 1;
    setLoading(false);
    setLocalDiffReport(null);
    onDiffChange?.({ report: null, baselineText: nextBaseline, targetText: nextTarget });
  }
  const [filterType, setFilterType] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isClientFallback, setIsClientFallback] = useState(false);

  useEffect(() => {
    return () => { sequence.current += 1; };
  }, []);

  async function handleRunDiff(customBaseline, customTarget) {
    const request = ++sequence.current;
    setLocalDiffReport(null);
    onDiffChange?.(null);
    setLoading(true);
    setError(null);
    setIsClientFallback(false);

    const bText = customBaseline ?? baselineText;
    const tText = customTarget ?? targetText;

    function publish(report) {
      if (request !== sequence.current) return;
      setLocalDiffReport(report);
      onDiffChange?.({ report, baselineText: bText, targetText: tText });
    }
    let bParsed, tParsed;
    try {
      bParsed = JSON.parse(bText);
    } catch {
      setError("Baseline Spec (S1) contains invalid JSON syntax.");
      setLoading(false);
      return;
    }

    try {
      tParsed = JSON.parse(tText);
    } catch {
      setError("Target Spec (S2) contains invalid JSON syntax.");
      setLoading(false);
      return;
    }

    try {
      const apiRes = await compareOpenApiSpecs(bParsed, tParsed);
      if (request !== sequence.current) return;
      if (apiRes.ok && apiRes.report) {
        publish(apiRes.report);
      } else {
        const fallback = compareSpecsClientSide(bParsed, tParsed);
        publish(fallback);
        setIsClientFallback(true);
      }
    } catch {
      if (request !== sequence.current) return;
      const fallback = compareSpecsClientSide(bParsed, tParsed);
      publish(fallback);
      setIsClientFallback(true);
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }

  function handleLoadPreset() {
    const s1 = JSON.stringify(SAMPLE_SHOP_V1, null, 2);
    const s2 = JSON.stringify(SAMPLE_SHOP_V2, null, 2);
    setBaselineText(s1);
    setTargetText(s2);
    handleRunDiff(s1, s2);
  }

  function handleUseCurrentAsBaseline() {
    if (!currentSpec) return;
    const s1 = typeof currentSpec === "string" ? currentSpec : JSON.stringify(currentSpec, null, 2);
    setBaselineText(s1);
    handleRunDiff(s1, targetText);
  }

  const allChanges = diffReport?.changes || [];
  const stats = useMemo(() => computeDiffStats(allChanges), [allChanges]);
  const filteredChanges = useMemo(
    () => filterChanges(allChanges, { filterType, search: searchQuery }),
    [allChanges, filterType, searchQuery]
  );

  return (
    <div className="specification-diff-page pb-4">
      {/* Studio Page Header */}
      <div className="sc-page-header">
        <div>
          <h1 className="sc-page-title">Specification Diff Viewer</h1>
          <p className="sc-page-subtitle">
            Compare two OpenAPI 3.0 documents deterministically and catch breaking changes before deploying to consumers.
          </p>
        </div>

        <div className="d-flex align-items-center gap-2 flex-wrap">
          {onNavigate && (
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => onNavigate("editor")}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Back to Spec Editor</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-outline-primary"
            onClick={handleLoadPreset}
            title="Load demo shop specs with deliberate breaking changes"
          >
            <GitCompareArrows size={14} aria-hidden="true" />
            <span>Load Shop API Preset (v1 vs v2)</span>
          </button>
        </div>
      </div>

      {/* Offline Fallback Banner */}
      {isClientFallback && (
        <div className="alert alert-info py-2 px-3 small d-flex align-items-center justify-content-between mb-3">
          <span className="d-flex align-items-center gap-2">
            <Info size={14} aria-hidden="true" />
            <span>
              <strong>Client Comparator Active:</strong> Computed deterministic diff in-browser.
            </span>
          </span>
          <span className="badge bg-info-subtle text-info border border-info-subtle">Local Fallback</span>
        </div>
      )}

      {/* Error Alert */}
      {error && (
        <div className="alert alert-danger py-2 px-3 small d-flex align-items-center justify-content-between mb-3" role="alert">
          <span className="d-flex align-items-center gap-2">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            className="btn-close"
            aria-label="Dismiss error"
            onClick={() => setError(null)}
          />
        </div>
      )}

      {/* Collapsible Spec Inputs */}
      <details className="sc-card mb-4 overflow-hidden">
        <summary
          className="px-3 py-2 fw-semibold user-select-none d-flex justify-content-between align-items-center small"
          style={{ background: "var(--sc-elevated)" }}
        >
          <span className="d-inline-flex align-items-center gap-2">
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>Specification Inputs (Baseline S1 vs Target S2)</span>
          </span>
          <span className="text-muted">Click to expand &amp; edit JSON</span>
        </summary>
        <div className="p-3 border-top">
          <div className="row g-3">
            <div className="col-12 col-lg-6">
              <div className="d-flex justify-content-between align-items-center mb-1">
                <label htmlFor="diff-s1-input" className="form-label fw-semibold mb-0">
                  Baseline Spec (S1) — Older Version
                </label>
                {currentSpec && (
                  <button
                    type="button"
                    className="btn btn-link btn-sm p-0 text-decoration-none small"
                    onClick={handleUseCurrentAsBaseline}
                  >
                    Use Active Spec
                  </button>
                )}
              </div>
              <textarea
                id="diff-s1-input"
                className="form-control font-monospace small sc-code-surface"
                rows={8}
                value={baselineText}
                onChange={(e) => { setBaselineText(e.target.value); invalidateComparison(e.target.value, targetText); }}
                placeholder="Paste baseline OpenAPI 3.0 JSON here..."
                spellCheck={false}
              />
            </div>

            <div className="col-12 col-lg-6">
              <div className="d-flex justify-content-between align-items-center mb-1">
                <label htmlFor="diff-s2-input" className="form-label fw-semibold mb-0">
                  Target Spec (S2) — Candidate Version
                </label>
                <span className="badge bg-secondary border small">JSON</span>
              </div>
              <textarea
                id="diff-s2-input"
                className="form-control font-monospace small sc-code-surface"
                rows={8}
                value={targetText}
                onChange={(e) => { setTargetText(e.target.value); invalidateComparison(baselineText, e.target.value); }}
                placeholder="Paste target OpenAPI 3.0 JSON here..."
                spellCheck={false}
              />
            </div>
          </div>

          <div className="mt-3 text-end">
            <button
              type="button"
              className="btn btn-primary btn-sm px-4"
              onClick={() => handleRunDiff()}
              disabled={loading}
            >
              {loading ? (
                <>
                  <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" />
                  <span>Comparing...</span>
                </>
              ) : (
                <>
                  <Play size={13} aria-hidden="true" />
                  <span>Re-Run Specification Diff</span>
                </>
              )}
            </button>
          </div>
        </div>
      </details>

      {/* Summary KPI Cards */}
      <div className="row g-3 mb-4">
        <div className="col-6 col-md-3">
          <div className="sc-metric-card">
            <div className="sc-metric-label">Total Changes</div>
            <div className="sc-metric-value">{stats.total}</div>
            <div className="text-muted small mt-1">across endpoints &amp; params</div>
          </div>
        </div>

        <div className="col-6 col-md-3">
          <div
            className="sc-metric-card"
            style={stats.breaking > 0 ? { borderColor: "var(--sc-delete-border)" } : undefined}
          >
            <div className={`sc-metric-label ${stats.breaking > 0 ? "text-danger" : ""}`}>
              <AlertTriangle size={12} aria-hidden="true" />
              <span>Breaking Changes</span>
            </div>
            <div className={`sc-metric-value ${stats.breaking > 0 ? "text-danger" : ""}`}>
              {stats.breaking}
            </div>
            <div className={`small mt-1 ${stats.breaking > 0 ? "text-danger" : "text-muted"}`}>
              {stats.breaking > 0 ? "Breaks existing clients" : "Zero breaking changes"}
            </div>
          </div>
        </div>

        <div className="col-6 col-md-3">
          <div className="sc-metric-card">
            <div className="sc-metric-label text-success">
              <CheckCircle2 size={12} aria-hidden="true" />
              <span>Non-Breaking</span>
            </div>
            <div className="sc-metric-value text-success">{stats.nonBreaking}</div>
            <div className="text-muted small mt-1">backwards compatible</div>
          </div>
        </div>

        <div className="col-6 col-md-3">
          <div className="sc-metric-card">
            <div className="sc-metric-label">Operation Drift</div>
            <div className="d-flex align-items-center gap-1 flex-wrap mt-2 sc-tabular-nums">
              <span className="badge badge-method-get" style={{ minWidth: "auto" }}>
                +{stats.added}
              </span>
              <span className="badge badge-method-delete" style={{ minWidth: "auto" }}>
                -{stats.removed}
              </span>
              <span className="badge badge-method-put" style={{ minWidth: "auto" }}>
                ~{stats.modified}
              </span>
            </div>
            <div className="text-muted small mt-2 font-monospace">
              v{diffReport?.baseline_version || "1.0"} → v{diffReport?.target_version || "2.0"}
            </div>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="sc-card p-2 mb-3">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div className="sc-segmented" role="group" aria-label="Filter diff changes">
            {[
              { id: "all", label: `All (${stats.total})` },
              { id: "breaking", label: `Breaking (${stats.breaking})` },
              { id: "non_breaking", label: `Non-Breaking (${stats.nonBreaking})` },
              { id: "added", label: `+ Added (${stats.added})` },
              { id: "removed", label: `- Removed (${stats.removed})` },
              { id: "modified", label: `~ Modified (${stats.modified})` },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`sc-segmented-btn sc-tabular-nums ${
                  filterType === item.id ? "active" : ""
                }`}
                aria-pressed={filterType === item.id}
                onClick={() => setFilterType(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="input-group input-group-sm" style={{ maxWidth: "260px" }}>
            <span className="input-group-text" aria-hidden="true">
              <Search size={13} />
            </span>
            <input
              type="search"
              className="form-control"
              placeholder="Search path, param, method..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Filter diff changes"
            />
            {searchQuery && (
              <button
                type="button"
                className="btn btn-outline-secondary"
                aria-label="Clear diff search"
                onClick={() => setSearchQuery("")}
              >
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Diff Viewer + Cards */}
      <SpecDiffViewer changes={filteredChanges} />
    </div>
  );
}
