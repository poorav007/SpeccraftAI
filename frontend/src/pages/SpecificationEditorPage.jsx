import React, { useEffect, useState } from "react";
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
import { generateOpenApiSpec, validateOpenApiSpec } from "../services/apiClient.js";

/**
 * Screen 3: Interactive Scalar/Swagger Preview & Split-Pane Live Spec Editor.
 */
export default function SpecificationEditorPage({
  endpoints = [],
  schemas = {},
  initialSpec = null,
  theme = "dark",
  onSaveSpec,
  onNavigate,
}) {
  const [format, setFormat] = useState("json"); // 'json' or 'yaml'
  const [viewMode, setViewMode] = useState("split"); // 'swagger', 'editor', 'split'
  const [rawText, setRawText] = useState("");
  const [specObject, setSpecObject] = useState(null);
  const [validationReport, setValidationReport] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    if (initialSpec) {
      if (typeof initialSpec === "object") {
        setSpecObject(initialSpec);
        setRawText(JSON.stringify(initialSpec, null, 2));
      } else if (typeof initialSpec === "string") {
        setRawText(initialSpec);
        try {
          const parsed = JSON.parse(initialSpec);
          setSpecObject(parsed);
        } catch {
          setSpecObject(null);
        }
      }
    } else if (endpoints.length > 0 && !specObject) {
      triggerGenerate("json");
    }
  }, [initialSpec, endpoints]);

  async function triggerGenerate(targetFormat = format) {
    setIsGenerating(true);
    setToast(null);

    const payload = {
      extraction_result: {
        endpoints,
        schemas,
        files_scanned: 1,
        total_loc: 100,
        parse_duration_ms: 10,
        diagnostics: [],
        warnings: [],
      },
      title: "SpecCraft Generated API",
      version: "1.0.0",
      description: "Automated OpenAPI 3.0 specification generated from source code AST.",
      format: targetFormat,
    };

    const res = await generateOpenApiSpec(payload);
    setIsGenerating(false);

    if (res.ok) {
      const generated = res.spec;
      if (targetFormat === "json") {
        const text = typeof generated === "string" ? generated : JSON.stringify(generated, null, 2);
        setRawText(text);
        const obj = typeof generated === "object" ? generated : JSON.parse(text);
        setSpecObject(obj);
        onSaveSpec?.(obj, "json");
        triggerValidate(obj);
      } else {
        const text = String(generated);
        setRawText(text);
        onSaveSpec?.(text, "yaml");
        triggerValidate(text);
      }
      showToast("OpenAPI 3.0 specification generated successfully.");
    } else {
      showToast(`Generation notice: ${res.error}`, "warning");
    }
  }

  async function triggerValidate(targetSpec = specObject || rawText) {
    if (!targetSpec) return;
    setIsValidating(true);
    const res = await validateOpenApiSpec(targetSpec);
    setIsValidating(false);
    if (res.ok) {
      setValidationReport(res.report);
    }
  }

  function handleFormatChange(newFormat) {
    if (newFormat === format) return;
    setFormat(newFormat);
    triggerGenerate(newFormat);
  }

  function handleTextChange(e) {
    const nextVal = e.target.value;
    setRawText(nextVal);

    if (format === "json") {
      try {
        const parsed = JSON.parse(nextVal);
        setSpecObject(parsed);
        onSaveSpec?.(parsed, "json");
      } catch {
        // Syntax in progress; preserve editor input cleanly
      }
    } else {
      onSaveSpec?.(nextVal, "yaml");
    }
  }

  function showToast(message, type = "success") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }

  function handleCopy() {
    if (!rawText) return;
    navigator.clipboard.writeText(rawText);
    showToast("Specification copied to clipboard!");
  }

  function handleDownload() {
    if (!rawText) return;
    const blob = new Blob([rawText], {
      type: format === "json" ? "application/json" : "text/yaml",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `openapi_spec.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Downloaded openapi_spec.${format}`);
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
            onClick={() => triggerGenerate(format)}
            disabled={isGenerating}
          >
            <RefreshCw size={13} aria-hidden="true" />
            <span>{isGenerating ? "Generating..." : "Regenerate"}</span>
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
            onClick={handleDownload}
            disabled={!rawText}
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

      {/* Validation Panel */}
      <ValidationPanel
        report={validationReport}
        isValidating={isValidating}
        onRevalidate={() => triggerValidate()}
      />

      {/* Fullscreen Interactive Preview */}
      {viewMode === "swagger" && (
        <SwaggerPreview
          spec={specObject || (rawText.trim() ? rawText : null)}
          onGenerateSpec={() => triggerGenerate("json")}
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
              spec={specObject || (rawText.trim() ? rawText : null)}
              onGenerateSpec={() => triggerGenerate("json")}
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
