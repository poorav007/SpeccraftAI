import React from "react";

export default function ProjectOverview({ state, onNavigate }) {
  const { project, endpoints, draft } = state;
  const spec = state.specs?.["parsed-preview"];
  const activity = project.activity || [];
  const synced = activity.filter(item => item.event === "Source synchronized").at(-1);
  const documented = endpoints.filter(endpoint => endpoint.description?.trim()).length;
  const changes = state.diff?.report?.changes;
  const stale = project.sourceRevision && project.sourceRevision !== project.specSourceRevision;
  const next = !endpoints.length && !spec ? ["Import API", "import"]
    : !spec || stale || draft?.status !== "valid" ? ["Open specification", "editor"] : ["Review changes", "diff"];
  const metrics = [
    ["Extracted endpoints", endpoints.length, "analysis"],
    ["Documented endpoints", endpoints.length ? documented + " of " + endpoints.length + " have a description" : "No extracted endpoints", "analysis", true],
    ["Schemas", Object.keys(spec?.components?.schemas || state.parseMetadata?.schemas || {}).length, spec ? "editor" : "analysis"],
    ["Draft validation", draft?.status || "No validated draft", "editor"],
    ["Source synchronization", !spec ? "No specification" : !project.sourceRevision ? "No source revision" : stale ? "Review required" : "Current", "editor"],
    ["Comparison", changes ? changes.length + " changes" : "No comparison", "diff"],
  ];
  return <section className="container-fluid py-3">
    <h1>Project Overview</h1>
    <h2 className="h4">{project.workspaceTitle || spec?.info?.title || (project.importId ? project.name : "New workspace")}</h2>
    <p>{project.sourceKind || "No source imported"} {project.origin} {project.ref} {project.commit}</p>
    <p>Specification version {spec?.info?.version || "unavailable"} · Last synchronization {synced ? new Date(synced.at).toLocaleString() : "unrecorded"}</p>
    <button className="btn btn-primary mb-3" onClick={() => onNavigate(next[1])}>{next[0]}</button>
    <div className="row g-2">{metrics.map(([label, value, screen, documentedOnly]) =>
      <div className="col-sm-6 col-lg-4" key={label}><button className="sc-card text-start p-3 w-100" onClick={() => onNavigate(screen, documentedOnly)}>
        <span className="d-block">{label}</span><strong>{value}</strong>
      </button></div>)}</div>
    <h2 className="h5 mt-4">API Testing</h2>
    <button className="btn btn-outline-secondary" onClick={() => onNavigate("testing")}>Open interactive reference</button>
    <h2 className="h5 mt-4">Mobile review</h2><p>Cross-device review sessions are planned for Phase 6M.</p>
    <h2 className="h5 mt-4">Project activity</h2>
    {activity.length ? <ol>{activity.slice().reverse().map((item, index) => <li key={index}>{item.event} · {new Date(item.at).toLocaleString()}</li>)}</ol> : <p>No activity recorded yet.</p>}
  </section>;
}
