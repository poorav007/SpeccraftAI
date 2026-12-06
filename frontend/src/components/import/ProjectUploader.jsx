import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  Code2,
  Info,
  Link2,
  Play,
  RotateCcw,
  Sparkles,
  UploadCloud,
} from "lucide-react";
import { toast } from "sonner";
import {
  checkBackendHealth,
  enrichEndpointDocs,
  parseCodeSnippet,
  parseGithubRepo,
  uploadAndParseArchive,
} from "../../services/apiClient.js";
import { bulkEnrichEndpoints } from "../../utils/aiHelpers.js";
import { parseRouteCode } from "../../utils/parser.js";
import { getMethodBadgeClass } from "../../utils/routeHelpers.js";

const SAMPLE_FASTAPI_CODE = `from fastapi import FastAPI
from pydantic import BaseModel
from typing import List, Optional

app = FastAPI(title="Shop API", version="1.0.0")

class Item(BaseModel):
    name: str
    price: float
    category: Optional[str] = "general"

@app.get("/items", tags=["catalog"], summary="List Catalog Items")
def list_items(skip: int = 0, limit: int = 20):
    """Retrieve paginated items from inventory."""
    return []

@app.post("/items", status_code=201, tags=["catalog"], summary="Create Item")
def create_item(payload: Item):
    """Add a new item to catalog."""
    return payload

@app.get("/items/{item_id}", tags=["catalog"], summary="Get Single Item")
def get_item(item_id: int):
    """Fetch item by unique identifier."""
    return {"id": item_id, "name": "Sample", "price": 10.0}
`;

export default function ProjectUploader({
  initialEndpoints = [],
  project,
  backendOnline: controlledBackendOnline,
  onBackendConfirmedOnline,
  onParseSuccess,
}) {
  const requestId = useRef(0);
  useEffect(() => () => { requestId.current += 1; }, []);
  const [mode, setMode] = useState("github"); // 'github', 'file', or 'code'
  const [githubUrl, setGithubUrl] = useState("");
  const [githubRef, setGithubRef] = useState("");
  const [code, setCode] = useState(SAMPLE_FASTAPI_CODE);
  const [selectedFile, setSelectedFile] = useState(null);
  const [endpoints, setEndpoints] = useState(initialEndpoints);
  const [metrics, setMetrics] = useState(null);
  const [diagnostics, setDiagnostics] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [autoEnrich, setAutoEnrich] = useState(false);
  const [enrichProgress, setEnrichProgress] = useState(null);
  const [status, setStatus] = useState(null);
  const [localBackendOnline, setLocalBackendOnline] = useState(null); // true, false, 'waking', or null

  const backendOnline =
    controlledBackendOnline !== undefined ? controlledBackendOnline : localBackendOnline;

  // Probe backend health on mount only when rendered standalone without App parent state
  useEffect(() => {
    if (controlledBackendOnline !== undefined) return undefined;
    let mounted = true;
    async function probeBackend() {
      const health = await checkBackendHealth({
        retryOnColdStart: true,
        onWaking: () => {
          if (mounted) {
            setLocalBackendOnline("waking");
            toast.info("Waking up cloud backend (free tier cold start)...");
          }
        },
      });
      if (mounted) {
        setLocalBackendOnline(health.ok);
        if (health.ok && health.wakingAttempted) {
          toast.success("Cloud API connected and ready.");
        }
      }
    }
    probeBackend();
    return () => {
      mounted = false;
    };
  }, [controlledBackendOnline]);

  function handleFileSelected(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith(".zip") && !lowerName.endsWith(".py") && !lowerName.endsWith(".js")) {
      setStatus({
        type: "danger",
        message: `Unsupported file "${file.name}". Please upload a .zip archive, .py file, or .js file.`,
      });
      return;
    }

    setSelectedFile(file);
    setStatus({
      type: "info",
      message: `Selected "${file.name}" (${(file.size / 1024).toFixed(1)} KB). Click "Run AST Extraction" to process.`,
    });
  }

  async function handleExtract(event) {
    event.preventDefault();
    const request = ++requestId.current;
    const origin = mode === "github" ? githubUrl.trim().replace(/\/$/, "").replace(/\.git$/, "") : mode === "file" ? `file:${selectedFile?.name || ""}` : "snippet";
    const projectId = project?.origin === origin ? project.projectId : crypto.randomUUID();
    setIsLoading(true);
    setStatus(null);
    setDiagnostics([]);

    try {
      if (mode === "file" && !selectedFile) throw new Error("Select a file first.");
      if (mode === "file" && backendOnline !== true) throw new Error("File and archive imports require the backend. Retry connection or paste a snippet for limited local analysis.");
      let extractedData = null;

      // 1. If backend is online (or user submitted a GitHub URL requiring backend), call FastAPI bridge
      if (mode === "github") {
        if (!githubUrl.trim()) {
          throw new Error("Please enter a public GitHub repository URL.");
        }
        const repositoryUrl = new URL(githubUrl.trim());
        if (repositoryUrl.username || repositoryUrl.password || repositoryUrl.search || repositoryUrl.hash) throw new Error("Use a public repository URL without credentials, query parameters or fragments.");
        const res = await parseGithubRepo(githubUrl.trim(), githubRef.trim() || null, projectId);
        if (!res.ok) {
          throw new Error(res.error);
        }
        extractedData = res.result;
        if (controlledBackendOnline === undefined) {
          setLocalBackendOnline(true);
        }
        onBackendConfirmedOnline?.();
      }

      if (extractedData || backendOnline === true) {
        if (!extractedData) {
          if (mode === "file" && selectedFile) {
            const res = await uploadAndParseArchive(selectedFile, projectId);
            if (!res.ok) {
              throw new Error(res.error);
            }
            extractedData = res.result;
          } else if (code.trim()) {
            const res = await parseCodeSnippet(code, "snippet.py", projectId);
            if (!res.ok) {
              throw new Error(res.error);
            }
            extractedData = res.result;
          } else {
            throw new Error("Please select a file or enter code to extract.");
          }
        }

        let finalEndpoints = extractedData.endpoints || [];
        if (autoEnrich && finalEndpoints.length > 0) {
          setEnrichProgress({ completed: 0, total: finalEndpoints.length });
          const enrichRes = await bulkEnrichEndpoints({
            endpoints: finalEndpoints,
            enrichFn: enrichEndpointDocs,
            concurrency: 2,
            onProgress: ({ completed, total }) => setEnrichProgress({ completed, total }),
          });
          finalEndpoints = enrichRes.updatedEndpoints;
          setEnrichProgress(null);
        }

        if (request !== requestId.current) return;
        // Pass up for localStorage persistence
        const saved = onParseSuccess?.({
          origin, projectId, ref: githubRef.trim(),
          endpoints: finalEndpoints,
          openApiSpec: null,
          schemas: extractedData.schemas || {},
          diagnostics: [...(extractedData.diagnostics || []), ...(extractedData.warnings || []).map(warning => typeof warning === "string" ? ({ severity: "warning", message: warning }) : warning)],
          orphanedOverlayKeys: extractedData.orphaned_overlay_keys || [],
          metrics: {
            engine: "SpecCraft Multi-Framework Analyzer",
            filesScanned: extractedData.files_scanned,
            totalLoc: extractedData.total_loc,
            durationMs: extractedData.parse_duration_ms,
          },
        });

        if (saved && !saved.ok) throw new Error(saved.error);
        // Set state from backend response
        setEndpoints(finalEndpoints);
        setDiagnostics(extractedData.diagnostics || []);
        setMetrics({
          filesScanned: extractedData.files_scanned,
          totalLoc: extractedData.total_loc,
          durationMs: extractedData.parse_duration_ms,
          engine: "SpecCraft Multi-Framework Analyzer",
        });

        const draftCount = finalEndpoints.filter((ep) => ep._aiDrafted).length;
        const okMsg =
          draftCount > 0
            ? `Discovered ${finalEndpoints.length} endpoint(s) and AI-drafted ${draftCount} doc(s) for review.`
            : `Discovered ${finalEndpoints.length} endpoint(s) across ${extractedData.files_scanned} file(s) in ${extractedData.parse_duration_ms.toFixed(1)} ms.`;
        setStatus({ type: "success", message: okMsg });
        toast.success(okMsg);
      } else {
        // 2. Client-side fallback if backend is offline
        const localRes = parseRouteCode(code);
        if (localRes.error) {
          throw new Error(localRes.error);
        }

        let finalEndpoints = localRes.endpoints;
        if (autoEnrich && finalEndpoints.length > 0) {
          const enrichRes = await bulkEnrichEndpoints({
            endpoints: finalEndpoints,
            concurrency: 2,
          });
          finalEndpoints = enrichRes.updatedEndpoints;
        }

        if (request !== requestId.current) return;
        const saved = onParseSuccess?.({ ...localRes, endpoints: finalEndpoints, origin, projectId,
          metrics: { engine: "Client-side Regex Fallback", filesScanned: 1, totalLoc: code.split("\n").length, durationMs: localRes.parseTimeMs },
          diagnostics: [{ severity: "warning", message: "Limited local regex analysis; schemas and unsupported constructs may be missing." }],
        });
        if (saved && !saved.ok) throw new Error(saved.error);
        setEndpoints(finalEndpoints);
        setMetrics({
          filesScanned: 1,
          totalLoc: code.split("\n").length,
          durationMs: localRes.parseTimeMs,
          engine: "Client-side Regex Fallback",
        });


        setStatus({
          type: "warning",
          message: `Backend API offline. Extracted ${finalEndpoints.length} route(s) via client fallback in ${localRes.parseTimeMs} ms.`,
        });
      }
    } catch (err) {
      if (request !== requestId.current) return;
      setStatus({
        type: "danger",
        message: err.message || "Failed to extract routes.",
      });
    } finally {
      if (request === requestId.current) setIsLoading(false);
    }
  }

  return (
    <div>
      {/* Studio Page Header */}
      <div className="sc-page-header">
        <div>
          <h1 className="sc-page-title">Import API Project</h1>
          <p className="sc-page-subtitle">
            Connect a GitHub repository or upload FastAPI, Flask, or Express code to generate OpenAPI docs and breaking-change checks in under 1 second.
          </p>
        </div>

        <div className="d-flex align-items-center">
          {backendOnline === true && (
            <span className="sc-status-pill sc-status-online">
              <span aria-hidden="true">●</span>
              <span>Cloud API Connected</span>
            </span>
          )}
          {backendOnline === "waking" && (
            <span className="sc-status-pill sc-status-waking">
              <span
                className="spinner-border spinner-border-sm"
                style={{ width: "10px", height: "10px", borderWidth: "1.5px" }}
                aria-hidden="true"
              />
              <span>Waking backend...</span>
            </span>
          )}
          {backendOnline === false && (
            <span className="sc-status-pill sc-status-offline">
              <span aria-hidden="true">○</span>
              <span>Local Mode</span>
            </span>
          )}
          {backendOnline === null && (
            <span className="sc-status-pill sc-status-waking">Connecting...</span>
          )}
        </div>
      </div>

      {/* Main Workspace Card */}
      <div className="sc-card p-4">
        {/* Segmented Mode Control */}
        <div className="mb-4">
          <div className="sc-segmented" role="tablist" aria-label="Import source">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "github"}
              className={`sc-segmented-btn ${mode === "github" ? "active" : ""}`}
              onClick={() => {
                setMode("github");
                setStatus(null);
              }}
            >
              <Link2 size={14} aria-hidden="true" />
              <span>GitHub Repo URL</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "file"}
              className={`sc-segmented-btn ${mode === "file" ? "active" : ""}`}
              onClick={() => {
                setMode("file");
                setStatus(null);
              }}
            >
              <Archive size={14} aria-hidden="true" />
              <span>Project Archive (.zip / .py / .js)</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "code"}
              className={`sc-segmented-btn ${mode === "code" ? "active" : ""}`}
              onClick={() => {
                setMode("code");
                setStatus(null);
              }}
            >
              <Code2 size={14} aria-hidden="true" />
              <span>Direct Code Editor</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleExtract} noValidate>
          {/* GitHub Repo URL Mode */}
          {mode === "github" && (
            <div className="mb-3">
              <div className="row g-3">
                <div className="col-12 col-md-8">
                  <label htmlFor="github-repo-input" className="form-label">
                    Public GitHub Repository URL
                  </label>
                  <input
                    id="github-repo-input"
                    type="url"
                    className="form-control font-monospace"
                    placeholder="https://github.com/owner/fastapi-service"
                    value={githubUrl}
                    onChange={(e) => setGithubUrl(e.target.value)}
                  />
                </div>
                <div className="col-12 col-md-4">
                  <label htmlFor="github-ref-input" className="form-label">
                    Branch / Tag (Optional)
                  </label>
                  <input
                    id="github-ref-input"
                    type="text"
                    className="form-control font-monospace"
                    placeholder="main"
                    value={githubRef}
                    onChange={(e) => setGithubRef(e.target.value)}
                  />
                </div>
              </div>
              <div className="form-text small mt-2">
                Analyzes FastAPI, Flask, and Express.js repositories statically without executing your code (up to 10 MB).
              </div>
            </div>
          )}

          {/* File Upload Mode */}
          {mode === "file" && (
            <div className="mb-3">
              <label htmlFor="project-file-input" className="form-label">
                Upload Project Archive (.zip) or API Route File (.py / .js / .ts)
              </label>
              <div className="sc-dropzone p-4 text-center">
                <div className="mb-2 text-secondary" aria-hidden="true">
                  <UploadCloud size={26} strokeWidth={1.6} />
                </div>
                <input
                  id="project-file-input"
                  type="file"
                  accept=".zip,.py,.js,.ts"
                  className="form-control mb-2 mx-auto"
                  style={{ maxWidth: "460px" }}
                  onChange={handleFileSelected}
                />
                <div className="small text-muted">
                  Drop a project <code>.zip</code> or single route file (max 10 MB). Analyzed statically &mdash; your code is never executed.
                </div>
                {selectedFile && (
                  <div className="mt-2 small fw-semibold text-success d-inline-flex align-items-center gap-1">
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>
                      Selected: {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Code Editor Mode */}
          {mode === "code" && (
            <div className="mb-3">
              <div className="d-flex justify-content-between align-items-center mb-2">
                <label htmlFor="route-code-input" className="form-label mb-0">
                  Route Code Snippet (Python / Node.js)
                </label>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  onClick={() => setCode(SAMPLE_FASTAPI_CODE)}
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>Reset Sample</span>
                </button>
              </div>
              <textarea
                id="route-code-input"
                className="form-control font-monospace sc-code-surface"
                rows={11}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="from fastapi import FastAPI..."
                spellCheck={false}
              />
            </div>
          )}

          {/* Action Bar + Auto-Enrich Toggle */}
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mt-4 pt-3 border-top">
            <div className="form-check form-switch mb-0 d-flex align-items-center gap-2">
              <input
                id="auto-enrich-toggle"
                className="form-check-input"
                type="checkbox"
                checked={autoEnrich}
                onChange={(e) => setAutoEnrich(e.target.checked)}
                disabled={isLoading}
              />
              <label
                htmlFor="auto-enrich-toggle"
                className="form-check-label small fw-medium text-secondary d-inline-flex align-items-center gap-1"
              >
                <Sparkles size={13} className="text-primary" aria-hidden="true" />
                <span>Auto-Enrich Docs with AI after extraction</span>
                <span className="badge bg-secondary border ms-1" style={{ fontSize: "10px" }}>
                  AI-drafted (Review)
                </span>
              </label>
            </div>

            <button
              type="submit"
              className="btn btn-primary px-4 py-2 fw-semibold"
              disabled={isLoading}
            >
              {isLoading ? (
                <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" />
              ) : (
                <Play size={14} aria-hidden="true" />
              )}
              <span>
                {enrichProgress
                  ? `AI Drafting (${enrichProgress.completed}/${enrichProgress.total})...`
                  : isLoading
                  ? "Running AST Analysis..."
                  : "Run AST Extraction"}
              </span>
            </button>
          </div>
        </form>

        {/* Status Alerts */}
        {status && (
          <div
            className={`alert alert-${status.type} mt-4 mb-0 d-flex align-items-center gap-2 small`}
            role="alert"
          >
            {status.type === "success" && <CheckCircle2 size={15} className="flex-shrink-0" aria-hidden="true" />}
            {status.type === "danger" && <AlertTriangle size={15} className="flex-shrink-0" aria-hidden="true" />}
            {status.type === "warning" && <AlertTriangle size={15} className="flex-shrink-0" aria-hidden="true" />}
            {status.type === "info" && <Info size={15} className="flex-shrink-0" aria-hidden="true" />}
            <span>{status.message}</span>
          </div>
        )}

        {/* AST Metrics Dashboard */}
        {metrics && (
          <div className="row g-3 mt-3">
            <div className="col-6 col-md-3">
              <div className="sc-metric-card text-center">
                <div className="sc-metric-label justify-content-center">Files Scanned</div>
                <div className="sc-metric-value">{metrics.filesScanned}</div>
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="sc-metric-card text-center">
                <div className="sc-metric-label justify-content-center">Total LOC</div>
                <div className="sc-metric-value">{metrics.totalLoc}</div>
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="sc-metric-card text-center">
                <div className="sc-metric-label justify-content-center">Parse Duration</div>
                <div className="sc-metric-value text-success">
                  {metrics.durationMs < 1 ? "< 1" : metrics.durationMs.toFixed(1)} ms
                </div>
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="sc-metric-card text-center">
                <div className="sc-metric-label justify-content-center">Endpoints</div>
                <div className="sc-metric-value text-primary">{endpoints.length}</div>
              </div>
            </div>
          </div>
        )}

        {/* Diagnostics Warnings */}
        {diagnostics.length > 0 && (
          <div className="mt-4">
            <h2 className="h6 fw-bold text-warning mb-2 d-flex align-items-center gap-2">
              <AlertTriangle size={15} aria-hidden="true" />
              <span>Diagnostics &amp; Warnings ({diagnostics.length})</span>
            </h2>
            <div className="list-group">
              {diagnostics.map((diag, idx) => (
                <div key={idx} className="list-group-item list-group-item-warning">
                  <div className="d-flex w-100 justify-content-between align-items-center">
                    <strong className="badge bg-warning font-monospace">{diag.code}</strong>
                    <small className="text-muted sc-tabular-nums">Line {diag.line || "N/A"}</small>
                  </div>
                  <p className="mb-1 mt-1 small">{diag.message}</p>
                  {diag.hint && (
                    <small className="text-secondary d-block">Hint: {diag.hint}</small>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Discovered Routes Preview */}
        {endpoints.length > 0 && (
          <section className="mt-4" aria-label="Extracted API routes">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <h2 className="h6 fw-bold mb-0 sc-tabular-nums">
                Discovered Routes ({endpoints.length})
              </h2>
              <span className="badge bg-success-subtle text-success border border-success-subtle py-1 px-2">
                Ready for Review
              </span>
            </div>
            <ul className="list-group">
              {endpoints.map((ep, idx) => (
                <li
                  key={`${ep.method}-${ep.path}-${idx}`}
                  className="list-group-item d-flex align-items-center justify-content-between gap-2 font-monospace route-row"
                >
                  <div className="d-flex align-items-center gap-2 min-width-0">
                    <span className={`badge ${getMethodBadgeClass(ep.method)}`}>
                      {(ep.method || "").toUpperCase()}
                    </span>
                    <span className="fw-semibold text-break small">{ep.path}</span>
                  </div>
                  <div className="d-flex align-items-center gap-2 flex-shrink-0">
                    {ep._aiDrafted && (
                      <span className="badge bg-info-subtle text-info border border-info-subtle small">
                        AI-drafted (Review)
                      </span>
                    )}
                    {ep.operation_id && (
                      <span className="badge bg-secondary border font-monospace small text-truncate" style={{ maxWidth: "220px" }}>
                        {ep.operation_id}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {/* Sleek 1-Line 3-Step AI Capability Strip */}
      <div className="sc-ai-strip" aria-label="SpecCraft AI Workflow">
        <span className="sc-ai-strip-step">
          <span className="sc-ai-strip-num" aria-hidden="true">1</span>
          <span>Static AST Extraction</span>
        </span>
        <ArrowRight size={13} className="text-muted d-none d-sm-inline" aria-hidden="true" />
        <span className="sc-ai-strip-step">
          <span className="sc-ai-strip-num" aria-hidden="true">2</span>
          <span>AI Doc &amp; Schema Enrichment</span>
        </span>
        <ArrowRight size={13} className="text-muted d-none d-sm-inline" aria-hidden="true" />
        <span className="sc-ai-strip-step">
          <span className="sc-ai-strip-num" aria-hidden="true">3</span>
          <span>AI Breaking-Change Review Cards</span>
        </span>
      </div>
    </div>
  );
}
