import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  GitCompareArrows,
  GitPullRequest,
  Info,
  Play,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import SpecDiffViewer from "../components/diff/SpecDiffViewer.jsx";
import { SAMPLE_SHOP_V1, SAMPLE_SHOP_V2 } from "../config/sampleSpecs.js";
import { compareGithubPr, compareOpenApiSpecs, generateOpenApiSpec, parseSpecification } from "../services/apiClient.js";
import {
  compareSpecsClientSide,
  computeDiffStats,
  filterChanges,
} from "../utils/diffHelpers.js";

function hashText(text = "") {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash) ^ text.charCodeAt(i);
  }
  return `spec-${(hash >>> 0).toString(16)}`;
}

/**
 * Screen 4: Specification Diff Viewer Page.
 * Enables deterministic comparison of two OpenAPI 3.0 specs and
 * surfaces breaking vs non-breaking changes & AI Review Cards.
 */
export default function SpecificationDiffPage({
  currentSpec = null,
  endpoints = [],
  schemas = {},
  specRevision = 1,
  versions = [],
  onNavigate,
  savedDiff = null,
  onDiffChange,
  onAskAiAboutChange,
}) {
  const [baselineText, setBaselineText] = useState(() =>
    savedDiff?.baselineText ?? ""
  );
  const [targetText, setTargetText] = useState(() =>
    savedDiff?.targetText ?? (currentSpec ? JSON.stringify(currentSpec, null, 2) : "")
  );

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [diffReport, setLocalDiffReport] = useState(savedDiff?.report || null);
  const sequence = useRef(0);
  function invalidateComparison(nextBaseline, nextTarget) {
    sequence.current += 1;
    setPrLoading(false);
    setPrReviewResult(null);
    setLoading(false);
    setLocalDiffReport(null);
    onDiffChange?.({ report: null, baselineText: nextBaseline, targetText: nextTarget });
  }
  const [filterType, setFilterType] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isClientFallback, setIsClientFallback] = useState(false);

  const [prUrl, setPrUrl] = useState("");
  const [prBaseRef, setPrBaseRef] = useState("");
  const [prHeadRef, setPrHeadRef] = useState("");
  const [prLoading, setPrLoading] = useState(false);
  const [prReviewResult, setPrReviewResult] = useState(null);
  const [copiedPrMd, setCopiedPrMd] = useState(false);

  async function handleRunPrCompare(e) {
    e.preventDefault();
    if (!prUrl.trim() || prLoading) return;
    const request = ++sequence.current;
    setPrReviewResult(null);
    setLocalDiffReport(null);
    onDiffChange?.({ baselineText, targetText, report: null });
    setLoading(false);
    setPrLoading(true);
    setError(null);
    const res = await compareGithubPr({
      repoOrPrUrl: prUrl.trim(),
      baseRef: prBaseRef.trim(),
      headRef: prHeadRef.trim(),
    });
    if (request !== sequence.current) return;
    setPrLoading(false);
    if (!res.ok) {
      setError(res.error || "GitHub PR comparison failed.");
      return;
    }
    const { base_spec, head_spec, diff_report } = res.result;
    const bText = JSON.stringify(base_spec || {}, null, 2);
    const tText = JSON.stringify(head_spec || {}, null, 2);
    setBaselineText(bText);
    setTargetText(tText);
    const bound = {
      ...diff_report,
      baselineId: res.result.base_sha || res.result.base_ref,
      targetId: res.result.head_sha || res.result.head_ref,
      specRevision,
    };
    setLocalDiffReport(bound);
    onDiffChange?.({ report: bound, baselineText: bText, targetText: tText });
    setPrReviewResult(res.result);
  }

  useEffect(() => {
    return () => { sequence.current += 1; };
  }, []);

  async function handleRunDiff(customBaseline, customTarget) {
    const request = ++sequence.current;
    setLocalDiffReport(null);
    setPrLoading(false);
    setPrReviewResult(null);
    setLoading(true);
    setError(null);
    setIsClientFallback(false);

    const bText = customBaseline ?? baselineText;
    const tText = customTarget ?? targetText;

    onDiffChange?.({ report: null, baselineText: bText, targetText: tText });

    function publish(report) {
      if (request !== sequence.current) return;
      const boundReport = {
        ...report,
        baselineId: report.baseline_id || hashText(bText),
        targetId: report.target_id || hashText(tText),
        specRevision,
      };
      setLocalDiffReport(boundReport);
      onDiffChange?.({ report: boundReport, baselineText: bText, targetText: tText });
    }
    try {
      if (!bText.trim() || !tText.trim()) throw new Error("Select or paste both comparison inputs.");
      const parsed = await Promise.all([bText, tText].map(text =>
        parseSpecification(text, text.trimStart().startsWith("{") ? "json" : "yaml")));
      if (request !== sequence.current) return;
      const rejected = parsed.findIndex(r => !r.spec || !r.report?.is_valid);
      if (rejected >= 0) {
        const result = parsed[rejected];
        if (result.error?.includes("unavailable")) {
          const specs = [bText, tText].map(text => JSON.parse(text));
          if (specs.some(spec => !spec?.openapi?.startsWith("3.0.") || !spec.paths)) throw new Error("Offline comparison requires OpenAPI 3.0 JSON.");
          const fallback = compareSpecsClientSide(...specs);
          publish({ ...fallback, partial: true, coverage_notes: ["Limited offline comparison. Inputs and nested contracts require online verification."] });
          setIsClientFallback(true);
          return;
        }
        throw new Error((rejected === 0 ? "Baseline: " : "Target: ") + (result.error || result.report?.errors?.[0]?.message || "Invalid OpenAPI document."));
      }
      const response = await compareOpenApiSpecs(parsed[0].spec, parsed[1].spec);
      if (!response.ok) throw new Error(response.error);
      publish(response.report);
    } catch (err) {
      if (request === sequence.current) setError(err.message);
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }

  async function compareSource() {
    const request = ++sequence.current;
    setLoading(true);
    setError(null);
    const generated = await generateOpenApiSpec({ extraction_result: { endpoints, schemas }, ...currentSpec.info, format: "json" });
    if (request !== sequence.current) return;
    if (!generated.ok) {
      setLoading(false);
      return setError(generated.error);
    }
    const baseline = JSON.stringify(currentSpec, null, 2);
    const target = JSON.stringify(generated.spec, null, 2);
    setBaselineText(baseline);
    setTargetText(target);
    handleRunDiff(baseline, target);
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
          <h1 className="sc-page-title">Change Review</h1>
          <p className="sc-page-subtitle">
            Compare two OpenAPI 3.0 documents deterministically and catch breaking changes before deploying to consumers.
          </p>
        </div>

        <div className="d-flex align-items-center gap-2 flex-wrap">
          {currentSpec && endpoints.length > 0 && <button className="btn btn-sm btn-outline-secondary" disabled={loading || prLoading} onClick={compareSource}>Compare specification with extracted source</button>}
          {onNavigate && (
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => onNavigate("editor")}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Back to Specification</span>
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
      {(isClientFallback || diffReport?.partial) && (
        <div className="alert alert-info py-2 px-3 small d-flex align-items-center justify-content-between mb-3">
          <span className="d-flex align-items-center gap-2">
            <Info size={14} aria-hidden="true" />
            <span>
              <strong>Client Comparator Active:</strong> Partial offline comparison. Full contract coverage requires the backend.
            </span>
          </span>
          <span className="badge bg-info-subtle text-info border border-info-subtle">Local Fallback</span>
        </div>
      )}

      {/* Coverage Notes for Unanalyzed Constructs */}
      {Array.isArray(diffReport?.coverage_notes) && diffReport.coverage_notes.length > 0 && (
        <div className="alert alert-warning py-2 px-3 small mb-3" role="status">
          <div className="fw-semibold mb-1">Comparator Coverage Notes (Manual Review Recommended)</div>
          <ul className="mb-0 ps-3">
            {diffReport.coverage_notes.slice(0, 5).map((note, idx) => (
              <li key={idx}>{note}</li>
            ))}
          </ul>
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

      {/* Task 4.5: Read-Only GitHub PR / Base-vs-Head Review */}
      <details className="sc-card mb-3 overflow-hidden">
        <summary
          className="px-3 py-2 fw-semibold user-select-none d-flex justify-content-between align-items-center small"
          style={{ background: "var(--sc-elevated)" }}
        >
          <span className="d-inline-flex align-items-center gap-2">
            <GitPullRequest size={14} className="text-primary" aria-hidden="true" />
            <span>GitHub PR / Branch Review (Read-Only)</span>
          </span>
          <span className="text-muted">Compare public PR or base/head refs</span>
        </summary>
        <div className="p-3 border-top small">
          <form onSubmit={handleRunPrCompare} className="row g-2 align-items-end">
            <div className="col-12 col-md-6">
              <label htmlFor="pr-url-input" className="form-label mb-1">
                Public GitHub PR or Repo URL
              </label>
              <input
                id="pr-url-input"
                type="url"
                className="form-control form-control-sm font-monospace"
                placeholder="https://github.com/owner/repo/pull/123"
                value={prUrl}
                onChange={(e) => { setPrUrl(e.target.value); invalidateComparison(baselineText, targetText); }}
              />
            </div>
            <div className="col-6 col-md-2">
              <label htmlFor="pr-base-input" className="form-label mb-1">
                Base Ref (Optional)
              </label>
              <input
                id="pr-base-input"
                type="text"
                className="form-control form-control-sm font-monospace"
                placeholder="main"
                value={prBaseRef}
                onChange={(e) => { setPrBaseRef(e.target.value); invalidateComparison(baselineText, targetText); }}
              />
            </div>
            <div className="col-6 col-md-2">
              <label htmlFor="pr-head-input" className="form-label mb-1">
                Head Ref (Optional)
              </label>
              <input
                id="pr-head-input"
                type="text"
                className="form-control form-control-sm font-monospace"
                placeholder="feature-branch"
                value={prHeadRef}
                onChange={(e) => { setPrHeadRef(e.target.value); invalidateComparison(baselineText, targetText); }}
              />
            </div>
            <div className="col-12 col-md-2">
              <button
                type="submit"
                className="btn btn-sm btn-primary w-100"
                disabled={prLoading || !prUrl.trim()}
              >
                {prLoading ? "Comparing..." : "Compare PR"}
              </button>
            </div>
          </form>

          {prReviewResult && (
            <div className="mt-3 p-2 rounded border" style={{ background: "var(--sc-elevated)" }}>
              <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                <span className="fw-semibold">
                  Read-Only Review: <code>{prReviewResult.owner}/{prReviewResult.repo}</code>{" "}
                  (<code>{prReviewResult.base_ref}</code> → <code>{prReviewResult.head_ref}</code>)
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary py-0 px-2 d-inline-flex align-items-center gap-1"
                  onClick={() => {
                    navigator.clipboard?.writeText(prReviewResult.comment_markdown || "");
                    setCopiedPrMd(true);
                    setTimeout(() => setCopiedPrMd(false), 1800);
                  }}
                >
                  <Copy size={11} aria-hidden="true" />
                  <span>{copiedPrMd ? "Copied PR Comment" : "Copy PR Comment"}</span>
                </button>
              </div>
              <pre
                className="mb-0 p-2 rounded sc-code-surface font-monospace"
                style={{ maxHeight: "180px", overflow: "auto", fontSize: "11.5px" }}
              >
                {prReviewResult.comment_markdown}
              </pre>
            </div>
          )}
        </div>
      </details>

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
          <span className="text-muted">Click to expand &amp; edit JSON or YAML</span>
        </summary>
        <div className="p-3 border-top">
          <div className="row g-3">
            <div className="col-12 col-lg-6">
              <div className="d-flex justify-content-between align-items-center mb-1 gap-2 flex-wrap">
                <label htmlFor="diff-s1-input" className="form-label fw-semibold mb-0">
                  Baseline Spec (S1) — Older Version
                </label>
                <div className="d-flex align-items-center gap-2">
                  {versions.length > 0 && (
                    <select
                      className="form-select form-select-sm"
                      style={{ width: "auto" }}
                      aria-label="Load saved version into Baseline S1"
                      defaultValue=""
                      onChange={(e) => {
                        const v = versions.find((item) => item.id === e.target.value);
                        if (!v) return;
                        const text = JSON.stringify(v.spec, null, 2);
                        setBaselineText(text);
                        invalidateComparison(text, targetText);
                      }}
                    >
                      <option value="">Load Saved Version...</option>
                      {versions.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label} (rev {v.specRevision})
                        </option>
                      ))}
                    </select>
                  )}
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
              </div>
              <textarea
                id="diff-s1-input"
                className="form-control font-monospace small sc-code-surface"
                rows={8}
                value={baselineText}
                onChange={(e) => { setBaselineText(e.target.value); invalidateComparison(e.target.value, targetText); }}
                placeholder="Paste baseline OpenAPI 3.0 JSON or YAML here..."
                spellCheck={false}
              />
            </div>

            <div className="col-12 col-lg-6">
              <div className="d-flex justify-content-between align-items-center mb-1 gap-2 flex-wrap">
                <label htmlFor="diff-s2-input" className="form-label fw-semibold mb-0">
                  Target Spec (S2) — Candidate Version
                </label>
                <div className="d-flex align-items-center gap-2">
                  {versions.length > 0 && (
                    <select
                      className="form-select form-select-sm"
                      style={{ width: "auto" }}
                      aria-label="Load saved version into Target S2"
                      defaultValue=""
                      onChange={(e) => {
                        const v = versions.find((item) => item.id === e.target.value);
                        if (!v) return;
                        const text = JSON.stringify(v.spec, null, 2);
                        setTargetText(text);
                        invalidateComparison(baselineText, text);
                      }}
                    >
                      <option value="">Load Saved Version...</option>
                      {versions.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label} (rev {v.specRevision})
                        </option>
                      ))}
                    </select>
                  )}
                  <span className="badge bg-secondary border small">JSON / YAML</span>
                </div>
              </div>
              <textarea
                id="diff-s2-input"
                className="form-control font-monospace small sc-code-surface"
                rows={8}
                value={targetText}
                onChange={(e) => { setTargetText(e.target.value); invalidateComparison(baselineText, e.target.value); }}
                placeholder="Paste target OpenAPI 3.0 JSON or YAML here..."
                spellCheck={false}
              />
            </div>
          </div>

          <div className="mt-3 text-end">
            <button
              type="button"
              className="btn btn-primary btn-sm px-4"
              onClick={() => handleRunDiff()}
              disabled={loading || !baselineText.trim() || !targetText.trim()}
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

      {/* 6B.5 Mobile Review Entry Point (nonfunctional roadmap note until 6M) */}
      {diffReport && !error && (
        <div className="alert alert-secondary py-2 px-3 small mb-4 d-flex flex-wrap justify-content-between align-items-center gap-2">
          <div>
            <strong>Review on mobile</strong>{" "}
            <span className="text-muted">
              — Planned for Phase 6M (cross-device API Swipe session transfer). Desktop review remains active.
            </span>
          </div>
          <span className="badge bg-secondary-subtle text-secondary border">Roadmap (6M)</span>
        </div>
      )}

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
              {diffReport ? "Baseline " + diffReport.baselineId?.slice(0, 10) + " → target " + diffReport.targetId?.slice(0, 10) : "Select two revisions"}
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
              ...(stats.potentiallyBreaking > 0
                ? [{ id: "potentially_breaking", label: `Potentially Breaking (${stats.potentiallyBreaking})` }]
                : []),
              { id: "non_breaking", label: `Non-Breaking (${stats.nonBreaking})` },
              ...(stats.documentationOnly > 0
                ? [{ id: "documentation_only", label: `Docs Only (${stats.documentationOnly})` }]
                : []),
              ...(stats.unknown > 0 ? [{ id: "unknown", label: `Unanalyzed (${stats.unknown})` }] : []),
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
      {diffReport && <SpecDiffViewer
        key={diffReport.baselineId + ":" + diffReport.targetId}
        changes={filteredChanges}
        diffReport={diffReport}
        onAskAiAboutChange={onAskAiAboutChange}
      />}
    </div>
  );
}
