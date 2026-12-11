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
  History,
  Maximize2,
  Minimize2,
  RefreshCw,
  Save,
  Search,
  Sparkles,
} from "lucide-react";
import CodeMirrorEditor from "../components/viewer/CodeMirrorEditor.jsx";
import SwaggerPreview from "../components/viewer/SwaggerPreview.jsx";
import ValidationPanel from "../components/viewer/ValidationPanel.jsx";
import { generateOpenApiSpec, parseSpecification, exportSpecYaml } from "../services/apiClient.js";
import { buildSyncReviewPlan } from "../utils/specSynchronization.js";

const SPLIT_STORAGE_KEY = "sc-editor-split";

function readInitialSplit() {
  try {
    const raw = Number(localStorage.getItem(SPLIT_STORAGE_KEY));
    return Number.isFinite(raw) && raw >= 30 && raw <= 70 ? raw : 44;
  } catch {
    return 44;
  }
}

/**
 * Screen 3: Specification Studio — CodeMirror 6 Editor + Resizable Live Interactive Preview.
 */
export default function SpecificationEditorPage({
  endpoints = [],
  schemas = {},
  initialSpec = null,
  theme = "dark",
  project = {},
  generatedBase = null,
  draft = null,
  onDraftChange,
  initialViewMode = "split",
  focusPath = null,
  focusMode = false,
  onToggleFocusMode,
  versions = [],
  onSaveVersion,
  onRestoreVersion,
  onCompareVersion,
  onNavigate,
}) {
  const [format, setFormat] = useState(draft?.format || "json");
  const [viewMode, setViewMode] = useState(initialViewMode || "split");
  const [rawText, setRawText] = useState(draft?.text ?? (initialSpec ? JSON.stringify(initialSpec, null, 2) : ""));
  const specObject = initialSpec;
  const [validationReport, setValidationReport] = useState(draft?.report || null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [toast, setToast] = useState(null);
  const [splitPercent, setSplitPercent] = useState(readInitialSplit);
  const [showHistory, setShowHistory] = useState(false);
  const [versionLabel, setVersionLabel] = useState("");
  const [pendingSyncPlan, setPendingSyncPlan] = useState(null);

  const sequence = useRef(0);
  const editorRef = useRef(null);
  const splitContainerRef = useRef(null);
  const isDraggingRef = useRef(false);
  const stale = Boolean(project.sourceRevision && project.sourceRevision !== project.specSourceRevision);
  const invalid = draft?.status !== "valid";

  useEffect(() => () => { sequence.current += 1; }, []);

  useEffect(() => {
    if (draft && (draft.text !== rawText || draft.format !== format)) {
      sequence.current += 1;
      setRawText(draft.text);
      setFormat(draft.format);
      setValidationReport(draft.report || null);
      setIsGenerating(false);
    }
  }, [draft]);

  useEffect(() => {
    if (initialViewMode) setViewMode(initialViewMode);
  }, [initialViewMode]);

  useEffect(() => {
    if (focusPath && viewMode !== "swagger") {
      const timer = setTimeout(() => {
        editorRef.current?.scrollToIssue({ path: focusPath });
      }, 120);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [focusPath, viewMode]);

  useEffect(() => {
    try {
      localStorage.setItem(SPLIT_STORAGE_KEY, String(splitPercent));
    } catch {
      // Ignore storage errors
    }
  }, [splitPercent]);

  useEffect(() => {
    function onPointerMove(e) {
      if (!isDraggingRef.current || !splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const next = Math.round(((e.clientX - rect.left) / rect.width) * 100);
      setSplitPercent(Math.min(70, Math.max(30, next)));
    }
    function onPointerUp() {
      isDraggingRef.current = false;
    }
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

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
    onDraftChange?.(
      { text, format: nextFormat, status: valid ? "valid" : "invalid", report: res.report || null, error: res.error || null },
      valid ? res.spec : undefined
    );
    if (!res.ok) showToast(res.error, "warning");
  }

  async function triggerGenerate() {
    if (!endpoints.length || (rawText && invalid)) return showToast("Validate the draft and import source before generating.", "warning");
    const request = ++sequence.current;
    setIsValidating(false);
    setIsGenerating(true);
    try {
      const res = await generateOpenApiSpec({
        extraction_result: { endpoints, schemas },
        title: specObject?.info?.title || project.workspaceTitle || project.name,
        version: specObject?.info?.version,
        description: specObject?.info?.description,
        format: "json",
      });
      if (request !== sequence.current) return;
      if (!res.ok) return showToast(res.error, "warning");
      const generated = typeof res.spec === "string" ? JSON.parse(res.spec) : res.spec;
      if (!specObject) {
        const text = JSON.stringify(generated, null, 2);
        const checked = await parseSpecification(text, "json");
        if (request !== sequence.current) return;
        if (!checked.report?.is_valid) return showToast(checked.error || "Generated candidate failed validation. Current draft retained.", "warning");
        setFormat("json");
        setRawText(text);
        setValidationReport(checked.report);
        onDraftChange?.({ text, format: "json", status: "valid", report: checked.report }, checked.spec, generated);
        return;
      }
      const plan = buildSyncReviewPlan(specObject, generated, generatedBase, project);
      setPendingSyncPlan(plan);
    } catch (err) {
      if (request === sequence.current) showToast(err.message, "warning");
    } finally {
      if (request === sequence.current) setIsGenerating(false);
    }
  }

  async function handleAcceptSyncPlan() {
    if (!pendingSyncPlan?.candidate) return;
    const text = JSON.stringify(pendingSyncPlan.candidate, null, 2);
    const checked = await parseSpecification(text, "json");
    if (!checked.report?.is_valid) {
      showToast(checked.error || "Candidate failed validation. Current draft retained.", "warning");
      return;
    }
    setFormat("json");
    setRawText(text);
    setValidationReport(checked.report);
    onDraftChange?.({ text, format: "json", status: "valid", report: checked.report }, checked.spec, pendingSyncPlan.generated);
    setPendingSyncPlan(null);
    showToast("Synchronized specification with preserved authored documentation.", "success");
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

  async function handleFormatDocument() {
    if (!rawText) return;
    if (format === "json") {
      try {
        const parsed = JSON.parse(rawText);
        updateDraft(JSON.stringify(parsed, null, 2), "json", validationReport?.is_valid ? "valid" : "pending", validationReport);
        showToast("Formatted JSON document.");
      } catch {
        showToast("Fix JSON syntax errors before formatting.", "warning");
      }
      return;
    }
    if (invalid || !specObject) {
      showToast("Validate the YAML draft before formatting.", "warning");
      return;
    }
    const request = ++sequence.current;
    const res = await exportSpecYaml(specObject);
    if (request !== sequence.current) return;
    if (!res.ok) {
      showToast(res.error, "warning");
      return;
    }
    updateDraft(res.yaml, "yaml", "valid", validationReport);
    showToast("Formatted YAML document.");
  }

  function handleEditorTextChange(nextText) {
    if (nextText === rawText) return;
    setIsGenerating(false);
    setIsValidating(false);
    updateDraft(nextText, format);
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
    if (!rawText || ((invalid || stale) && !rawDraft)) return;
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
          <h1 className="sc-page-title">Specification &amp; Interactive Reference</h1>
          <p className="sc-page-subtitle">
            Edit OpenAPI 3.0 JSON/YAML in CodeMirror 6 with live validation diagnostics, search, folding, and interactive API testing.
          </p>
        </div>

        <div className="d-flex flex-wrap align-items-center gap-2">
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
              title="Interactive Reference Preview & Testing"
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

          {onToggleFocusMode && (
            <button
              type="button"
              className={`btn btn-sm ${focusMode ? "btn-primary" : "btn-outline-secondary"}`}
              aria-pressed={focusMode}
              onClick={onToggleFocusMode}
              title={focusMode ? "Exit focus mode" : "Enter focus mode (hide navigation chrome)"}
            >
              {focusMode ? <Minimize2 size={13} aria-hidden="true" /> : <Maximize2 size={13} aria-hidden="true" />}
              <span>{focusMode ? "Exit Focus" : "Focus"}</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-sm btn-outline-primary"
            onClick={() => triggerGenerate()}
            disabled={isGenerating || !endpoints.length || Boolean(rawText && invalid)}
          >
            <RefreshCw size={13} aria-hidden="true" />
            <span>{isGenerating ? "Generating..." : "Regenerate from source"}</span>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            disabled={isGenerating || invalid || !specObject}
            onClick={() => triggerGenerate()}
          >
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

          {onSaveVersion && (
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              disabled={!specObject || invalid}
              onClick={() => {
                onSaveVersion(versionLabel);
                setVersionLabel("");
                setShowHistory(true);
              }}
              title="Save an immutable snapshot of the current valid specification"
            >
              <Save size={13} aria-hidden="true" />
              <span>Save Version</span>
            </button>
          )}

          {onSaveVersion && (
            <button
              type="button"
              className={`btn btn-sm ${showHistory ? "btn-primary" : "btn-outline-secondary"}`}
              aria-expanded={showHistory}
              onClick={() => setShowHistory((v) => !v)}
            >
              <History size={13} aria-hidden="true" />
              <span>History ({versions.length})</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => handleDownload()}
            disabled={!rawText || invalid || stale}
            title="Download OpenAPI specification"
          >
            <Download size={13} aria-hidden="true" />
            <span>Download {format.toUpperCase()}</span>
          </button>
        </div>
      </div>

      {/* Task 4.1: Project Version History Drawer/Panel */}
      {showHistory && (
        <section className="sc-card p-3 mb-3 small" aria-label="Specification version history">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
            <div className="fw-bold">Project Version History ({versions.length})</div>
            <div className="d-flex align-items-center gap-2">
              <input
                type="text"
                className="form-control form-control-sm"
                style={{ width: "200px" }}
                placeholder="Optional snapshot label..."
                aria-label="Version snapshot label"
                value={versionLabel}
                onChange={(e) => setVersionLabel(e.target.value)}
              />
              {onSaveVersion && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={!specObject || invalid}
                  onClick={() => {
                    onSaveVersion(versionLabel);
                    setVersionLabel("");
                  }}
                >
                  Save Snapshot
                </button>
              )}
            </div>
          </div>

          {versions.length === 0 ? (
            <div className="text-muted">
              No saved versions yet. Save a validated snapshot to compare revisions or restore earlier states.
            </div>
          ) : (
            <div className="d-flex flex-column gap-2" style={{ maxHeight: "200px", overflowY: "auto" }}>
              {versions.map((ver) => (
                <div
                  key={ver.id}
                  className="p-2 rounded border d-flex flex-wrap justify-content-between align-items-center gap-2"
                  style={{ background: "var(--sc-elevated)" }}
                >
                  <div>
                    <span className="fw-semibold me-2">{ver.label}</span>
                    <span className="badge bg-secondary-subtle text-secondary border me-2">
                      rev {ver.specRevision}
                    </span>
                    <span className="badge bg-info-subtle text-info-emphasis border me-2">
                      {ver.authorSource}
                    </span>
                    {ver.reason && (
                      <span className="badge bg-secondary-subtle text-secondary border me-2">
                        {ver.reason}
                      </span>
                    )}
                    {ver.fingerprint && (
                      <code className="text-muted me-2">{ver.fingerprint}</code>
                    )}
                    <span className="text-muted sc-tabular-nums">
                      {new Date(ver.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <div className="d-flex gap-1">
                    {onCompareVersion && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-primary py-0 px-2"
                        onClick={() => onCompareVersion(ver)}
                      >
                        Compare
                      </button>
                    )}
                    {onRestoreVersion && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary py-0 px-2"
                        onClick={() => onRestoreVersion(ver)}
                      >
                        Restore
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Source Synchronization Review Plan (6B.4) */}
      {pendingSyncPlan && (
        <section className="sc-card p-3 mb-3 small border-primary" aria-label="Source synchronization review plan">
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
            <div>
              <div className="fw-bold">Source Synchronization Review Plan</div>
              <div className="text-muted">
                Baseline: <code>{pendingSyncPlan.baselineIdentity}</code> → Target: <code>{pendingSyncPlan.targetIdentity}</code>
              </div>
            </div>
            <div className="d-flex gap-2">
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => {
                  setPendingSyncPlan(null);
                  showToast("Synchronization cancelled; current specification retained.", "success");
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={!pendingSyncPlan.candidate || pendingSyncPlan.conflicts.length > 0}
                onClick={handleAcceptSyncPlan}
              >
                Accept &amp; Merge
              </button>
            </div>
          </div>
          <div className="d-flex flex-wrap gap-2 mb-2">
            <span className="badge bg-success-subtle text-success border">+{pendingSyncPlan.additions.length} added</span>
            <span className="badge bg-danger-subtle text-danger border">-{pendingSyncPlan.removals.length} removed</span>
            <span className="badge bg-warning-subtle text-warning-emphasis border">~{pendingSyncPlan.changes.length} changed</span>
            <span className="badge bg-primary-subtle text-primary border">{pendingSyncPlan.retainedDocs.length} docs retained</span>
          </div>
          {pendingSyncPlan.unknowns.length > 0 && (
            <div className="alert alert-warning py-1 px-2 mb-2">
              <strong>Unknowns / Rename Ambiguity:</strong> {pendingSyncPlan.unknowns.join(" ")}
            </div>
          )}
          {pendingSyncPlan.conflicts.length > 0 && (
            <div className="alert alert-danger py-1 px-2 mb-2">
              <strong>Conflicts blocking auto-merge:</strong> {pendingSyncPlan.conflicts.join(" ")}
            </div>
          )}
        </section>
      )}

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

      {invalid && (
        <div className="alert alert-warning py-2 px-3 small d-flex flex-wrap align-items-center justify-content-between gap-2" role="status">
          <span>
            Draft is invalid or awaiting validation. Preview shows the last valid specification and may be stale. Exports are blocked. {draft?.error}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            disabled={!rawText}
            onClick={() => handleDownload(true)}
          >
            Download raw draft (unvalidated)
          </button>
        </div>
      )}

      {/* Validation Panel with Jump-to-Line */}
      <ValidationPanel
        report={validationReport}
        isValidating={isValidating}
        onRevalidate={() => { if (!isGenerating) triggerValidate(); }}
        onGoToIssue={
          viewMode !== "swagger"
            ? (err) => editorRef.current?.scrollToIssue(err)
            : undefined
        }
      />

      {/* Fullscreen Interactive Preview */}
      {viewMode === "swagger" && (
        <SwaggerPreview
          spec={specObject}
          allowDownload={!invalid && !stale}
          onGenerateSpec={() => triggerGenerate()}
          height="800px"
          theme={theme}
          showSidebar={true}
        />
      )}

      {/* Split & Editor-Only Views share one CodeMirror instance to preserve cursor & undo history */}
      {viewMode !== "swagger" && (
        <div
          ref={splitContainerRef}
          className="sc-split-pane"
          style={{
            "--sc-editor-split": viewMode === "editor" ? "100%" : `${splitPercent}%`,
          }}
        >
          <div className="sc-split-left">
            <div className="sc-card overflow-hidden h-100 d-flex flex-column">
              <div
                className="px-3 py-2 border-bottom d-flex flex-wrap justify-content-between align-items-center gap-2 small"
                style={{ background: "var(--sc-elevated)" }}
              >
                <span className="fw-semibold">
                  Specification Editor ({format.toUpperCase()})
                </span>
                <div className="d-flex align-items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary py-0 px-2"
                    style={{ fontSize: "11.5px" }}
                    onClick={() => editorRef.current?.openSearch()}
                    title="Find & Replace (Ctrl+F)"
                  >
                    <Search size={12} aria-hidden="true" />
                    <span>Find</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary py-0 px-2"
                    style={{ fontSize: "11.5px" }}
                    onClick={handleFormatDocument}
                    disabled={!rawText}
                    title="Format document"
                  >
                    <Sparkles size={12} aria-hidden="true" />
                    <span>Format</span>
                  </button>
                  <span className="text-muted small sc-tabular-nums">
                    {rawText ? `${rawText.split("\n").length} lines` : "Empty"}
                  </span>
                </div>
              </div>
              <CodeMirrorEditor
                ref={editorRef}
                id={viewMode === "editor" ? "spec-fullscreen-editor" : "spec-split-editor"}
                ariaLabel={`OpenAPI ${format.toUpperCase()} specification editor`}
                value={rawText}
                format={format}
                theme={theme}
                validationReport={validationReport}
                onChange={handleEditorTextChange}
              />
            </div>
          </div>

          {viewMode === "split" && (
            <>
              <div
                className="sc-split-resizer"
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize editor and preview panes"
                tabIndex={0}
                aria-valuemin={30}
                aria-valuemax={70}
                aria-valuenow={splitPercent}
                onPointerDown={(e) => {
                  e.preventDefault();
                  isDraggingRef.current = true;
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft") {
                    e.preventDefault();
                    setSplitPercent((v) => Math.max(30, v - 3));
                  } else if (e.key === "ArrowRight") {
                    e.preventDefault();
                    setSplitPercent((v) => Math.min(70, v + 3));
                  }
                }}
              />
              <div className="sc-split-right">
                <SwaggerPreview
                  spec={specObject}
                  allowDownload={!invalid && !stale}
                  onGenerateSpec={() => triggerGenerate()}
                  height="700px"
                  theme={theme}
                  showSidebar={false}
                />
              </div>
            </>
          )}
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
          <span>Back to API Explorer</span>
        </button>

        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => onNavigate?.("diff")}
        >
          <span>Proceed to Change Review</span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
