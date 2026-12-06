import React, { useEffect, useRef, useState } from "react";
import { Check, Lock, Pencil, Sparkles, X } from "lucide-react";
import { enrichEndpointDocs } from "../../services/apiClient.js";
import {
  buildOfflineEndpointSuggestion,
  getEndpointKey,
  getProviderBadge,
  isResponseForActiveEndpoint,
} from "../../utils/aiHelpers.js";
import { getMethodBadgeClass } from "../../utils/routeHelpers.js";

/**
 * In-Place Metadata Editor Drawer for endpoints.
 * Keeps mounted with `inert` when closed for symmetric transitions and
 * guards AI suggestions with AbortController + active endpoint key check.
 */
export default function MetadataEditor({
  endpoint,
  isOpen = Boolean(endpoint),
  onSave,
  onClose,
}) {
  const [operationId, setOperationId] = useState(endpoint?.operation_id || "");
  const [summary, setSummary] = useState(endpoint?.summary || "");
  const [description, setDescription] = useState(endpoint?.description || "");
  const [tagsStr, setTagsStr] = useState((endpoint?.tags || []).join(", "));
  const [error, setError] = useState(null);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiProposal, setAiProposal] = useState(null);
  const [overlaySource, setOverlaySource] = useState("human");

  const activeEndpointRef = useRef(endpoint);
  const abortRef = useRef(null);
  const firstInputRef = useRef(null);

  useEffect(() => {
    activeEndpointRef.current = endpoint;
    abortRef.current?.abort();
    abortRef.current = null;
    setAiLoading(false);
    setAiProposal(null);
    setOverlaySource("human");
    setError(null);

    if (endpoint) {
      setOperationId(endpoint.operation_id || "");
      setSummary(endpoint.summary || "");
      setDescription(endpoint.description || "");
      setTagsStr((endpoint.tags || []).join(", "));
    }
  }, [endpoint, isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    requestAnimationFrame(() => firstInputRef.current?.focus());
    function handleKeyDown(e) {
      if (e.key === "Escape") onClose?.();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => () => abortRef.current?.abort(), []);

  if (!endpoint) return null;

  const methodBadgeClass = getMethodBadgeClass(endpoint.method);

  async function handleAiSuggest() {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestKey = getEndpointKey(endpoint);

    setAiLoading(true);
    const res = await enrichEndpointDocs(endpoint, { signal: controller.signal });

    if (controller.signal.aborted || !isResponseForActiveEndpoint(requestKey, activeEndpointRef.current)) {
      return;
    }

    setAiLoading(false);
    if (res.ok && res.proposal) {
      setAiProposal(res.proposal);
    } else if (!res.aborted) {
      setAiProposal(buildOfflineEndpointSuggestion(endpoint));
    }
  }

  function handleAcceptProposal(includeTags = true) {
    if (!aiProposal) return;
    if (aiProposal.summary) setSummary(aiProposal.summary);
    if (aiProposal.description) setDescription(aiProposal.description);
    if (includeTags && Array.isArray(aiProposal.suggested_tags) && aiProposal.suggested_tags.length > 0) {
      setTagsStr(aiProposal.suggested_tags.join(", "));
    }
    setOverlaySource("ai-accepted");
    setAiProposal(null);
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!operationId.trim()) {
      setError("Operation ID cannot be blank.");
      return;
    }

    const parsedTags = tagsStr
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    const existingProv = endpoint.provenance || {};
    const codeSummary = existingProv.code_summary ?? (existingProv.origin_type === "code-derived" ? endpoint.summary || "" : "");
    const codeDescription =
      existingProv.code_description ?? (existingProv.origin_type === "code-derived" ? endpoint.description || "" : "");
    const codeTags = existingProv.code_tags ?? (existingProv.origin_type === "code-derived" ? endpoint.tags || [] : []);
    const diverged =
      Boolean(existingProv.origin_type === "code-derived" || existingProv.diverged_from_code) &&
      (summary.trim() !== String(codeSummary || "").trim() ||
        description.trim() !== String(codeDescription || "").trim() ||
        JSON.stringify(parsedTags) !== JSON.stringify(codeTags || []));

    onSave({
      ...endpoint,
      operation_id: operationId.trim(),
      summary: summary.trim(),
      description: description.trim(),
      tags: parsedTags,
      _overlaySource: overlaySource,
      provenance: {
        ...existingProv,
        origin_type: overlaySource === "ai-accepted" ? "ai-suggested" : "human-authored",
        source_file: existingProv.source_file || endpoint.source_file || null,
        line_number: existingProv.line_number || endpoint.line_number || null,
        extraction_method: existingProv.extraction_method || "ast_extractor",
        code_summary: codeSummary,
        code_description: codeDescription,
        code_tags: codeTags,
        diverged_from_code: diverged,
      },
    });
  }

  const providerBadge = aiProposal ? getProviderBadge(aiProposal.provider) : null;

  return (
    <div
      className="drawer-backdrop"
      data-open={isOpen ? "true" : "false"}
      inert={!isOpen ? "" : undefined}
      onClick={onClose}
    >
      <div
        className="drawer-panel"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-hidden={!isOpen}
        aria-labelledby="editor-title"
      >
        <div className="p-3 d-flex justify-content-between align-items-center drawer-header-frosted">
          <div className="d-flex align-items-center gap-2 min-width-0">
            <span className={`badge ${methodBadgeClass}`}>
              {(endpoint.method || "").toUpperCase()}
            </span>
            <h2 id="editor-title" className="h6 mb-0 fw-bold text-truncate">
              Edit Metadata: <code>{endpoint.path}</code>
            </h2>
          </div>
          <button
            type="button"
            className="btn-close"
            aria-label="Close metadata editor"
            onClick={onClose}
          />
        </div>

        <form onSubmit={handleSubmit} className="p-4 flex-grow-1 overflow-auto d-flex flex-column">
          {/* Security & Integrity Notice */}
          <div className="alert alert-info py-2 px-3 small mb-3 d-flex align-items-start gap-2">
            <Lock size={14} className="mt-1 flex-shrink-0 text-primary" aria-hidden="true" />
            <div>
              <strong>Path, Method &amp; Types Locked:</strong> AST facts are extracted directly from source code and protected. Refine documentation metadata below.
            </div>
          </div>

          {error && <div className="alert alert-danger py-2 small mb-3" role="alert">{error}</div>}

          {/* Locked AST Fields (Read Only) */}
          <div
            className="row g-2 mb-3 p-3 rounded border small text-secondary"
            style={{ background: "var(--sc-elevated)" }}
          >
            <div className="col-sm-6">
              <span>Path:</span> <code>{endpoint.path}</code>
            </div>
            <div className="col-sm-6">
              <span>Method:</span> <code>{(endpoint.method || "").toUpperCase()}</code>
            </div>
            <div className="col-sm-6 sc-tabular-nums">
              <span>Parameters:</span> {(endpoint.parameters || []).length} declared
            </div>
            <div className="col-sm-6">
              <span>Source File:</span> <code>{endpoint.source_file || "inline"}</code>
            </div>
          </div>

          {/* AI Documentation Assistant Trigger */}
          <div className="d-flex justify-content-between align-items-center mb-3">
            <span className="small text-secondary">Need cleaner OpenAPI docs?</span>
            <button
              type="button"
              className="btn btn-sm btn-outline-primary"
              onClick={handleAiSuggest}
              disabled={aiLoading}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>{aiLoading ? "Drafting..." : "AI Suggest Docs"}</span>
            </button>
          </div>

          {/* Human-in-the-Loop AI Proposal Review Card */}
          {aiProposal && (
            <div className="card mb-3 ai-proposal-card">
              <div className="card-header py-2 px-3 d-flex justify-content-between align-items-center gap-2">
                <span className="small fw-bold text-primary d-inline-flex align-items-center gap-1">
                  <Sparkles size={13} aria-hidden="true" />
                  <span>Proposed AI Documentation</span>
                </span>
                <div className="d-flex align-items-center gap-2">
                  <span className="badge bg-secondary border d-inline-flex align-items-center gap-1" style={{ fontSize: "10px" }}>
                    <Lock size={10} aria-hidden="true" />
                    <span>AST Facts Locked</span>
                  </span>
                  <span className={`badge ${providerBadge.badgeClass}`}>
                    {providerBadge.label}
                  </span>
                </div>
              </div>
              <div className="card-body p-3 small">
                <div className="mb-2">
                  <span className="text-muted fw-semibold">Summary:</span>{" "}
                  <span>{aiProposal.summary}</span>
                </div>
                <div className="mb-2">
                  <span className="text-muted fw-semibold">Description:</span>{" "}
                  <span>{aiProposal.description}</span>
                </div>
                {aiProposal.suggested_tags?.length > 0 && (
                  <div className="mb-3">
                    <span className="text-muted fw-semibold">Suggested Tags:</span>{" "}
                    {aiProposal.suggested_tags.map((t) => (
                      <span key={t} className="badge bg-secondary border me-1">
                        {t}
                      </span>
                    ))}
                  </div>
                )}
                <div className="d-flex gap-2 flex-wrap">
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    onClick={() => handleAcceptProposal(true)}
                  >
                    <Check size={13} aria-hidden="true" />
                    <span>Accept</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-primary btn-sm"
                    onClick={() => handleAcceptProposal(false)}
                  >
                    <Pencil size={13} aria-hidden="true" />
                    <span>Apply &amp; Edit</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm"
                    onClick={() => setAiProposal(null)}
                  >
                    <X size={13} aria-hidden="true" />
                    <span>Reject</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Field: Operation ID */}
          <div className="mb-3">
            <label htmlFor="meta-op-id" className="form-label fw-semibold">
              Operation ID <span className="text-danger">*</span>
            </label>
            <input
              ref={firstInputRef}
              id="meta-op-id"
              type="text"
              className="form-control form-control-sm font-monospace"
              value={operationId}
              onChange={(e) => {
                setOperationId(e.target.value);
                setError(null);
              }}
              placeholder="e.g. get_user_by_id"
              required
            />
            <div className="form-text small">
              Unique identifier used in generated SDK client methods.
            </div>
          </div>

          {/* Field: Summary */}
          <div className="mb-3">
            <label htmlFor="meta-summary" className="form-label fw-semibold">Summary</label>
            <input
              id="meta-summary"
              type="text"
              className="form-control form-control-sm"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="e.g. Fetch user by primary key"
            />
            <div className="form-text small">
              Short one-line synopsis shown in Scalar &amp; Swagger UI overviews.
            </div>
          </div>

          {/* Field: Description */}
          <div className="mb-3">
            <label htmlFor="meta-description" className="form-label fw-semibold">
              Description / Markdown
            </label>
            <textarea
              id="meta-description"
              className="form-control form-control-sm"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Detailed explanation, acceptance criteria, or authentication requirements..."
            />
          </div>

          {/* Field: Tags */}
          <div className="mb-4">
            <label htmlFor="meta-tags" className="form-label fw-semibold">
              Tags (comma-separated)
            </label>
            <input
              id="meta-tags"
              type="text"
              className="form-control form-control-sm"
              value={tagsStr}
              onChange={(e) => setTagsStr(e.target.value)}
              placeholder="e.g. items, inventory, public"
            />
            <div className="form-text small">
              Groups endpoints logically into reference sections.
            </div>
          </div>

          {/* Action Buttons */}
          <div className="mt-auto pt-3 border-top d-flex justify-content-end gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm">
              Save Metadata
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
