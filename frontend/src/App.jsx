import React, { useEffect, useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import { Toaster, toast } from "sonner";
import AiCopilotDrawer from "./components/common/AiCopilotDrawer.jsx";
import Navbar from "./components/common/Navbar.jsx";
import AstAnalysisPage from "./pages/AstAnalysisPage.jsx";
import CodebaseImportPage from "./pages/CodebaseImportPage.jsx";
import ExportCenterPage from "./pages/ExportCenterPage.jsx";
import SpecificationDiffPage from "./pages/SpecificationDiffPage.jsx";
import SpecificationEditorPage from "./pages/SpecificationEditorPage.jsx";
import { checkBackendHealth, deleteOverlayEntry, saveOverlayEntry } from "./services/apiClient.js";
import { STORAGE_KEY, loadState, resetState, saveState } from "./utils/localStorage.js";
import { updateEndpointMetadata } from "./utils/routeHelpers.js";

const WAKE_BUDGET_SECONDS = 50;
const THEME_STORAGE_KEY = "sc-theme";

function readInitialTheme() {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return stored === "light" || stored === "dark" ? stored : "dark";
  } catch {
    return "dark";
  }
}

function readInitialAiSidebarOpen() {
  try {
    const stored = localStorage.getItem("sc-ai-open");
    if (stored === "true" || stored === "false") return stored === "true";
    return typeof window !== "undefined" ? window.innerWidth >= 992 : true;
  } catch {
    return true;
  }
}

export default function App() {
  const [state, setState] = useState(() => loadState());
  const [activeScreen, setActiveScreen] = useState("import");
  const [aiCopilotOpen, setAiCopilotOpen] = useState(readInitialAiSidebarOpen);
  const [aiSidebarWidth, setAiSidebarWidth] = useState(360);
  const [theme, setTheme] = useState(readInitialTheme);
  const [parseMetadata, setParseMetadata] = useState({
    schemas: {},
    metrics: null,
    diagnostics: [],
    orphanedOverlayKeys: [],
  });
  const [backendStatus, setBackendStatus] = useState({
    checked: false,
    online: false,
    waking: false,
    hasConnectedOnce: false,
    manualLocalMode: false,
  });
  const [wakeElapsedSeconds, setWakeElapsedSeconds] = useState(0);

  // Sync theme token attribute + <meta name="color-scheme"> + cross-tab storage
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.setAttribute("content", theme);
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, [theme]);

  useEffect(() => {
    function handleStorage(e) {
      if (e.key === THEME_STORAGE_KEY && (e.newValue === "light" || e.newValue === "dark")) {
        setTheme(e.newValue);
      }
    }
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;
    let wakeInterval = null;

    checkBackendHealth({
      retryOnColdStart: true,
      maxWaitMs: WAKE_BUDGET_SECONDS * 1000,
      signal: controller.signal,
      onWaking: () => {
        if (!mounted) return;
        setWakeElapsedSeconds(0);
        setBackendStatus((prev) => ({
          ...prev,
          checked: false,
          online: false,
          waking: true,
        }));
        const startedAt = Date.now();
        wakeInterval = setInterval(() => {
          if (mounted) {
            setWakeElapsedSeconds(
              Math.min(WAKE_BUDGET_SECONDS, Math.floor((Date.now() - startedAt) / 1000))
            );
          }
        }, 1000);
      },
    }).then((res) => {
      if (wakeInterval) clearInterval(wakeInterval);
      if (!mounted || res.aborted) return;
      setBackendStatus((prev) => ({
        ...prev,
        checked: true,
        online: res.ok,
        waking: false,
        hasConnectedOnce: prev.hasConnectedOnce || res.ok,
      }));
      if (res.ok && res.wakingAttempted) {
        toast.success("Cloud API connected and ready.");
      } else if (!res.ok && res.wakingAttempted) {
        toast.warning("Cloud API timed out after 50s. Switched to Local Mode.");
      }
    });

    return () => {
      mounted = false;
      if (wakeInterval) clearInterval(wakeInterval);
      controller.abort();
    };
  }, []);

  function handleToggleManualLocalMode() {
    setBackendStatus((prev) => {
      if (!prev.hasConnectedOnce) return prev;
      const nextManual = !prev.manualLocalMode;
      toast.info(nextManual ? "Switched to Local Mode." : "Switched back to Cloud API.");
      return { ...prev, manualLocalMode: nextManual };
    });
  }

  function handleBackendConfirmedOnline() {
    setBackendStatus((prev) => ({
      ...prev,
      checked: true,
      online: true,
      waking: false,
      hasConnectedOnce: true,
      manualLocalMode: false,
    }));
  }

  const effectiveBackendOnline = backendStatus.manualLocalMode ? false : backendStatus.online;

  function handleParseSuccess({
    endpoints = [],
    openApiSpec = null,
    schemas = {},
    metrics = null,
    diagnostics = [],
    orphanedOverlayKeys = [],
  }) {
    const nextState = {
      ...state,
      endpoints,
      specs: openApiSpec
        ? {
            ...state.specs,
            "parsed-preview": openApiSpec,
          }
        : state.specs,
    };

    setParseMetadata({
      schemas: schemas || {},
      metrics: metrics || null,
      diagnostics: diagnostics || [],
      orphanedOverlayKeys: orphanedOverlayKeys || [],
    });

    const result = saveState(nextState);
    if (result.ok) {
      setState(nextState);
    }
    return result;
  }

  function handleUpdateEndpoint(updatedEndpoint) {
    const { _overlaySource = "human", ...cleanEndpoint } = updatedEndpoint;
    const updatedEndpoints = updateEndpointMetadata(state.endpoints, cleanEndpoint);
    const nextState = {
      ...state,
      endpoints: updatedEndpoints,
    };
    const result = saveState(nextState);
    if (result.ok) {
      setState(nextState);
    }
    // Persist non-destructive documentation overlay asynchronously when backend is online
    saveOverlayEntry(cleanEndpoint, _overlaySource);
    return result;
  }

  function handleBulkUpdateEndpoints(updatedEndpoints = []) {
    const cleanEndpoints = updatedEndpoints.map(({ _overlaySource, ...rest }) => rest);
    const nextState = {
      ...state,
      endpoints: cleanEndpoints,
    };
    const result = saveState(nextState);
    if (result.ok) {
      setState(nextState);
    }
    return result;
  }

  function handleDismissOrphanedKey(key) {
    setParseMetadata((prev) => ({
      ...prev,
      orphanedOverlayKeys: (prev.orphanedOverlayKeys || []).filter((k) => k !== key),
    }));
    deleteOverlayEntry(key);
  }

  function handleReset() {
    const fresh = resetState();
    setState(fresh);
    setParseMetadata({ schemas: {}, metrics: null, diagnostics: [], orphanedOverlayKeys: [] });
    setActiveScreen("import");
  }

  function handleToggleTheme() {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  }

  function handleToggleAiCopilot(forceNext) {
    setAiCopilotOpen((prev) => {
      const next = typeof forceNext === "boolean" ? forceNext : !prev;
      try {
        localStorage.setItem("sc-ai-open", String(next));
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }

  return (
    <div
      className="sc-app-layout"
      data-ai-open={aiCopilotOpen ? "true" : "false"}
      style={{ "--sc-ai-sidebar-width": `${aiSidebarWidth}px` }}
    >
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      <Toaster position="bottom-right" theme={theme} richColors offset={{ bottom: 80, right: 24 }} />

      {/* Left Studio Sidebar */}
      <Navbar
        activeScreen={activeScreen}
        onSelectScreen={setActiveScreen}
        endpointCount={(state.endpoints || []).length}
        hasSpec={Boolean(state.specs?.["parsed-preview"])}
        backendStatus={{ ...backendStatus, online: effectiveBackendOnline }}
        onToggleLocalMode={handleToggleManualLocalMode}
        onReset={handleReset}
        onOpenAiCopilot={() => handleToggleAiCopilot()}
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />

      {/* Persistent Docked Right AI Assistant Sidebar */}
      <AiCopilotDrawer
        isOpen={aiCopilotOpen}
        width={aiSidebarWidth}
        onWidthChange={setAiSidebarWidth}
        onClose={() => handleToggleAiCopilot(false)}
        endpoints={state.endpoints || []}
        schemas={parseMetadata.schemas}
        spec={state.specs?.["parsed-preview"] || null}
        onNavigate={(screenId) => setActiveScreen(screenId)}
      />

      {/* Floating Bottom-Right AI Assistant Island */}
      <div
        className="sc-ai-island-wrapper"
        data-hidden={aiCopilotOpen ? "true" : "false"}
      >
        <button
          type="button"
          className="sc-ai-island-btn"
          onClick={() => handleToggleAiCopilot(true)}
          aria-label="Open AI Assistant"
          aria-expanded={aiCopilotOpen}
          title="Open AI Assistant"
        >
          <span className="sc-ai-island-icon" aria-hidden="true">
            <Sparkles size={15} strokeWidth={2.1} />
          </span>
          <span className="sc-ai-island-label">AI Assistant</span>
        </button>
      </div>

      {/* Floating Bottom-Right AI Assistant Island */}
      <div
        className="sc-ai-island-wrap"
        data-hidden={aiCopilotOpen ? "true" : "false"}
        aria-hidden={aiCopilotOpen}
      >
        <button
          type="button"
          className="sc-ai-island-btn"
          onClick={() => handleToggleAiCopilot(true)}
          aria-label="Open AI Assistant"
          title="Open AI Assistant"
          tabIndex={aiCopilotOpen ? -1 : 0}
        >
          <span className="sc-ai-island-icon" aria-hidden="true">
            <Sparkles size={15} strokeWidth={2.1} />
          </span>
          <span className="sc-ai-island-label">AI Assistant</span>
        </button>
      </div>

      {/* Main Studio Workspace */}
      <main id="main-content" tabIndex={-1} className="sc-main-content">
        <div key={activeScreen} className="sc-page-container sc-screen-enter">
          {activeScreen === "import" && (
            <div>
              <CodebaseImportPage
                endpoints={state.endpoints}
                backendStatus={{ ...backendStatus, online: effectiveBackendOnline }}
                wakeElapsedSeconds={wakeElapsedSeconds}
                wakeBudgetSeconds={WAKE_BUDGET_SECONDS}
                onBackendConfirmedOnline={handleBackendConfirmedOnline}
                onParseSuccess={handleParseSuccess}
              />

              {(state.endpoints || []).length > 0 && (
                <div className="row justify-content-center mt-3">
                  <div className="col-12 col-xl-10 d-flex justify-content-end">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setActiveScreen("analysis")}
                    >
                      <span>Review {state.endpoints.length} Extracted Route(s) in AST Analysis</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeScreen === "analysis" && (
            <AstAnalysisPage
              endpoints={state.endpoints || []}
              schemas={parseMetadata.schemas}
              metrics={parseMetadata.metrics}
              diagnostics={parseMetadata.diagnostics}
              orphanedOverlayKeys={parseMetadata.orphanedOverlayKeys}
              onDismissOrphanedKey={handleDismissOrphanedKey}
              onUpdateEndpoint={handleUpdateEndpoint}
              onBulkUpdateEndpoints={handleBulkUpdateEndpoints}
              onNavigate={(screenId) => setActiveScreen(screenId)}
            />
          )}

          {activeScreen === "editor" && (
            <SpecificationEditorPage
              endpoints={state.endpoints || []}
              schemas={parseMetadata.schemas}
              initialSpec={state.specs?.["parsed-preview"] || null}
              theme={theme}
              onSaveSpec={(spec) => {
                const nextState = {
                  ...state,
                  specs: {
                    ...state.specs,
                    "parsed-preview": spec,
                  },
                };
                saveState(nextState);
                setState(nextState);
              }}
              onNavigate={(screenId) => setActiveScreen(screenId)}
            />
          )}

          {activeScreen === "diff" && (
            <SpecificationDiffPage
              currentSpec={state.specs?.["parsed-preview"] || null}
              onNavigate={(screenId) => setActiveScreen(screenId)}
            />
          )}

          {activeScreen === "export" && (
            <ExportCenterPage
              spec={state.specs?.["parsed-preview"] || null}
              endpoints={state.endpoints || []}
              diagnostics={parseMetadata.diagnostics}
              onLoadSampleSpec={(sampleSpec) => {
                const nextState = {
                  ...state,
                  specs: {
                    ...state.specs,
                    "parsed-preview": sampleSpec,
                  },
                };
                saveState(nextState);
                setState(nextState);
              }}
              onNavigate={(screenId) => setActiveScreen(screenId)}
            />
          )}

          {/* Developer State Inspector Footer */}
          <footer className="mt-5 pt-3 border-top">
            <details className="text-muted small">
              <summary className="user-select-none">
                Developer Persisted State (<code>localStorage[&apos;{STORAGE_KEY}&apos;]</code>)
              </summary>
              <div className="sc-card mt-2 p-2">
                <pre
                  className="mb-0 font-monospace sc-code-surface p-2 rounded"
                  style={{ maxHeight: "200px", overflow: "auto", fontSize: "11px" }}
                >
                  {JSON.stringify(state, null, 2)}
                </pre>
              </div>
            </details>
          </footer>
        </div>
      </main>
    </div>
  );
}
