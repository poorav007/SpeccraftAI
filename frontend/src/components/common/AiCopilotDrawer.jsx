import React, { useEffect, useRef, useState } from "react";
import { KeyRound, Lock, Send, Sparkles, Trash2 } from "lucide-react";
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

/**
 * Persistent Slide-Over AI Copilot Drawer accessible from the Left Studio Sidebar.
 * Features Border Beam input focus/loading animation, 3 quick-action chips,
 * and sessionStorage-only BYOK (Gemini / OpenAI / Local Ollama URL).
 */
export default function AiCopilotDrawer({
  isOpen = false,
  onClose,
  endpoints = [],
  schemas = {},
  spec = null,
  diffReport = null,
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

  useEffect(() => {
    if (!isOpen) return undefined;
    requestAnimationFrame(() => inputRef.current?.focus());
    function handleKeyDown(e) {
      if (e.key === "Escape") onClose?.();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  function handleSaveByok(next) {
    setByok(next);
    saveByokConfig(next);
  }

  function handleClearByok() {
    const empty = { provider: "server", apiKey: "", ollamaUrl: "" };
    setByok(empty);
    clearByokConfig();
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
    }, 180);
  }

  const undocumentedCount = getUndocumentedEndpoints(endpoints).length;

  return (
    <div
      className="drawer-backdrop"
      data-open={isOpen ? "true" : "false"}
      inert={!isOpen ? "" : undefined}
      onClick={onClose}
    >
      <aside
        className="drawer-panel"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-hidden={!isOpen}
        aria-labelledby="ai-copilot-title"
      >
        {/* Frosted Drawer Header */}
        <div className="p-3 d-flex justify-content-between align-items-center drawer-header-frosted">
          <div className="d-flex align-items-center gap-2">
            <span className="sc-brand-mark" aria-hidden="true">
              <Sparkles size={14} />
            </span>
            <div>
              <h2 id="ai-copilot-title" className="h6 mb-0 fw-bold">
                AI Copilot
              </h2>
              <div className="text-muted sc-tabular-nums" style={{ fontSize: "11px" }}>
                {endpoints.length} route(s) &middot; {undocumentedCount} undocumented
              </div>
            </div>
          </div>

          <div className="d-flex align-items-center gap-2">
            <button
              type="button"
              className={`btn btn-sm ${showByok ? "btn-primary" : "btn-outline-secondary"}`}
              onClick={() => setShowByok((v) => !v)}
              aria-expanded={showByok}
            >
              <KeyRound size={13} aria-hidden="true" />
              <span>BYOK</span>
            </button>
            <button
              type="button"
              className="btn-close"
              aria-label="Close AI Copilot"
              onClick={onClose}
            />
          </div>
        </div>

        {/* Optional BYOK Config Panel (sessionStorage ONLY) */}
        {showByok && (
          <div className="p-3 border-bottom" style={{ background: "var(--sc-elevated)" }}>
            <div className="d-flex justify-content-between align-items-center mb-2">
              <span className="small fw-semibold d-inline-flex align-items-center gap-1">
                <Lock size={12} className="text-primary" aria-hidden="true" />
                <span>Bring Your Own Key (sessionStorage only)</span>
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

            <div className="row g-2">
              <div className="col-12 col-sm-4">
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
              <div className="col-12 col-sm-4">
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
              <div className="col-12 col-sm-4">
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
            <div className="form-text mt-1" style={{ fontSize: "11px" }}>
              Stored strictly in <code>sessionStorage</code> for this browser tab and never persisted to disk or backend logs.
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
                      maxWidth: "85%",
                      background: "var(--sc-accent-subtle)",
                      border: "1px solid var(--sc-post-border)",
                      color: "var(--sc-text-primary)",
                      whiteSpace: "pre-wrap",
                    }
                  : {
                      maxWidth: "95%",
                      whiteSpace: "pre-wrap",
                    }
              }
            >
              {msg.text}
            </div>
          ))}
        </div>

        {/* Bottom Prompt Box + 3 Quick Chips + Border Beam */}
        <div className="p-3 border-top" style={{ background: "var(--sc-elevated)" }}>
          <div className="d-flex flex-wrap gap-2 mb-2">
            {QUICK_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                className="btn btn-sm btn-outline-secondary py-1 px-2"
                style={{ fontSize: "11.5px" }}
                onClick={() => handleAsk(chip)}
                disabled={isThinking}
              >
                {chip}
              </button>
            ))}
            {undocumentedCount > 0 && onNavigate && (
              <button
                type="button"
                className="btn btn-sm btn-outline-primary py-1 px-2 ms-auto"
                style={{ fontSize: "11.5px" }}
                onClick={() => {
                  onClose?.();
                  onNavigate("analysis");
                }}
              >
                <Sparkles size={11} aria-hidden="true" />
                <span>Enrich {undocumentedCount} in Screen 2</span>
              </button>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAsk();
            }}
          >
            <div className="sc-border-beam-wrap" data-loading={isThinking ? "true" : "false"}>
              <div className="sc-border-beam-inner d-flex align-items-center gap-2 p-1">
                <label htmlFor="ai-copilot-input" className="visually-hidden">
                  Ask SpecCraft AI Copilot
                </label>
                <input
                  ref={inputRef}
                  id="ai-copilot-input"
                  type="text"
                  className="form-control form-control-sm border-0 bg-transparent"
                  placeholder="Ask about routes, schemas, or breaking changes..."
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
    </div>
  );
}

