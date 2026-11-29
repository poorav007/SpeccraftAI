import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  Pencil,
  Search,
  X,
} from "lucide-react";
import {
  computeMethodStats,
  extractAllTags,
  filterEndpoints,
  getMethodBadgeClass,
} from "../../utils/routeHelpers.js";

/**
 * Interactive Route Table component with Scalar-style method pills, live search,
 * tag filters, parameter inspection, and metadata editing triggers.
 */
export default function RouteTable({
  endpoints = [],
  onInspectEndpoint,
  onEditEndpoint,
  onNavigateToImport,
}) {
  const [search, setSearch] = useState("");
  const [selectedMethod, setSelectedMethod] = useState("ALL");
  const [selectedTag, setSelectedTag] = useState("ALL");
  const [hasWarningsOnly, setHasWarningsOnly] = useState(false);

  const methodStats = useMemo(() => computeMethodStats(endpoints), [endpoints]);
  const allTags = useMemo(() => extractAllTags(endpoints), [endpoints]);

  const totalWarnings = useMemo(
    () =>
      endpoints.reduce(
        (sum, ep) => sum + ((ep.warnings && ep.warnings.length) || 0),
        0
      ),
    [endpoints]
  );

  const filtered = useMemo(
    () =>
      filterEndpoints(endpoints, {
        search,
        method: selectedMethod,
        tag: selectedTag,
        hasWarningsOnly,
      }),
    [endpoints, search, selectedMethod, selectedTag, hasWarningsOnly]
  );

  function resetFilters() {
    setSearch("");
    setSelectedMethod("ALL");
    setSelectedTag("ALL");
    setHasWarningsOnly(false);
  }

  function renderPath(path = "") {
    const parts = path.split(/(\{[^}]+\})/g);
    return parts.map((part, i) => {
      if (part.startsWith("{") && part.endsWith("}")) {
        return (
          <span key={i} className="path-param-highlight">
            {part}
          </span>
        );
      }
      return <span key={i}>{part}</span>;
    });
  }

  if (endpoints.length === 0) {
    return (
      <div className="sc-card sc-dropzone text-center p-5">
        <div className="mb-3 text-muted" aria-hidden="true">
          <Search size={32} strokeWidth={1.5} />
        </div>
        <h2 className="h5 fw-bold mb-2">No Extracted Routes Yet</h2>
        <p className="text-secondary small mx-auto mb-4" style={{ maxWidth: "440px" }}>
          Connect a GitHub repository, upload a project archive, or paste a route snippet in Codebase Import to extract routes, schemas, and diagnostics.
        </p>
        {onNavigateToImport && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onNavigateToImport}
          >
            <span>Go to Codebase Import</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="sc-card overflow-hidden">
      {/* Controls Bar */}
      <div className="p-3 border-bottom" style={{ background: "var(--sc-elevated)" }}>
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-3">
          {/* Method Filter Segmented Group */}
          <div className="sc-segmented" role="group" aria-label="Filter routes by HTTP method">
            {["ALL", "GET", "POST", "PUT", "DELETE", "PATCH"].map((m) => {
              const count = methodStats[m] || 0;
              const isActive = selectedMethod === m;
              return (
                <button
                  key={m}
                  type="button"
                  className={`sc-segmented-btn ${isActive ? "active" : ""}`}
                  aria-pressed={isActive}
                  onClick={() => setSelectedMethod(m)}
                >
                  <span className="font-monospace" style={{ fontSize: "11px" }}>
                    {m}
                  </span>
                  <span
                    className="badge bg-secondary border sc-tabular-nums"
                    style={{ fontSize: "10px" }}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Quick Warning Filter */}
          {totalWarnings > 0 && (
            <div className="form-check form-switch mb-0 small d-flex align-items-center gap-2">
              <input
                className="form-check-input"
                type="checkbox"
                id="warningFilterToggle"
                checked={hasWarningsOnly}
                onChange={(e) => setHasWarningsOnly(e.target.checked)}
              />
              <label
                className="form-check-label fw-semibold text-warning d-inline-flex align-items-center gap-1"
                htmlFor="warningFilterToggle"
              >
                <AlertTriangle size={13} aria-hidden="true" />
                <span>Warnings only ({totalWarnings})</span>
              </label>
            </div>
          )}
        </div>

        {/* Search & Tag Filter Inputs */}
        <div className="row g-2 align-items-center">
          <div className="col-12 col-md-7 col-lg-8">
            <label htmlFor="route-search-input" className="visually-hidden">
              Search routes by path, operation ID, summary, or tags
            </label>
            <div className="input-group input-group-sm">
              <span className="input-group-text" aria-hidden="true">
                <Search size={13} />
              </span>
              <input
                id="route-search-input"
                type="text"
                className="form-control"
                placeholder="Search by path, operation ID, summary, or tags..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  aria-label="Clear route search"
                  onClick={() => setSearch("")}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="col-12 col-md-5 col-lg-4">
            <select
              className="form-select form-select-sm"
              value={selectedTag}
              onChange={(e) => setSelectedTag(e.target.value)}
              aria-label="Filter by tag"
            >
              <option value="ALL">All Tags ({allTags.length})</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  Tag: {t}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Results Header Count */}
      <div className="px-3 py-2 border-bottom d-flex justify-content-between align-items-center small text-muted sc-tabular-nums">
        <span>
          Showing <strong>{filtered.length}</strong> of <strong>{endpoints.length}</strong> route(s)
        </span>
        {(search || selectedMethod !== "ALL" || selectedTag !== "ALL" || hasWarningsOnly) && (
          <button
            type="button"
            className="btn btn-link btn-sm p-0 text-decoration-none"
            onClick={resetFilters}
          >
            Clear all filters
          </button>
        )}
      </div>

      {/* Table Body */}
      {filtered.length === 0 ? (
        <div className="p-5 text-center">
          <p className="text-muted mb-3">No endpoints match the active filters.</p>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={resetFilters}>
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="table-responsive" tabIndex={0} role="region" aria-label="Extracted API routes table">
          <table className="table table-hover align-middle mb-0">
            <thead className="table-light">
              <tr>
                <th scope="col" style={{ width: "92px" }}>Method</th>
                <th scope="col">Route Path</th>
                <th scope="col">Operation ID</th>
                <th scope="col">Tags</th>
                <th scope="col" style={{ width: "105px" }}>Params</th>
                <th scope="col" style={{ width: "115px" }}>Status</th>
                <th scope="col" style={{ width: "110px" }} className="text-end">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((ep, idx) => {
                const methodBadge = getMethodBadgeClass(ep.method);
                const hasWarnings = (ep.warnings || []).length > 0;
                const paramCount = (ep.parameters || []).length;

                return (
                  <tr key={`${ep.path}-${ep.method}-${idx}`} className="route-row">
                    <td>
                      <span className={`badge ${methodBadge}`}>
                        {(ep.method || "").toUpperCase()}
                      </span>
                    </td>
                    <td>
                      <code className="fw-semibold" style={{ background: "transparent", padding: 0 }}>
                        {renderPath(ep.path)}
                      </code>
                      {ep.summary && (
                        <div className="small text-secondary text-truncate mt-1" style={{ maxWidth: "340px" }}>
                          {ep.summary}
                        </div>
                      )}
                    </td>
                    <td>
                      <code className="small text-secondary">{ep.operation_id || "—"}</code>
                    </td>
                    <td>
                      {(ep.tags || []).length > 0 ? (
                        ep.tags.map((t) => (
                          <span key={t} className="badge bg-secondary border me-1 small">
                            {t}
                          </span>
                        ))
                      ) : (
                        <span className="text-muted small">—</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary py-1 px-2 small sc-tabular-nums"
                        onClick={() => onInspectEndpoint?.(ep)}
                        title="View parameters and schema"
                      >
                        {paramCount} {paramCount === 1 ? "param" : "params"}
                      </button>
                    </td>
                    <td>
                      {hasWarnings ? (
                        <span
                          className="badge bg-warning-subtle text-warning border border-warning-subtle d-inline-flex align-items-center gap-1"
                          title={ep.warnings.map((w) => w.code).join(", ")}
                        >
                          <AlertTriangle size={11} aria-hidden="true" />
                          <span>{ep.warnings[0]?.code || "Warn"}</span>
                        </span>
                      ) : ep._aiDrafted ? (
                        <span className="badge bg-info-subtle text-info border border-info-subtle d-inline-flex align-items-center gap-1">
                          <span>AI-drafted (Review)</span>
                        </span>
                      ) : (
                        <span className="badge bg-success-subtle text-success border border-success-subtle d-inline-flex align-items-center gap-1">
                          <CheckCircle2 size={11} aria-hidden="true" />
                          <span>AST Valid</span>
                        </span>
                      )}
                    </td>
                    <td className="text-end">
                      <div className="d-inline-flex gap-1">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-secondary"
                          onClick={() => onInspectEndpoint?.(ep)}
                          aria-label={`Inspect ${(ep.method || "").toUpperCase()} ${ep.path}`}
                          title="Inspect full details"
                        >
                          <Eye size={13} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-primary"
                          onClick={() => onEditEndpoint?.(ep)}
                          aria-label={`Edit metadata for ${(ep.method || "").toUpperCase()} ${ep.path}`}
                          title="Edit metadata"
                        >
                          <Pencil size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
