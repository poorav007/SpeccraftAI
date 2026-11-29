import React, { useState } from "react";
import {
  Check,
  Copy,
  Download,
  FileCheck2,
  FileCode2,
  FileJson,
  FileText,
  Package,
  Printer,
  Send,
  Server,
  TerminalSquare,
} from "lucide-react";

/**
 * ExportControls: Clean 2-column studio grid of export cards (OpenAPI JSON/YAML,
 * Postman v2.1, TypeScript & Python SDKs, Mock Server, Validation Audit Report)
 * plus a dedicated White-Label Client Handoff & Bundle bar.
 */
export default function ExportControls({
  onDownloadJson,
  onCopyJson,
  onDownloadYaml,
  onCopyYaml,
  onDownloadPostman,
  onCopyPostman,
  onDownloadReport,
  onCopyReport,
  onDownloadBundle,
  onPrintHandoff,
  onDownloadHandoffHtml,
  onDownloadSdk,
  onDownloadMockServer,
  brandName = "",
  onBrandNameChange,
  isExporting = false,
}) {
  const [copiedId, setCopiedId] = useState(null);

  async function handleCopy(id, copyFn) {
    if (!copyFn) return;
    const ok = await copyFn();
    if (ok !== false) {
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2000);
    }
  }

  const primaryCards = [
    {
      id: "json",
      Icon: FileJson,
      badge: "OpenAPI 3.0.3",
      badgeClass: "badge-method-post",
      title: "OpenAPI JSON",
      description: "Deterministic JSON specification ready for codegen & CI.",
      filename: "openapi_spec.json",
      downloadLabel: "Download JSON",
      onDownload: onDownloadJson,
      onCopy: onCopyJson,
    },
    {
      id: "yaml",
      Icon: FileCode2,
      badge: "OpenAPI 3.0.3",
      badgeClass: "bg-info-subtle text-info border border-info-subtle",
      title: "OpenAPI YAML",
      description: "Readable YAML specification for Git & SwaggerHub.",
      filename: "openapi_spec.yaml",
      downloadLabel: "Download YAML",
      onDownload: onDownloadYaml,
      onCopy: onCopyYaml,
    },
    {
      id: "postman",
      Icon: Send,
      badge: "Postman v2.1",
      badgeClass: "badge-method-put",
      title: "Postman Collection",
      description: "Importable collection with tag folders, variables & payloads.",
      filename: "spec.postman_collection.json",
      downloadLabel: "Download Postman",
      onDownload: onDownloadPostman,
      onCopy: onCopyPostman,
    },
    {
      id: "report",
      Icon: FileCheck2,
      badge: "Audit Log",
      badgeClass: "badge-method-get",
      title: "Validation Report",
      description: "Markdown audit summary of routes, schemas & diagnostics.",
      filename: "validation_report.md",
      downloadLabel: "Download Report",
      onDownload: onDownloadReport,
      onCopy: onCopyReport,
    },
  ];

  return (
    <section aria-label="Export format controls" className="d-flex flex-column gap-3">
      {/* Clean 2-Column Studio Grid */}
      <div className="sc-export-grid">
        {primaryCards.map((card) => {
          const Icon = card.Icon;
          return (
            <div key={card.id} className="sc-card p-3 d-flex flex-column justify-content-between">
              <div>
                <div className="d-flex justify-content-between align-items-center gap-2 mb-2">
                  <span className={`badge ${card.badgeClass}`} style={{ minWidth: "auto" }}>
                    {card.badge}
                  </span>
                  <code className="small text-muted">{card.filename}</code>
                </div>
                <h2 className="h6 fw-bold mb-1 d-flex align-items-center gap-2">
                  <Icon size={16} className="text-primary flex-shrink-0" aria-hidden="true" />
                  <span>{card.title}</span>
                </h2>
                <p className="small text-secondary mb-3">{card.description}</p>
              </div>

              <div className="d-flex gap-2 flex-wrap">
                <button
                  type="button"
                  className="btn btn-primary btn-sm flex-grow-1"
                  onClick={card.onDownload}
                  disabled={isExporting}
                  aria-label={card.downloadLabel}
                >
                  <Download size={13} aria-hidden="true" />
                  <span>{card.downloadLabel}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline-secondary btn-sm"
                  onClick={() => handleCopy(card.id, card.onCopy)}
                  disabled={isExporting}
                  aria-label={`Copy ${card.title} to clipboard`}
                >
                  {copiedId === card.id ? (
                    <>
                      <Check size={13} aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={13} aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}

        {/* Card 5: Typed Client SDKs */}
        {onDownloadSdk && (
          <div className="sc-card p-3 d-flex flex-column justify-content-between">
            <div>
              <div className="d-flex justify-content-between align-items-center gap-2 mb-2">
                <span className="badge badge-method-post" style={{ minWidth: "auto" }}>
                  SDK Codegen
                </span>
                <code className="small text-muted">client.ts / client.py</code>
              </div>
              <h2 className="h6 fw-bold mb-1 d-flex align-items-center gap-2">
                <TerminalSquare size={16} className="text-primary flex-shrink-0" aria-hidden="true" />
                <span>Typed Client SDKs</span>
              </h2>
              <p className="small text-secondary mb-3">
                Zero-dependency TypeScript fetch client &amp; typed Python requests SDK.
              </p>
            </div>

            <div className="d-flex gap-2 flex-wrap">
              <button
                type="button"
                className="btn btn-outline-primary btn-sm flex-grow-1"
                onClick={() => onDownloadSdk("typescript")}
                disabled={isExporting}
              >
                <Download size={13} aria-hidden="true" />
                <span>TypeScript SDK (.ts)</span>
              </button>
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm flex-grow-1"
                onClick={() => onDownloadSdk("python")}
                disabled={isExporting}
              >
                <Download size={13} aria-hidden="true" />
                <span>Python SDK (.py)</span>
              </button>
            </div>
          </div>
        )}

        {/* Card 6: Mock API Server */}
        {onDownloadMockServer && (
          <div className="sc-card p-3 d-flex flex-column justify-content-between">
            <div>
              <div className="d-flex justify-content-between align-items-center gap-2 mb-2">
                <span className="badge badge-method-get" style={{ minWidth: "auto" }}>
                  Runnable Sandbox
                </span>
                <code className="small text-muted">mock_server.py</code>
              </div>
              <h2 className="h6 fw-bold mb-1 d-flex align-items-center gap-2">
                <Server size={16} className="text-success flex-shrink-0" aria-hidden="true" />
                <span>Mock API Server</span>
              </h2>
              <p className="small text-secondary mb-3">
                Standalone FastAPI mock server with generated schema fixtures.
              </p>
            </div>

            <div className="d-flex gap-2">
              <button
                type="button"
                className="btn btn-outline-success btn-sm flex-grow-1"
                onClick={onDownloadMockServer}
                disabled={isExporting}
              >
                <Download size={13} aria-hidden="true" />
                <span>Download Mock Server (.py)</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* White-Label Client Handoff PDF/HTML & Complete ZIP Bundle Bar */}
      {(onDownloadBundle || onPrintHandoff || onDownloadHandoffHtml) && (
        <div className="sc-card p-3" style={{ background: "var(--sc-elevated)" }}>
          <div className="d-flex justify-content-between align-items-center flex-wrap gap-3">
            {(onPrintHandoff || onDownloadHandoffHtml) && (
              <div className="d-flex align-items-center gap-2 flex-wrap">
                <span className="d-inline-flex align-items-center gap-1 fw-semibold small">
                  <FileText size={14} className="text-primary" aria-hidden="true" />
                  <label htmlFor="handoff-brand-input" className="mb-0 text-secondary">
                    Client / Brand Name:
                  </label>
                </span>
                <input
                  id="handoff-brand-input"
                  type="text"
                  className="form-control form-control-sm"
                  style={{ width: "190px" }}
                  placeholder="e.g. Acme Corp"
                  value={brandName}
                  onChange={(e) => onBrandNameChange?.(e.target.value)}
                />
                {onPrintHandoff && (
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm"
                    onClick={onPrintHandoff}
                    disabled={isExporting}
                    aria-label="Print or Save Client Handoff PDF"
                  >
                    <Printer size={13} aria-hidden="true" />
                    <span>Print / Save Handoff PDF</span>
                  </button>
                )}
                {onDownloadHandoffHtml && (
                  <button
                    type="button"
                    className="btn btn-outline-secondary btn-sm"
                    onClick={onDownloadHandoffHtml}
                    disabled={isExporting}
                    aria-label="Download Standalone Handoff HTML"
                  >
                    <Download size={13} aria-hidden="true" />
                    <span>Handoff (.html)</span>
                  </button>
                )}
              </div>
            )}

            {onDownloadBundle && (
              <button
                type="button"
                className="btn btn-primary btn-sm ms-auto"
                onClick={onDownloadBundle}
                disabled={isExporting}
                aria-label="Download Complete Documentation Bundle ZIP"
              >
                <Package size={14} aria-hidden="true" />
                <span>{isExporting ? "Preparing Bundle..." : "Download Complete Bundle (.zip)"}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
