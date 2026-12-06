import React, { useEffect, useMemo, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { Toaster, toast } from "sonner";
import AiCopilotDrawer from "./components/common/AiCopilotDrawer.jsx";
import Navbar from "./components/common/Navbar.jsx";
import AstAnalysisPage from "./pages/AstAnalysisPage.jsx";
import CodebaseImportPage from "./pages/CodebaseImportPage.jsx";
import ExportCenterPage from "./pages/ExportCenterPage.jsx";
import SpecificationDiffPage from "./pages/SpecificationDiffPage.jsx";
import SpecificationEditorPage from "./pages/SpecificationEditorPage.jsx";
import { checkBackendHealth, deleteOverlayEntry, saveOverlayEntry } from "./services/apiClient.js";
import { getEndpointKey } from "./utils/aiHelpers.js";
import { loadState, createDefaultState, saveState, getStorageWarning } from "./utils/localStorage.js";
import { applyImport, applyDraft, emptyMetadata } from "./utils/projectState.js";
import { updateEndpointMetadata } from "./utils/routeHelpers.js";

const WAKE_BUDGET_SECONDS = 50;
const THEME_STORAGE_KEY = "sc-theme";
const NAV_COLLAPSED_STORAGE_KEY = "sc-nav-collapsed";

const SCREEN_TO_HASH = {
  import: "#import",
  analysis: "#explorer",
  editor: "#specification",
  diff: "#review",
  export: "#export",
};

const SCREEN_TITLES = {
  import: "Import — SpecCraft AI",
  analysis: "API Explorer — SpecCraft AI",
  editor: "Specification — SpecCraft AI",
  diff: "Change Review — SpecCraft AI",
  export: "Export & Share — SpecCraft AI",
};

function resolveScreenFromHash(hash = "") {
  const clean = String(hash || "").replace(/^#\/?/, "").toLowerCase();
  if (clean === "import" || clean === "") return "import";
  if (clean === "explorer" || clean === "analysis" || clean === "routes") return "analysis";
  if (clean === "specification" || clean === "editor" || clean === "testing") return "editor";
  if (clean === "review" || clean === "diff") return "diff";
  if (clean === "export" || clean === "share") return "export";
  return "import";
}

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
    if (typeof window !== "undefined" && window.innerWidth < 992) {
      return false;
    }
    const stored = localStorage.getItem("sc-ai-open");
    if (stored === "true" || stored === "false") {
      return stored === "true";
    }
    return typeof window !== "undefined" ? window.innerWidth >= 1200 : true;
  } catch {
    return false;
  }
}

function readInitialNavCollapsed() {
  try {
    return localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function createDefaultExplorerState(endpoints = []) {
  return {
    selectedKey: endpoints[0] ? getEndpointKey(endpoints[0]) : null,
    search: "",
    method: "ALL",
    tag: "ALL",
    hasWarningsOnly: false,
    groupBy: "tag",
    activeTab: "overview",
    layoutMode: "explorer",
  };
}

export default function App() {
  const [state, setState] = useState(() => loadState());
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
  const [activeScreen, setActiveScreenState] = useState(() =>
    typeof window !== "undefined" ? resolveScreenFromHash(window.location.hash) : "import"
  );
  const [aiCopilotOpen, setAiCopilotOpen] = useState(readInitialAiSidebarOpen);
  const [aiSidebarWidth, setAiSidebarWidth] = useState(360);
  const [navCollapsed, setNavCollapsed] = useState(readInitialNavCollapsed);
  const [focusMode, setFocusMode] = useState(false);
  const [explorerState, setExplorerState] = useState(() =>
    createDefaultExplorerState(state.endpoints || [])
  );
  const [specViewRequest, setSpecViewRequest] = useState({ mode: "split", path: null, nonce: 0 });
  const [aiExternalPrompt, setAiExternalPrompt] = useState(null);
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
    setStorageError(
      result.ok
        ? null
        : `Not saved: ${result.error} Keep this tab open and download your work before clearing browser storage.`
    );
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

  function setActiveScreen(screenId) {
    const validScreen = SCREEN_TO_HASH[screenId] ? screenId : "import";
    setActiveScreenState(validScreen);
    if (validScreen !== "editor" && focusMode) {
      setFocusMode(false);
    }
    if (typeof window !== "undefined") {
      const targetHash = SCREEN_TO_HASH[validScreen];
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }
  }

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const handleHashChange = () => {
      const resolved = resolveScreenFromHash(window.location.hash);
      setActiveScreenState(resolved);
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  useEffect(() => {
    document.title = SCREEN_TITLES[activeScreen] || "SpecCraft AI";
  }, [activeScreen]);

  // Reset API Explorer selection/filters when project changes
  const activeProjectId = state.project?.projectId;
  useEffect(() => {
    setExplorerState(createDefaultExplorerState(currentState.current.endpoints || []));
  }, [activeProjectId]);

  // Keep selectedKey valid if endpoints update within the same project
  useEffect(() => {
    const eps = state.endpoints || [];
    if (eps.length === 0) return;
    setExplorerState((prev) => {
      if (prev.selectedKey && eps.some((ep) => getEndpointKey(ep) === prev.selectedKey)) {
        return prev;
      }
      return { ...prev, selectedKey: getEndpointKey(eps[0]) };
    });
  }, [state.endpoints]);

  const activeEndpointForAi = useMemo(() => {
    const eps = state.endpoints || [];
    return eps.find((ep) => getEndpointKey(ep) === explorerState.selectedKey) || null;
  }, [state.endpoints, explorerState.selectedKey]);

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
      const oldKeys = new Set(previous.endpoints.map((ep) => `${ep.method} ${ep.path}`));
      const newKeys = new Set(incoming.endpoints.map((ep) => `${ep.method} ${ep.path}`));
      const added = [...newKeys].filter((key) => !oldKeys.has(key)).length;
      const removed = [...oldKeys].filter((key) => !newKeys.has(key)).length;
      const changed = incoming.endpoints.filter((ep) => {
        const old = previous.endpoints.find((item) => item.method === ep.method && item.path === ep.path);
        return old && JSON.stringify(old) !== JSON.stringify(ep);
      }).length;
      const message = same
        ? `Re-import: ${added} added, ${removed} removed, ${changed} changed route records. Replace source analysis? Your specification and draft will be retained and marked stale; regenerate only after review.`
        : "Replace the current project? This clears its specification, draft, diagnostics and comparison. Download any work you need first.";
      if (!window.confirm(message)) {
        return { ok: false, error: "Import replacement cancelled; current project retained." };
      }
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
    const result = commit({
      ...nextState,
      diff: null,
      project: { ...nextState.project, sourceRevision: crypto.randomUUID() },
    });
    saveOverlayEntry(cleanEndpoint, _overlaySource, state.project.projectId).then((res) => {
      if (!res.ok) toast.warning("Metadata retained locally; backend overlay was not saved.");
    });
    return result;
  }

  function handleBulkUpdateEndpoints(updatedEndpoints = []) {
    const cleanEndpoints = updatedEndpoints.map(({ _overlaySource, ...rest }) => rest);
    const nextState = {
      ...state,
      endpoints: cleanEndpoints,
    };
    return commit({
      ...nextState,
      diff: null,
      project: { ...nextState.project, sourceRevision: crypto.randomUUID() },
    });
  }

  function handleDismissOrphanedKey(key) {
    commit({
      ...state,
      parseMetadata: {
        ...parseMetadata,
        orphanedOverlayKeys: parseMetadata.orphanedOverlayKeys.filter((k) => k !== key),
      },
    });
    deleteOverlayEntry(key, state.project.projectId);
  }

  function handleReset() {
    if (!window.confirm("Reset the workspace and discard its specification and draft?")) return;
    setWorkspaceEpoch((value) => value + 1);
    setFocusMode(false);
    commit(createDefaultState());
    setActiveScreen("import");
  }

  function handleToggleTheme() {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  }

  function handleToggleNavCollapse() {
    setNavCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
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
      data-nav-collapsed={navCollapsed ? "true" : "false"}
      data-focus-mode={focusMode ? "true" : "false"}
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
        project={state.project}
        backendStatus={{ ...backendStatus, online: effectiveBackendOnline }}
        onToggleLocalMode={handleToggleManualLocalMode}
        onReset={handleReset}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        navCollapsed={navCollapsed}
        onToggleNavCollapse={handleToggleNavCollapse}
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
        activeEndpoint={activeEndpointForAi}
        externalPrompt={aiExternalPrompt}
        onNavigate={(screenId) => setActiveScreen(screenId)}
      />

      {/* Floating Bottom-Right AI Assistant Island */}
      {!aiCopilotOpen && (
        <div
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
        </div>
      )}

      {/* Main Studio Workspace */}
      <main id="main-content" tabIndex={-1} className="sc-main-content">
        {storageError && (
          <div className="alert alert-danger m-3 mb-0" role="alert">
            {storageError}
          </div>
        )}
        {activeScreen !== "editor" && state.draft && state.draft.status !== "valid" && (
          <div className="alert alert-warning m-3 mb-0" role="status">
            Specification draft is unvalidated or invalid. AI Assistant and comparison context use the last valid specification snapshot. Open Specification to repair or validate the draft.
          </div>
        )}
        {state.project.sourceRevision && state.project.sourceRevision !== state.project.specSourceRevision && (
          <div className="alert alert-warning m-3 mb-0" role="status">
            {state.specs?.["parsed-preview"]
              ? "Source changed: specification is a retained snapshot. Review the extracted routes before deliberately regenerating."
              : "Specification not generated for this source."}
          </div>
        )}

        <div key={activeScreen} className="sc-page-container sc-screen-enter">
          {activeScreen === "import" && (
            <CodebaseImportPage
              key={`${state.project.projectId}:${workspaceEpoch}`}
              project={state.project}
              endpoints={state.endpoints}
              schemas={parseMetadata.schemas}
              diagnostics={parseMetadata.diagnostics}
              hasActiveDraftOrSpec={Boolean(state.draft || state.specs?.["parsed-preview"])}
              backendStatus={{ ...backendStatus, online: effectiveBackendOnline }}
              wakeElapsedSeconds={wakeElapsedSeconds}
              wakeBudgetSeconds={WAKE_BUDGET_SECONDS}
              onRetryBackend={() => setRetryHealth((n) => n + 1)}
              onBackendConfirmedOnline={handleBackendConfirmedOnline}
              onParseSuccess={handleParseSuccess}
              onNavigate={setActiveScreen}
            />
          )}

          {activeScreen === "analysis" && (
            <AstAnalysisPage
              endpoints={state.endpoints || []}
              schemas={parseMetadata.schemas}
              spec={state.specs?.["parsed-preview"] || null}
              project={state.project}
              metrics={parseMetadata.metrics}
              diagnostics={parseMetadata.diagnostics}
              orphanedOverlayKeys={parseMetadata.orphanedOverlayKeys}
              explorerState={explorerState}
              onExplorerStateChange={setExplorerState}
              onDismissOrphanedKey={handleDismissOrphanedKey}
              onUpdateEndpoint={handleUpdateEndpoint}
              onBulkUpdateEndpoints={handleBulkUpdateEndpoints}
              onInspectInSpec={(ep) => {
                setSpecViewRequest({ mode: "split", path: ep.path, nonce: Date.now() });
                setActiveScreen("editor");
              }}
              onTestInReference={(ep) => {
                setSpecViewRequest({ mode: "swagger", path: ep.path, nonce: Date.now() });
                setActiveScreen("editor");
              }}
              onAskAiAboutEndpoint={(ep) => {
                const methodUpper = (ep.method || "").toUpperCase();
                setAiExternalPrompt({
                  id: Date.now(),
                  text: `Explain ${methodUpper} ${ep.path}, its parameters, and any missing documentation.`,
                });
                handleToggleAiCopilot(true);
              }}
              onNavigate={setActiveScreen}
            />
          )}

          {activeScreen === "editor" && (
            <SpecificationEditorPage
              endpoints={state.endpoints || []}
              schemas={parseMetadata.schemas}
              initialSpec={state.specs?.["parsed-preview"] || null}
              theme={theme}
              draft={state.draft}
              initialViewMode={specViewRequest.mode}
              focusPath={specViewRequest.nonce ? specViewRequest.path : null}
              focusMode={focusMode}
              onToggleFocusMode={() => setFocusMode((v) => !v)}
              onDraftChange={(draft, document) => commit(applyDraft(currentState.current, draft, document))}
              onSaveSpec={() =>
                commit({
                  ...currentState.current,
                  project: {
                    ...currentState.current.project,
                    specSourceRevision: currentState.current.project.sourceRevision,
                  },
                })
              }
              onNavigate={setActiveScreen}
            />
          )}

          {activeScreen === "diff" && (
            <SpecificationDiffPage
              currentSpec={state.specs?.["parsed-preview"] || null}
              savedDiff={state.diff}
              onDiffChange={(diff) => commit({ ...currentState.current, diff })}
              onNavigate={setActiveScreen}
            />
          )}

          {activeScreen === "export" && state.draft && state.draft.status !== "valid" && (
            <div className="alert alert-warning">
              Exports blocked: repair or validate your draft in Specification first.
            </div>
          )}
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
                if (window.confirm("Replace the active specification with the labeled sample?")) {
                  commit({ ...nextState, draft: null, diff: null });
                }
              }}
              onNavigate={setActiveScreen}
            />
          )}
        </div>
      </main>
    </div>
  );
}
