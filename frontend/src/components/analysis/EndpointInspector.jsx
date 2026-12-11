import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Code2,
  ExternalLink,
  FileCode,
  Lightbulb,
  Lock,
  Pencil,
  Shield,
  Sparkles,
} from "lucide-react";
import { explainSchemaField } from "../../services/apiClient.js";
import {
  buildOfflineFieldExplanation,
  getEndpointKey,
  getProviderBadge,
  isResponseForActiveEndpoint,
} from "../../utils/aiHelpers.js";
import { getMethodBadgeClass } from "../../utils/routeHelpers.js";
import RuntimeVerifierPanel from "./RuntimeVerifierPanel.jsx";

const INSPECTOR_TABS = [
  { id: "overview", label: "Overview" },
  { id: "parameters", label: "Parameters" },
  { id: "body", label: "Request Body" },
  { id: "responses", label: "Responses" },
  { id: "auth", label: "Authentication" },
  { id: "source", label: "Source & AST" },
  { id: "quality", label: "Quality" },
  { id: "verify", label: "Verify Contract" },
];

function getFieldProvenance(endpoint, hasValue = true) {
  if (!hasValue) return { label: "unknown", cls: "bg-secondary-subtle text-secondary border border-secondary-subtle" };
  const origin =
    endpoint?.provenance?.origin_type ||
    (endpoint?._aiDrafted ? "ai-suggested" : endpoint?.source_file ? "code-derived" : "unknown");
  switch (origin) {
    case "code-derived":
      return endpoint?.source_file && endpoint?.line_number >= 1
        ? { label: "source-verified", cls: "bg-primary-subtle text-primary border border-primary-subtle" }
        : { label: "inferred", cls: "bg-warning-subtle text-warning-emphasis border border-warning-subtle" };
    case "human-authored":
      return { label: "human-authored", cls: "bg-success-subtle text-success border border-success-subtle" };
    case "ai-suggested":
      return { label: "ai-suggested", cls: "bg-info-subtle text-info-emphasis border border-info-subtle" };
    case "fallback-derived":
      return { label: "inferred", cls: "bg-warning-subtle text-warning-emphasis border border-warning-subtle" };
    default:
      return { label: "unknown", cls: "bg-secondary-subtle text-secondary border border-secondary-subtle" };
  }
}

function resolveSchemaRef(refStr, schemas = {}) {
  if (!refStr || typeof refStr !== "string") return null;
  const name = refStr.split("/").pop();
  return schemas[refStr] || schemas[name] || null;
}

function SchemaNodeTree({ name, schema, schemas = {}, depth = 0 }) {
  if (!schema || depth > 5) return null;
  const resolved = schema.$ref ? resolveSchemaRef(schema.$ref, schemas) : null;
  const target = resolved || schema;
  const nestedProps = target?.properties ? Object.entries(target.properties) : [];
  const arrayItem = target?.type === "array" && target.items ? target.items : null;
  const hasChildren = nestedProps.length > 0 || Boolean(arrayItem);
  const typeLabel = schema.$ref ? `$ref: ${schema.$ref}` : target?.type || "object";

  if (!hasChildren) return null;

  return (
    <details className="mt-1 ms-2 border-start ps-2" open={depth < 1}>
      <summary className="small text-secondary user-select-none" style={{ cursor: "pointer" }}>
        <code>{name}</code> <span className="text-muted">({typeLabel})</span>
      </summary>
      <div className="d-flex flex-column gap-1 mt-1 small">
        {nestedProps.map(([propName, propSchema]) => {
          const propReq = (target.required || []).includes(propName);
          const propType = propSchema.$ref ? propSchema.$ref : propSchema.type || "unknown";
          return (
            <div key={propName} className="ps-1">
              <code>{propName}</code>:{" "}
              <span className="text-muted">{propType}</span>
              {propReq && <span className="badge bg-danger-subtle text-danger border ms-1" style={{ fontSize: "10px" }}>required</span>}
              {propSchema.description && <span className="text-secondary ms-1">— {propSchema.description}</span>}
              <SchemaNodeTree name={propName} schema={propSchema} schemas={schemas} depth={depth + 1} />
            </div>
          );
        })}
        {arrayItem && (
          <div className="ps-1">
            <code>items[]</code>:{" "}
            <span className="text-muted">{arrayItem.$ref || arrayItem.type || "object"}</span>
            <SchemaNodeTree name={`${name}[]`} schema={arrayItem} schemas={schemas} depth={depth + 1} />
          </div>
        )}
      </div>
    </details>
  );
}

function getOriginMeta(endpoint) {
  const origin =
    endpoint?.provenance?.origin_type ||
    (endpoint?._aiDrafted ? "ai-suggested" : endpoint?.source_file ? "code-derived" : "unknown");
  switch (origin) {
    case "code-derived":
      return { label: "Code-derived", cls: "bg-primary-subtle text-primary border border-primary-subtle" };
    case "human-authored":
      return { label: "Human-authored", cls: "bg-success-subtle text-success border border-success-subtle" };
    case "ai-suggested":
      return { label: "AI-suggested", cls: "bg-info-subtle text-info-emphasis border border-info-subtle" };
    case "fallback-derived":
      return { label: "Fallback-derived", cls: "bg-warning-subtle text-warning-emphasis border border-warning-subtle" };
    default:
      return { label: "Origin unknown", cls: "bg-secondary-subtle text-secondary border border-secondary-subtle" };
  }
}

function buildGithubSourceUrl(project, sourceFile, lineNumber) {
  if (!project?.origin || !project.origin.startsWith("https://github.com/")) return null;
  if (!sourceFile || sourceFile === "inline" || sourceFile === "snippet.py") return null;
  if (!lineNumber || Number(lineNumber) < 1) return null;
  const cleanOrigin = project.origin.replace(/\/$/, "").replace(/\.git$/, "");
  const cleanFile = String(sourceFile).replace(/^\/+/, "");
  const ref = (project.ref || "HEAD").trim() || "HEAD";
  return `${cleanOrigin}/blob/${encodeURIComponent(ref)}/${cleanFile}#L${lineNumber}`;
}

/**
 * Embedded Detail Inspector for the selected endpoint in API Explorer.
 * Separates Overview, Parameters, Request Body, Responses, Authentication,
 * and Source & AST without fabricating unavailable source facts.
 */
export default function EndpointInspector({
  endpoint,
  schemas = {},
  spec = null,
  project = null,
  qualityIssues = [],
  activeTab = "overview",
  onTabChange,
  onEditMetadata,
  onInspectInSpec,
  onTestInReference,
  onAskAi,
}) {
  const [explainingKey, setExplainingKey] = useState(null);
  const [fieldExplanation, setFieldExplanation] = useState(null);
  const activeEndpointRef = useRef(endpoint);
  const abortRef = useRef(null);

  useEffect(() => {
    activeEndpointRef.current = endpoint;
    abortRef.current?.abort();
    abortRef.current = null;
    setExplainingKey(null);
    setFieldExplanation(null);
  }, [endpoint]);

  useEffect(() => () => abortRef.current?.abort(), []);

  if (!endpoint) {
    return (
      <div className="sc-card p-5 text-center">
        <p className="text-secondary mb-0 small">
          Select an endpoint from the explorer list to inspect its parameters, schemas, responses, and source origin.
        </p>
      </div>
    );
  }

  async function handleExplainField(fieldPayload) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestKey = getEndpointKey(endpoint);

    setExplainingKey(fieldPayload.field_name);
    const res = await explainSchemaField(
      {
        ...fieldPayload,
        endpoint_path: endpoint.path,
        endpoint_method: endpoint.method,
      },
      { signal: controller.signal }
    );

    if (controller.signal.aborted || !isResponseForActiveEndpoint(requestKey, activeEndpointRef.current)) {
      return;
    }

    setExplainingKey(null);
    if (res.ok && res.explanation) {
      setFieldExplanation(res.explanation);
    } else if (!res.aborted) {
      setFieldExplanation(buildOfflineFieldExplanation(fieldPayload));
    }
  }

  const methodUpper = (endpoint.method || "").toUpperCase();
  const methodBadgeClass = getMethodBadgeClass(endpoint.method);
  const parameters = endpoint.parameters || [];
  const warnings = endpoint.warnings || [];
  const responses = endpoint.responses || {};
  const responseEntries = Object.entries(responses);

  const requestSchemaRef = endpoint.request_body?.schema_ref;
  const requestSchemaName =
    endpoint.request_body?.schema_name ||
    (requestSchemaRef ? requestSchemaRef.split("/").pop() : null);
  const requestSchemaObj =
    endpoint.request_body?.schema_dict ||
    (requestSchemaRef ? schemas[requestSchemaRef] : null) ||
    (requestSchemaName ? schemas[requestSchemaName] : null);

  const specOperation = spec?.paths?.[endpoint.path]?.[(endpoint.method || "").toLowerCase()] || null;
  const authRequirements = endpoint.security || specOperation?.security || spec?.security || null;
  const githubSourceUrl = buildGithubSourceUrl(project, endpoint.source_file, endpoint.line_number);
  const originMeta = getOriginMeta(endpoint);
  const divergedFromCode = Boolean(endpoint?.provenance?.diverged_from_code);
  const rawSnippet = endpoint?.provenance?.snippet_excerpt;
  const snippetExcerpt = Array.isArray(rawSnippet)
    ? rawSnippet
        .map((item) =>
          item && typeof item === "object"
            ? `${item.line != null ? `${String(item.line).padStart(4, " ")} | ` : ""}${item.text ?? ""}`
            : String(item ?? "")
        )
        .join("\n")
    : typeof rawSnippet === "string"
      ? rawSnippet
      : "";
  const extractionMethod = endpoint?.provenance?.extraction_method || null;

  return (
    <section className="sc-card overflow-hidden" aria-label={`Endpoint details for ${methodUpper} ${endpoint.path}`}>
      {/* Header */}
      <div className="p-3 border-bottom" style={{ background: "var(--sc-elevated)" }}>
        <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
          <div className="d-flex align-items-center gap-2 min-width-0">
            <span className={`badge ${methodBadgeClass}`}>{methodUpper}</span>
            <code className="fw-bold text-break" style={{ fontSize: "14px", background: "transparent", padding: 0 }}>
              {endpoint.path}
            </code>
            <span className={`badge ${originMeta.cls}`}>{originMeta.label}</span>
            {divergedFromCode && (
              <span
                className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle"
                title="Metadata was edited manually and differs from the originally extracted code docstring/summary."
              >
                Overrides code
              </span>
            )}
            {endpoint.deprecated && (
              <span className="badge bg-warning-subtle text-warning border border-warning-subtle">
                Deprecated
              </span>
            )}
          </div>

          <div className="d-flex flex-wrap align-items-center gap-2">
            {onEditMetadata && (
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => onEditMetadata(endpoint)}
              >
                <Pencil size={13} aria-hidden="true" />
                <span>Edit Metadata</span>
              </button>
            )}
            {onAskAi && (
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                onClick={() => onAskAi(endpoint)}
              >
                <Sparkles size={13} aria-hidden="true" />
                <span>Ask AI Assistant</span>
              </button>
            )}
          </div>
        </div>

        <p className="small text-secondary mb-2">
          {endpoint.summary || <span className="fst-italic text-muted">No summary documented</span>}
        </p>

        {/* Direct Developer Workflow Actions */}
        <div className="d-flex flex-wrap align-items-center gap-2 mb-3">
          {onInspectInSpec && (
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => onInspectInSpec(endpoint)}
            >
              <Code2 size={13} aria-hidden="true" />
              <span>Inspect in Specification</span>
            </button>
          )}
          {onTestInReference && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onTestInReference(endpoint)}
            >
              <BookOpen size={13} aria-hidden="true" />
              <span>Test in Interactive Reference</span>
            </button>
          )}
        </div>

        {/* Detail Tabs */}
        <div className="sc-segmented" role="tablist" aria-label="Endpoint inspector sections">
          {INSPECTOR_TABS.map((tab) => {
            let count = null;
            if (tab.id === "parameters") count = parameters.length;
            if (tab.id === "responses") count = responseEntries.length;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`sc-segmented-btn ${active ? "active" : ""}`}
                onClick={() => onTabChange?.(tab.id)}
              >
                <span>{tab.label}</span>
                {count !== null && (
                  <span className="badge bg-secondary border sc-tabular-nums" style={{ fontSize: "10px" }}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Body */}
      <div className="p-3 p-md-4">
        {fieldExplanation && (() => {
          const badge = getProviderBadge(fieldExplanation.provider);
          return (
            <div className="card mb-3 ai-proposal-card" role="status">
              <div className="card-header py-2 px-3 d-flex justify-content-between align-items-center">
                <span className="small fw-bold text-primary d-inline-flex align-items-center gap-1">
                  <Sparkles size={13} aria-hidden="true" />
                  <span>Field Explanation: <code>{fieldExplanation.field_name}</code></span>
                </span>
                <div className="d-flex align-items-center gap-2">
                  <span className={`badge ${badge.badgeClass}`}>{badge.label}</span>
                  <button
                    type="button"
                    className="btn-close btn-sm"
                    aria-label="Dismiss explanation"
                    onClick={() => setFieldExplanation(null)}
                  />
                </div>
              </div>
              <div className="card-body py-2 px-3 small">
                <p className="mb-1">{fieldExplanation.explanation}</p>
                <div className="text-secondary">
                  Suggested example: <code>{JSON.stringify(fieldExplanation.example)}</code>
                </div>
              </div>
            </div>
          );
        })()}

        {activeTab === "overview" && (
          <div className="d-flex flex-column gap-3">
            <div className="row g-3 small">
              <div className="col-sm-6">
                <div className="text-muted mb-1 d-flex align-items-center gap-2">
                  <span>Operation ID</span>
                  <span className={`badge ${getFieldProvenance(endpoint, Boolean(endpoint.operation_id)).cls}`} style={{ fontSize: "10px" }}>
                    {getFieldProvenance(endpoint, Boolean(endpoint.operation_id)).label}
                  </span>
                </div>
                <code>{endpoint.operation_id || "Unknown (not set)"}</code>
              </div>
              <div className="col-sm-6">
                <div className="text-muted mb-1 d-flex align-items-center gap-2">
                  <span>Tags</span>
                  <span className={`badge ${getFieldProvenance(endpoint, (endpoint.tags || []).length > 0).cls}`} style={{ fontSize: "10px" }}>
                    {getFieldProvenance(endpoint, (endpoint.tags || []).length > 0).label}
                  </span>
                </div>
                {(endpoint.tags || []).length > 0 ? (
                  <div className="d-flex flex-wrap gap-1">
                    {endpoint.tags.map((t) => (
                      <span key={t} className="badge bg-secondary border">
                        {t}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-muted fst-italic">No tags</span>
                )}
              </div>
              <div className="col-12">
                <div className="text-muted mb-1 d-flex align-items-center gap-2">
                  <span>Documentation &amp; Description</span>
                  <span className={`badge ${getFieldProvenance(endpoint, Boolean(endpoint.description)).cls}`} style={{ fontSize: "10px" }}>
                    {getFieldProvenance(endpoint, Boolean(endpoint.description)).label}
                  </span>
                </div>
                <div className="p-3 rounded border" style={{ background: "var(--sc-elevated)" }}>
                  {endpoint.description ? (
                    <p className="mb-0" style={{ whiteSpace: "pre-wrap" }}>{endpoint.description}</p>
                  ) : (
                    <span className="text-muted fst-italic">
                      No description extracted. Use Edit Metadata or Ask AI Assistant to draft documentation.
                    </span>
                  )}
                </div>
              </div>
            </div>

            {warnings.length > 0 && (
              <div className="alert alert-warning mb-0 small" role="alert">
                <div className="fw-bold mb-1 d-flex align-items-center gap-2">
                  <AlertTriangle size={14} aria-hidden="true" />
                  <span>Extraction Warnings ({warnings.length})</span>
                </div>
                <ul className="mb-0 ps-3">
                  {warnings.map((w, idx) => (
                    <li key={idx} className="mb-1">
                      <strong>{w.code || "SC-W001"}</strong>: {w.message}
                      {w.suggestion && (
                        <div className="text-secondary mt-1 d-flex align-items-center gap-1">
                          <Lightbulb size={12} aria-hidden="true" />
                          <span>{w.suggestion}</span>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {activeTab === "parameters" && (
          <div>
            {parameters.length === 0 ? (
              <div className="p-4 text-center border rounded" style={{ background: "var(--sc-elevated)" }}>
                <p className="text-muted small mb-0">
                  No path, query, header, or cookie parameters were extracted for this endpoint.
                </p>
              </div>
            ) : (
              <div className="table-responsive border rounded">
                <table className="table table-sm align-middle mb-0">
                  <thead className="table-light">
                    <tr>
                      <th scope="col">Name</th>
                      <th scope="col">In</th>
                      <th scope="col">Type</th>
                      <th scope="col">Required</th>
                      <th scope="col">Default</th>
                      <th scope="col">Example</th>
                      <th scope="col">Description</th>
                      <th scope="col" className="text-end">AI</th>
                    </tr>
                  </thead>
                  <tbody className="small">
                    {parameters.map((p, idx) => {
                      const pType = p.type_annotation || p.param_type || p.type || "unknown";
                      const pLoc = p.location || p.in || "query";
                      const pDefault = p.default !== undefined ? p.default : p.default_value;
                      return (
                        <tr key={`${p.name}-${idx}`}>
                          <td><code>{p.name}</code></td>
                          <td>
                            <span className="badge bg-info-subtle text-info border border-info-subtle">
                              {pLoc}
                            </span>
                          </td>
                          <td><code>{pType}</code></td>
                          <td>
                            {p.required ? (
                              <span className="badge bg-danger-subtle text-danger border border-danger-subtle">
                                required
                              </span>
                            ) : (
                              <span className="text-muted">optional</span>
                            )}
                          </td>
                          <td>
                            {pDefault !== null && pDefault !== undefined ? (
                              <code>{JSON.stringify(pDefault)}</code>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                          <td>
                            {p.example !== null && p.example !== undefined ? (
                              <code>{JSON.stringify(p.example)}</code>
                            ) : (
                              <span className="text-muted">—</span>
                            )}
                          </td>
                          <td>
                            {p.description || <span className="text-muted fst-italic">Unavailable</span>}
                          </td>
                          <td className="text-end">
                            <button
                              type="button"
                              className="btn btn-outline-primary btn-sm py-1 px-2"
                              style={{ fontSize: "11px" }}
                              disabled={explainingKey === p.name}
                              onClick={() =>
                                handleExplainField({
                                  field_name: p.name,
                                  field_type: pType,
                                  location: pLoc,
                                  required: Boolean(p.required),
                                  existing_description: p.description || null,
                                })
                              }
                            >
                              <Sparkles size={11} aria-hidden="true" />
                              <span>{explainingKey === p.name ? "..." : "Explain"}</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === "body" && (
          <div>
            {!endpoint.request_body ? (
              <div className="p-4 text-center border rounded" style={{ background: "var(--sc-elevated)" }}>
                <p className="text-muted small mb-0">
                  No request body contract was extracted for this endpoint.
                </p>
              </div>
            ) : (
              <div className="d-flex flex-column gap-3">
                <div className="d-flex flex-wrap gap-3 small p-3 rounded border" style={{ background: "var(--sc-elevated)" }}>
                  <div>
                    <span className="text-muted">Content-Type:</span>{" "}
                    <code>{endpoint.request_body.content_type || "application/json"}</code>
                  </div>
                  <div>
                    <span className="text-muted">Required:</span>{" "}
                    <span>{endpoint.request_body.required === false ? "Optional" : "Required"}</span>
                  </div>
                  <div>
                    <span className="text-muted">Schema:</span>{" "}
                    <code className="text-primary">
                      {endpoint.request_body.schema_ref || endpoint.request_body.schema_name || "Inline / Unknown"}
                    </code>
                  </div>
                </div>

                {requestSchemaObj?.properties ? (
                  <div className="table-responsive border rounded">
                    <table className="table table-sm align-middle mb-0">
                      <thead className="table-light">
                        <tr>
                          <th scope="col">Property</th>
                          <th scope="col">Type</th>
                          <th scope="col">Required</th>
                          <th scope="col">Default</th>
                          <th scope="col">Description</th>
                          <th scope="col" className="text-end">AI</th>
                        </tr>
                      </thead>
                      <tbody className="small">
                        {Object.entries(requestSchemaObj.properties).map(([field, schema]) => {
                          const isReq = (requestSchemaObj.required || []).includes(field);
                          const fType = schema.type || schema.$ref || "unknown";
                          return (
                            <tr key={field}>
                              <td>
                                <code>{field}</code>
                                <SchemaNodeTree name={field} schema={schema} schemas={schemas} depth={0} />
                              </td>
                              <td><code>{fType}</code></td>
                              <td>
                                {isReq ? (
                                  <span className="badge bg-danger-subtle text-danger border border-danger-subtle">
                                    required
                                  </span>
                                ) : (
                                  <span className="text-muted">optional</span>
                                )}
                              </td>
                              <td>
                                {schema.default !== undefined ? (
                                  <code>{JSON.stringify(schema.default)}</code>
                                ) : (
                                  <span className="text-muted">—</span>
                                )}
                              </td>
                              <td>{schema.description || <span className="text-muted fst-italic">Unavailable</span>}</td>
                              <td className="text-end">
                                <button
                                  type="button"
                                  className="btn btn-outline-primary btn-sm py-1 px-2"
                                  style={{ fontSize: "11px" }}
                                  disabled={explainingKey === field}
                                  onClick={() =>
                                    handleExplainField({
                                      field_name: field,
                                      field_type: fType,
                                      location: "body",
                                      required: isReq,
                                      existing_description: schema.description || null,
                                    })
                                  }
                                >
                                  <Sparkles size={11} aria-hidden="true" />
                                  <span>{explainingKey === field ? "..." : "Explain"}</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-muted small fst-italic mb-0">
                    Detailed schema properties are unavailable for this request body.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === "responses" && (
          <div>
            {responseEntries.length === 0 ? (
              <div className="p-4 text-center border rounded" style={{ background: "var(--sc-elevated)" }}>
                <p className="text-muted small mb-0">
                  No explicit response definitions were extracted from the source code. OpenAPI generation adds a default response placeholder when exporting.
                </p>
              </div>
            ) : (
              <div className="d-flex flex-column gap-2">
                {responseEntries.map(([code, resp]) => {
                  const statusStr = String(resp.status_code || code);
                  const badgeClass = statusStr.startsWith("2")
                    ? "badge-method-get"
                    : statusStr.startsWith("4")
                      ? "badge-method-put"
                      : statusStr.startsWith("5")
                        ? "badge-method-delete"
                        : "badge-method-other";
                  return (
                    <div key={code} className="p-3 rounded border" style={{ background: "var(--sc-elevated)" }}>
                      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-1">
                        <div className="d-flex align-items-center gap-2">
                          <span className={`badge ${badgeClass}`}>{statusStr}</span>
                          <code className="small text-muted">{resp.content_type || "application/json"}</code>
                        </div>
                        {(resp.schema_ref || resp.schema_name) && (
                          <span className="small">
                            Schema: <code className="text-primary">{resp.schema_ref || resp.schema_name}</code>
                          </span>
                        )}
                      </div>
                      <p className="small text-secondary mb-0">
                        {resp.description || <span className="fst-italic text-muted">No response description extracted</span>}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === "auth" && (
          <div className="p-3 rounded border" style={{ background: "var(--sc-elevated)" }}>
            <div className="d-flex align-items-center gap-2 fw-semibold small mb-2">
              <Shield size={14} className="text-primary" aria-hidden="true" />
              <span>Security &amp; Authentication</span>
            </div>
            {Array.isArray(authRequirements) && authRequirements.length > 0 ? (
              <ul className="mb-0 ps-3 small">
                {authRequirements.map((req, idx) => (
                  <li key={idx}>
                    <code>{JSON.stringify(req)}</code>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="d-flex align-items-start gap-2 small text-muted">
                <Lock size={14} className="mt-1 flex-shrink-0" aria-hidden="true" />
                <span>
                  No authentication or security requirements were detected for this endpoint in the extracted source or active OpenAPI document.
                </span>
              </div>
            )}
          </div>
        )}

        {activeTab === "source" && (
          <div className="d-flex flex-column gap-3 small">
            <div className="p-3 rounded border" style={{ background: "var(--sc-elevated)" }}>
              <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                <div className="d-flex align-items-center flex-wrap gap-2">
                  <FileCode size={15} className="text-primary" aria-hidden="true" />
                  <span className="text-muted">Source Location:</span>
                  <code className="sc-tabular-nums">
                    {endpoint.source_file || endpoint.provenance?.source_file || "Unknown"}
                    {endpoint.line_number
                      ? `:${endpoint.line_number}${endpoint.end_line_number ? `-${endpoint.end_line_number}` : ""}`
                      : ""}
                  </code>
                  <span className={`badge ${originMeta.cls}`}>{originMeta.label}</span>
                  {extractionMethod && (
                    <span className="badge bg-secondary-subtle text-secondary border border-secondary-subtle">
                      {extractionMethod}
                    </span>
                  )}
                </div>
                {githubSourceUrl ? (
                  <a
                    href={githubSourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-sm btn-outline-primary"
                  >
                    <span>Open Source on GitHub</span>
                    <ExternalLink size={12} aria-hidden="true" />
                  </a>
                ) : (
                  <span className="badge bg-secondary border">
                    {project?.sourceKind === "openapi-spec" ? "Spec-only import (no source file)" : "Local / Inline Source"}
                  </span>
                )}
              </div>

              {divergedFromCode && (
                <div className="alert alert-warning py-2 px-3 small mb-2">
                  <strong>Divergence notice:</strong> Current metadata overrides the extracted code documentation.
                  {endpoint.provenance?.code_summary ? (
                    <div className="text-muted mt-1">
                      Original extracted summary: <code>{endpoint.provenance.code_summary}</code>
                    </div>
                  ) : null}
                </div>
              )}

              {snippetExcerpt ? (
                <div>
                  <div className="text-muted mb-1 fw-semibold">Extracted Source Excerpt</div>
                  <pre
                    className="mb-0 p-2 rounded sc-code-surface font-monospace"
                    style={{ maxHeight: "220px", overflow: "auto", fontSize: "12px" }}
                  >
                    {snippetExcerpt}
                  </pre>
                </div>
              ) : (
                <div className="text-muted fst-italic">
                  No local code snippet excerpt captured for this endpoint.
                </div>
              )}
            </div>

            <details className="border rounded p-3" style={{ background: "var(--sc-elevated)" }}>
              <summary className="fw-semibold user-select-none">
                Advanced Extraction &amp; Raw AST Payload
              </summary>
              <pre
                className="mb-0 mt-2 p-2 rounded sc-code-surface font-monospace"
                style={{ maxHeight: "260px", overflow: "auto", fontSize: "11.5px" }}
              >
                {JSON.stringify(endpoint, null, 2)}
              </pre>
            </details>
          </div>
        )}

        {activeTab === "quality" && (
          <div className="d-flex flex-column gap-3 small">
            {project?.sourceKind === "openapi-spec" && (
              <div className="alert alert-info py-2 px-3 mb-0">
                Spec-only project: source-code AST inference is unavailable because no repository or route code was imported.
              </div>
            )}
            {qualityIssues.length === 0 ? (
              <div className="p-4 text-center border rounded" style={{ background: "var(--sc-elevated)" }}>
                <p className="text-muted mb-2">No documentation quality issues detected for this endpoint.</p>
              </div>
            ) : (
              <div className="d-flex flex-column gap-2">
                {qualityIssues.map((issue) => (
                  <div key={issue.id} className="p-3 rounded border d-flex flex-wrap justify-content-between align-items-center gap-2" style={{ background: "var(--sc-elevated)" }}>
                    <div>
                      <div className="d-flex align-items-center gap-2 mb-1">
                        <span className="badge bg-warning-subtle text-warning-emphasis border text-uppercase">{issue.severity}</span>
                        <span className="badge bg-secondary-subtle text-secondary border">{issue.category}</span>
                        {issue.property && <code>{issue.property}</code>}
                      </div>
                      <div>{issue.reason || issue.message}</div>
                    </div>
                    <div className="d-flex align-items-center gap-1">
                      {onEditMetadata && (
                        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => onEditMetadata(endpoint)}>
                          Edit Metadata
                        </button>
                      )}
                      {onInspectInSpec && (
                        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => onInspectInSpec(endpoint)}>
                          Open in Spec
                        </button>
                      )}
                      {onAskAi && (
                        <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => onAskAi(endpoint, `Help fix quality issue: ${issue.reason || issue.message}`)}>
                          <Sparkles size={12} aria-hidden="true" />
                          <span className="ms-1">Ask AI</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "verify" && (
          <RuntimeVerifierPanel
            endpoint={endpoint}
            spec={spec}
            specRevision={project?.specRevision || 1}
            onAskAi={onAskAi}
          />
        )}
      </div>
    </section>
  );
}
