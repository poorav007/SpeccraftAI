import React, { Component, Suspense, lazy, useState } from "react";
import { AlertTriangle, BookOpen, RefreshCw, Sparkles } from "lucide-react";

const LazyScalarReference = lazy(() =>
  Promise.all([
    import("@scalar/api-reference-react"),
    import("@scalar/api-reference-react/style.css"),
  ]).then(([mod]) => ({ default: mod.ApiReferenceReact }))
);

const LazySwaggerUI = lazy(() =>
  Promise.all([
    import("swagger-ui-react"),
    import("swagger-ui-react/swagger-ui.css"),
  ]).then(([mod]) => ({ default: mod.default }))
);

function PreviewSkeleton({ height = "500px" }) {
  return (
    <div className="p-4" style={{ minHeight: height }} role="status" aria-busy="true">
      <div className="skeleton-block mb-3" style={{ width: "42%", height: "24px" }} />
      <div className="skeleton-block mb-4" style={{ width: "75%", height: "14px" }} />
      <div className="skeleton-block mb-3" style={{ width: "100%", height: "54px" }} />
      <div className="skeleton-block mb-3" style={{ width: "100%", height: "54px" }} />
      <div className="skeleton-block" style={{ width: "100%", height: "54px" }} />
      <span className="visually-hidden">Loading interactive API reference preview...</span>
    </div>
  );
}

/**
 * Error boundary for interactive OpenAPI renderers (Scalar & Swagger UI)
 * so malformed live edits never crash the studio workspace.
 */
class PreviewErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, error: null });
    }
  }

  componentDidCatch(error, errorInfo) {
    console.error("OpenAPI preview render error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="alert alert-warning p-4 m-3">
          <h3 className="h6 fw-bold d-flex align-items-center gap-2 mb-2">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>Preview Rendering Issue</span>
          </h3>
          <p className="small mb-2">
            The specification could not be rendered cleanly yet. This typically occurs while editing JSON or YAML syntax.
          </p>
          <pre className="small p-2 rounded border mb-3 sc-code-surface">
            {this.state.error?.message || "Unknown render error"}
          </pre>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            onClick={() => this.setState({ hasError: false, error: null })}
          >
            <RefreshCw size={13} aria-hidden="true" />
            <span>Retry Render</span>
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Interactive API Reference Preview supporting Scalar (default sleek studio renderer)
 * and Swagger UI (one-click toggle for classic verification), both lazy-loaded
 * so Screen 1 initial bundle remains fast.
 */
export default function SwaggerPreview({
  spec = null,
  onGenerateSpec,
  height = "750px",
  theme = "dark",
  defaultRenderer = "scalar",
  showSidebar = false,
  allowDownload = true,
}) {
  const [renderer, setRenderer] = useState(defaultRenderer); // 'scalar' | 'swagger'

  if (!spec) {
    return (
      <div className="sc-card sc-dropzone text-center p-5">
        <div className="mb-3 text-muted" aria-hidden="true">
          <BookOpen size={30} strokeWidth={1.6} />
        </div>
        <h2 className="h5 fw-bold mb-2">No OpenAPI Specification Loaded</h2>
        <p className="text-secondary mb-4 small mx-auto" style={{ maxWidth: "440px" }}>
          Generate a specification from your extracted routes or paste an OpenAPI document to preview interactive reference docs.
        </p>
        {onGenerateSpec && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onGenerateSpec}
          >
            <Sparkles size={14} aria-hidden="true" />
            <span>Generate OpenAPI 3.0 Spec Now</span>
          </button>
        )}
      </div>
    );
  }

  let specObject = spec;
  if (typeof spec === "string") {
    try {
      specObject = JSON.parse(spec);
    } catch {
      specObject = null;
    }
  }

  const isDark = theme !== "light";

  return (
    <div className="sc-card overflow-hidden">
      {/* Renderer Switcher Toolbar (Scalar default + Swagger UI toggle) */}
      <div
        className="px-3 py-2 border-bottom d-flex flex-wrap justify-content-between align-items-center gap-2"
        style={{ background: "var(--sc-elevated)" }}
      >
        <span className="small fw-semibold text-secondary d-inline-flex align-items-center gap-2">
          <BookOpen size={14} aria-hidden="true" />
          <span>Interactive Reference Preview</span>
        </span>

        <div className="sc-segmented" role="group" aria-label="API reference renderer">
          <button
            type="button"
            className={`sc-segmented-btn ${renderer === "scalar" ? "active" : ""}`}
            aria-pressed={renderer === "scalar"}
            style={{ minHeight: "26px", padding: "3px 10px", fontSize: "12px" }}
            onClick={() => setRenderer("scalar")}
          >
            Scalar
          </button>
          <button
            type="button"
            className={`sc-segmented-btn ${renderer === "swagger" ? "active" : ""}`}
            aria-pressed={renderer === "swagger"}
            style={{ minHeight: "26px", padding: "3px 10px", fontSize: "12px" }}
            onClick={() => setRenderer("swagger")}
          >
            Swagger UI
          </button>
        </div>
      </div>

      {/* Scalar Renderer (Default) */}
      {renderer === "scalar" && (
        <div
          className="scalar-preview-container border-0 rounded-0"
          style={{ minHeight: "500px", maxHeight: height, overflow: "auto" }}
        >
          <PreviewErrorBoundary resetKey={`${renderer}-${typeof spec === "string" ? spec.length : "obj"}`}>
            <Suspense fallback={<PreviewSkeleton height="500px" />}>
              <LazyScalarReference
                configuration={{
                  content: specObject || spec,
                  darkMode: isDark,
                  forceDarkModeState: isDark ? "dark" : "light",
                  hideDarkModeToggle: true,
                  theme: "default",
                  showSidebar,
                  hideClientButton: true,
                  documentDownloadType: allowDownload ? "both" : "none",
                  layout: "modern",
                }}
              />
            </Suspense>
          </PreviewErrorBoundary>
        </div>
      )}

      {/* Swagger UI Renderer (Classic Toggle) */}
      {renderer === "swagger" && (
        !specObject ? (
          <div className="alert alert-info p-4 m-3">
            <h3 className="h6 fw-bold mb-1">YAML Preview Note</h3>
            <p className="small text-secondary mb-0">
              Swagger UI renders from JSON objects. Switch to <strong>Scalar</strong> preview for native YAML rendering, or switch format back to <strong>JSON</strong>.
            </p>
          </div>
        ) : (
          <div
            className="swagger-preview-container border-0 rounded-0 overflow-auto"
            style={{ minHeight: "500px", maxHeight: height }}
          >
            <PreviewErrorBoundary resetKey={`swagger-${specObject?.info?.version || ""}`}>
              <Suspense fallback={<PreviewSkeleton height="500px" />}>
                <LazySwaggerUI
                  spec={specObject}
                  docExpansion="list"
                  defaultModelsExpandDepth={1}
                  displayRequestDuration={true}
                />
              </Suspense>
            </PreviewErrorBoundary>
          </div>
        )
      )}
    </div>
  );
}
