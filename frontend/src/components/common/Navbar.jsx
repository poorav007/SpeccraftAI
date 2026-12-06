import React, { useEffect, useState } from "react";
import {
  Compass,
  Download,
  FileCode2,
  FolderGit2,
  GitCompareArrows,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Sparkles,
  Sun,
  Zap,
} from "lucide-react";
import { checkBackendHealth } from "../../services/apiClient.js";

/**
 * Left Studio Sidebar (desktop, collapsible 244px <-> 68px) that adapts into a
 * sticky mobile top header + 5-item bottom navigation bar on mobile (< 768px).
 *
 * NOTE (Section 1.1): Temporary <Zap> vector mark remains until the owner-supplied
 * `speccraft-logo.webp` (500x500 WebP) is placed in the workspace assets directory.
 */
export default function Navbar({
  activeScreen = "import",
  onSelectScreen,
  endpointCount = 0,
  hasSpec = false,
  project = null,
  backendStatus: externalBackendStatus,
  onToggleLocalMode,
  onReset,
  onOpenAiCopilot,
  theme = "dark",
  onToggleTheme,
  navCollapsed = false,
  onToggleNavCollapse,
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
      hash: "#import",
      label: "Import",
      shortLabel: "Import",
      Icon: FolderGit2,
      badge: null,
    },
    {
      id: "analysis",
      hash: "#explorer",
      label: "API Explorer",
      shortLabel: "Explorer",
      Icon: Compass,
      badge: endpointCount > 0 ? `${endpointCount}` : null,
      badgeVariant: "sc-pill-accent",
    },
    {
      id: "editor",
      hash: "#specification",
      label: "Specification",
      shortLabel: "Spec",
      Icon: FileCode2,
      badge: hasSpec ? "Ready" : null,
      badgeVariant: "sc-pill-ready",
    },
    {
      id: "diff",
      hash: "#review",
      label: "Change Review",
      shortLabel: "Review",
      Icon: GitCompareArrows,
      badge: null,
    },
    {
      id: "export",
      hash: "#export",
      label: "Export & Share",
      shortLabel: "Export",
      Icon: Download,
      badge: null,
    },
  ];

  const isDark = theme !== "light";
  const nextThemeLabel = isDark ? "Switch to light theme" : "Switch to dark theme";
  const projectLabel = project?.origin
    ? project.origin.replace(/^https?:\/\/github\.com\//i, "")
    : null;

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
          <span>API Online</span>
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
              <Zap size={15} strokeWidth={2.2} />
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
              title="Open AI Assistant"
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
              aria-label="Reset workspace"
              title="Reset workspace"
            >
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      {/* Left Studio Sidebar (Desktop) / Bottom Nav Bar (Mobile) */}
      <aside className="sc-sidebar" aria-label="Workspace Sidebar">
        {/* Top Wordmark + Collapse Button */}
        <div className="sc-sidebar-brand d-flex align-items-center justify-content-between gap-2">
          <a
            className="sc-brand-link min-width-0"
            href="#import"
            onClick={(e) => {
              e.preventDefault();
              onSelectScreen?.("import");
            }}
            title="SpecCraft AI"
          >
            <span className="sc-brand-title">
              <span className="sc-brand-mark" aria-hidden="true">
                <Zap size={16} strokeWidth={2.2} />
              </span>
              <span className="sc-brand-text text-truncate">SpecCraft AI</span>
            </span>
          </a>

          {onToggleNavCollapse && (
            <button
              type="button"
              className="sc-theme-toggle flex-shrink-0 d-none d-md-inline-flex"
              style={{ minWidth: "30px", minHeight: "30px", padding: "0 6px" }}
              onClick={onToggleNavCollapse}
              aria-label={navCollapsed ? "Expand navigation sidebar" : "Collapse navigation sidebar"}
              aria-expanded={!navCollapsed}
              title={navCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {navCollapsed ? (
                <PanelLeftOpen size={14} aria-hidden="true" />
              ) : (
                <PanelLeftClose size={14} aria-hidden="true" />
              )}
            </button>
          )}
        </div>

        {/* Active Project / Repository Context */}
        <div className="sc-sidebar-project-card" aria-label="Active workspace project">
          <div className="d-flex align-items-center justify-content-between gap-1 mb-1">
            <span className="text-uppercase fw-semibold text-muted" style={{ fontSize: "10px", letterSpacing: "0.06em" }}>
              Project
            </span>
            {project?.ref && (
              <span className="badge bg-secondary border font-monospace" style={{ fontSize: "10px" }}>
                {project.ref}
              </span>
            )}
          </div>
          {projectLabel ? (
            <div className="fw-semibold text-truncate font-monospace" title={project.origin} style={{ fontSize: "11.5px" }}>
              {projectLabel}
            </div>
          ) : (
            <div className="text-muted" style={{ fontSize: "11.5px" }}>
              No active project loaded
            </div>
          )}
        </div>

        <div className="sc-sidebar-section-label">Workspace</div>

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
                title={item.label}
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

        {/* Bottom Workspace Settings */}
        <div className="sc-sidebar-footer" aria-label="Workspace settings">
          <div className="sc-sidebar-footer-label text-uppercase fw-semibold text-muted" style={{ fontSize: "10px", letterSpacing: "0.06em" }}>
            Settings &amp; Connection
          </div>

          <div className="d-flex flex-column gap-2">
            <div className="d-flex align-items-center justify-content-between gap-2 sc-sidebar-footer-label">
              {renderStatusBadge(false)}
            </div>

            {backendStatus.checked && backendStatus.hasConnectedOnce && onToggleLocalMode && (
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary w-100 justify-content-center sc-sidebar-footer-label"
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
                aria-label="Reset workspace"
                title="Reset workspace"
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span className="sc-sidebar-footer-label">Reset</span>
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
