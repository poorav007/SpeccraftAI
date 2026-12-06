import ProjectUploader from "../components/import/ProjectUploader.jsx";

export default function CodebaseImportPage({
  endpoints = [],
  project,
  backendStatus,
  wakeElapsedSeconds = 0,
  wakeBudgetSeconds = 50,
  onBackendConfirmedOnline,
  onRetryBackend,
  onParseSuccess,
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
        {isWaking && <div className="alert alert-info" role="status">Connecting to backend ({wakeElapsedSeconds}s elapsed; retry budget {wakeBudgetSeconds}s). You can configure imports or use the limited local snippet parser.</div>}
        {backendStatus?.checked && !backendStatus.online && <div className="alert alert-warning">Backend unavailable. Local snippet parsing has reduced coverage. <button type="button" className="btn btn-sm btn-outline-primary" onClick={onRetryBackend}>Retry connection</button></div>}
          <ProjectUploader
            project={project}
            initialEndpoints={endpoints}
            backendOnline={controlledBackendOnline}
            onBackendConfirmedOnline={onBackendConfirmedOnline}
            onParseSuccess={onParseSuccess}
          />
      </div>
    </div>
  );
}
