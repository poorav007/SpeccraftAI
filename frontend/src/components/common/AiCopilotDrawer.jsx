import React, { useEffect, useRef, useState } from "react";
import { KeyRound, Lock, Maximize2, Minimize2, Send, Sparkles, Trash2, X } from "lucide-react";
import {
  answerCopilotPrompt,
  clearByokConfig,
  getUndocumentedEndpoints,
  readByokConfig,
  saveByokConfig,
} from "../../utils/aiHelpers.js";

const QUICK_CHIPS = [
  "Summarize this API",
  "List undocumented routes",
  "Explain breaking changes",
];

const DEFAULT_WIDTH = 360;
const EXPANDED_WIDTH = 520;
const MIN_WIDTH = 300;
const MAX_WIDTH = 560;

/**
 * Antigravity-style Persistent Docked Right AI Assistant Sidebar.
 * Stays docked on the right on desktop with Dismiss, Expand/Restore width,
 * and minimum-width-clamped drag resize (>= 300px), plus Border Beam input glow
 * and sessionStorage-only BYOK (Gemini / OpenAI / Local Ollama URL).
 */
export default function AiCopilotDrawer({
  isOpen = true,
  width = DEFAULT_WIDTH,
  onWidthChange,
  onClose,
  endpoints = [],
  schemas = {},
  spec = null,
  diffReport = null,
  activeEndpoint = null,
  externalPrompt = null,
  onNavigate,
}) {
  const [prompt, setPrompt] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: "assistant",
      text: "Ask about your extracted routes, undocumented endpoints, or breaking changes. AST facts remain strictly locked.",
    },
  ]);

  const [byok, setByok] = useState(() => readByokConfig());
  const [showByok, setShowByok] = useState(false);
  const inputRef = useRef(null);
  const isResizingRef = useRef(false);

  const isExpanded = width >= EXPANDED_WIDTH - 20;
  const lastExternalPromptId = useRef(null);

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

  function handleAsk(questionText) {
    const q = String(questionText ?? prompt).trim();
    if (!q || isThinking) return;

    setMessages((prev) => [...prev, { role: "user", text: q }]);
    if (questionText === undefined) setPrompt("");
    setIsThinking(true);

    setTimeout(() => {
      const reply = answerCopilotPrompt({
        prompt: q,
        endpoints,
        schemas,
        spec,
        diffReport,
      });
      setMessages((prev) => [...prev, { role: "assistant", text: reply }]);
      setIsThinking(false);
    }, 240);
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
        if (event.key === "Escape") { event.preventDefault(); onClose?.(); }
      }}
    >
      {/* Left-edge Resize Handle (clamped >= 300px so sidebar never shrinks too small) */}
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

      {/* Frosted Header with Expand + Dismiss */}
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
            className={`btn btn-sm ${showByok ? "btn-primary" : "btn-outline-secondary"} py-1 px-2`}
            onClick={() => setShowByok((v) => !v)}
            aria-expanded={showByok}
            title="Configure BYOK Gemini / OpenAI / Ollama"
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
                <option value="server">Server Default</option>
                <option value="gemini">Gemini</option>
                <option value="openai">OpenAI</option>
                <option value="ollama">Local Ollama</option>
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
              <div className="col-6">
                <label htmlFor="byok-ollama" className="form-label mb-1">
                  Local Ollama URL
                </label>
                <input
                  id="byok-ollama"
                  type="url"
                  className="form-control form-control-sm font-monospace"
                  placeholder="http://localhost:11434"
                  value={byok.ollamaUrl}
                  onChange={(e) => handleSaveByok({ ...byok, ollamaUrl: e.target.value })}
                />
              </div>
            </div>
          </div>
          <div className="form-text mt-1" style={{ fontSize: "11px" }}>
            Stored strictly in <code>sessionStorage</code> and never logged by the backend.
          </div>
        </div>
      )}

      {/* Messages Feed */}
      <div className="p-3 flex-grow-1 overflow-auto d-flex flex-column gap-2">
        {messages.map((msg, idx) => (
          <div
            key={idx}
            className={`p-3 rounded small ${
              msg.role === "user" ? "ms-auto" : "me-auto sc-card"
            }`}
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
                    maxWidth: "96%",
                    whiteSpace: "pre-wrap",
                  }
            }
          >
            {msg.text}
          </div>
        ))}
      </div>

      {/* Bottom Prompt Box + 3 Quick Chips + Pure-CSS Border Beam */}
      <div className="p-3 border-top" style={{ background: "var(--sc-elevated)" }}>
        <div className="d-flex flex-wrap gap-1 mb-2">
          {QUICK_CHIPS.map((chip) => (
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
              <button
                type="submit"
                className="btn btn-primary btn-sm flex-shrink-0"
                disabled={!prompt.trim() || isThinking}
                aria-label="Send prompt"
              >
                <Send size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        </form>
      </div>
    </aside>
  );
}
