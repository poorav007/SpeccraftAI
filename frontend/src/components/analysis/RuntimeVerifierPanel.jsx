import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Play, ShieldAlert, Sparkles } from "lucide-react";
import {
  redactEvidencePreview,
  validateRuntimeRequest,
  validateRuntimeResponse,
} from "../../utils/contractVerifier.js";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Controlled Runtime Contract Verification Runner (Task 4.4).
 * Never auto-sends requests; requires explicit confirmation for mutations;
 * keeps auth headers in memory only and reports matched/mismatched/inconclusive verdicts.
 */
export default function RuntimeVerifierPanel({
  endpoint,
  spec = null,
  specRevision = 1,
  onAskAi,
}) {
  const defaultBaseUrl = spec?.servers?.[0]?.url || "http://localhost:8000";
  const [baseUrl, setBaseUrl] = useState(defaultBaseUrl);
  const [envLabel, setEnvLabel] = useState("local");
  const [mode, setMode] = useState("live"); // "live" | "manual"
  const [manualStatus, setManualStatus] = useState("200");
  const [manualContentType, setManualContentType] = useState("application/json");
  const [manualBodyText, setManualBodyText] = useState("{}");
  const [paramValues, setParamValues] = useState({});
  const [requestBodyText, setRequestBodyText] = useState("{}");
  const [authHeader, setAuthHeader] = useState("");
  const [pendingConfirm, setPendingConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [runResult, setRunResult] = useState(null);

  useEffect(() => {
    setRunResult((prev) =>
      prev && prev.specRevision !== specRevision ? { ...prev, stale: true } : prev
    );
  }, [spec, specRevision]);

  const methodUpper = String(endpoint?.method || "GET").toUpperCase();
  const isMutation = MUTATING_METHODS.has(methodUpper);
  const parameters = Array.isArray(endpoint?.parameters) ? endpoint.parameters : [];

  const resolvedUrl = useMemo(() => {
    const cleanBase = String(baseUrl || "").trim().replace(/\/+$/, "");
    let pathPart = String(endpoint?.path || "/");
    const queryEntries = [];
    for (const p of parameters) {
      const val = paramValues[p.name] ?? "";
      const loc = p.location || p.in || "query";
      if (loc === "path" && val) {
        pathPart = pathPart.replace(`{${p.name}}`, encodeURIComponent(val));
      } else if (loc === "query" && val !== "") {
        queryEntries.push([p.name, val]);
      }
    }
    const qs = queryEntries.length > 0 ? `?${new URLSearchParams(queryEntries).toString()}` : "";
    return `${cleanBase}${pathPart}${qs}`;
  }, [baseUrl, endpoint?.path, parameters, paramValues]);

  async function executeRequest() {
    setPendingConfirm(false);
    let parsedUrl;
    try {
      parsedUrl = new URL(resolvedUrl);
      if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
        throw new Error("Only http:// and https:// targets are allowed.");
      }
    } catch (err) {
      setRunResult({
        networkError: err.message || "Invalid target URL.",
      });
      return;
    }

    const reqCheck = validateRuntimeRequest({ endpoint, spec, requestBodyText });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const startedAt = performance.now();
    setLoading(true);
    setRunResult(null);

    try {
      const headers = { Accept: "application/json" };
      if (authHeader.trim()) {
        headers.Authorization = authHeader.trim();
      }
      const init = {
        method: methodUpper,
        headers,
        signal: controller.signal,
      };
      if (["POST", "PUT", "PATCH"].includes(methodUpper) && requestBodyText.trim()) {
        headers["Content-Type"] = "application/json";
        init.body = requestBodyText;
      }

      const res = await fetch(parsedUrl.toString(), init);
      const elapsedMs = Math.round(performance.now() - startedAt);
      const contentType = res.headers.get("content-type") || "";
      const bodyText = await res.text();
      const verdict = validateRuntimeResponse({
        endpoint,
        spec,
        status: res.status,
        contentType,
        bodyText,
      });
      setRunResult({
        mode: "live",
        envLabel: envLabel.trim() || "local",
        specRevision,
        stale: false,
        status: res.status,
        elapsedMs,
        contentType,
        requestWarnings: reqCheck.mismatches,
        bodyPreview: redactEvidencePreview(bodyText, 1000),
        verdict,
      });
    } catch (err) {
      const elapsedMs = Math.round(performance.now() - startedAt);
      setRunResult({
        elapsedMs,
        networkError:
          err?.name === "AbortError"
            ? "Request timed out after 15s."
            : `${err?.message || "Network or CORS error"} — browser blocked cross-origin access or server unreachable.`,
      });
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  }

  function handleRunManualCheck() {
    const verdict = validateRuntimeResponse({
      endpoint,
      spec,
      status: Number(manualStatus) || 200,
      contentType: manualContentType,
      bodyText: manualBodyText,
    });
    setRunResult({
      mode: "manual",
      envLabel: envLabel.trim() || "manual",
      specRevision,
      stale: false,
      status: Number(manualStatus) || 200,
      elapsedMs: 0,
      contentType: manualContentType,
      requestWarnings: [],
      bodyPreview: redactEvidencePreview(manualBodyText, 1000),
      verdict,
    });
  }

  function handleSendClick() {
    if (isMutation && !pendingConfirm) {
      setPendingConfirm(true);
      return;
    }
    void executeRequest();
  }

  return (
    <div className="d-flex flex-column gap-3 small">
      <div className="p-3 rounded border" style={{ background: "var(--sc-elevated)" }}>
        <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
          <div className="fw-semibold">Contract Verification (rev {specRevision})</div>
          <div className="sc-segmented" role="group" aria-label="Verification mode">
            <button
              type="button"
              className={`sc-segmented-btn ${mode === "live" ? "active" : ""}`}
              style={{ minHeight: "24px", padding: "2px 8px", fontSize: "11px" }}
              onClick={() => setMode("live")}
            >
              Live HTTP
            </button>
            <button
              type="button"
              className={`sc-segmented-btn ${mode === "manual" ? "active" : ""}`}
              style={{ minHeight: "24px", padding: "2px 8px", fontSize: "11px" }}
              onClick={() => setMode("manual")}
            >
              Manual Response
            </button>
          </div>
        </div>

        <div className="row g-2 mb-2">
          <div className="col-12 col-md-5">
            <label htmlFor="verifier-base-url" className="form-label mb-1">
              Target Base URL
            </label>
            <input
              id="verifier-base-url"
              type="url"
              className="form-control form-control-sm font-monospace"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="http://localhost:8000"
            />
          </div>
          <div className="col-6 col-md-2">
            <label htmlFor="verifier-env-label" className="form-label mb-1">
              Environment
            </label>
            <input
              id="verifier-env-label"
              type="text"
              className="form-control form-control-sm"
              value={envLabel}
              onChange={(e) => setEnvLabel(e.target.value)}
              placeholder="local"
            />
          </div>
          <div className="col-6 col-md-5">
            <label htmlFor="verifier-auth" className="form-label mb-1">
              Authorization Header (Not Persisted)
            </label>
            <input
              id="verifier-auth"
              type="password"
              autoComplete="off"
              className="form-control form-control-sm font-monospace"
              value={authHeader}
              onChange={(e) => setAuthHeader(e.target.value)}
              placeholder="Bearer ..."
            />
          </div>
        </div>

        {mode === "manual" && (
          <div className="row g-2 mb-2">
            <div className="col-4 col-md-3">
              <label htmlFor="manual-status" className="form-label mb-1">Status</label>
              <input id="manual-status" type="number" className="form-control form-control-sm" value={manualStatus} onChange={(e) => setManualStatus(e.target.value)} />
            </div>
            <div className="col-8 col-md-9">
              <label htmlFor="manual-ctype" className="form-label mb-1">Content-Type</label>
              <input id="manual-ctype" type="text" className="form-control form-control-sm font-monospace" value={manualContentType} onChange={(e) => setManualContentType(e.target.value)} />
            </div>
            <div className="col-12">
              <label htmlFor="manual-body" className="form-label mb-1">Captured Response Body</label>
              <textarea id="manual-body" rows={3} className="form-control form-control-sm font-monospace" value={manualBodyText} onChange={(e) => setManualBodyText(e.target.value)} />
            </div>
            <div className="col-12">
              <button type="button" className="btn btn-sm btn-primary" onClick={handleRunManualCheck}>
                Validate Manual Response
              </button>
            </div>
          </div>
        )}

        {parameters.length > 0 && (
          <div className="row g-2 mb-2">
            {parameters.map((p) => (
              <div key={`${p.name}-${p.location || p.in}`} className="col-6 col-md-4">
                <label className="form-label mb-1">
                  <code>{p.name}</code> ({p.location || p.in || "query"})
                </label>
                <input
                  type="text"
                  className="form-control form-control-sm font-monospace"
                  value={paramValues[p.name] || ""}
                  onChange={(e) => setParamValues((prev) => ({ ...prev, [p.name]: e.target.value }))}
                  placeholder={p.required ? "required" : "optional"}
                />
              </div>
            ))}
          </div>
        )}

        {["POST", "PUT", "PATCH"].includes(methodUpper) && (
          <div className="mb-2">
            <label htmlFor="verifier-body" className="form-label mb-1">
              Request JSON Body
            </label>
            <textarea
              id="verifier-body"
              rows={3}
              className="form-control form-control-sm font-monospace"
              value={requestBodyText}
              onChange={(e) => setRequestBodyText(e.target.value)}
            />
          </div>
        )}

        <div className="text-muted mb-2 font-monospace text-break" style={{ fontSize: "11px" }}>
          Resolved Target: <strong>{methodUpper}</strong> {resolvedUrl}
        </div>

        {mode === "live" && (pendingConfirm ? (
          <div className="alert alert-warning py-2 px-3 mb-0 d-flex flex-wrap justify-content-between align-items-center gap-2">
            <span className="d-inline-flex align-items-center gap-1">
              <ShieldAlert size={14} aria-hidden="true" />
              <span>
                Confirm mutating <strong>{methodUpper}</strong> request to <code>{resolvedUrl}</code>?
              </span>
            </span>
            <div className="d-flex gap-2">
              <button type="button" className="btn btn-sm btn-danger" onClick={executeRequest}>
                Confirm &amp; Send
              </button>
              <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setPendingConfirm(false)}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-sm btn-primary d-inline-flex align-items-center gap-1"
            onClick={handleSendClick}
            disabled={loading}
          >
            <Play size={12} aria-hidden="true" />
            <span>{loading ? "Sending..." : "Send Test Request"}</span>
          </button>
        ))}
      </div>

      {runResult && (
        <div className="p-3 rounded border" style={{ background: "var(--sc-elevated)" }}>
          {runResult.networkError ? (
            <div className="alert alert-danger py-2 px-3 mb-0">
              <strong>Network / CORS Error:</strong> {runResult.networkError}
            </div>
          ) : (
            <>
              <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                <div className="d-flex align-items-center gap-2">
                  <span
                    className={`badge d-inline-flex align-items-center gap-1 ${
                      runResult.verdict.verdict === "matched"
                        ? "bg-success-subtle text-success border border-success-subtle"
                        : runResult.verdict.verdict === "inconclusive"
                          ? "bg-warning-subtle text-warning-emphasis border border-warning-subtle"
                          : "bg-danger-subtle text-danger border border-danger-subtle"
                    }`}
                  >
                    {runResult.verdict.verdict === "matched" ? (
                      <CheckCircle2 size={11} aria-hidden="true" />
                    ) : (
                      <AlertTriangle size={11} aria-hidden="true" />
                    )}
                    <span className="text-uppercase">{runResult.verdict.verdict.replace("_", " ")}</span>
                  </span>
                  <code className="sc-tabular-nums">HTTP {runResult.status}</code>
                  <span className="badge bg-secondary-subtle text-secondary border">
                    {runResult.mode === "manual" ? "Manual" : "Live"} · {runResult.envLabel} · rev {runResult.specRevision}
                  </span>
                  {runResult.stale && (
                    <span className="badge bg-warning-subtle text-warning-emphasis border">Stale (spec changed)</span>
                  )}
                  <span className="text-muted sc-tabular-nums">{runResult.elapsedMs} ms</span>
                </div>
                {onAskAi && (runResult.verdict.verdict === "mismatched" || runResult.verdict.verdict === "undocumented_status") && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-primary py-0 px-2"
                    onClick={() =>
                      onAskAi(
                        endpoint,
                        `Explain this runtime contract mismatch on ${methodUpper} ${endpoint?.path}: ${runResult.verdict.summary} (${(runResult.verdict.mismatches || []).join("; ")})`
                      )
                    }
                  >
                    <Sparkles size={11} aria-hidden="true" />
                    <span className="ms-1">Ask AI about mismatch</span>
                  </button>
                )}
              </div>

              {runResult.requestWarnings?.length > 0 && (
                <div className="alert alert-warning py-1 px-2 mb-2">
                  Request payload warnings: {runResult.requestWarnings.join("; ")}
                </div>
              )}

              <div className="mb-2 fw-medium">{runResult.verdict.summary}</div>

              {runResult.verdict.mismatches?.length > 0 && (
                <ul className="text-danger mb-2 ps-3">
                  {runResult.verdict.mismatches.map((m, idx) => (
                    <li key={idx}><code>{m}</code></li>
                  ))}
                </ul>
              )}

              {runResult.verdict.inconclusiveNotes?.length > 0 && (
                <ul className="text-warning-emphasis mb-2 ps-3">
                  {runResult.verdict.inconclusiveNotes.map((n, idx) => (
                    <li key={idx}>{n}</li>
                  ))}
                </ul>
              )}

              <pre
                className="mb-0 p-2 rounded sc-code-surface font-monospace"
                style={{ maxHeight: "180px", overflow: "auto", fontSize: "11.5px" }}
              >
                {runResult.bodyPreview || "<empty response body>"}
              </pre>
            </>
          )}
        </div>
      )}
    </div>
  );
}
