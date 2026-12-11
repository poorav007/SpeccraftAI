/**
 * SpecCraft AI Frontend API Client
 *
 * Handles HTTP communication with the Python FastAPI backend (/api/*).
 * Includes timeout handling and graceful offline fallback detection.
 */

import { readByokConfig } from "../utils/aiHelpers.js";

const PROD_RENDER_API_URL = "https://speccraftai.onrender.com/api";

function buildAiHeaders() {
  const headers = { "Content-Type": "application/json" };
  const byok = readByokConfig();
  if (byok.provider && byok.provider !== "server") {
    headers["X-SpecCraft-AI-Provider"] = byok.provider;
  }
  if (["gemini", "openai"].includes(byok.provider) && byok.apiKey) {
    headers["X-SpecCraft-AI-Key"] = byok.apiKey;
  }
  if (byok.ollamaUrl) {
    headers["X-SpecCraft-Ollama-Url"] = byok.ollamaUrl;
  }
  return headers;
}

/**
 * Normalize VITE_API_BASE_URL so hosts with or without https:// or /api suffix resolve cleanly.
 * When unset in a deployed browser (non-localhost), automatically defaults to the Render backend.
 */
export function normalizeApiBaseUrl(
  rawUrl,
  runtimeHostname = typeof window !== "undefined" ? window.location?.hostname : ""
) {
  const raw = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!raw) {
    const host = String(runtimeHostname || "").toLowerCase();
    const isLocal = !host || host === "localhost" || host === "127.0.0.1";
    return isLocal ? "http://localhost:8000/api" : PROD_RENDER_API_URL;
  }
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withScheme.endsWith("/api") ? withScheme : `${withScheme}/api`;
}

export const API_BASE_URL = normalizeApiBaseUrl(import.meta.env?.VITE_API_BASE_URL);

const DEFAULT_TIMEOUT_MS = 15000;

function sleepWithAbort(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      resolve();
    }
    if (signal?.aborted) {
      clearTimeout(timer);
      resolve();
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Helper to execute a fetch request with an AbortController timeout.
 */
async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  const externalSignal = options.signal;

  function onExternalAbort() {
    controller.abort();
  }
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    clearTimeout(id);
    return response;
  } catch (err) {
    clearTimeout(id);
    if (err.name === "AbortError") {
      if (externalSignal?.aborted) {
        const abortErr = new Error("Request aborted.");
        abortErr.name = "AbortError";
        throw abortErr;
      }
      throw new Error(`Request timed out after ${timeoutMs}ms.`);
    }
    throw err;
  } finally {
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

/**
 * Checks if the backend FastAPI service is running and healthy.
 * Supports optional Render free-tier cold-start retry with waking callback.
 *
 * @param {object} [options]
 * @param {boolean} [options.retryOnColdStart=false]
 * @param {Function} [options.onWaking]
 * @returns {Promise<{ ok: boolean, data?: object, error?: string, wakingAttempted?: boolean }>}
 */
export async function checkBackendHealth({
  retryOnColdStart = false,
  onWaking,
  signal,
  maxWaitMs = 50000,
  pollIntervalMs = 4000,
  retryTimeoutMs = 15000,
} = {}) {
  const coldStartStatuses = new Set([502, 503, 504]);
  let lastError = "Backend server unreachable.";

  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/health`, { method: "GET", signal }, 3500);
    if (res.ok) {
      const data = await res.json();
      return { ok: true, data };
    }
    lastError = `Health check failed with status ${res.status}`;
    if (!retryOnColdStart || !coldStartStatuses.has(res.status)) {
      return { ok: false, error: lastError };
    }
  } catch (err) {
    if (err.name === "AbortError" && signal?.aborted) {
      return { ok: false, aborted: true, error: "Health check aborted." };
    }
    lastError = err.message || "Backend server unreachable.";
    if (!retryOnColdStart) {
      return { ok: false, error: lastError };
    }
  }

  onWaking?.();
  const deadline = Date.now() + maxWaitMs;

  while (!signal?.aborted) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) break;

    try {
      const wakeRes = await fetchWithTimeout(
        `${API_BASE_URL}/health`,
        { method: "GET", signal },
        Math.min(retryTimeoutMs, Math.max(1000, remainingMs))
      );
      if (wakeRes.ok) {
        return { ok: true, data: await wakeRes.json(), wakingAttempted: true };
      }
      lastError = `Health check failed with status ${wakeRes.status}`;
    } catch (wakeErr) {
      if (wakeErr.name === "AbortError" && signal?.aborted) {
        return { ok: false, aborted: true, wakingAttempted: true, error: "Health check aborted." };
      }
      lastError = wakeErr.message || "Backend server unreachable.";
    }

    const waitRemaining = deadline - Date.now();
    if (waitRemaining <= 0) break;
    await sleepWithAbort(Math.min(pollIntervalMs, waitRemaining), signal);
  }

  return {
    ok: false,
    wakingAttempted: true,
    error: lastError,
  };
}

/**
 * Statically parses a raw code string using the backend AST extractor.
 *
 * @param {string} code - Python/FastAPI code string.
 * @param {string} [filename='main.py'] - Virtual filename.
 * @returns {Promise<{ ok: boolean, result?: object, error?: string }>}
 */
export async function parseCodeSnippet(code, filename = "main.py", projectId = null, signal = null) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/parse/json`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, filename, ...(projectId ? { project_id: projectId } : {}) }),
      signal,
    });

    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `Server returned error (${res.status})` };
    }
    return { ok: true, result: body };
  } catch (err) {
    if (err.name === "AbortError" && signal?.aborted) {
      return { ok: false, aborted: true, error: "Import cancelled." };
    }
    return { ok: false, error: err.message || "Failed to communicate with backend parser." };
  }
}

/**
 * Safely uploads a .zip project archive or .py file for static AST extraction.
 *
 * @param {File} file - Browser File object.
 * @returns {Promise<{ ok: boolean, result?: object, error?: string }>}
 */
export async function uploadAndParseArchive(file, projectId = null, signal = null) {
  try {
    const formData = new FormData();
    formData.append("file", file, file.name);
    if (projectId) formData.append("project_id", projectId);

    const res = await fetchWithTimeout(`${API_BASE_URL}/parse`, {
      method: "POST",
      body: formData,
      signal,
    }, 45000);

    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `Server returned error (${res.status})` };
    }
    return { ok: true, result: body };
  } catch (err) {
    if (err.name === "AbortError" && signal?.aborted) {
      return { ok: false, aborted: true, error: "Import cancelled." };
    }
    return { ok: false, error: err.message || "Failed to upload project archive to backend." };
  }
}

/**
 * Generates an OpenAPI 3.0.3 specification from extraction results or code.
 *
 * @param {object} payload - { extraction_result?, code?, title?, version?, format? }
 * @returns {Promise<{ ok: boolean, spec?: object|string, format?: string, error?: string }>}
 */
export async function generateOpenApiSpec(payload) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `Generation failed (${res.status})` };
    }
    return { ok: true, spec: body.spec, format: body.format };
  } catch (err) {
    return { ok: false, error: err.message || "Failed to generate OpenAPI specification." };
  }
}

/**
 * Validates an OpenAPI 3.0 specification using backend schema integrity validator.
 *
 * @param {object|string} spec - OpenAPI specification dictionary or string.
 * @returns {Promise<{ ok: boolean, report?: object, error?: string }>}
 */
export async function validateOpenApiSpec(spec) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spec }),
    });

    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `Validation request failed (${res.status})` };
    }
    return { ok: true, report: body };
  } catch (err) {
    return { ok: false, error: err.message || "Failed to connect to validation service." };
  }
}

export async function parseSpecification(text, format) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/spec/parse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, format }),
    });
    const body = await res.json();
    return res.ok ? { ok: true, ...body } : { ok: false, error: body.detail || "Invalid specification." };
  } catch {
    return { ok: false, error: "Validation service unavailable. Draft retained; retry when connected." };
  }
}

/**
 * Compares two OpenAPI 3.0 specifications and returns structural differences.
 *
 * @param {object|string} baselineSpec - Baseline specification S1.
 * @param {object|string} targetSpec - Target specification S2.
 * @returns {Promise<{ ok: boolean, report?: object, error?: string }>}
 */
export async function compareOpenApiSpecs(baselineSpec, targetSpec) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/diff`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseline_spec: baselineSpec, target_spec: targetSpec }),
    });

    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `Diff failed (${res.status})` };
    }
    return { ok: true, report: body };
  } catch (err) {
    return { ok: false, error: err.message || "Failed to compare specifications." };
  }
}

/**
 * Converts an OpenAPI 3.0 specification into a Postman Collection v2.1 JSON object.
 *
 * @param {object|string} spec - OpenAPI specification dictionary or string.
 * @returns {Promise<{ ok: boolean, collection?: object, error?: string }>}
 */
export async function exportPostmanCollection(spec) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/export/postman`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spec }),
    });

    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `Postman export failed (${res.status})` };
    }
    return { ok: true, collection: body };
  } catch (err) {
    return { ok: false, error: err.message || "Failed to export Postman collection." };
  }
}

/**
 * Converts an OpenAPI 3.0 specification into clean YAML via backend ExportManager.
 *
 * @param {object|string} spec - OpenAPI specification dictionary or string.
 * @returns {Promise<{ ok: boolean, yaml?: string, error?: string }>}
 */
export async function exportSpecYaml(spec) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/export/yaml`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spec }),
    });

    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `YAML export failed (${res.status})` };
    }
    return { ok: true, yaml: body.content };
  } catch (err) {
    return { ok: false, error: err.message || "Failed to serialize specification to YAML." };
  }
}

/**
 * Downloads a complete ZIP documentation bundle from the backend ExportManager.
 *
 * @param {object|string} spec - OpenAPI specification.
 * @param {object|null} [validationReport=null] - Optional validation report.
 * @returns {Promise<{ ok: boolean, blob?: Blob, error?: string }>}
 */
export async function exportBundleZip(spec, validationReport = null) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/export/bundle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spec, validation_report: validationReport }),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      return { ok: false, error: body.detail || `Bundle export failed (${res.status})` };
    }
    const blob = await res.blob();
    return { ok: true, blob };
  } catch (err) {
    return { ok: false, error: err.message || "Failed to download export bundle." };
  }
}

/**
 * Requests AI endpoint documentation proposal with optional AbortSignal.
 */
export async function enrichEndpointDocs(endpoint, { signal } = {}) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/ai/enrich-endpoint`, {
      method: "POST",
      headers: buildAiHeaders(),
      body: JSON.stringify({
        method: endpoint?.method || "get",
        path: endpoint?.path || "/",
        operation_id: endpoint?.operation_id || null,
        summary: endpoint?.summary || null,
        description: endpoint?.description || null,
        tags: endpoint?.tags || [],
        parameters: endpoint?.parameters || [],
        request_body: endpoint?.request_body || null,
      }),
      signal,
    });
    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `AI enrich failed (${res.status})` };
    }
    return { ok: true, proposal: body };
  } catch (err) {
    return { ok: false, aborted: err.name === "AbortError", error: err.message || "AI service unreachable." };
  }
}

/**
 * Requests plain-language explanation for a schema attribute or parameter.
 */
export async function explainSchemaField(fieldPayload, { signal } = {}) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/ai/explain-schema`, {
      method: "POST",
      headers: buildAiHeaders(),
      body: JSON.stringify(fieldPayload),
      signal,
    });
    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `AI explain failed (${res.status})` };
    }
    return { ok: true, explanation: body };
  } catch (err) {
    return { ok: false, aborted: err.name === "AbortError", error: err.message || "AI service unreachable." };
  }
}

/**
 * Contextual AI Assistant query (Tasks 3.1 / 3.2 / 3.5).
 */
export async function queryAiAssistant(contextPayload, { signal } = {}) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/ai/assistant`, {
      method: "POST",
      headers: buildAiHeaders(),
      body: JSON.stringify(contextPayload),
      signal,
    });
    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `AI Assistant request failed (${res.status})` };
    }
    return { ok: true, data: body };
  } catch (err) {
    return { ok: false, aborted: err.name === "AbortError", error: err.message || "AI service unreachable." };
  }
}

/**
 * Summarizes specification diff changes and returns mobile-ready cards array.
 */
export async function summarizeSpecDiff(diffReport, { signal } = {}) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/ai/summarize-diff`, {
      method: "POST",
      headers: buildAiHeaders(),
      body: JSON.stringify({
        summary: diffReport?.summary || {},
        changes: diffReport?.changes || [],
      }),
      signal,
    });
    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `AI diff summary failed (${res.status})` };
    }
    return { ok: true, report: body };
  } catch (err) {
    return { ok: false, aborted: err.name === "AbortError", error: err.message || "AI service unreachable." };
  }
}

/**
 * Generates a white-label @media print HTML client handoff report from the backend.
 */
export async function exportHandoffHtml(
  spec,
  { validationReport = null, brandName = "SpecCraft AI" } = {}
) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/export/handoff-html`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spec,
        validation_report: validationReport,
        brand_name: brandName || "SpecCraft AI",
      }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      return { ok: false, error: body.detail || `Handoff export failed (${res.status})` };
    }
    const html = await res.text();
    return { ok: true, html };
  } catch (err) {
    return { ok: false, error: err.message || "Failed to generate handoff HTML." };
  }
}

/**
 * Fetches & parses a public GitHub repository URL via backend /api/parse/github.
 */
export async function parseGithubRepo(repoUrl, ref = null, projectId = null, signal = null, subfolder = null) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/parse/github`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        repo_url: repoUrl,
        ref: ref || null,
        ...(subfolder ? { subfolder } : {}),
        ...(projectId ? { project_id: projectId } : {}),
      }),
      signal,
    }, 45000);
    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `GitHub import failed (${res.status})` };
    }
    return { ok: true, result: body };
  } catch (err) {
    if (err.name === "AbortError" && signal?.aborted) {
      return { ok: false, aborted: true, error: "Import cancelled." };
    }
    return { ok: false, error: err.message || "Failed to import GitHub repository." };
  }
}

/**
 * Imports and validates an OpenAPI JSON/YAML document as a spec-only project.
 */
export async function importOpenApiSpec(text, format = null, signal = null) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/spec/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, ...(format ? { format } : {}) }),
      signal,
    }, 20000);
    const body = await res.json();
    if (!res.ok) {
      const detail = body.detail;
      const msg = typeof detail === "object" && detail !== null ? detail.message : detail;
      return { ok: false, error: msg || `OpenAPI import failed (${res.status})`, report: detail?.report || null };
    }
    return { ok: true, result: body };
  } catch (err) {
    if (err.name === "AbortError" && signal?.aborted) {
      return { ok: false, aborted: true, error: "Import cancelled." };
    }
    return { ok: false, error: err.message || "Failed to import OpenAPI specification." };
  }
}

/**
 * Safely fetches and imports a public OpenAPI JSON/YAML URL via backend SSRF-guarded endpoint.
 */
export async function fetchOpenApiSpecUrl(url, signal = null) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/spec/fetch-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
      signal,
    }, 25000);
    const body = await res.json();
    if (!res.ok) {
      const detail = body.detail;
      const msg = typeof detail === "object" && detail !== null ? detail.message : detail;
      return { ok: false, error: msg || `OpenAPI URL import failed (${res.status})`, report: detail?.report || null };
    }
    return { ok: true, result: body };
  } catch (err) {
    if (err.name === "AbortError" && signal?.aborted) {
      return { ok: false, aborted: true, error: "Import cancelled." };
    }
    return { ok: false, error: err.message || "Failed to fetch OpenAPI URL." };
  }
}

/**
 * Read-only GitHub PR / base-vs-head API contract comparison (Task 4.5).
 */
export async function compareGithubPr({ repoOrPrUrl, baseRef = "", headRef = "", prNumber = null } = {}) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/github/pr-compare`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        repo_or_pr_url: repoOrPrUrl,
        base_ref: baseRef || null,
        head_ref: headRef || null,
        pr_number: prNumber || null,
      }),
    }, 45000);
    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `GitHub PR review failed (${res.status})` };
    }
    return { ok: true, result: body };
  } catch (err) {
    return { ok: false, error: err.message || "Failed to compare GitHub PR." };
  }
}

/**
 * Generates TypeScript or Python client SDK code from an OpenAPI spec.
 */
export async function exportSdkCode(spec, language = "typescript") {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/export/sdk`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spec, language }),
    });
    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `SDK generation failed (${res.status})` };
    }
    return { ok: true, files: body.files };
  } catch (err) {
    return { ok: false, error: err.message || "SDK generator unreachable." };
  }
}

/**
 * Generates a standalone runnable FastAPI mock_server.py from an OpenAPI spec.
 */
export async function exportMockServer(spec) {
  try {
    const res = await fetchWithTimeout(`${API_BASE_URL}/export/mock-server`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spec }),
    });
    const body = await res.json();
    if (!res.ok) {
      return { ok: false, error: body.detail || `Mock server generation failed (${res.status})` };
    }
    return { ok: true, filename: body.filename, code: body.code };
  } catch (err) {
    return { ok: false, error: err.message || "Mock server generator unreachable." };
  }
}


