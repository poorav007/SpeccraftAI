import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Code2,
  Columns2,
  Copy,
  Download,
  RefreshCw,
} from "lucide-react";
import SwaggerPreview from "../components/viewer/SwaggerPreview.jsx";
import ValidationPanel from "../components/viewer/ValidationPanel.jsx";
import { generateOpenApiSpec, parseSpecification, exportSpecYaml } from "../services/apiClient.js";
import { synchronizeSpecification } from "../utils/specSynchronization.js";

/**
 * Screen 3: Interactive Scalar/Swagger Preview & Split-Pane Live Spec Editor.
 */
export default function SpecificationEditorPage({
  endpoints = [],
  schemas = {},
  initialSpec = null,
  theme = "dark",
  onSaveSpec,
  draft = null,
  onDraftChange,
  onNavigate,
}) {
  const [format, setFormat] = useState(draft?.format || "json");
  const [viewMode, setViewMode] = useState("split");
  const [rawText, setRawText] = useState(draft?.text ?? (initialSpec ? JSON.stringify(initialSpec, null, 2) : ""));
  const specObject = initialSpec;
  const [validationReport, setValidationReport] = useState(draft?.report || null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [toast, setToast] = useState(null);
  const sequence = useRef(0);
  const invalid = draft?.status !== "valid";

  useEffect(() => () => { sequence.current += 1; }, []);

  useEffect(() => {
    if (!rawText || isGenerating) return;
    const timer = setTimeout(() => triggerValidate(rawText, format), 450);
    return () => clearTimeout(timer);
  }, [rawText, format, isGenerating]);

  function updateDraft(text, nextFormat, status = "pending", report = null) {
    sequence.current += 1;
    setIsValidating(false);
    setRawText(text);
    setFormat(nextFormat);
    setValidationReport(report);
    onDraftChange?.({ text, format: nextFormat, status, report });
  }

  async function triggerValidate(text = rawText, nextFormat = format) {
    const request = ++sequence.current;
    setIsValidating(true);
    const res = await parseSpecification(text, nextFormat);
    if (request !== sequence.current) return;
    setIsValidating(false);
    setValidationReport(res.report || null);
    const valid = res.ok && res.report?.is_valid && res.spec;
    onDraftChange?.({ text, format: nextFormat, status: valid ? "valid" : "invalid", report: res.report || null, error: res.error || null }, valid ? res.spec : undefined);
    if (!res.ok) showToast(res.error, "warning");
  }

  async function triggerGenerate(synchronize = false) {
    if (synchronize && (invalid || !specObject)) return showToast("Validate the draft before synchronizing.", "warning");
    const warning = synchronize
      ? "Synchronize source contracts? Documentation at matching named locations is retained. Removed operations will be removed from the specification. Ambiguous matches require review."
      : "Regenerate from source? This replaces your specification and draft, including manual edits.";
    if (rawText && !window.confirm(warning)) return;
    const request = ++sequence.current;
    setIsValidating(false);
    setIsGenerating(true);
    const res = await generateOpenApiSpec({
      extraction_result: { endpoints, schemas },
      title: "SpecCraft Generated API", version: "1.0.0", format: "json",
    });
    if (request !== sequence.current) return;
    setIsGenerating(false);
    if (!res.ok) return showToast(res.error, "warning");
    let document = typeof res.spec === "string" ? JSON.parse(res.spec) : res.spec;
    if (synchronize) {
      try { document = synchronizeSpecification(specObject, document); }
      catch (error) { return showToast(error.message, "warning"); }
    }
    const text = JSON.stringify(document, null, 2);
    updateDraft(text, "json");
    onSaveSpec?.(null, "generated");
    triggerValidate(text, "json");
  }

  async function handleFormatChange(nextFormat) {
    if (isGenerating) return;
    if (nextFormat === format) return;
    if (invalid || !specObject) return showToast("Validate or repair the draft before converting. Your text has been retained.", "warning");
    if (format === "yaml" && !window.confirm("Convert to JSON? YAML comments and formatting will be lost; document fields are preserved.")) return;
    const request = ++sequence.current;
    if (nextFormat === "json") {
      updateDraft(JSON.stringify(specObject, null, 2), nextFormat, "valid", validationReport);
    } else {
      const res = await exportSpecYaml(specObject);
      if (request !== sequence.current) return;
      if (!res.ok) return showToast(res.error, "warning");
      updateDraft(res.yaml, nextFormat, "valid", validationReport);
    }
  }

  function handleTextChange(e) {
    setIsGenerating(false);
    setIsValidating(false);
    updateDraft(e.target.value, format);
  }

  function showToast(message, type = "success") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }

  async function handleCopy() {
    if (!rawText) return;
    try {
      await navigator.clipboard.writeText(rawText);
      showToast(invalid ? "Unvalidated draft copied." : "Specification copied to clipboard!");
    } catch {
      showToast("Clipboard unavailable. Select and copy the editor text or download it.", "warning");
    }
  }

  function handleDownload(rawDraft = false) {
    if (!rawText || (invalid && !rawDraft)) return;
    const blob = new Blob([rawText], {
      type: format === "json" ? "application/json" : "text/yaml",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${rawDraft ? "unvalidated_draft" : "openapi_spec"}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(rawDraft ? "Downloaded unvalidated raw draft." : `Downloaded openapi_spec.${format}`);
  }

  const errorCount = validationReport?.errors?.length ?? 0;

  return (
    <div>
      {/* Studio Page Header */}
      <div className="sc-page-header">
        <div>
          <h1 className="sc-page-title">Spec Editor &amp; Live Preview</h1>
          <p className="sc-page-subtitle">
            Edit OpenAPI 3.0 JSON/YAML with live Scalar &amp; Swagger documentation preview and real-time schema checks.
          </p>
        </div>

        {/* Elva-style Validation Pill + Controls */}
        <div className="d-flex flex-wrap align-items-center gap-2">
          {/* Top-right Validation Error Count Pill */}
          {validationReport && (
            <span
              className={`sc-status-pill ${
                validationReport.is_valid ? "sc-status-online" : "sc-status-offline"
              }`}
              style={
                !validationReport.is_valid
                  ? {
                      background: "var(--sc-breaking-bg)",
                      color: "var(--sc-breaking)",
                      borderColor: "var(--sc-delete-border)",
                    }
                  : undefined
              }
            >
              {validationReport.is_valid ? (
                <CheckCircle2 size={12} aria-hidden="true" />
              ) : (
                <AlertTriangle size={12} aria-hidden="true" />
              )}
              <span>
                {validationReport.is_valid
                  ? "0 Errors"
                  : `${errorCount} Error${errorCount === 1 ? "" : "s"}`}
              </span>
            </span>
          )}

          {/* Format Segmented Toggle */}
          <div className="sc-segmented" role="group" aria-label="Specification format">
            <button
              type="button"
              className={`sc-segmented-btn ${format === "json" ? "active" : ""}`}
              aria-pressed={format === "json"}
              onClick={() => handleFormatChange("json")}
            >
              JSON
            </button>
            <button
              type="button"
              className={`sc-segmented-btn ${format === "yaml" ? "active" : ""}`}
              aria-pressed={format === "yaml"}
              onClick={() => handleFormatChange("yaml")}
            >
              YAML
            </button>
          </div>

          {/* View Mode Segmented Tabs */}
          <div className="sc-segmented" role="group" aria-label="Workspace view mode">
            <button
              type="button"
              className={`sc-segmented-btn ${viewMode === "split" ? "active" : ""}`}
              aria-pressed={viewMode === "split"}
              onClick={() => setViewMode("split")}
              title="Split View (Editor + Interactive Preview)"
            >
              <Columns2 size={13} aria-hidden="true" />
              <span>Split View</span>
            </button>
            <button
              type="button"
              className={`sc-segmented-btn ${viewMode === "swagger" ? "active" : ""}`}
              aria-pressed={viewMode === "swagger"}
              onClick={() => setViewMode("swagger")}
              title="Interactive Reference Fullscreen"
            >
              <BookOpen size={13} aria-hidden="true" />
              <span>Preview</span>
            </button>
            <button
              type="button"
              className={`sc-segmented-btn ${viewMode === "editor" ? "active" : ""}`}
              aria-pressed={viewMode === "editor"}
              onClick={() => setViewMode("editor")}
              title="Code Editor Fullscreen"
            >
              <Code2 size={13} aria-hidden="true" />
              <span>Code Editor</span>
            </button>
          </div>

          <button
            type="button"
            className="btn btn-sm btn-outline-primary"
            onClick={() => triggerGenerate()}
            disabled={isGenerating}
          >
            <RefreshCw size={13} aria-hidden="true" />
            <span>{isGenerating ? "Generating..." : "Regenerate from source"}</span>
          </button>

          <button type="button" className="btn btn-sm btn-outline-secondary" disabled={isGenerating || invalid || !specObject} onClick={() => triggerGenerate(true)}>
            Synchronize with source
          </button>

          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={handleCopy}
            disabled={!rawText}
            title="Copy specification to clipboard"
          >
            <Copy size={13} aria-hidden="true" />
            <span>Copy</span>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => handleDownload()}
            disabled={!rawText || invalid}
            title="Download OpenAPI specification"
          >
            <Download size={13} aria-hidden="true" />
            <span>Download {format.toUpperCase()}</span>
          </button>
        </div>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`alert ${
            toast.type === "warning" ? "alert-warning" : "alert-success"
          } alert-dismissible fade show py-2 px-3 small mb-3`}
          role="status"
        >
          {toast.message}
          <button
            type="button"
            className="btn-close py-2"
            aria-label="Close notification"
            onClick={() => setToast(null)}
          />
        </div>
      )}

      {invalid && <div className="alert alert-warning" role="status">Draft is invalid or awaiting validation. Preview shows the last valid specification and may be stale. Exports are blocked. {draft?.error} <button type="button" className="btn btn-sm btn-outline-secondary" disabled={!rawText} onClick={() => handleDownload(true)}>Download raw draft (unvalidated)</button></div>}
      {/* Validation Panel */}
      <ValidationPanel
        report={validationReport}
        isValidating={isValidating}
        onRevalidate={() => { if (!isGenerating) triggerValidate(); }}
      />

      {/* Fullscreen Interactive Preview */}
      {viewMode === "swagger" && (
        <SwaggerPreview
          spec={specObject}
          allowDownload={!invalid}
          onGenerateSpec={() => triggerGenerate()}
          height="800px"
          theme={theme}
          showSidebar={true}
        />
      )}

      {/* Fullscreen Code Editor */}
      {viewMode === "editor" && (
        <div className="sc-card overflow-hidden">
          <div
            className="px-3 py-2 border-bottom d-flex justify-content-between align-items-center small"
            style={{ background: "var(--sc-elevated)" }}
          >
            <label htmlFor="spec-fullscreen-editor" className="fw-semibold mb-0">
              OpenAPI 3.0.3 Source ({format.toUpperCase()})
            </label>
            <span className="text-muted sc-tabular-nums">
              {rawText ? `${rawText.split("\n").length} lines` : "Empty"}
            </span>
          </div>
          <textarea
            id="spec-fullscreen-editor"
            className="form-control font-monospace border-0 rounded-0 sc-code-surface p-3"
            style={{
              minHeight: "650px",
              fontSize: "13px",
              lineHeight: "1.55",
              resize: "vertical",
            }}
            value={rawText}
            onChange={handleTextChange}
            placeholder="// OpenAPI specification will appear here..."
            spellCheck={false}
          />
        </div>
      )}

      {/* Split-Pane Studio */}
      {viewMode === "split" && (
        <div className="row g-3">
          {/* Left: Code Editor */}
          <div className="col-12 col-xl-5">
            <div className="sc-card overflow-hidden h-100 d-flex flex-column">
              <div
                className="px-3 py-2 border-bottom d-flex justify-content-between align-items-center small"
                style={{ background: "var(--sc-elevated)" }}
              >
                <label htmlFor="spec-split-editor" className="fw-semibold mb-0">
                  Live Spec Editor ({format.toUpperCase()})
                </label>
                <span className="text-muted small sc-tabular-nums">
                  {rawText ? `${rawText.split("\n").length} lines` : "Empty"}
                </span>
              </div>
              <textarea
                id="spec-split-editor"
                className="form-control font-monospace border-0 rounded-0 sc-code-surface flex-grow-1 p-3"
                style={{
                  minHeight: "650px",
                  fontSize: "12.5px",
                  lineHeight: "1.55",
                  resize: "none",
                }}
                value={rawText}
                onChange={handleTextChange}
                placeholder="// OpenAPI specification will appear here..."
                spellCheck={false}
              />
            </div>
          </div>

          {/* Right: Live Interactive Reference Preview */}
          <div className="col-12 col-xl-7">
            <SwaggerPreview
              spec={specObject}
              allowDownload={!invalid}
              onGenerateSpec={() => triggerGenerate()}
              height="700px"
              theme={theme}
              showSidebar={false}
            />
          </div>
        </div>
      )}

      {/* Screen Navigation Footer */}
      <div className="d-flex justify-content-between align-items-center mt-4 pt-3 border-top">
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          onClick={() => onNavigate?.("analysis")}
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Back to AST Analysis</span>
        </button>

        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => onNavigate?.("diff")}
        >
          <span>Proceed to Spec Diff</span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
