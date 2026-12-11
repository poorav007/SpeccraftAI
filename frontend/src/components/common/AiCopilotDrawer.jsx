import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Info,
  KeyRound,
  Lock,
  Maximize2,
  Minimize2,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { queryAiAssistant } from "../../services/apiClient.js";
import {
  answerCopilotPrompt,
  buildBoundedAssistantContext,
  clearByokConfig,
  getProviderBadge,
  getUndocumentedEndpoints,
  readByokConfig,
  saveByokConfig,
} from "../../utils/aiHelpers.js";
import { analyzeDocumentationQuality } from "../../utils/docQuality.js";

const DEFAULT_WIDTH = 360;
const EXPANDED_WIDTH = 520;
const MIN_WIDTH = 300;
const MAX_WIDTH = 560;

function makeInitialMessages(projectTitle) {
  return [
    {
      id: "welcome",
      role: "assistant",
      provider: "offline",
      text: `Ask about ${projectTitle ? `'${projectTitle}'` : "your imported project"}: routes, documentation gaps, schema quality, or breaking changes. Suggestions require your explicit approval before modifying specs.`,
      evidence: [],
      limitations: [],
    },
  ];
}

function formatPatchValue(val) {
  if (val === undefined || val === null || val === "") return "<empty>";
  if (typeof val === "string") return val;
  return JSON.stringify(val);
}

function PatchProposalCard({
  patch,
  currentRevision,
  statusState,
  onAccept,
  onReject,
}) {
  const edits = Array.isArray(patch?.edits) ? patch.edits : [];
  const [selectedIds, setSelectedIds] = useState(() => edits.map((e) => e.id));
  const isStale = Boolean(
    patch?.baseRevision !== undefined &&
      patch?.baseRevision !== null &&
      currentRevision !== undefined &&
      currentRevision !== null &&
      Number(patch.baseRevision) !== Number(currentRevision)
  );
  const resolved = statusState?.status === "applied" || statusState?.status === "rejected";

  function toggleEdit(id) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  return (
    <div className="mt-2 p-2 rounded border" style={{ background: "var(--sc-elevated)" }}>
      <div className="d-flex justify-content-between align-items-center gap-2 mb-1 flex-wrap">
        <span className="fw-semibold text-primary d-inline-flex align-items-center gap-1" style={{ fontSize: "11.5px" }}>
          <Sparkles size={12} aria-hidden="true" />
          <span>Reviewable Spec Patch ({patch?.method} {patch?.path || "info"})</span>
        </span>
        {statusState?.status === "applied" && (
          <span className="badge bg-success-subtle text-success border border-success-subtle">
            Applied ({statusState.appliedCount})
          </span>
        )}
        {statusState?.status === "rejected" && (
          <span className="badge bg-secondary-subtle text-secondary border">Rejected</span>
        )}
      </div>

      {patch?.explanation && (
        <div className="text-secondary mb-2" style={{ fontSize: "11.5px" }}>
          {patch.explanation}
        </div>
      )}

      {isStale && !resolved && (
        <div className="alert alert-warning py-1 px-2 mb-2 d-flex align-items-center gap-1" style={{ fontSize: "11px" }}>
          <AlertTriangle size={12} aria-hidden="true" />
          <span>Stale patch: specification changed (rev {patch.baseRevision} vs {currentRevision}). Request a fresh suggestion.</span>
        </div>
      )}

      {statusState?.error && (
        <div className="alert alert-danger py-1 px-2 mb-2" style={{ fontSize: "11px" }}>
          {statusState.error}
        </div>
      )}

      <div className="d-flex flex-column gap-2 mb-2">
        {edits.map((edit) => {
          const checked = selectedIds.includes(edit.id);
          return (
            <label
              key={edit.id}
              className="p-2 rounded border d-block mb-0"
              style={{ background: "var(--sc-surface)", cursor: resolved ? "default" : "pointer" }}
            >
              <div className="d-flex align-items-center gap-2 mb-1">
                <input
                  type="checkbox"
                  className="form-check-input mt-0"
                  checked={checked}
                  disabled={resolved || isStale}
                  onChange={() => toggleEdit(edit.id)}
                />
                <code className="fw-semibold" style={{ fontSize: "11px" }}>
                  {edit.field}
                </code>
              </div>
              <div className="sc-diff-strip" style={{ fontSize: "11px" }}>
                <div className="sc-diff-before text-break">- {formatPatchValue(edit.before)}</div>
                <div className="sc-diff-after text-break">+ {formatPatchValue(edit.after)}</div>
              </div>
            </label>
          );
        })}
      </div>

      {!resolved && (
        <div className="d-flex align-items-center gap-2 flex-wrap">
          <button
            type="button"
            className="btn btn-primary btn-sm py-1 px-2 d-inline-flex align-items-center gap-1"
            disabled={isStale || selectedIds.length === 0}
            onClick={() => onAccept?.(selectedIds)}
          >
            <Check size={12} aria-hidden="true" />
            <span>Accept Selected ({selectedIds.length})</span>
          </button>
          <button
            type="button"
            className="btn btn-outline-secondary btn-sm py-1 px-2"
            onClick={() => onReject?.()}
          >
            Reject
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Contextual Persistent Docked Right AI Assistant Sidebar.
 * Features provider-backed /api/ai/assistant queries, AbortController Cancel/Retry,
 * "What's shared" transparency disclosure, evidence links, reviewable Before/After
 * patch approval cards, and one-click undo.
 */
export default function AiCopilotDrawer({
  isOpen = true,
  width = DEFAULT_WIDTH,
  onWidthChange,
  onClose,
  project = null,
  specRevision = 1,
  screen = "import",
  endpoints = [],
  schemas = {},
  spec = null,
  validationReport = null,
  diffReport = null,
  activeEndpoint = null,
  externalPrompt = null,
  onClearActiveEndpoint,
  onFocusEndpoint,
  onApplyAiPatch,
  onUndoAiPatch,
  lastPatchUndo = null,
  onNavigate,
}) {
  const [prompt, setPrompt] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [messages, setMessages] = useState(() => makeInitialMessages(project?.title));
  const [patchStatuses, setPatchStatuses] = useState({});
  const [showSharedDetails, setShowSharedDetails] = useState(false);

  const [byok, setByok] = useState(() => readByokConfig());
  const [showByok, setShowByok] = useState(false);
  const inputRef = useRef(null);
  const isResizingRef = useRef(false);
  const requestAbortRef = useRef(null);

  const isExpanded = width >= EXPANDED_WIDTH - 20;
  const lastExternalPromptId = useRef(null);

  const qualityReport = useMemo(
    () => analyzeDocumentationQuality(spec, endpoints),
    [spec, endpoints]
  );

  const quickChips = useMemo(() => {
    const chips = ["Summarize this API", "List undocumented routes"];
    if (screen === "diff" || diffReport?.changes?.length) {
      chips.push("Explain breaking changes");
    }
    if (activeEndpoint) {
      chips.push(`Suggest docs patch for ${String(activeEndpoint.method || "GET").toUpperCase()} ${activeEndpoint.path}`);
    } else if (qualityReport.issues.length > 0) {
      chips.push("Audit documentation quality gaps");
    } else if (!chips.includes("Explain breaking changes")) {
      chips.push("Explain breaking changes");
    }
    return chips.slice(0, 4);
  }, [screen, diffReport, activeEndpoint, qualityReport.issues.length]);

  const { sharedSummary } = useMemo(
    () =>
      buildBoundedAssistantContext({
        prompt,
        project: { ...project, specRevision },
        screen,
        selectedEndpoint: activeEndpoint,
        endpoints,
        schemas,
        spec,
        validationReport,
        diffReport,
        qualityReport,
        history: messages,
      }),
    [prompt, project, specRevision, screen, activeEndpoint, endpoints, schemas, spec, validationReport, diffReport, qualityReport, messages]
  );

  useEffect(() => {
    if (isOpen) inputRef.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (externalPrompt?.id && externalPrompt.id !== lastExternalPromptId.current && externalPrompt.text) {
      lastExternalPromptId.current = externalPrompt.id;
      setPrompt(externalPrompt.text);
      if (isOpen) inputRef.current?.focus();
    }
  }, [externalPrompt, isOpen]);

  useEffect(() => {
    setIsThinking(false);
    return () => requestAbortRef.current?.abort();
  }, [specRevision]);

  useEffect(() => {
    function onPointerMove(e) {
      if (!isResizingRef.current) return;
      const nextWidth = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - e.clientX));
      onWidthChange?.(nextWidth);
    }
    function onPointerUp() {
      isResizingRef.current = false;
    }
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [onWidthChange]);

  function handleSaveByok(next) {
    setByok(next);
    saveByokConfig(next);
  }

  function handleClearByok() {
    const empty = { provider: "server", apiKey: "", ollamaUrl: "" };
    setByok(empty);
    clearByokConfig();
  }

  function handleToggleExpand() {
    onWidthChange?.(isExpanded ? DEFAULT_WIDTH : EXPANDED_WIDTH);
  }

  function handleCancelRequest() {
    requestAbortRef.current?.abort();
    requestAbortRef.current = null;
    setIsThinking(false);
  }

  async function handleAsk(questionText) {
    const q = String(questionText ?? prompt).trim();
    if (!q || isThinking) return;

    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;

    const historyBeforeTurn = messages.slice(-6);
    const userMsg = { id: `u-${Date.now()}`, role: "user", text: q };
    setMessages((prev) => [...prev, userMsg]);
    if (questionText === undefined) setPrompt("");
    setIsThinking(true);

    const { payload } = buildBoundedAssistantContext({
      prompt: q,
      project: { ...project, specRevision },
      screen,
      selectedEndpoint: activeEndpoint,
      endpoints,
      schemas,
      spec,
      validationReport,
      diffReport,
      qualityReport,
      history: historyBeforeTurn,
    });

    const res = await queryAiAssistant(payload, { signal: controller.signal });
    if (requestAbortRef.current !== controller) return;
    if (controller.signal.aborted) {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          provider: "offline",
          text: "Request cancelled before completion.",
          cancelled: true,
          retryPrompt: q,
        },
      ]);
      setIsThinking(false);
      return;
    }

    if (res.ok && res.data) {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          provider: res.data.provider || "offline",
          usedFallback: Boolean(res.data.used_fallback),
          fallbackReason: res.data.fallback_reason || null,
          text: res.data.message || "",
          evidence: res.data.evidence || [],
          suggestions: res.data.suggestions || [],
          limitations: res.data.limitations || [],
          patch: res.data.patch || null,
          retryPrompt: res.data.used_fallback ? q : null,
        },
      ]);
      setIsThinking(false);
      return;
    }

    // Backend unreachable -> deterministic client fallback
    const offlineReply = answerCopilotPrompt({
      prompt: q,
      endpoints,
      schemas,
      spec,
      diffReport,
    });
    setMessages((prev) => [
      ...prev,
      {
        id: `a-${Date.now()}`,
        role: "assistant",
        provider: "offline",
        usedFallback: true,
        fallbackReason: res.error || "Backend AI Assistant endpoint unreachable; answered using local AST rules.",
        text: offlineReply,
        evidence: activeEndpoint
          ? [
              {
                sourceId: `${activeEndpoint.source_file || "route"}:${activeEndpoint.line_number || 1}`,
                description: `${String(activeEndpoint.method || "GET").toUpperCase()} ${activeEndpoint.path}`,
              },
            ]
          : [],
        limitations: ["Backend AI service was unreachable; answer generated from local deterministic rules."],
        retryPrompt: q,
      },
    ]);
    setIsThinking(false);
  }

  async function handleAcceptPatch(msgId, patch, selectedEditIds) {
    if (!onApplyAiPatch) return;
    const result = await onApplyAiPatch(patch, selectedEditIds);
    if (result?.ok) {
      setPatchStatuses((prev) => ({
        ...prev,
        [msgId]: { status: "applied", appliedCount: result.appliedCount || selectedEditIds.length },
      }));
    } else {
      setPatchStatuses((prev) => ({
        ...prev,
        [msgId]: { status: "error", error: result?.error || "Patch could not be applied." },
      }));
    }
  }

  function handleRejectPatch(msgId) {
    setPatchStatuses((prev) => ({
      ...prev,
      [msgId]: { status: "rejected" },
    }));
  }

  const undocumentedCount = getUndocumentedEndpoints(endpoints).length;

  return (
    <aside
      className="sc-right-ai-sidebar"
      data-open={isOpen ? "true" : "false"}
      inert={!isOpen ? "" : undefined}
      aria-hidden={!isOpen}
      aria-labelledby="ai-copilot-title"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose?.();
        }
      }}
    >
      {/* Left-edge Resize Handle (clamped >= 300px) */}
      <div
        className="sc-ai-resize-handle"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize AI Assistant panel"
        tabIndex={0}
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={width}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            onWidthChange?.(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width + (event.key === "ArrowLeft" ? 20 : -20))));
          }
        }}
        onPointerDown={(e) => {
          e.preventDefault();
          isResizingRef.current = true;
        }}
      />

      {/* Frosted Header with BYOK, Clear, Expand + Dismiss */}
      <div className="p-3 d-flex justify-content-between align-items-center drawer-header-frosted gap-2">
        <div className="d-flex align-items-center gap-2 min-width-0">
          <span className="sc-brand-mark" aria-hidden="true">
            <Sparkles size={14} />
          </span>
          <div className="min-width-0">
            <h2 id="ai-copilot-title" className="h6 mb-0 fw-bold text-truncate">
              AI Assistant
            </h2>
            <div className="text-muted sc-tabular-nums text-truncate" style={{ fontSize: "11px" }}>
              {activeEndpoint
                ? `${(activeEndpoint.method || "").toUpperCase()} ${activeEndpoint.path}`
                : `${endpoints.length} route(s) · ${undocumentedCount} undocumented`}
            </div>
          </div>
        </div>

        <div className="d-flex align-items-center gap-1 flex-shrink-0">
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary py-1 px-2"
            onClick={() => {
              setMessages(makeInitialMessages(project?.title));
              setPatchStatuses({});
            }}
            aria-label="Clear AI Assistant conversation history"
            title="Clear project conversation history"
          >
            <Trash2 size={12} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`btn btn-sm ${showByok ? "btn-primary" : "btn-outline-secondary"} py-1 px-2`}
            onClick={() => setShowByok((v) => !v)}
            aria-expanded={showByok}
            title="Configure Gemini or OpenAI credentials"
          >
            <KeyRound size={12} aria-hidden="true" />
            <span>BYOK</span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary py-1 px-2"
            onClick={handleToggleExpand}
            aria-label={isExpanded ? "Restore AI Assistant width" : "Expand AI Assistant width"}
            title={isExpanded ? "Restore default width" : "Expand AI Assistant"}
          >
            {isExpanded ? <Minimize2 size={13} aria-hidden="true" /> : <Maximize2 size={13} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary py-1 px-2"
            aria-label="Dismiss AI Assistant"
            title="Dismiss AI Assistant"
            onClick={onClose}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Context Strip & "What's Shared" Disclosure */}
      <div className="px-3 py-2 border-bottom small" style={{ background: "var(--sc-elevated)", fontSize: "11.5px" }}>
        <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap">
          <div className="d-flex align-items-center gap-1 flex-wrap">
            <span className="badge bg-secondary-subtle text-secondary border">Screen: {screen}</span>
            {activeEndpoint && (
              <span className="badge bg-primary-subtle text-primary border border-primary-subtle d-inline-flex align-items-center gap-1">
                <span>{(activeEndpoint.method || "").toUpperCase()} {activeEndpoint.path}</span>
                {onClearActiveEndpoint && (
                  <button
                    type="button"
                    className="btn-close"
                    style={{ fontSize: "8px" }}
                    aria-label="Clear selected endpoint scope"
                    onClick={onClearActiveEndpoint}
                  />
                )}
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn btn-link btn-sm p-0 text-decoration-none d-inline-flex align-items-center gap-1"
            style={{ fontSize: "11px" }}
            aria-expanded={showSharedDetails}
            onClick={() => setShowSharedDetails((v) => !v)}
          >
            <Info size={11} aria-hidden="true" />
            <span>What&apos;s shared</span>
            {showSharedDetails ? <ChevronUp size={11} aria-hidden="true" /> : <ChevronDown size={11} aria-hidden="true" />}
          </button>
        </div>

        {showSharedDetails && (
          <div className="mt-2 p-2 rounded border text-secondary" style={{ background: "var(--sc-surface)", fontSize: "11px" }}>
            <div><strong>Project:</strong> {sharedSummary.projectName} (rev {specRevision})</div>
            <div><strong>Bounded context:</strong> {sharedSummary.endpointCount} route summaries, {sharedSummary.sourceEvidenceCount} excerpt(s), {sharedSummary.qualityIssueCount} quality finding(s)</div>
            <div><strong>Privacy:</strong> Credentials and tokens are redacted client-side before sending. Full repository archives are never uploaded.</div>
          </div>
        )}
      </div>

      {/* One-Click Undo Banner */}
      {lastPatchUndo && onUndoAiPatch && (
        <div className="px-3 py-2 border-bottom bg-info-subtle text-info-emphasis d-flex justify-content-between align-items-center gap-2 small">
          <span>Applied {lastPatchUndo.appliedCount} AI edit(s)</span>
          <button
            type="button"
            className="btn btn-sm btn-outline-info py-0 px-2 d-inline-flex align-items-center gap-1"
            onClick={() => onUndoAiPatch()}
          >
            <Undo2 size={12} aria-hidden="true" />
            <span>Undo</span>
          </button>
        </div>
      )}

      {/* Optional BYOK Config Panel (sessionStorage ONLY) */}
      {showByok && (
        <div className="p-3 border-bottom" style={{ background: "var(--sc-elevated)" }}>
          <div className="d-flex justify-content-between align-items-center mb-2">
            <span className="small fw-semibold d-inline-flex align-items-center gap-1">
              <Lock size={12} className="text-primary" aria-hidden="true" />
              <span>BYOK (sessionStorage only)</span>
            </span>
            {(byok.apiKey || byok.ollamaUrl) && (
              <button
                type="button"
                className="btn btn-link btn-sm p-0 text-danger text-decoration-none d-inline-flex align-items-center gap-1"
                onClick={handleClearByok}
              >
                <Trash2 size={12} aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
          </div>

          <div className="d-flex flex-column gap-2">
            <div>
              <label htmlFor="byok-provider" className="form-label mb-1">
                Provider
              </label>
              <select
                id="byok-provider"
                className="form-select form-select-sm"
                value={byok.provider}
                onChange={(e) => handleSaveByok({ ...byok, provider: e.target.value })}
              >
                <option value="server">Offline helpers</option>
                <option value="gemini">Gemini</option>
                <option value="openai">OpenAI</option>
              </select>
            </div>
            <div className="row g-2">
              <div className="col-6">
                <label htmlFor="byok-key" className="form-label mb-1">
                  Gemini / OpenAI Key
                </label>
                <input
                  id="byok-key"
                  type="password"
                  autoComplete="off"
                  className="form-control form-control-sm font-monospace"
                  placeholder="AIza... or sk-..."
                  value={byok.apiKey}
                  onChange={(e) => handleSaveByok({ ...byok, apiKey: e.target.value })}
                />
              </div>
            </div>
          </div>
          <div className="form-text mt-1" style={{ fontSize: "11px" }}>
            Using a provider sends its key and the selected context through the backend. The browser keeps settings in session storage.
          </div>
        </div>
      )}

      {/* Messages Feed */}
      <div className="p-3 flex-grow-1 overflow-auto d-flex flex-column gap-2">
        {messages.map((msg, idx) => {
          const badge = msg.role === "assistant" && msg.provider ? getProviderBadge(msg.provider) : null;
          const msgKey = msg.id || String(idx);
          return (
            <div
              key={msgKey}
              className={`p-3 rounded small ${msg.role === "user" ? "ms-auto" : "me-auto sc-card"}`}
              style={
                msg.role === "user"
                  ? {
                      maxWidth: "88%",
                      background: "var(--sc-accent-subtle)",
                      border: "1px solid var(--sc-post-border)",
                      color: "var(--sc-text-primary)",
                      whiteSpace: "pre-wrap",
                    }
                  : {
                      maxWidth: "98%",
                      whiteSpace: "pre-wrap",
                    }
              }
            >
              {msg.role === "assistant" && badge && (
                <div className="d-flex justify-content-between align-items-center gap-2 mb-1 flex-wrap">
                  <span className={`badge ${badge.badgeClass}`} style={{ fontSize: "10px" }}>
                    {badge.label}
                  </span>
                  {msg.retryPrompt && (
                    <button
                      type="button"
                      className="btn btn-link btn-sm p-0 text-decoration-none d-inline-flex align-items-center gap-1"
                      style={{ fontSize: "11px" }}
                      disabled={isThinking}
                      onClick={() => handleAsk(msg.retryPrompt)}
                    >
                      <RotateCcw size={11} aria-hidden="true" />
                      <span>Retry</span>
                    </button>
                  )}
                </div>
              )}

              {msg.usedFallback && msg.fallbackReason && (
                <div className="alert alert-warning py-1 px-2 mb-2" style={{ fontSize: "11px" }}>
                  <strong>Fallback used:</strong> {msg.fallbackReason}
                </div>
              )}

              <div>{msg.text}</div>

              {Array.isArray(msg.suggestions) && msg.suggestions.length > 0 && (
                <ul className="mt-2 mb-0 ps-3 text-secondary" style={{ fontSize: "11.5px" }}>
                  {msg.suggestions.map((s, sIdx) => (
                    <li key={sIdx}>{s}</li>
                  ))}
                </ul>
              )}

              {Array.isArray(msg.evidence) && msg.evidence.length > 0 && (
                <div className="mt-2 pt-2 border-top d-flex flex-column gap-1" style={{ fontSize: "11px" }}>
                  <span className="fw-semibold text-muted">Evidence</span>
                  {msg.evidence.map((ev, eIdx) => (
                    <button
                      key={eIdx}
                      type="button"
                      className="btn btn-link btn-sm p-0 text-start text-decoration-none"
                      style={{ fontSize: "11px" }}
                      onClick={() => {
                        if (onFocusEndpoint) {
                          onFocusEndpoint(ev);
                        } else {
                          onNavigate?.("analysis");
                        }
                      }}
                    >
                      <code>{ev.sourceId}</code> — {ev.description}
                    </button>
                  ))}
                </div>
              )}

              {Array.isArray(msg.limitations) && msg.limitations.length > 0 && (
                <div className="mt-2 text-muted" style={{ fontSize: "11px" }}>
                  <strong>Note:</strong> {msg.limitations.join(" ")}
                </div>
              )}

              {msg.patch && (
                <PatchProposalCard
                  patch={msg.patch}
                  currentRevision={specRevision}
                  statusState={patchStatuses[msgKey]}
                  onAccept={(selectedIds) => handleAcceptPatch(msgKey, msg.patch, selectedIds)}
                  onReject={() => handleRejectPatch(msgKey)}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom Prompt Box + Ask/Edit/Audit Actions */}
      <div className="p-3 border-top" style={{ background: "var(--sc-elevated)" }}>
        <div className="d-flex align-items-center justify-content-between gap-2 mb-2">
          <div className="sc-segmented" role="group" aria-label="AI Assistant mode">
            <button
              type="button"
              className="sc-segmented-btn"
              style={{ minHeight: "24px", padding: "2px 8px", fontSize: "11px" }}
              disabled={isThinking}
              onClick={() =>
                handleAsk(
                  activeEndpoint
                    ? `Explain ${(activeEndpoint.method || "").toUpperCase()} ${activeEndpoint.path} and its contract.`
                    : "Explain the overall API structure and key routes."
                )
              }
            >
              Ask
            </button>
            <button
              type="button"
              className="sc-segmented-btn"
              style={{ minHeight: "24px", padding: "2px 8px", fontSize: "11px" }}
              disabled={isThinking}
              onClick={() =>
                handleAsk(
                  activeEndpoint
                    ? `Propose a reviewable documentation patch for ${(activeEndpoint.method || "").toUpperCase()} ${activeEndpoint.path}.`
                    : "Propose documentation improvements for undocumented endpoints."
                )
              }
            >
              Edit
            </button>
            <button
              type="button"
              className="sc-segmented-btn"
              style={{ minHeight: "24px", padding: "2px 8px", fontSize: "11px" }}
              disabled={isThinking}
              onClick={() =>
                handleAsk(
                  "Audit this API specification for missing documentation, schema gaps, and breaking-change risks."
                )
              }
            >
              Audit
            </button>
          </div>
          <span className="text-muted" style={{ fontSize: "10.5px" }}>
            {activeEndpoint ? "Endpoint scope" : "Project scope"}
          </span>
        </div>

        <div className="d-flex flex-wrap gap-1 mb-2">
          {quickChips.map((chip) => (
            <button
              key={chip}
              type="button"
              className="btn btn-sm btn-outline-secondary py-1 px-2"
              style={{ fontSize: "11px" }}
              onClick={() => handleAsk(chip)}
              disabled={isThinking}
            >
              {chip}
            </button>
          ))}
          {undocumentedCount > 0 && onNavigate && (
            <button
              type="button"
              className="btn btn-sm btn-outline-primary py-1 px-2"
              style={{ fontSize: "11px" }}
              onClick={() => onNavigate("analysis")}
            >
              <Sparkles size={11} aria-hidden="true" />
              <span>Enrich {undocumentedCount} routes</span>
            </button>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAsk();
          }}
        >
          <div className={`ai-border-beam ${isThinking ? "is-generating" : ""}`}>
            <div className="ai-border-beam-inner d-flex align-items-center gap-2 p-1">
              <label htmlFor="ai-copilot-input" className="visually-hidden">
                Ask SpecCraft AI Assistant
              </label>
              <input
                ref={inputRef}
                id="ai-copilot-input"
                type="text"
                className="form-control form-control-sm border-0 bg-transparent"
                placeholder="Ask about routes, schemas, or diffs..."
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                disabled={isThinking}
              />
              {isThinking ? (
                <button
                  type="button"
                  className="btn btn-outline-danger btn-sm flex-shrink-0"
                  onClick={handleCancelRequest}
                  aria-label="Cancel AI Assistant request"
                  title="Cancel request"
                >
                  <Square size={12} aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="submit"
                  className="btn btn-primary btn-sm flex-shrink-0"
                  disabled={!prompt.trim()}
                  aria-label="Send prompt"
                >
                  <Send size={13} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </aside>
  );
}
