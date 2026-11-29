import React, { useEffect, useState } from "react";
import {
  Download,
  FileCode2,
  FolderGit2,
  GitBranch,
  GitCompareArrows,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
  Zap,
} from "lucide-react";
import { checkBackendHealth } from "../../services/apiClient.js";

/**
 * Elva-inspired Left Studio Sidebar (240px fixed desktop) that collapses into a
 * sticky top header + 5-item bottom navigation bar on mobile (< 768px).
 */
export default function Navbar({
  activeScreen = "import",
  onSelectScreen,
  endpointCount = 0,
  hasSpec = false,
  backendStatus: externalBackendStatus,
  onToggleLocalMode,
  onReset,
  onOpenAiCopilot,
  theme = "dark",
  onToggleTheme,
}) {
  const [internalStatus, setInternalStatus] = useState({
    checked: false,
    online: false,
    waking: false,
    hasConnectedOnce: false,
    manualLocalMode: false,
  });

  useEffect(() => {
    if (externalBackendStatus !== undefined) return undefined;
    let mounted = true;
    checkBackendHealth({
      retryOnColdStart: true,
      onWaking: () => {
        if (mounted) {
          setInternalStatus((prev) => ({
            ...prev,
            checked: false,
            online: false,
            waking: true,
          }));
        }
      },
    }).then((res) => {
      if (mounted) {
        setInternalStatus((prev) => ({
          ...prev,
          checked: true,
          online: res.ok,
          waking: false,
          hasConnectedOnce: prev.hasConnectedOnce || res.ok,
        }));
      }
    });
    return () => {
      mounted = false;
    };
  }, [externalBackendStatus]);

  const backendStatus = externalBackendStatus ?? internalStatus;

  const navItems = [
    {
      id: "import",
      label: "Codebase Import",
      shortLabel: "Import",
      Icon: FolderGit2,
      badge: null,
    },
    {
      id: "analysis",
      label: "AST Analysis",
      shortLabel: "Routes",
      Icon: GitBranch,
      badge: endpointCount > 0 ? `${endpointCount} routes` : null,
      badgeVariant: "sc-pill-accent",
    },
    {
      id: "editor",
      label: "Spec Editor & Preview",
      shortLabel: "Editor",
      Icon: FileCode2,
      badge: hasSpec ? "Ready" : null,
      badgeVariant: "sc-pill-ready",
    },
    {
      id: "diff",
      label: "Spec Diff",
      shortLabel: "Diff",
      Icon: GitCompareArrows,
      badge: null,
    },
    {
      id: "export",
      label: "Export Center",
      shortLabel: "Export",
      Icon: Download,
      badge: null,
    },
  ];

  const isDark = theme !== "light";
  const nextThemeLabel = isDark ? "Switch to light theme" : "Switch to dark theme";

  function renderStatusBadge(compact = false) {
    if (backendStatus.waking && !backendStatus.checked) {
      return (
        <span className="sc-status-pill sc-status-waking" role="status">
          <span
            className="spinner-border spinner-border-sm"
            style={{ width: "10px", height: "10px", borderWidth: "1.5px" }}
            aria-hidden="true"
          />
          <span>{compact ? "Waking..." : "Waking backend..."}</span>
        </span>
      );
    }

    if (!backendStatus.checked) return null;

    if (backendStatus.online) {
      return (
        <span
          className="sc-status-pill sc-status-online"
          title="Connected to SpecCraft Cloud API"
        >
          <span aria-hidden="true">●</span>
          <span>{compact ? "API Online" : "API Online"}</span>
        </span>
      );
    }

    return (
      <span
        className="sc-status-pill sc-status-offline"
        title="Running in client-side local fallback mode."
      >
        <span aria-hidden="true">○</span>
        <span>{backendStatus.manualLocalMode ? "Local Mode" : "Offline Fallback"}</span>
      </span>
    );
  }

  return (
    <>
      {/* Mobile Top Header Bar (< 768px) */}
      <header className="sc-mobile-header">
        <a
          className="sc-brand-link"
          href="#import"
          onClick={(e) => {
            e.preventDefault();
            onSelectScreen?.("import");
          }}
        >
          <span className="sc-brand-title">
            <span className="sc-brand-mark" aria-hidden="true">
              <Zap size={14} strokeWidth={2.2} />
            </span>
            <span>SpecCraft AI</span>
          </span>
        </a>

        <div className="d-flex align-items-center gap-2">
          {renderStatusBadge(true)}
          {onOpenAiCopilot && (
            <button
              type="button"
              className="sc-theme-toggle"
              onClick={onOpenAiCopilot}
              aria-label="Open AI Assistant"
              title="Open AI Copilot"
            >
              <Sparkles size={15} className="text-primary" aria-hidden="true" />
            </button>
          )}
          {onToggleTheme && (
            <button
              type="button"
              className="sc-theme-toggle"
              onClick={onToggleTheme}
              aria-label={nextThemeLabel}
              aria-pressed={!isDark}
              title={nextThemeLabel}
            >
              {isDark ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
            </button>
          )}
          {onReset && (
            <button
              type="button"
              className="sc-theme-toggle"
              onClick={onReset}
              aria-label="Reset seed state"
              title="Reset state to default seed data"
            >
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      {/* Left Studio Sidebar (Desktop) / Bottom Nav Bar (Mobile) */}
      <aside className="sc-sidebar" aria-label="Workspace Sidebar">
        {/* Top Wordmark */}
        <div className="sc-sidebar-brand">
          <a
            className="sc-brand-link"
            href="#import"
            onClick={(e) => {
              e.preventDefault();
              onSelectScreen?.("import");
            }}
          >
            <span className="sc-brand-title">
              <span className="sc-brand-mark" aria-hidden="true">
                <Zap size={15} strokeWidth={2.2} />
              </span>
              <span>SpecCraft AI</span>
            </span>
            <span className="sc-version-badge">v3.0</span>
          </a>
        </div>

        <div className="sc-sidebar-section-label">Workflow</div>

        {/* Middle Primary Nav Landmark */}
        <nav className="sc-sidebar-nav" aria-label="Primary">
          {navItems.map((item) => {
            const isActive = activeScreen === item.id;
            const Icon = item.Icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`sc-nav-item ${isActive ? "active" : ""}`}
                aria-current={isActive ? "page" : undefined}
                onClick={() => onSelectScreen?.(item.id)}
              >
                <span className="sc-nav-item-main">
                  <Icon size={16} strokeWidth={1.85} className="sc-nav-icon flex-shrink-0" aria-hidden="true" />
                  <span className="sc-nav-label d-none d-md-inline">{item.label}</span>
                  <span className="sc-nav-label d-md-none">{item.shortLabel}</span>
                </span>
                {item.badge && (
                  <span className={`sc-nav-pill ${item.badgeVariant || ""}`}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Studio Controls */}
        <div className="sc-sidebar-footer">
          {onOpenAiCopilot && (
            <button
              type="button"
              className="btn btn-sm btn-outline-primary w-100 justify-content-start"
              onClick={onOpenAiCopilot}
            >
              <Sparkles size={14} aria-hidden="true" />
              <span>AI Assistant</span>
            </button>
          )}

          <div className="d-flex flex-column gap-2">
            <div className="d-flex align-items-center justify-content-between gap-2">
              {renderStatusBadge(false)}
            </div>

            {backendStatus.checked && backendStatus.hasConnectedOnce && onToggleLocalMode && (
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary w-100 justify-content-center"
                onClick={onToggleLocalMode}
                title={
                  backendStatus.manualLocalMode
                    ? "Switch back to the connected SpecCraft Cloud API"
                    : "Try client-side Local Mode without Cloud API calls"
                }
              >
                {backendStatus.manualLocalMode ? "Switch to Cloud API" : "Switch to Local Mode"}
              </button>
            )}
          </div>

          <div className="sc-sidebar-actions-row pt-1">
            {onReset && (
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary flex-grow-1"
                onClick={onReset}
                title="Reset state to default seed data"
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>Reset Seed</span>
              </button>
            )}
            {onToggleTheme && (
              <button
                type="button"
                className="sc-theme-toggle"
                onClick={onToggleTheme}
                aria-label={nextThemeLabel}
                aria-pressed={!isDark}
                title={nextThemeLabel}
              >
                {isDark ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}
