import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Code2,
  GitBranch,
  Layers,
} from "lucide-react";
import MetadataEditor from "../components/analysis/MetadataEditor.jsx";
import ParameterInspector from "../components/analysis/ParameterInspector.jsx";
import RouteTable from "../components/analysis/RouteTable.jsx";

/**
 * Screen 2: AST Analysis & Route Review Page.
 */
export default function AstAnalysisPage({
  endpoints = [],
  schemas = {},
  metrics = null,
  diagnostics = [],
  orphanedOverlayKeys = [],
  onDismissOrphanedKey,
  onUpdateEndpoint,
  onNavigate,
}) {
  const [inspectingEndpoint, setInspectingEndpoint] = useState(null);
  const [lastInspectingEndpoint, setLastInspectingEndpoint] = useState(null);
  const [editingEndpoint, setEditingEndpoint] = useState(null);
  const [lastEditingEndpoint, setLastEditingEndpoint] = useState(null);
  const [saveToast, setSaveToast] = useState(null);
  const openerRef = useRef(null);

  function restoreOpenerFocus() {
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener && typeof opener.focus === "function") {
      requestAnimationFrame(() => opener.focus());
    }
  }

  function openInspector(ep) {
    if (!openerRef.current && document.activeElement instanceof HTMLElement) {
      openerRef.current = document.activeElement;
    }
    setLastInspectingEndpoint(ep);
    setInspectingEndpoint(ep);
  }

  function openEditor(ep) {
    if (!openerRef.current && document.activeElement instanceof HTMLElement) {
      openerRef.current = document.activeElement;
    }
    setLastEditingEndpoint(ep);
    setEditingEndpoint(ep);
  }

  function handleSaveMetadata(updatedEndpoint) {
    onUpdateEndpoint?.(updatedEndpoint);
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
          <h1 className="sc-page-title">AST Analysis &amp; Route Review</h1>
          <p className="sc-page-subtitle">
            Inspect extracted endpoints, review parameter typings, and refine documentation metadata with AI assistance.
          </p>
        </div>
        <div className="d-flex align-items-center gap-2 flex-wrap">
          {onNavigate && (
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => onNavigate("import")}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Back to Importer</span>
            </button>
          )}
          {endpoints.length > 0 && onNavigate && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onNavigate("editor")}
            >
              <span>Proceed to Spec Editor</span>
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

      {/* Orphaned Overlay Warning (detects renamed/deleted routes in speccraft.overlay.json) */}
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
                <span>Routes Extracted</span>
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

      {/* Main Route Table */}
      <RouteTable
        endpoints={endpoints}
        onInspectEndpoint={openInspector}
        onEditEndpoint={openEditor}
        onNavigateToImport={() => onNavigate?.("import")}
      />

      {/* Parameter & Schema Inspector Drawer (mounted with inert when closed for exit transition) */}
      <ParameterInspector
        endpoint={inspectingEndpoint || lastInspectingEndpoint}
        isOpen={Boolean(inspectingEndpoint)}
        schemas={schemas}
        onClose={() => {
          setInspectingEndpoint(null);
          restoreOpenerFocus();
        }}
        onEdit={(ep) => {
          setInspectingEndpoint(null);
          setLastEditingEndpoint(ep);
          setEditingEndpoint(ep);
        }}
      />

      {/* Metadata Editor Drawer (mounted with inert when closed for exit transition) */}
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
