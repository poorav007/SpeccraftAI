import React, { useEffect, useRef, useState } from "react";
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
import { loadState, createDefaultState, saveState, getStorageWarning } from "./utils/localStorage.js";
import { updateEndpointMetadata } from "./utils/routeHelpers.js";

import { applyImport, applyDraft, emptyMetadata } from "./utils/projectState.js";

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
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
  const [activeScreen, setActiveScreen] = useState("import");
  const [aiCopilotOpen, setAiCopilotOpen] = useState(readInitialAiSidebarOpen);
  const [aiSidebarWidth, setAiSidebarWidth] = useState(360);
  const aiLauncherRef = useRef(null);
  const [theme, setTheme] = useState(readInitialTheme);
  const parseMetadata = state.parseMetadata || emptyMetadata();
  const currentState = useRef(state);
  currentState.current = state;
  const [retryHealth, setRetryHealth] = useState(0);
  const [storageError, setStorageError] = useState(getStorageWarning);
  function commit(next) {
    currentState.current = next;
    setState(next);
    const result = saveState(next);
    setStorageError(result.ok ? null : `Not saved: ${result.error} Keep this tab open and download your work before clearing browser storage.`);
    return result;
  }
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
  }, [retryHealth]);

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

  function handleParseSuccess(incoming) {
    const previous = currentState.current;
    if (previous.endpoints.length || previous.draft || previous.specs?.["parsed-preview"]) {
      const same = previous.project.origin === incoming.origin;
      const oldKeys = new Set(previous.endpoints.map(ep => `${ep.method} ${ep.path}`));
      const newKeys = new Set(incoming.endpoints.map(ep => `${ep.method} ${ep.path}`));
      const added = [...newKeys].filter(key => !oldKeys.has(key)).length;
      const removed = [...oldKeys].filter(key => !newKeys.has(key)).length;
      const changed = incoming.endpoints.filter(ep => {
        const old = previous.endpoints.find(item => item.method === ep.method && item.path === ep.path);
        return old && JSON.stringify(old) !== JSON.stringify(ep);
      }).length;
      const message = same
        ? `Re-import: ${added} added, ${removed} removed, ${changed} changed route records. Replace source analysis? Your specification and draft will be retained and marked stale; regenerate only after review.`
        : "Replace the current project? This clears its specification, draft, diagnostics and comparison. Download any work you need first.";
      if (!window.confirm(message)) return { ok: false, error: "Import replacement cancelled; current project retained." };
    }
    return commit(applyImport(previous, incoming, crypto.randomUUID()));
  }

  function handleUpdateEndpoint(updatedEndpoint) {
    const { _overlaySource = "human", ...cleanEndpoint } = updatedEndpoint;
    const updatedEndpoints = updateEndpointMetadata(state.endpoints, cleanEndpoint);
    const nextState = {
      ...state,
      endpoints: updatedEndpoints,
    };
    const result = commit({ ...nextState, diff: null, project: { ...nextState.project, sourceRevision: crypto.randomUUID() } });
    // Persist non-destructive documentation overlay asynchronously when backend is online
    saveOverlayEntry(cleanEndpoint, _overlaySource, state.project.projectId).then(result => { if (!result.ok) toast.warning("Metadata retained locally; backend overlay was not saved."); });
    return result;
  }

  function handleBulkUpdateEndpoints(updatedEndpoints = []) {
    const cleanEndpoints = updatedEndpoints.map(({ _overlaySource, ...rest }) => rest);
    const nextState = {
      ...state,
      endpoints: cleanEndpoints,
    };
    const result = commit({ ...nextState, diff: null, project: { ...nextState.project, sourceRevision: crypto.randomUUID() } });
    return result;
  }

  function handleDismissOrphanedKey(key) {
    commit({ ...state, parseMetadata: { ...parseMetadata, orphanedOverlayKeys: parseMetadata.orphanedOverlayKeys.filter(k => k !== key) } });
    deleteOverlayEntry(key, state.project.projectId);
  }

  function handleReset() {
    if (!window.confirm("Reset the workspace and discard its specification and draft?")) return;
    setWorkspaceEpoch(value => value + 1);
    commit(createDefaultState());
    setActiveScreen("import");
  }

  function handleToggleTheme() {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  }

  function handleToggleAiCopilot(forceNext) {
    if (forceNext === false) requestAnimationFrame(() => aiLauncherRef.current?.focus());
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
        theme={theme}
        onToggleTheme={handleToggleTheme}
      />

      {/* Persistent Docked Right AI Assistant Sidebar */}
      <AiCopilotDrawer
        isOpen={aiCopilotOpen}
        width={aiSidebarWidth}
        onWidthChange={setAiSidebarWidth}
        onClose={() => handleToggleAiCopilot(false)}
        key={state.project.projectId}
        diffReport={state.diff?.report || null}
        endpoints={state.endpoints || []}
        schemas={parseMetadata.schemas}
        spec={state.specs?.["parsed-preview"] || null}
        onNavigate={(screenId) => setActiveScreen(screenId)}
      />

      {/* Floating Bottom-Right AI Assistant Island */}
      {!aiCopilotOpen && <div
        className="sc-ai-island-wrap"
        data-hidden={aiCopilotOpen ? "true" : "false"}
        aria-hidden={aiCopilotOpen}
      >
        <button
          type="button"
          className="sc-ai-island-btn"
          ref={aiLauncherRef}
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
      </div>}

      {/* Main Studio Workspace */}
      <main id="main-content" tabIndex={-1} className="sc-main-content">
        {storageError && <div className="alert alert-danger" role="alert">{storageError}</div>}
        {activeScreen !== "editor" && state.draft && state.draft.status !== "valid" && <div className="alert alert-warning" role="status">Specification draft is unvalidated or invalid. AI Assistant and comparison context use the last valid specification snapshot. Open Specification to repair or validate the draft.</div>}
        {state.project.sourceRevision && state.project.sourceRevision !== state.project.specSourceRevision && <div className="alert alert-warning" role="status">{state.specs?.["parsed-preview"] ? "Source changed: specification is a retained snapshot. Review the extracted routes before deliberately regenerating." : "Specification not generated for this source."}</div>}
        <div key={activeScreen} className="sc-page-container sc-screen-enter">
          {activeScreen === "import" && (
            <div>
              <CodebaseImportPage
                key={`${state.project.projectId}:${workspaceEpoch}`}
                project={state.project}
                endpoints={state.endpoints}
                backendStatus={{ ...backendStatus, online: effectiveBackendOnline }}
                wakeElapsedSeconds={wakeElapsedSeconds}
                wakeBudgetSeconds={WAKE_BUDGET_SECONDS}
                onRetryBackend={() => setRetryHealth(n => n + 1)}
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
              draft={state.draft}
              onDraftChange={(draft, document) => commit(applyDraft(currentState.current, draft, document))}
              onSaveSpec={() => commit({ ...currentState.current, project: { ...currentState.current.project, specSourceRevision: currentState.current.project.sourceRevision } })}
              onNavigate={(screenId) => setActiveScreen(screenId)}
            />
          )}

          {activeScreen === "diff" && (
            <SpecificationDiffPage
              currentSpec={state.specs?.["parsed-preview"] || null}
              savedDiff={state.diff}
              onDiffChange={(diff) => commit({ ...currentState.current, diff })}
              onNavigate={(screenId) => setActiveScreen(screenId)}
            />
          )}

          {activeScreen === "export" && state.draft && state.draft.status !== "valid" && <div className="alert alert-warning">Exports blocked: repair or validate your draft in Specification first.</div>}
          {activeScreen === "export" && (!state.draft || state.draft.status === "valid") && (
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
                if (window.confirm("Replace the active specification with the labeled sample?")) commit({ ...nextState, draft: null, diff: null });
              }}
              onNavigate={(screenId) => setActiveScreen(screenId)}
            />
          )}


        </div>
      </main>
    </div>
  );
}
