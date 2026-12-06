import ProjectUploader from "../components/import/ProjectUploader.jsx";

export default function CodebaseImportPage({
  endpoints = [],
  schemas = {},
  diagnostics = [],
  hasActiveDraftOrSpec = false,
  project,
  backendStatus,
  wakeElapsedSeconds = 0,
  wakeBudgetSeconds = 50,
  onBackendConfirmedOnline,
  onRetryBackend,
  onParseSuccess,
  onNavigate,
}) {
  const isWaking = Boolean(backendStatus?.waking && !backendStatus?.checked);
  const controlledBackendOnline = backendStatus
    ? backendStatus.checked
      ? backendStatus.online
      : backendStatus.waking
        ? "waking"
        : null
    : undefined;

  return (
    <div className="row justify-content-center">
      <div className="col-12 col-xl-10">
        {isWaking && (
          <div className="alert alert-info py-2 px-3 small mb-3" role="status">
            Connecting to backend ({wakeElapsedSeconds}s elapsed; retry budget {wakeBudgetSeconds}s). You can configure imports, review hints, or use the limited local snippet parser while it wakes.
          </div>
        )}
        {backendStatus?.checked && !backendStatus.online && (
          <div className="alert alert-warning py-2 px-3 small mb-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
            <span>
              Backend unavailable. File/archive and GitHub imports require the backend; local snippet parsing remains available with reduced coverage.
            </span>
            <button type="button" className="btn btn-sm btn-outline-primary" onClick={onRetryBackend}>
              Retry connection
            </button>
          </div>
        )}
        <ProjectUploader
          project={project}
          initialEndpoints={endpoints}
          initialSchemas={schemas}
          initialDiagnostics={diagnostics}
          hasActiveDraftOrSpec={hasActiveDraftOrSpec}
          backendOnline={controlledBackendOnline}
          onBackendConfirmedOnline={onBackendConfirmedOnline}
          onParseSuccess={onParseSuccess}
          onNavigate={onNavigate}
        />
      </div>
    </div>
  );
}
