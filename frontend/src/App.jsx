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
import { checkBackendHealth, validateOpenApiSpec } from "./services/apiClient.js";
import { getEndpointKey } from "./utils/aiHelpers.js";
import { applySelectedAiPatchEdits } from "./utils/aiPatch.js";
import { createDefaultState, getStorageWarning } from "./utils/localStorage.js";
import { appendVersionSnapshot, createVersionSnapshot } from "./utils/projectHistory.js";
import {
  createWorkspace,
  deleteWorkspace,
  duplicateWorkspace,
  listWorkspaces,
  loadActiveWorkspace,
  workspaceRecovery,
  renameWorkspace,
  switchWorkspace,
  syncActiveWorkspaceState,
} from "./utils/workspaces.js";
import { applyImport, applyDraft, applyEndpointDocs, emptyMetadata } from "./utils/projectState.js";
import { downloadTextFile } from "./utils/fileHelpers.js";
import { updateEndpointMetadata } from "./utils/routeHelpers.js";

const WAKE_BUDGET_SECONDS = 50;
const THEME_STORAGE_KEY = "sc-theme";
const NAV_COLLAPSED_STORAGE_KEY = "sc-nav-collapsed";

import ProjectOverview from "./pages/ProjectOverview.jsx";
import SwaggerPreview from "./components/viewer/SwaggerPreview.jsx";

const SCREEN_TO_HASH = {
  overview: "#overview",
  testing: "#testing",
  import: "#import",
  analysis: "#explorer",
  editor: "#specification",
  diff: "#review",
  export: "#export",
};

const SCREEN_TITLES = {
  overview: "Project Overview ? SpecCraft AI",
  testing: "API Testing ? SpecCraft AI",
  import: "Import — SpecCraft AI",
  analysis: "API Explorer — SpecCraft AI",
  editor: "Specification — SpecCraft AI",
  diff: "Change Review — SpecCraft AI",
  export: "Export & Share — SpecCraft AI",
};

function resolveScreenFromHash(hash = "", state) {
  const clean = String(hash || "").replace(/^#\/?/, "").toLowerCase();
  if (!clean) return state?.project?.importId || state?.draft || state?.specs?.["parsed-preview"] || state?.endpoints?.length ? "overview" : "import";
  if (clean === "overview" || clean === "testing") return clean;
  if (clean === "explorer" || clean === "analysis" || clean === "routes") return "analysis";
  if (clean === "specification" || clean === "editor") return "editor";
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
  const [state, setState] = useState(loadActiveWorkspace);
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
  const [activeScreen, setActiveScreenState] = useState(() =>
    typeof window !== "undefined" ? resolveScreenFromHash(window.location.hash, state) : "import"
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
  const [aiEndpointCleared, setAiEndpointCleared] = useState(false);
  const [lastPatchUndo, setLastPatchUndo] = useState(null);
  const [testingBaseUrl, setTestingBaseUrl] = useState("");
  const aiLauncherRef = useRef(null);
  const [theme, setTheme] = useState(readInitialTheme);
  const parseMetadata = state.parseMetadata || emptyMetadata();
  const currentState = useRef(state);
  currentState.current = state;
  const [retryHealth, setRetryHealth] = useState(0);
  const [storageError, setStorageError] = useState(getStorageWarning);
  const [workspaces, setWorkspaces] = useState(() => listWorkspaces());

  function commit(next, event) {
    if (event) next = { ...next, project: { ...next.project, activity: [...(next.project.activity || []), { event, at: new Date().toISOString() }].slice(-40) } };
    currentState.current = next;
    setState(next);
    const result = syncActiveWorkspaceState(next, workspaces.find(item => item.isActive)?.id);
    if (result.ok) {
      setWorkspaces(listWorkspaces());
    }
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
      const resolved = resolveScreenFromHash(window.location.hash, currentState.current);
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
  const workspaceId = workspaces.find(item => item.isActive)?.id;
  const selectionKey = JSON.stringify(["sc-explorer-selection", workspaceId, activeProjectId]);
  useEffect(() => {
    const endpoints = currentState.current.endpoints || [];
    const initial = createDefaultExplorerState(endpoints);
    try {
      const saved = localStorage.getItem(selectionKey);
      if (endpoints.some(ep => getEndpointKey(ep) === saved)) initial.selectedKey = saved;
    } catch { /* Navigation remains available without browser storage. */ }
    setExplorerState(initial);
    setLastPatchUndo(null);
    setAiEndpointCleared(false);
    setAiExternalPrompt(null);
  }, [selectionKey]);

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

  const currentSpecRevision = Number(state.project?.specRevision || 1);

  const activeEndpointForAi = useMemo(() => {
    if (aiEndpointCleared) return null;
    const eps = state.endpoints || [];
    return eps.find((ep) => getEndpointKey(ep) === explorerState.selectedKey) || null;
  }, [aiEndpointCleared, state.endpoints, explorerState.selectedKey]);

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
    if (previous !== state) return { ok: false, error: "Project changed during import. Retry." };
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
    return commit(applyImport(previous, incoming, crypto.randomUUID()), "Source imported");
  }

  async function saveEndpointDocs(endpoints) {
    if (state !== currentState.current) return { ok: false, error: "Workspace changed. Retry the edit." };
    try {
      let next = applyEndpointDocs(state, endpoints);
      if (next.draft && next.draft !== state.draft) {
        if (state.draft?.format === "yaml" && !window.confirm("Save metadata as JSON? This converts the YAML draft and removes YAML comments.")) {
          return { ok: false, error: "Metadata edit cancelled." };
        }
        const result = await validateOpenApiSpec(next.specs["parsed-preview"]);
        if (state !== currentState.current) return { ok: false, error: "Workspace changed. Retry the edit." };
        if (!result.ok || !result.report?.is_valid) return { ok: false, error: result.error || "Metadata failed validation." };
        next = { ...next, draft: { ...next.draft, status: "valid", report: result.report } };
      }
      return commit(next);
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  function handleUpdateEndpoint({ _overlaySource, ...endpoint }) {
    return saveEndpointDocs(updateEndpointMetadata(state.endpoints, endpoint));
  }

  function handleBulkUpdateEndpoints(endpoints) {
    return saveEndpointDocs(endpoints.map(({ _overlaySource, ...endpoint }) => endpoint));
  }

  function handleDismissOrphanedKey(key) {
    commit({
      ...state,
      parseMetadata: {
        ...parseMetadata,
        orphanedOverlayKeys: parseMetadata.orphanedOverlayKeys.filter((k) => k !== key),
      },
    });
  }

  function handleReset() {
    if (storageError) return toast.warning(storageError);
    if (!window.confirm("Reset the workspace and discard its specification and draft?")) return;
    setWorkspaceEpoch((value) => value + 1);
    setFocusMode(false);
    setLastPatchUndo(null);
    commit(createDefaultState());
    setActiveScreen("import");
  }

  function handleCreateWorkspace(title) {
    if (storageError) return toast.warning(storageError);
    const res = createWorkspace(title);
    if (!res.ok) return toast.warning(res.error);
    currentState.current = res.state;
    setState(res.state);
    setWorkspaces(listWorkspaces());
    setWorkspaceEpoch((v) => v + 1);
    setLastPatchUndo(null);
    setActiveScreen("import");
    toast.success(`Created device-local workspace '${res.state.project.workspaceTitle}'.`);
  }

  function handleSwitchWorkspace(workspaceId) {
    if (storageError) return toast.warning(storageError);
    const res = switchWorkspace(workspaceId);
    if (!res.ok) return toast.warning(res.error);
    currentState.current = res.state;
    setState(res.state);
    setWorkspaces(listWorkspaces());
    setWorkspaceEpoch((v) => v + 1);
    setLastPatchUndo(null);
    toast.info(`Switched to workspace '${res.state.project.workspaceTitle || res.state.project.name}'.`);
  }

  function handleRenameWorkspace(workspaceId, newTitle) {
    if (storageError) return toast.warning(storageError);
    const res = renameWorkspace(workspaceId, newTitle);
    if (!res.ok) return toast.warning(res.error);
    if (res.activeState) {
      currentState.current = res.activeState;
      setState(res.activeState);
    }
    setWorkspaces(listWorkspaces());
  }

  function handleDuplicateWorkspace(workspaceId) {
    if (storageError) return toast.warning(storageError);
    const res = duplicateWorkspace(workspaceId);
    if (!res.ok) return toast.warning(res.error);
    currentState.current = res.state;
    setState(res.state);
    setWorkspaces(listWorkspaces());
    setWorkspaceEpoch((v) => v + 1);
    setLastPatchUndo(null);
    toast.success(`Duplicated workspace as '${res.state.project.workspaceTitle}'.`);
  }

  function handleDeleteWorkspace(workspaceId) {
    if (storageError) return toast.warning(storageError);
    const res = deleteWorkspace(workspaceId);
    if (!res.ok) return toast.warning(res.error);
    currentState.current = res.activeState;
    setState(res.activeState);
    setWorkspaces(listWorkspaces());
    setWorkspaceEpoch((v) => v + 1);
    setLastPatchUndo(null);
    toast.info("Deleted workspace; remaining workspaces preserved.");
  }

  async function handleApplyAiPatch(patch, selectedEditIds) {
    const prev = currentState.current;
    if (prev !== state || (prev.draft && prev.draft.status !== "valid")) {
      toast.warning("Validate the latest draft before applying this patch.");
      return { ok: false, error: "Draft or project changed." };
    }
    const activeSpec = prev.specs?.["parsed-preview"] || null;
    const result = applySelectedAiPatchEdits({
      patch,
      selectedEditIds,
      currentRevision: Number(prev.project?.specRevision || 1),
      spec: activeSpec,
      endpoints: prev.endpoints || [],
    });
    if (!result.ok) {
      toast.warning(result.error || "Patch could not be applied.");
      return result;
    }

    const undoSnapshot = {
      snapshot: result.snapshot,
      draft: prev.draft || null,
      specRevision: Number(prev.project?.specRevision || 1),
      appliedCount: result.appliedCount,
    };

    let report = null;
    if (result.nextSpec) {
      const checked = await validateOpenApiSpec(result.nextSpec);
      if (prev !== currentState.current) return { ok: false, error: "Project changed during validation. Review the latest revision." };
      if (!checked.ok || !checked.report?.is_valid) return { ok: false, error: checked.error || "Patch failed specification validation." };
      report = checked.report;
    }
    const nextSpecText = result.nextSpec ? JSON.stringify(result.nextSpec, null, 2) : prev.draft?.text || "";
    const nextDraft = result.nextSpec
      ? {
          format: "json",
          text: nextSpecText,
          status: "valid",
          report,
        }
      : prev.draft;

    const baseApplied = result.nextSpec
      ? applyDraft(
          { ...prev, endpoints: result.nextEndpoints },
          nextDraft,
          result.nextSpec
        )
      : {
          ...prev,
          endpoints: result.nextEndpoints,
          diff: null,
          project: {
            ...prev.project,
            specRevision: Number(prev.project?.specRevision || 1) + 1,
          },
        };

    // Ensure specRevision is strictly > previous revision even if nextSpec matched prior draft text
    const nextRev = Math.max(
      Number(prev.project?.specRevision || 1) + 1,
      Number(baseApplied.project?.specRevision || 1)
    );
    commit({
      ...baseApplied,
      project: {
        ...baseApplied.project,
        specRevision: nextRev,
      },
    }, "AI patch applied");
    setLastPatchUndo({ ...undoSnapshot, appliedRevision: nextRev });
    toast.success(`Applied ${result.appliedCount} approved AI documentation edit(s).`);
    return result;
  }

  function handleUndoAiPatch() {
    if (!lastPatchUndo) return;
    const prev = currentState.current;
    if (prev.project.specRevision !== lastPatchUndo.appliedRevision) return toast.warning("Newer edits prevent undoing this patch.");
    const { snapshot, draft: prevDraft, specRevision: prevRev } = lastPatchUndo;
    const nextSpecs = snapshot?.spec
      ? { ...prev.specs, "parsed-preview": snapshot.spec }
      : prev.specs;
    commit({
      ...prev,
      endpoints: snapshot?.endpoints || prev.endpoints,
      specs: nextSpecs,
      draft: prevDraft,
      diff: null,
      project: {
        ...prev.project,
        specRevision: Number(prev.project?.specRevision || prevRev || 1) + 1,
      },
    });
    setLastPatchUndo(null);
    toast.info("Reverted the last applied AI documentation patch.");
  }

  function handleDismissDrift() {
    const prev = currentState.current;
    commit({
      ...prev,
      parseMetadata: {
        ...prev.parseMetadata,
        previousEndpoints: [],
      },
    });
    toast.info("Kept current documentation and cleared drift notice.");
  }

  function handleSaveVersion(label = "") {
    const prev = currentState.current;
    const activeSpec = prev.specs?.["parsed-preview"];
    if (!activeSpec) {
      toast.warning("No valid specification is loaded to save as a version.");
      return;
    }
    const existingVersions = Array.isArray(prev.versions) ? prev.versions : [];
    if (prev.draft?.status !== "valid") return toast.warning("Validate the current draft first.");
    const snapshot = createVersionSnapshot({
      spec: activeSpec,
      project: prev.project,
      label,
      authorSource: "human",
      parentId: existingVersions[0]?.id || null,
    });
    if (!snapshot) return;
    const { versions, trimmedCount } = appendVersionSnapshot(existingVersions, snapshot);
    const result = commit({ ...prev, versions }, "Version saved");
    if (result.ok) {
      toast.success(
        trimmedCount > 0
          ? `Saved version '${snapshot.label}' (trimmed ${trimmedCount} oldest snapshot).`
          : `Saved version '${snapshot.label}'.`
      );
    }
  }

  async function downloadVersion(version) {
    const result = await validateOpenApiSpec(version.spec);
    if (state !== currentState.current) return;
    if (!result.report?.is_valid) return toast.warning("Unable to validate the selected historical snapshot.");
    const metadata = { status: "historical", snapshotId: version.id, specRevision: version.specRevision,
      sourceRevision: version.sourceRevision, validation: result.report };
    if (!window.confirm("Download historical snapshot " + version.label + " with its recorded source revision?")) return;
    downloadTextFile(JSON.stringify({ spec: version.spec, provenance: metadata }, null, 2), "historical-" + version.id + ".json", "application/json");
  }

  async function handleRestoreVersion(version) {
    if (!version?.spec) return;
    const prev = currentState.current;
    if (!window.confirm("Restore this snapshot as a new revision and replace the current draft?")) return;
    const checked = await validateOpenApiSpec(version.spec);
    if (prev !== currentState.current) return toast.warning("Workspace changed during validation. Select the snapshot again.");
    if (!checked.ok || !checked.report?.is_valid) return toast.warning(checked.error || "Snapshot failed validation. Current draft retained.");
    const restoredText = JSON.stringify(version.spec, null, 2);
    const nextDraft = {
      format: "json",
      text: restoredText,
      status: "valid",
      report: checked.report,
    };
    const nextState = applyDraft(prev, nextDraft, version.spec);
    const nextRev = Math.max(
      Number(prev.project?.specRevision || 1) + 1,
      Number(nextState.project?.specRevision || 1)
    );
    commit({
      ...nextState,
      project: { ...nextState.project, specRevision: nextRev, specSourceRevision: version.sourceRevision },
    });
    toast.success(`Restored '${version.label}' as new revision ${nextRev} (prior history preserved).`);
  }

  function handleCompareVersion(version) {
    if (!version?.spec) return;
    const prev = currentState.current;
    const baselineText = JSON.stringify(version.spec, null, 2);
    const targetText = JSON.stringify(prev.specs?.["parsed-preview"] || version.spec, null, 2);
    commit({
      ...prev,
      diff: {
        report: null,
        baselineText,
        targetText,
      },
    });
    setActiveScreen("diff");
  }

  function handleFocusEvidence(evidenceItem) {
    const eps = currentState.current.endpoints || [];
    const desc = String(evidenceItem?.description || "").toLowerCase();
    const srcId = String(evidenceItem?.sourceId || "");
    const filePart = srcId.split(":")[0];
    const match = eps.find((ep) => {
      const label = `${String(ep.method || "").toLowerCase()} ${String(ep.path || "").toLowerCase()}`;
      return (desc && desc.includes(label)) || (filePart && ep.source_file === filePart);
    });
    if (match) {
      setAiEndpointCleared(false);
      setExplorerState((prev) => ({
        ...prev,
        layoutMode: "explorer",
        selectedKey: getEndpointKey(match),
        activeTab: "source",
      }));
    }
    setActiveScreen("analysis");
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
        workspaces={workspaces}
        onCreateWorkspace={handleCreateWorkspace}
        onSwitchWorkspace={handleSwitchWorkspace}
        onRenameWorkspace={handleRenameWorkspace}
        onDuplicateWorkspace={handleDuplicateWorkspace}
        onDeleteWorkspace={handleDeleteWorkspace}
        backendStatus={{ ...backendStatus, online: effectiveBackendOnline }}
        onToggleLocalMode={handleToggleManualLocalMode}
        onReset={handleReset}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        navCollapsed={navCollapsed}
        onToggleNavCollapse={handleToggleNavCollapse}
        endpoints={state.endpoints || []}
        selectedEndpointKey={explorerState.selectedKey}
        onSelectEndpoint={(ep) => {
          setExplorerState((prev) => ({ ...prev, selectedKey: getEndpointKey(ep) }));
          if (!["analysis", "editor", "testing"].includes(activeScreen)) {
            setActiveScreen("analysis");
          } else if (activeScreen === "editor") {
            setSpecViewRequest({ mode: "split", path: ep.path, nonce: Date.now() });
          }
        }}
      />

      {/* Persistent Docked Right AI Assistant Sidebar */}
      <AiCopilotDrawer
        isOpen={aiCopilotOpen}
        width={aiSidebarWidth}
        onWidthChange={setAiSidebarWidth}
        onClose={() => handleToggleAiCopilot(false)}
        key={state.project.projectId}
        project={{
          id: state.project.projectId,
          title: state.project.name || state.specs?.["parsed-preview"]?.info?.title,
          origin: state.project.origin,
          ref: state.project.ref,
        }}
        specRevision={currentSpecRevision}
        screen={activeScreen}
        diffReport={state.diff?.report || null}
        endpoints={state.endpoints || []}
        schemas={parseMetadata.schemas}
        spec={state.specs?.["parsed-preview"] || null}
        validationReport={state.draft?.report || null}
        activeEndpoint={activeEndpointForAi}
        externalPrompt={aiExternalPrompt}
        onClearActiveEndpoint={() => setAiEndpointCleared(true)}
        onFocusEndpoint={handleFocusEvidence}
        onApplyAiPatch={handleApplyAiPatch}
        onUndoAiPatch={handleUndoAiPatch}
        lastPatchUndo={lastPatchUndo}
        onNavigate={(screenId) => setActiveScreen(screenId)}
      />

      {/* Main Studio Workspace */}
      <main id="main-content" tabIndex={-1} className="sc-main-content d-flex flex-column">
        <header className="sc-workspace-header" aria-label="Workspace header">
          <div className="d-flex align-items-center gap-2 min-width-0 small">
            <span className="fw-semibold text-truncate">
              {state.project?.workspaceTitle || state.project?.name || "SpecCraft AI"}
            </span>
            <span className="text-muted">/</span>
            <span className="text-secondary text-capitalize">{activeScreen === "analysis" ? "API Explorer" : activeScreen === "diff" ? "Change Review" : activeScreen}</span>
          </div>
          <div className="d-flex align-items-center gap-2 flex-shrink-0">
            <span className="badge bg-secondary-subtle text-secondary border sc-tabular-nums" style={{ fontSize: "11px" }}>
              rev {currentSpecRevision}
            </span>
            <button
              type="button"
              ref={aiLauncherRef}
              className={`btn btn-sm ${aiCopilotOpen ? "btn-primary" : "btn-outline-secondary"}`}
              onClick={() => handleToggleAiCopilot(!aiCopilotOpen)}
              aria-expanded={aiCopilotOpen}
              aria-label={aiCopilotOpen ? "Close AI Assistant" : "Open AI Assistant"}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>AI Assistant</span>
            </button>
          </div>
        </header>
        {storageError && (
          <div className="alert alert-danger m-3 mb-0" role="alert">
            {storageError}{" "}
            <button onClick={() => downloadTextFile(JSON.stringify(workspaceRecovery(currentState.current), null, 2), "speccraft-recovery.json", "application/json")}>Download recovery copy</button>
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

        <div key={[activeScreen, workspaceEpoch, state.project.projectId].join(":")} className="sc-page-container sc-screen-enter">
          {activeScreen === "overview" && <ProjectOverview state={state} onNavigate={(screen, documentedOnly = false) => {
            if (screen === "analysis") setExplorerState(prev => ({ ...createDefaultExplorerState(state.endpoints), selectedKey: prev.selectedKey, documentedOnly }));
            setActiveScreen(screen);
          }} />}
          {activeScreen === "testing" && (
            <section className="pb-4" aria-label="API Testing workspace">
              <div className="sc-page-header">
                <div>
                  <h1 className="sc-page-title">API Testing</h1>
                  <p className="sc-page-subtitle">
                    Revision <code>{currentSpecRevision}</code>
                    {explorerState.selectedKey ? (
                      <>
                        {" "}· Selected: <code>{explorerState.selectedKey}</code>
                      </>
                    ) : null}
                  </p>
                </div>
                <div className="d-flex align-items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary"
                    onClick={() => setActiveScreen("analysis")}
                  >
                    Back to Explorer
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary"
                    onClick={() => setActiveScreen("editor")}
                  >
                    Open in Editor
                  </button>
                </div>
              </div>

              <div className="sc-card p-3 mb-3 small">
                <div className="row g-2 align-items-end">
                  <div className="col-12 col-md-7">
                    <label htmlFor="testing-base-url" className="form-label mb-1 fw-semibold">
                      Local Environment Base URL (Session-only, never exported)
                    </label>
                    <input
                      id="testing-base-url"
                      type="url"
                      className="form-control form-control-sm font-monospace"
                      placeholder="https://staging.api.example.com or http://localhost:8000"
                      value={testingBaseUrl}
                      onChange={(e) => setTestingBaseUrl(e.target.value)}
                    />
                  </div>
                  <div className="col-12 col-md-5 text-muted">
                    <strong>Real vs Mock:</strong> Requests sent through Scalar hit the selected server URL; sample payloads are illustrative only (contract verification lands in 6D).
                  </div>
                </div>
              </div>

              <SwaggerPreview
                spec={
                  state.specs?.["parsed-preview"] && testingBaseUrl.trim()
                    ? {
                        ...state.specs["parsed-preview"],
                        servers: [
                          { url: testingBaseUrl.trim(), description: "Local testing override" },
                          ...(state.specs["parsed-preview"].servers || []),
                        ],
                      }
                    : state.specs?.["parsed-preview"]
                }
                theme={theme}
                allowDownload={false}
              />
            </section>
          )}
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
              previousEndpoints={parseMetadata.previousEndpoints || []}
              lastDriftCheckAt={parseMetadata.lastDriftCheckAt || null}
              onDismissDrift={handleDismissDrift}
              explorerState={explorerState}
              onExplorerStateChange={(next) => {
                setAiEndpointCleared(false);
                setExplorerState(next);
                try { localStorage.setItem(selectionKey, next.selectedKey || ""); } catch { /* Optional navigation preference. */ }
              }}
              onDismissOrphanedKey={handleDismissOrphanedKey}
              onUpdateEndpoint={handleUpdateEndpoint}
              onBulkUpdateEndpoints={handleBulkUpdateEndpoints}
              onInspectInSpec={(ep) => {
                setSpecViewRequest({ mode: "split", path: ep?.path || null, nonce: Date.now() });
                setActiveScreen("editor");
              }}
              onTestInReference={(ep) => {
                if (ep) {
                  setExplorerState((prev) => ({ ...prev, selectedKey: getEndpointKey(ep) }));
                }
                setActiveScreen("testing");
              }}
              onAskAiAboutEndpoint={(ep, customPrompt) => {
                setAiEndpointCleared(false);
                if (ep) {
                  setExplorerState((prev) => ({ ...prev, selectedKey: getEndpointKey(ep) }));
                }
                const methodUpper = ep ? (ep.method || "").toUpperCase() : "";
                setAiExternalPrompt({
                  id: Date.now(),
                  text:
                    customPrompt ||
                    `Explain ${methodUpper} ${ep.path}, its parameters, and any missing documentation.`,
                });
                handleToggleAiCopilot(true);
              }}
              onAskAiAboutQualityIssue={(issue, ep) => {
                setAiEndpointCleared(false);
                if (ep) {
                  setExplorerState((prev) => ({ ...prev, selectedKey: getEndpointKey(ep) }));
                }
                setAiExternalPrompt({
                  id: Date.now(),
                  text: `Suggest a documentation patch to fix this quality finding: ${issue.reason || issue.message}${issue.path ? ` (${issue.method ? `${issue.method} ` : ""}${issue.path})` : ""}.`,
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
              project={state.project}
              generatedBase={parseMetadata.generatedSpec}
              initialSpec={state.specs?.["parsed-preview"] || null}
              theme={theme}
              draft={state.draft}
              initialViewMode={specViewRequest.mode}
              focusPath={specViewRequest.nonce ? specViewRequest.path : null}
              focusMode={focusMode}
              onToggleFocusMode={() => setFocusMode((v) => !v)}
              versions={state.versions || []}
              onSaveVersion={handleSaveVersion}
              onRestoreVersion={handleRestoreVersion}
              onCompareVersion={handleCompareVersion}
              onDraftChange={(draft, document, synchronized = false) => {
                if (state !== currentState.current) return;
                const next = applyDraft(state, draft, document);
                if (synchronized) {
                  next.project.specSourceRevision = state.project.sourceRevision;
                  next.parseMetadata = { ...next.parseMetadata, generatedSpec: synchronized };
                }
                commit(next, synchronized ? "Source synchronized" : null);
              }}
              onNavigate={setActiveScreen}
            />
          )}

          {activeScreen === "diff" && (
            <SpecificationDiffPage
              endpoints={state.endpoints}
              schemas={parseMetadata.schemas}
              project={state.project}
              currentSpec={state.specs?.["parsed-preview"] || null}
              specRevision={currentSpecRevision}
              versions={state.versions || []}
              reviews={state.reviews || []}
              savedDiff={state.diff}
              onDiffChange={(diff) => {
                const current = currentState.current;
                if (state.project === current.project) commit({ ...current, diff });
              }}
              onCreateMobileReviewSession={(pkg) => {
                const current = currentState.current;
                if (state.project !== current.project) return;
                const sessionRecord = {
                  id: pkg.session_id,
                  package: pkg,
                  importedDecisions: [],
                  decisionsByChangeId: {},
                  summary: {
                    total: pkg.changes.length,
                    approved: 0,
                    changes_requested: 0,
                    deferred: 0,
                    pending: pkg.changes.length,
                  },
                  stale: false,
                  createdAt: pkg.created_at,
                  updatedAt: pkg.created_at,
                };
                const existing = Array.isArray(current.reviews) ? current.reviews : [];
                commit(
                  { ...current, reviews: [sessionRecord, ...existing].slice(0, 10) },
                  "Mobile review session created"
                );
              }}
              onImportMobileDecisions={(sessionId, reconciled) => {
                const current = currentState.current;
                if (state.project !== current.project) return;
                const existing = Array.isArray(current.reviews) ? current.reviews : [];
                const nextReviews = existing.map((rev) =>
                  rev.id === sessionId
                    ? {
                        ...rev,
                        importedDecisions: reconciled.importedDecisions,
                        decisionsByChangeId: reconciled.decisionsByChangeId,
                        summary: reconciled.summary,
                        stale: reconciled.isStale,
                        updatedAt: new Date().toISOString(),
                      }
                    : rev
                );
                commit({ ...current, reviews: nextReviews }, "Mobile review imported");
              }}
              onAskAiAboutChange={(change) => {
                setAiExternalPrompt({
                  id: Date.now(),
                  text: `Explain consumer impact and migration guidance for ${change.method || ""} ${change.path || ""} (${change.severity || (change.is_breaking ? "breaking" : "non_breaking")}): ${change.description}`,
                });
                handleToggleAiCopilot(true);
              }}
              onNavigate={setActiveScreen}
            />
          )}

          {activeScreen === "export" && state.versions?.length > 0 && (
            <details><summary>Export a saved historical version</summary>
              {state.versions.map(version => <button key={version.id} onClick={() => downloadVersion(version)}>{version.label} · revision {version.specRevision}</button>)}
            </details>
          )}
          {activeScreen === "export" && state.draft && state.draft.status !== "valid" && (
            <div className="alert alert-warning">
              Exports blocked: repair or validate your draft in Specification first.
            </div>
          )}
          {activeScreen === "export" && (!state.draft || state.draft.status === "valid") && (
            <ExportCenterPage
              key={[currentSpecRevision, state.project.sourceRevision, state.project.specSourceRevision].join(":")}
              project={state.project}
              draft={state.draft}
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
                  commit({ ...nextState, draft: null, diff: null, project: { ...state.project,
                    sourceKind: state.project.sourceRevision ? state.project.sourceKind : "spec",
                    specRevision: currentSpecRevision + 1, specSourceRevision: null } });
                }
              }}
              onNavigate={setActiveScreen}
            />
          )}
        </div>
        <footer className="sc-workspace-footer" aria-label="Workspace status bar">
          <span>
            Revision {currentSpecRevision} · {state.draft?.status === "valid" ? "Spec valid" : state.draft ? `Draft ${state.draft.status}` : "No spec"}
          </span>
          <span>{effectiveBackendOnline ? "Backend connected" : "Local mode"}</span>
        </footer>
      </main>
    </div>
  );
}
