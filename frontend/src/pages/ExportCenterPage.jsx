import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, Sparkles } from "lucide-react";
import { analyzeDocumentationQuality } from "../utils/docQuality.js";
import ExportControls from "../components/export/ExportControls.jsx";
import { SAMPLE_SHOP_V1 } from "../config/sampleSpecs.js";
import {
  exportBundleZip,
  exportHandoffHtml,
  exportMockServer,
  exportPostmanCollection,
  exportSdkCode,
  exportSpecYaml,
  validateOpenApiSpec,
} from "../services/apiClient.js";
import {
  buildHandoffHtml,
  convertObjectToYaml,
  convertOpenApiToPostman,
  copyTextToClipboard,
  downloadBlobFile,
  downloadTextFile,
  formatValidationReportMarkdown,
} from "../utils/fileHelpers.js";

/**
 * Screen 5: Export Center
 * Download OpenAPI 3.0 JSON/YAML, Postman v2.1 collections, Typed SDKs,
 * Mock Servers, Client Handoffs, and complete ZIP bundles.
 */
export default function ExportCenterPage({
  spec = null,
  project = {},
  draft = null,
  endpoints = [],
  diagnostics = [],
  onLoadSampleSpec,
  onNavigate,
}) {
  const [validationError, setValidationError] = useState(null);
  const [outdatedAcknowledged, setOutdatedAcknowledged] = useState(false);
  const stale = Boolean(project.sourceRevision && project.specSourceRevision !== project.sourceRevision);
  const [activeTab, setActiveTab] = useState("json");
  const [yamlText, setYamlText] = useState("");
  const [postmanObj, setPostmanObj] = useState(null);
  const [validationReport, setValidationReport] = useState(null);
  const [brandName, setBrandName] = useState("");
  const [isExporting, setIsExporting] = useState(false);
  const [statusNotice, setStatusNotice] = useState(null);

  const specObject = useMemo(() => {
    if (!spec) return null;
    if (typeof spec === "object") return spec;
    try {
      return JSON.parse(spec);
    } catch {
      return null;
    }
  }, [spec]);

  const jsonText = useMemo(() => {
    if (!spec) return "";
    if (specObject) return JSON.stringify(specObject, null, 2);
    return String(spec);
  }, [spec, specObject]);

  useEffect(() => {
    if (!spec) {
      setYamlText("");
      setPostmanObj(null);
      setValidationReport(null);
      return;
    }

    let cancelled = false;

    async function hydrateExports() {
      if (specObject) {
        setYamlText(convertObjectToYaml(specObject));
        setPostmanObj(convertOpenApiToPostman(specObject));
      } else {
        setYamlText(String(spec));
      }

      const [yamlRes, postmanRes, valRes] = await Promise.all([
        exportSpecYaml(spec),
        exportPostmanCollection(spec),
        validateOpenApiSpec(spec),
      ]);

      if (cancelled) return;
      if (yamlRes.ok && yamlRes.yaml) setYamlText(yamlRes.yaml);
      if (postmanRes.ok && postmanRes.collection) setPostmanObj(postmanRes.collection);
      if (valRes.ok && valRes.report) setValidationReport(valRes.report);
      else if (draft?.report?.is_valid && draft.validatedRevision === project.specRevision) setValidationReport(draft.report);
      else setValidationError(valRes.error || "Cannot verify this revision.");
    }

    hydrateExports();
    return () => {
      cancelled = true;
    };
  }, [spec, specObject]);

  const postmanText = useMemo(() => {
    if (!postmanObj) return "";
    return JSON.stringify(postmanObj, null, 2);
  }, [postmanObj]);

  const reportMarkdown = useMemo(() => {
    if (!specObject) return "";
    return formatValidationReportMarkdown(specObject, validationReport);
  }, [specObject, validationReport]);

  if (!spec) {
    return (
      <div className="sc-card sc-dropzone text-center py-5 my-4 px-3" role="region" aria-label="Export and Share Empty State">
        <span className="badge bg-secondary border mb-2">Export &amp; Share</span>
        <h1 className="h4 fw-bold">No Active OpenAPI Specification</h1>
        <p className="text-secondary small mx-auto mb-4" style={{ maxWidth: "520px" }}>
          Import a codebase or generate a specification in Specification to export OpenAPI JSON/YAML, Postman collections, SDKs, mock servers, and client handoffs.
        </p>
        <div className="d-flex justify-content-center gap-2 flex-wrap">
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm"
            onClick={() => onNavigate?.("import")}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Go to Import</span>
          </button>
          {onLoadSampleSpec && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onLoadSampleSpec(SAMPLE_SHOP_V1)}
            >
              <Sparkles size={14} aria-hidden="true" />
              <span>Load Sample E-Commerce Spec (Demo)</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!validationReport?.is_valid) {
    return <div className="alert alert-warning" role="status">
      {validationError || validationReport?.errors?.[0]?.message || "Validating this export revision…"}
      {" "}<button onClick={() => onNavigate("editor")}>Open Specification</button>
    </div>;
  }
  if (stale) {
    const provenance = { status: "outdated", specRevision: project.specRevision, sourceRevision: project.specSourceRevision,
      latestSourceRevision: project.sourceRevision, validation: validationReport };
    return <div className="alert alert-warning">
      <p>Source changed after this specification was generated. Review and synchronize before releasing.</p>
      <button onClick={() => onNavigate("editor")}>Review source changes</button>
      <label><input type="checkbox" checked={outdatedAcknowledged} onChange={e => setOutdatedAcknowledged(e.target.checked)} /> I acknowledge this snapshot is outdated.</label>
      <button disabled={!outdatedAcknowledged} onClick={() => downloadTextFile(JSON.stringify({ spec: specObject, provenance }, null, 2),
        "outdated-spec-r" + project.specRevision + ".json", "application/json")}>Download outdated snapshot</button>
    </div>;
  }
  const quality = analyzeDocumentationQuality(specObject, endpoints);
  const pathCount = Object.keys(specObject?.paths || {}).length;
  const schemaCount = Object.keys(specObject?.components?.schemas || {}).length;
  const errorCount = validationReport?.errors?.length ?? 0;

  async function handleBundleDownload() {
    setIsExporting(true);
    setStatusNotice(null);
    const res = await exportBundleZip(spec, validationReport);
    setIsExporting(false);

    if (res.ok && res.blob) {
      downloadBlobFile(res.blob, "speccraft-export-bundle.zip");
      setStatusNotice({ type: "success", text: "Downloaded speccraft-export-bundle.zip" });
    } else {
      setStatusNotice({
        type: "warning",
        text: `ZIP bundle requires the Python backend (${res.error}). Individual file downloads work offline.`,
      });
    }
  }

  async function resolveHandoffHtml() {
    const cleanBrand = brandName.trim() || "SpecCraft AI";
    const res = await exportHandoffHtml(spec, {
      validationReport,
      brandName: cleanBrand,
    });
    if (res.ok && res.html) return res.html;
    return buildHandoffHtml(specObject || spec, validationReport, cleanBrand);
  }

  async function handleDownloadHandoffHtml() {
    setIsExporting(true);
    const htmlDoc = await resolveHandoffHtml();
    setIsExporting(false);
    downloadTextFile(htmlDoc, "client-api-handoff.html", "text/html;charset=utf-8");
    setStatusNotice({ type: "success", text: "Downloaded client-api-handoff.html" });
  }

  async function handlePrintHandoff() {
    setIsExporting(true);
    const htmlDoc = await resolveHandoffHtml();
    setIsExporting(false);
    const printWin = window.open("", "_blank");
    if (printWin) {
      printWin.document.open();
      printWin.document.write(htmlDoc);
      printWin.document.close();
      printWin.focus();
      setTimeout(() => printWin.print(), 200);
    } else {
      downloadTextFile(htmlDoc, "client-api-handoff.html", "text/html;charset=utf-8");
      setStatusNotice({
        type: "info",
        text: "Popup blocked — downloaded client-api-handoff.html; open it in your browser and press Ctrl+P / Cmd+P to save as PDF.",
      });
    }
  }

  async function handleDownloadSdk(language) {
    setIsExporting(true);
    const res = await exportSdkCode(spec, language);
    setIsExporting(false);
    if (res.ok && res.files) {
      const [filename, code] = Object.entries(res.files)[0];
      downloadTextFile(code, filename, "text/plain;charset=utf-8");
      setStatusNotice({ type: "success", text: `Downloaded ${filename} (${language} SDK)` });
    } else {
      setStatusNotice({ type: "warning", text: `SDK export requires Python backend (${res.error}).` });
    }
  }

  async function handleDownloadMockServer() {
    setIsExporting(true);
    const res = await exportMockServer(spec);
    setIsExporting(false);
    if (res.ok && res.code) {
      downloadTextFile(res.code, res.filename || "mock_server.py", "text/x-python;charset=utf-8");
      setStatusNotice({ type: "success", text: "Downloaded mock_server.py (run: python mock_server.py)" });
    } else {
      setStatusNotice({ type: "warning", text: `Mock server export requires Python backend (${res.error}).` });
    }
  }

  const previewMap = {
    json: jsonText,
    yaml: yamlText,
    postman: postmanText,
    report: reportMarkdown,
  };

  return (
    <div role="region" aria-labelledby="export-center-heading">
      {/* Studio Page Header */}
      <div className="sc-page-header">
        <div>
          <h1 id="export-center-heading" className="sc-page-title d-flex align-items-center gap-2 flex-wrap">
            <span>{specObject?.info?.title || "SpecCraft Generated API"}</span>
            <span className="sc-version-badge">v{specObject?.info?.version || "1.0.0"}</span>
          </h1>
          <p className="sc-page-subtitle">
            Download deterministic OpenAPI 3.0 artifacts, Postman collections, client SDKs, mock servers, and white-label handoff docs.
            {" "}
            <span className="text-muted">
              (Device-local exports only; cross-device hosted sharing requires server persistence &amp; auth.)
            </span>
          </p>
        </div>

        <div className="d-flex gap-2 flex-wrap align-items-center sc-tabular-nums">
          <span className="badge badge-method-post">{pathCount || endpoints.length} Paths</span>
          <span className="badge bg-info-subtle text-info border border-info-subtle py-1 px-2">
            {schemaCount} Schemas
          </span>
          <span
            className={`sc-status-pill ${errorCount === 0 ? "sc-status-online" : "sc-status-offline"}`}
          >
            {errorCount === 0 ? (
              <>
                <CheckCircle2 size={12} aria-hidden="true" />
                <span>Valid OpenAPI 3.0</span>
              </>
            ) : (
              <span>{errorCount} Validation Error(s)</span>
            )}
          </span>
          {diagnostics.length > 0 && (
            <span className="badge badge-method-put">
              {diagnostics.length} Diagnostic(s)
            </span>
          )}
        </div>
      </div>

      <p className="small text-secondary mb-2">
        Revision {project.specRevision || 1} · Source {project.sourceRevision || (project.sourceKind === "spec" ? "not applicable" : "unavailable")}
        {project.sourceRevision && !stale && " · Synchronized"}
        {stale && " · Stale snapshot"}
        {" · Syntax "}{errorCount === 0 ? "valid" : `${errorCount} error(s)`}
        {" · Docs "}{quality.passedChecks}/{quality.totalApplicable}
      </p>

      <div className="sc-card p-3 mb-3 small d-flex flex-wrap justify-content-between align-items-center gap-2">
        <div className="d-flex flex-wrap align-items-center gap-2">
          <span className={`badge border ${errorCount === 0 && !stale ? "bg-success-subtle text-success" : "bg-warning-subtle text-warning-emphasis"}`}>
            {errorCount === 0 && !stale ? "Draft Validated (Review Unconfirmed)" : "Non-Release Draft Export"}
          </span>
          <span className="text-muted">
            <strong>Download:</strong> OpenAPI JSON/YAML, Postman, SDKs, Mock · <strong>Handoff:</strong> Report, HTML/PDF, ZIP · <strong>Publish:</strong> Unavailable (no hosted target configured)
          </span>
        </div>
      </div>
      {statusNotice && (
        <div className={`alert alert-${statusNotice.type} py-2 small mb-3`} role="status" aria-live="polite">
          {statusNotice.text}
        </div>
      )}

      {/* 2-Column Export Grid + White-Label Handoff */}
      <div className="mb-4">
        <ExportControls
          isExporting={isExporting}
          onDownloadJson={() => downloadTextFile(jsonText, "openapi_spec.json", "application/json")}
          onCopyJson={() => copyTextToClipboard(jsonText)}
          onDownloadYaml={() => downloadTextFile(yamlText, "openapi_spec.yaml", "text/yaml")}
          onCopyYaml={() => copyTextToClipboard(yamlText)}
          onDownloadPostman={() =>
            downloadTextFile(postmanText, "spec.postman_collection.json", "application/json")
          }
          onCopyPostman={() => copyTextToClipboard(postmanText)}
          onDownloadReport={() =>
            downloadTextFile(reportMarkdown, "validation_report.md", "text/markdown")
          }
          onCopyReport={() => copyTextToClipboard(reportMarkdown)}
          onDownloadBundle={handleBundleDownload}
          brandName={brandName}
          onBrandNameChange={setBrandName}
          onPrintHandoff={handlePrintHandoff}
          onDownloadHandoffHtml={handleDownloadHandoffHtml}
          onDownloadSdk={handleDownloadSdk}
          onDownloadMockServer={handleDownloadMockServer}
        />
      </div>

      {/* Live Preview Tabs */}
      <div className="sc-card overflow-hidden">
        <div
          className="px-3 py-2 border-bottom d-flex justify-content-between align-items-center flex-wrap gap-2"
          style={{ background: "var(--sc-elevated)" }}
        >
          <div className="sc-segmented" role="tablist" aria-label="Artifact preview format">
            {[
              { id: "json", label: "OpenAPI JSON" },
              { id: "yaml", label: "OpenAPI YAML" },
              { id: "postman", label: "Postman v2.1" },
              { id: "report", label: "Validation Report" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`sc-segmented-btn ${activeTab === tab.id ? "active" : ""}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={() => onNavigate?.("editor")}
          >
            <ArrowLeft size={13} aria-hidden="true" />
            <span>Back to Specification</span>
          </button>
        </div>

        <div role="tabpanel">
          <pre
            className="mb-0 p-3 sc-code-surface font-monospace border-0 rounded-0"
            style={{ maxHeight: "420px", overflow: "auto", fontSize: "12px" }}
          >
            {previewMap[activeTab] || "No preview available."}
          </pre>
        </div>
      </div>
    </div>
  );
}
