import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  Code2,
  FileText,
  FlaskConical,
  Info,
  Link2,
  Play,
  RotateCcw,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  checkBackendHealth,
  enrichEndpointDocs,
  fetchOpenApiSpecUrl,
  importOpenApiSpec,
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
  initialSchemas = {},
  initialDiagnostics = [],
  hasActiveDraftOrSpec = false,
  project,
  backendOnline: controlledBackendOnline,
  onBackendConfirmedOnline,
  onParseSuccess,
  onNavigate,
}) {
  const requestId = useRef(0);
  const abortControllerRef = useRef(null);
  useEffect(() => () => {
    requestId.current += 1;
    abortControllerRef.current?.abort();
  }, []);

  const [mode, setMode] = useState("github"); // 'github', 'file', 'code', or 'openapi'
  const [githubUrl, setGithubUrl] = useState(() =>
    project?.origin?.startsWith("http") && project?.sourceKind !== "openapi-spec" ? project.origin : ""
  );
  const [githubRef, setGithubRef] = useState(() => project?.ref || "");
  const [githubSubfolder, setGithubSubfolder] = useState(() => project?.subfolder || "");
  const [code, setCode] = useState(SAMPLE_FASTAPI_CODE);
  const [selectedFile, setSelectedFile] = useState(null);
  const [specUrl, setSpecUrl] = useState(() =>
    project?.sourceKind === "openapi-spec" && project?.origin?.startsWith("http") ? project.origin : ""
  );
  const [specText, setSpecText] = useState("");
  const [specFile, setSpecFile] = useState(null);
  const [endpoints, setEndpoints] = useState(initialEndpoints);
  const [schemaCount, setSchemaCount] = useState(() => Object.keys(initialSchemas || {}).length);
  const [metrics, setMetrics] = useState(null);
  const [diagnostics, setDiagnostics] = useState(initialDiagnostics);
  const [isLoading, setIsLoading] = useState(false);
  const [progressStage, setProgressStage] = useState(null); // 'fetching' | 'enriching' | 'finalizing'
  const [fieldErrors, setFieldErrors] = useState({});
  const [autoEnrich, setAutoEnrich] = useState(false);
  const [enrichProgress, setEnrichProgress] = useState(null);
  const [status, setStatus] = useState(null);
  const [localBackendOnline, setLocalBackendOnline] = useState(null);

  const backendOnline =
    controlledBackendOnline !== undefined ? controlledBackendOnline : localBackendOnline;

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
    if (!lowerName.endsWith(".zip") && !lowerName.endsWith(".py") && !lowerName.endsWith(".js") && !lowerName.endsWith(".ts")) {
      setFieldErrors({ file: `Unsupported file "${file.name}". Upload a .zip, .py, .js, or .ts file.` });
      setStatus({
        type: "danger",
        message: `Unsupported file "${file.name}". Please upload a .zip archive, .py, .js, or .ts file.`,
      });
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setFieldErrors({ file: `File "${file.name}" exceeds the 10 MB size limit.` });
      setStatus({
        type: "danger",
        message: `File "${file.name}" exceeds the 10 MB upload limit.`,
      });
      return;
    }

    setFieldErrors({});
    setSelectedFile(file);
    setStatus({
      type: "info",
      message: `Selected "${file.name}" (${(file.size / 1024).toFixed(1)} KB). Click "Run AST Extraction" to analyze.`,
    });
  }

  function handleCancelImport() {
    if (!isLoading) return;
    requestId.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsLoading(false);
    setProgressStage(null);
    setEnrichProgress(null);
    setStatus({
      type: "info",
      message: "Import cancelled. Your inputs and previous workspace data are intact.",
    });
  }

  function handleLoadSample() {
    setMode("code");
    setCode(SAMPLE_FASTAPI_CODE);
    setFieldErrors({});
    setStatus({
      type: "info",
      message: "Loaded labeled Demo Sample (FastAPI Shop API). Click \"Run AST Extraction\" to inspect routes.",
    });
  }

  async function handleExtract(event) {
    event.preventDefault();
    const nextErrors = {};

    if (mode === "github") {
      const trimmedUrl = githubUrl.trim();
      if (!trimmedUrl) {
        nextErrors.githubUrl = "Enter a public GitHub repository URL (e.g. https://github.com/owner/repo).";
      } else {
        try {
          const parsedUrl = new URL(trimmedUrl);
          if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
            nextErrors.githubUrl = "Repository URL must begin with https:// or http://.";
          } else if (parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
            nextErrors.githubUrl = "Use a clean public repository URL without credentials, query strings, or fragments.";
          }
        } catch {
          nextErrors.githubUrl = "Enter a valid URL such as https://github.com/owner/fastapi-service.";
        }
      }
      if (githubRef.trim() && /[\s~^:?*[\\]/.test(githubRef.trim())) {
        nextErrors.githubRef = "Branch or tag cannot contain spaces or Git ref wildcards.";
      }
      if (githubSubfolder.trim() && githubSubfolder.trim().split(/[/\\]/).includes("..")) {
        nextErrors.githubSubfolder = "Subfolder cannot contain '..' segments.";
      }
    } else if (mode === "file") {
      if (!selectedFile) {
        nextErrors.file = "Choose a .zip archive or .py / .js / .ts source file first.";
      } else if (backendOnline !== true) {
        nextErrors.file = "File and archive imports require the backend. Retry connection or use Direct Code Editor for limited local parsing.";
      }
    } else if (mode === "code" && !code.trim()) {
      nextErrors.code = "Paste backend route code or load the labeled sample snippet first.";
    } else if (mode === "openapi") {
      const trimmedSpecUrl = specUrl.trim();
      if (!trimmedSpecUrl && !specFile && !specText.trim()) {
        nextErrors.openapi = "Enter a public OpenAPI URL, choose a .json/.yaml file, or paste an OpenAPI specification.";
      } else if (trimmedSpecUrl) {
        try {
          const parsedUrl = new URL(trimmedSpecUrl);
          if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
            nextErrors.openapi = "OpenAPI URL must begin with https:// or http://.";
          } else if (parsedUrl.username || parsedUrl.password) {
            nextErrors.openapi = "Public OpenAPI URLs cannot contain embedded credentials.";
          }
        } catch {
          nextErrors.openapi = "Enter a valid OpenAPI URL (e.g. https://petstore3.swagger.io/api/v3/openapi.json).";
        }
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setStatus({ type: "danger", message: Object.values(nextErrors)[0] });
      return;
    }

    setFieldErrors({});
    const request = ++requestId.current;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const origin =
      mode === "github"
        ? githubUrl.trim().replace(/\/$/, "").replace(/\.git$/, "")
        : mode === "file"
          ? `file:${selectedFile?.name || ""}`
          : mode === "openapi"
            ? specUrl.trim() || (specFile ? `spec:${specFile.name}` : "spec:pasted")
            : "snippet";
    const projectId = project?.origin === origin ? project.projectId : crypto.randomUUID();
    setIsLoading(true);
    setProgressStage("fetching");
    setStatus(null);
    setDiagnostics([]);

    try {
      let extractedData = null;

      if (mode === "openapi") {
        let specResult = null;
        if (specUrl.trim()) {
          if (backendOnline === true) {
            const res = await fetchOpenApiSpecUrl(specUrl.trim(), controller.signal);
            if (!res.ok) {
              if (res.aborted) return;
              const reportErrors = res.report?.errors?.map((e) => ({ severity: "error", message: `${e.path}: ${e.message}` })) || [];
              if (reportErrors.length) setDiagnostics(reportErrors);
              throw new Error(res.error);
            }
            specResult = res.result;
          } else {
            // Browser direct fetch when backend is offline (CORS permitting).
            let rawText = "";
            try {
              const direct = await fetch(specUrl.trim(), { signal: controller.signal });
              if (!direct.ok) throw new Error(`HTTP ${direct.status} from ${specUrl.trim()}`);
              rawText = await direct.text();
            } catch (fetchErr) {
              if (fetchErr.name === "AbortError") return;
              throw new Error(`Browser fetch failed (CORS or network error): ${fetchErr.message}`);
            }
            let parsedDoc = null;
            try {
              parsedDoc = JSON.parse(rawText);
            } catch {
              throw new Error("Offline browser fetch only supports JSON OpenAPI specs. Reconnect backend for YAML or SSRF-guarded server fetch.");
            }
            if (!parsedDoc || typeof parsedDoc !== "object" || !parsedDoc.openapi) {
              throw new Error("Fetched JSON is not a valid OpenAPI 3.x specification.");
            }
            const endpointsFromDoc = [];
            for (const [p, item] of Object.entries(parsedDoc.paths || {})) {
              if (!item || typeof item !== "object") continue;
              for (const [m, op] of Object.entries(item)) {
                if (!["get", "post", "put", "delete", "patch", "options", "head", "trace"].includes(m.toLowerCase()) || !op || typeof op !== "object") continue;
                endpointsFromDoc.push({
                  method: m.toUpperCase(),
                  path: p,
                  operation_id: op.operationId || null,
                  summary: op.summary || "",
                  description: op.description || "",
                  tags: Array.isArray(op.tags) ? op.tags : [],
                  parameters: [...(Array.isArray(item.parameters) ? item.parameters : []), ...(Array.isArray(op.parameters) ? op.parameters : [])],
                  request_body: op.requestBody || null,
                  responses: op.responses || {},
                  deprecated: Boolean(op.deprecated),
                  source_file: null,
                  line_number: null,
                  provenance: { origin_type: "human-authored", source_file: null, line_number: null, extraction_method: "openapi-import", snippet_excerpt: [] },
                });
              }
            }
            specResult = {
              spec: parsedDoc,
              report: { is_valid: true, errors: [], warnings: [] },
              endpoints: endpointsFromDoc,
              schemas: parsedDoc.components?.schemas || {},
              format: "json",
              rawText,
            };
          }
        } else {
          const rawText = specFile ? await specFile.text() : specText;
          const hintFormat = specFile?.name?.toLowerCase().endsWith(".json")
            ? "json"
            : specFile?.name?.toLowerCase().match(/\.ya?ml$/)
              ? "yaml"
              : null;
          if (backendOnline === true) {
            const res = await importOpenApiSpec(rawText, hintFormat, controller.signal);
            if (!res.ok) {
              if (res.aborted) return;
              const reportErrors = res.report?.errors?.map((e) => ({ severity: "error", message: `${e.path}: ${e.message}` })) || [];
              if (reportErrors.length) setDiagnostics(reportErrors);
              throw new Error(res.error);
            }
            specResult = { ...res.result, rawText };
          } else {
            let parsedDoc = null;
            try {
              parsedDoc = JSON.parse(rawText);
            } catch {
              throw new Error("Offline OpenAPI import supports JSON only. Reconnect backend to import YAML.");
            }
            if (!parsedDoc || typeof parsedDoc !== "object" || !parsedDoc.openapi) {
              throw new Error("Input JSON is not a valid OpenAPI 3.x specification.");
            }
            const endpointsFromDoc = [];
            for (const [p, item] of Object.entries(parsedDoc.paths || {})) {
              if (!item || typeof item !== "object") continue;
              for (const [m, op] of Object.entries(item)) {
                if (!["get", "post", "put", "delete", "patch", "options", "head", "trace"].includes(m.toLowerCase()) || !op || typeof op !== "object") continue;
                endpointsFromDoc.push({
                  method: m.toUpperCase(),
                  path: p,
                  operation_id: op.operationId || null,
                  summary: op.summary || "",
                  description: op.description || "",
                  tags: Array.isArray(op.tags) ? op.tags : [],
                  parameters: [...(Array.isArray(item.parameters) ? item.parameters : []), ...(Array.isArray(op.parameters) ? op.parameters : [])],
                  request_body: op.requestBody || null,
                  responses: op.responses || {},
                  deprecated: Boolean(op.deprecated),
                  source_file: null,
                  line_number: null,
                  provenance: { origin_type: "human-authored", source_file: null, line_number: null, extraction_method: "openapi-import", snippet_excerpt: [] },
                });
              }
            }
            specResult = {
              spec: parsedDoc,
              report: { is_valid: true, errors: [], warnings: [] },
              endpoints: endpointsFromDoc,
              schemas: parsedDoc.components?.schemas || {},
              format: "json",
              rawText,
            };
          }
        }

        if (request !== requestId.current) return;
        setProgressStage("finalizing");
        const specWarnings = (specResult.report?.warnings || []).map((w) => ({
          severity: "warning",
          message: `${w.path || "$"}: ${w.message}`,
        }));
        const saved = onParseSuccess?.({
          origin,
          projectId,
          ref: null,
          subfolder: null,
          sourceKind: "openapi-spec",
          endpoints: specResult.endpoints || [],
          openApiSpec: specResult.spec,
          openApiText: specResult.rawText || JSON.stringify(specResult.spec, null, 2),
          openApiFormat: specResult.format || "json",
          validationReport: specResult.report,
          fingerprint: specResult.source_fingerprint || null,
          schemas: specResult.schemas || {},
          diagnostics: specWarnings,
          orphanedOverlayKeys: [],
          metrics: {
            engine: "OpenAPI Specification Import (Spec-Only)",
            filesScanned: 1,
            totalLoc: (specResult.rawText || "").split(/\r?\n/).length,
            durationMs: 0,
          },
        });
        if (saved && !saved.ok) throw new Error(saved.error);

        setEndpoints(specResult.endpoints || []);
        setSchemaCount(Object.keys(specResult.schemas || {}).length);
        setDiagnostics(specWarnings);
        setMetrics({
          filesScanned: 1,
          totalLoc: (specResult.rawText || "").split(/\r?\n/).length,
          durationMs: 0,
          engine: "OpenAPI Specification Import (Spec-Only)",
        });
        const okMsg = `Imported OpenAPI specification with ${(specResult.endpoints || []).length} endpoint(s) (spec-only, no invented source links).`;
        setStatus({ type: "success", message: okMsg });
        toast.success(okMsg);
        return;
      }

      if (mode === "github") {
        const res = await parseGithubRepo(
          githubUrl.trim(),
          githubRef.trim() || null,
          projectId,
          controller.signal,
          githubSubfolder.trim() || null
        );
        if (!res.ok) {
          if (res.aborted) return;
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
            const res = await uploadAndParseArchive(selectedFile, projectId, controller.signal);
            if (!res.ok) {
              if (res.aborted) return;
              throw new Error(res.error);
            }
            extractedData = res.result;
          } else {
            const res = await parseCodeSnippet(code, "snippet.py", projectId, controller.signal);
            if (!res.ok) {
              if (res.aborted) return;
              throw new Error(res.error);
            }
            extractedData = res.result;
          }
        }

        let finalEndpoints = extractedData.endpoints || [];
        if (autoEnrich && finalEndpoints.length > 0) {
          if (request !== requestId.current) return;
          setProgressStage("enriching");
          setEnrichProgress({ completed: 0, total: finalEndpoints.length });
          const enrichRes = await bulkEnrichEndpoints({
            endpoints: finalEndpoints,
            enrichFn: enrichEndpointDocs,
            concurrency: 2,
            signal: controller.signal,
            onProgress: ({ completed, total }) => setEnrichProgress({ completed, total }),
          });
          finalEndpoints = enrichRes.updatedEndpoints;
          setEnrichProgress(null);
        }

        if (request !== requestId.current) return;
        setProgressStage("finalizing");

        const mergedDiagnostics = [
          ...(extractedData.diagnostics || []),
          ...(extractedData.warnings || []).map((warning) =>
            typeof warning === "string" ? { severity: "warning", message: warning } : warning
          ),
        ];

        const saved = onParseSuccess?.({
          origin,
          projectId,
          ref: mode === "github" ? githubRef.trim() : null,
          subfolder: mode === "github" ? (githubSubfolder.trim() || null) : null,
          endpoints: finalEndpoints,
          openApiSpec: null,
          fingerprint: extractedData.source_fingerprint,
          schemas: extractedData.schemas || {},
          diagnostics: mergedDiagnostics,
          orphanedOverlayKeys: extractedData.orphaned_overlay_keys || [],
          metrics: {
            engine: "SpecCraft Multi-Framework Analyzer",
            filesScanned: extractedData.files_scanned,
            totalLoc: extractedData.total_loc,
            durationMs: extractedData.parse_duration_ms,
          },
        });

        if (saved && !saved.ok) throw new Error(saved.error);

        setEndpoints(finalEndpoints);
        setSchemaCount(Object.keys(extractedData.schemas || {}).length);
        setDiagnostics(mergedDiagnostics);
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
        const localRes = parseRouteCode(code);
        if (localRes.error) {
          throw new Error(localRes.error);
        }

        let finalEndpoints = localRes.endpoints;
        if (autoEnrich && finalEndpoints.length > 0) {
          setProgressStage("enriching");
          const enrichRes = await bulkEnrichEndpoints({
            endpoints: finalEndpoints,
            concurrency: 2,
            signal: controller.signal,
          });
          finalEndpoints = enrichRes.updatedEndpoints;
        }

        if (request !== requestId.current) return;
        const fallbackDiagnostics = [
          {
            severity: "warning",
            code: "LOCAL_REGEX_FALLBACK",
            message: "Limited local regex analysis; schemas and unsupported constructs may be missing.",
          },
        ];

        const saved = onParseSuccess?.({
          ...localRes,
          endpoints: finalEndpoints,
          origin,
          projectId,
          metrics: {
            engine: "Client-side Regex Fallback",
            filesScanned: 1,
            totalLoc: code.split("\n").length,
            durationMs: localRes.parseTimeMs,
          },
          diagnostics: fallbackDiagnostics,
        });
        if (saved && !saved.ok) throw new Error(saved.error);

        setEndpoints(finalEndpoints);
        setSchemaCount(0);
        setDiagnostics(fallbackDiagnostics);
        setMetrics({
          filesScanned: 1,
          totalLoc: code.split("\n").length,
          durationMs: localRes.parseTimeMs,
          engine: "Client-side Regex Fallback",
        });

        setStatus({
          type: "warning",
          message: `Backend API offline. Extracted ${finalEndpoints.length} route(s) via limited client fallback in ${localRes.parseTimeMs} ms.`,
        });
      }
    } catch (err) {
      if (request !== requestId.current) return;
      setStatus({
        type: "danger",
        message: err.message || "Failed to extract routes.",
      });
    } finally {
      if (request === requestId.current) {
        setIsLoading(false);
        setProgressStage(null);
      }
    }
  }

  return (
    <div>
      {/* Studio Page Header */}
      <div className="sc-page-header">
        <div>
          <h1 className="sc-page-title">Import API Project</h1>
          <p className="sc-page-subtitle">
            Import a public GitHub repository, upload a project archive, or paste FastAPI, Flask, or Express.js routes to extract your API contract.
          </p>
        </div>

        <div className="d-flex align-items-center gap-2 flex-wrap">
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
        {/* Segmented Mode Control + Labeled Sample Trigger */}
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
          <div className="sc-segmented" role="tablist" aria-label="Import source">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "github"}
              className={`sc-segmented-btn ${mode === "github" ? "active" : ""}`}
              onClick={() => {
                setMode("github");
                setFieldErrors({});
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
                setFieldErrors({});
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
                setFieldErrors({});
                setStatus(null);
              }}
            >
              <Code2 size={14} aria-hidden="true" />
              <span>Direct Code Editor</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "openapi"}
              className={`sc-segmented-btn ${mode === "openapi" ? "active" : ""}`}
              onClick={() => {
                setMode("openapi");
                setFieldErrors({});
                setStatus(null);
              }}
            >
              <FileText size={14} aria-hidden="true" />
              <span>OpenAPI Spec / URL</span>
            </button>
          </div>

          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={handleLoadSample}
            title="Load illustrative FastAPI Shop API sample"
          >
            <FlaskConical size={13} aria-hidden="true" />
            <span>Load Sample (Demo)</span>
          </button>
        </div>

        {(hasActiveDraftOrSpec || endpoints.length > 0) && (
          <div className="alert alert-secondary py-2 px-3 small mb-3 d-flex align-items-center gap-2">
            <Info size={14} className="flex-shrink-0 text-primary" aria-hidden="true" />
            <span>
              An active project is loaded. Re-importing the same source preserves your specification as stale for review; importing a new source asks before replacing.
            </span>
          </div>
        )}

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
                    className={`form-control font-monospace ${fieldErrors.githubUrl ? "is-invalid" : ""}`}
                    placeholder="https://github.com/owner/fastapi-service"
                    value={githubUrl}
                    onChange={(e) => {
                      setGithubUrl(e.target.value);
                      if (fieldErrors.githubUrl) setFieldErrors((p) => ({ ...p, githubUrl: undefined }));
                    }}
                    aria-invalid={Boolean(fieldErrors.githubUrl)}
                    aria-describedby="github-repo-help"
                  />
                  {fieldErrors.githubUrl && (
                    <div className="invalid-feedback d-block">{fieldErrors.githubUrl}</div>
                  )}
                </div>
                <div className="col-12 col-md-4">
                  <label htmlFor="github-ref-input" className="form-label">
                    Branch / Tag (Optional)
                  </label>
                  <input
                    id="github-ref-input"
                    type="text"
                    className={`form-control font-monospace ${fieldErrors.githubRef ? "is-invalid" : ""}`}
                    placeholder="main"
                    value={githubRef}
                    onChange={(e) => {
                      setGithubRef(e.target.value);
                      if (fieldErrors.githubRef) setFieldErrors((p) => ({ ...p, githubRef: undefined }));
                    }}
                    aria-invalid={Boolean(fieldErrors.githubRef)}
                  />
                  {fieldErrors.githubRef && (
                    <div className="invalid-feedback d-block">{fieldErrors.githubRef}</div>
                  )}
                </div>
                <div className="col-12">
                  <label htmlFor="github-subfolder-input" className="form-label">
                    Subfolder (Optional)
                  </label>
                  <input
                    id="github-subfolder-input"
                    type="text"
                    className={`form-control font-monospace ${fieldErrors.githubSubfolder ? "is-invalid" : ""}`}
                    placeholder="services/orders-api"
                    value={githubSubfolder}
                    onChange={(e) => {
                      setGithubSubfolder(e.target.value);
                      if (fieldErrors.githubSubfolder) setFieldErrors((p) => ({ ...p, githubSubfolder: undefined }));
                    }}
                    aria-invalid={Boolean(fieldErrors.githubSubfolder)}
                  />
                  {fieldErrors.githubSubfolder && (
                    <div className="invalid-feedback d-block">{fieldErrors.githubSubfolder}</div>
                  )}
                </div>
              </div>
              <div id="github-repo-help" className="form-text small mt-2">
                Supported frameworks: <strong>FastAPI</strong>, <strong>Flask</strong>, and <strong>Express.js</strong>. Analyzed statically without executing code (up to 10 MB). Leave Branch / Tag blank for the repository default branch.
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
                  aria-invalid={Boolean(fieldErrors.file)}
                />
                <div className="small text-muted">
                  Supported: <code>.zip</code> project archive or single <code>.py</code> / <code>.js</code> / <code>.ts</code> file (max 10 MB). Analyzed statically &mdash; never executed.
                </div>
                {fieldErrors.file && (
                  <div className="mt-2 small text-danger fw-semibold">{fieldErrors.file}</div>
                )}
                {selectedFile && !fieldErrors.file && (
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
              <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                <div className="d-flex align-items-center gap-2">
                  <label htmlFor="route-code-input" className="form-label mb-0">
                    Route Code Snippet (FastAPI / Flask / Express.js)
                  </label>
                  {code === SAMPLE_FASTAPI_CODE && (
                    <span className="badge bg-info-subtle text-info border border-info-subtle" style={{ fontSize: "10.5px" }}>
                      Demo Sample
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  onClick={() => {
                    setCode(SAMPLE_FASTAPI_CODE);
                    setFieldErrors({});
                  }}
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>Reset Sample</span>
                </button>
              </div>
              <textarea
                id="route-code-input"
                className={`form-control font-monospace sc-code-surface ${fieldErrors.code ? "is-invalid" : ""}`}
                rows={11}
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  if (fieldErrors.code) setFieldErrors((p) => ({ ...p, code: undefined }));
                }}
                placeholder="from fastapi import FastAPI..."
                spellCheck={false}
                aria-invalid={Boolean(fieldErrors.code)}
              />
              {fieldErrors.code && (
                <div className="invalid-feedback d-block">{fieldErrors.code}</div>
              )}
            </div>
          )}

          {/* OpenAPI Spec / URL Mode */}
          {mode === "openapi" && (
            <div className="mb-3">
              <div className="row g-3 mb-3">
                <div className="col-12 col-md-7">
                  <label htmlFor="openapi-url-input" className="form-label">
                    Public OpenAPI JSON / YAML URL
                  </label>
                  <input
                    id="openapi-url-input"
                    type="url"
                    className={`form-control font-monospace ${fieldErrors.openapi ? "is-invalid" : ""}`}
                    placeholder="https://petstore3.swagger.io/api/v3/openapi.json"
                    value={specUrl}
                    onChange={(e) => {
                      setSpecUrl(e.target.value);
                      if (fieldErrors.openapi) setFieldErrors((p) => ({ ...p, openapi: undefined }));
                    }}
                    aria-invalid={Boolean(fieldErrors.openapi)}
                  />
                </div>
                <div className="col-12 col-md-5">
                  <label htmlFor="openapi-file-input" className="form-label">
                    Or Upload OpenAPI File (.json / .yaml / .yml)
                  </label>
                  <input
                    id="openapi-file-input"
                    type="file"
                    accept=".json,.yaml,.yml"
                    className="form-control"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      setSpecFile(file);
                      if (fieldErrors.openapi) setFieldErrors((p) => ({ ...p, openapi: undefined }));
                    }}
                  />
                </div>
              </div>
              <label htmlFor="openapi-paste-input" className="form-label">
                Or Paste OpenAPI 3.x JSON / YAML
              </label>
              <textarea
                id="openapi-paste-input"
                className={`form-control font-monospace sc-code-surface ${fieldErrors.openapi ? "is-invalid" : ""}`}
                rows={9}
                value={specText}
                onChange={(e) => {
                  setSpecText(e.target.value);
                  if (fieldErrors.openapi) setFieldErrors((p) => ({ ...p, openapi: undefined }));
                }}
                placeholder='{"openapi": "3.0.3", "info": {"title": "Orders API", "version": "1.0.0"}, "paths": {}}'
                spellCheck={false}
              />
              {fieldErrors.openapi && (
                <div className="invalid-feedback d-block">{fieldErrors.openapi}</div>
              )}
              <div className="form-text small mt-2">
                Creates a <strong>spec-only</strong> project without inventing source file links or AST facts. Public URLs are SSRF-checked on the backend. Postman collections are unsupported (export as OpenAPI 3.0 JSON/YAML first).
              </div>
            </div>
          )}

          {/* Action Bar + Optional AI Enrichment */}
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
                className="form-check-label small fw-medium text-secondary d-inline-flex align-items-center gap-1 flex-wrap"
              >
                <Sparkles size={13} className="text-primary" aria-hidden="true" />
                <span>Auto-Enrich Docs with AI after extraction (Optional)</span>
                <span className="badge bg-secondary border ms-1" style={{ fontSize: "10px" }}>
                  AI-drafted (Review)
                </span>
              </label>
            </div>

            <div className="d-flex align-items-center gap-2 flex-wrap">
              {isLoading && (
                <button
                  type="button"
                  className="btn btn-outline-danger px-3 py-2"
                  onClick={handleCancelImport}
                >
                  <X size={14} aria-hidden="true" />
                  <span>Cancel</span>
                </button>
              )}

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
                      ? mode === "openapi"
                        ? "Importing OpenAPI Spec..."
                        : "Running AST Extraction..."
                      : mode === "openapi"
                        ? "Import OpenAPI Spec"
                        : "Run AST Extraction"}
                </span>
              </button>
            </div>
          </div>
        </form>

        {/* Genuine Observable Progress Indicator */}
        {isLoading && progressStage && (
          <div className="sc-import-progress mt-3" role="status" aria-live="polite">
            <span className={`sc-progress-step ${progressStage === "fetching" ? "active" : "done"}`}>
              <span className="spinner-border spinner-border-sm" style={{ width: "11px", height: "11px", borderWidth: "1.5px" }} aria-hidden="true" />
              <span>{mode === "github" ? "Fetching & parsing repository" : mode === "file" ? "Uploading & parsing archive" : "Parsing route source"}</span>
            </span>
            {autoEnrich && (
              <>
                <span className="text-muted" aria-hidden="true">→</span>
                <span className={`sc-progress-step ${progressStage === "enriching" ? "active" : progressStage === "finalizing" ? "done" : ""}`}>
                  <span>{enrichProgress ? `AI enrichment (${enrichProgress.completed}/${enrichProgress.total})` : "Optional AI enrichment"}</span>
                </span>
              </>
            )}
          </div>
        )}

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
                <div className="sc-metric-label justify-content-center">Schemas</div>
                <div className="sc-metric-value">{schemaCount}</div>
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

        {/* Diagnostics & Warnings */}
        {diagnostics.length > 0 && (
          <div className="mt-4">
            <h2 className="h6 fw-bold text-warning mb-2 d-flex align-items-center gap-2">
              <AlertTriangle size={15} aria-hidden="true" />
              <span>Diagnostics &amp; Warnings ({diagnostics.length})</span>
            </h2>
            <div className="list-group">
              {diagnostics.map((diag, idx) => (
                <div key={idx} className="list-group-item list-group-item-warning">
                  <div className="d-flex w-100 justify-content-between align-items-center flex-wrap gap-1">
                    <strong className="badge bg-warning font-monospace">{diag.code || "DIAGNOSTIC"}</strong>
                    <small className="text-muted sc-tabular-nums text-break">
                      {diag.file ? `${diag.file}:` : ""}Line {diag.line || "N/A"}
                    </small>
                  </div>
                  <p className="mb-1 mt-1 small text-break">{diag.message}</p>
                  {diag.hint && (
                    <small className="text-secondary d-block">Hint: {diag.hint}</small>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Discovered Routes Preview + Primary Explorer CTA */}
        {endpoints.length > 0 && (
          <section className="mt-4" aria-label="Extracted API routes">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
              <h2 className="h6 fw-bold mb-0 sc-tabular-nums">
                Discovered Routes ({endpoints.length})
              </h2>
              <div className="d-flex align-items-center gap-2">
                <span className="badge bg-success-subtle text-success border border-success-subtle py-1 px-2">
                  Ready for Review
                </span>
                {onNavigate && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => onNavigate("overview")}
                  >
                    <span>Open Project Overview</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
            <ul className="list-group">
              {endpoints.map((ep, idx) => (
                <li
                  key={`${ep.method}-${ep.path}-${idx}`}
                  className="list-group-item d-flex flex-wrap align-items-center justify-content-between gap-2 font-monospace route-row"
                >
                  <div className="d-flex align-items-center gap-2 min-width-0" style={{ maxWidth: "100%" }}>
                    <span className={`badge flex-shrink-0 ${getMethodBadgeClass(ep.method)}`}>
                      {(ep.method || "").toUpperCase()}
                    </span>
                    <span className="fw-semibold text-break small">{ep.path}</span>
                  </div>
                  <div className="d-flex flex-wrap align-items-center gap-2 min-width-0" style={{ maxWidth: "100%" }}>
                    {ep._aiDrafted && (
                      <span className="badge bg-info-subtle text-info border border-info-subtle small">
                        AI-drafted (Review)
                      </span>
                    )}
                    {ep.operation_id && (
                      <span className="badge bg-secondary border font-monospace small text-truncate" style={{ maxWidth: "200px" }}>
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

      {/* Sleek 1-Line 3-Step Workflow Strip */}
      <div className="sc-ai-strip" aria-label="SpecCraft AI Workflow">
        <span className="sc-ai-strip-step">
          <span className="sc-ai-strip-num" aria-hidden="true">1</span>
          <span>Static AST Extraction</span>
        </span>
        <ArrowRight size={13} className="text-muted d-none d-sm-inline" aria-hidden="true" />
        <span className="sc-ai-strip-step">
          <span className="sc-ai-strip-num" aria-hidden="true">2</span>
          <span>API Explorer &amp; Specification</span>
        </span>
        <ArrowRight size={13} className="text-muted d-none d-sm-inline" aria-hidden="true" />
        <span className="sc-ai-strip-step">
          <span className="sc-ai-strip-num" aria-hidden="true">3</span>
          <span>Change Review &amp; Export</span>
        </span>
      </div>
    </div>
  );
}
