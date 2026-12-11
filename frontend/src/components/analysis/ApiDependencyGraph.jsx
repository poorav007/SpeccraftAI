import React, { useMemo, useState } from "react";
import ReactFlow, { Background, Controls, MiniMap } from "reactflow";
import "reactflow/dist/style.css";
import { List, Network, Search, Sparkles, X } from "lucide-react";
import { buildApiDependencyGraph, getSchemaDependentOperations } from "../../utils/dependencyGraph.js";

const NODE_STYLE_BY_KIND = {
  module: { background: "var(--sc-elevated)", border: "1.5px solid var(--sc-border-hover)", color: "var(--sc-text-primary)" },
  endpoint: { background: "var(--sc-accent-subtle)", border: "1.5px solid var(--sc-accent)", color: "var(--sc-text-primary)", fontWeight: 600 },
  schema: { background: "var(--sc-surface)", border: "1.5px solid var(--sc-get)", color: "var(--sc-text-primary)" },
  unknown_schema: { background: "var(--sc-surface)", border: "1.5px dashed var(--sc-put)", color: "var(--sc-text-primary)" },
  security: { background: "var(--sc-surface)", border: "1.5px solid var(--sc-patch)", color: "var(--sc-text-primary)" },
};

/**
 * Interactive React Flow API Dependency Visualization (Task 4.3).
 * Renders verified static AST & OpenAPI $ref relationships with an accessible
 * text/list alternative and node fact inspector.
 */
export default function ApiDependencyGraph({
  endpoints = [],
  spec = null,
  schemas = {},
  onInspectEndpoint,
  onAskAiAboutNode,
}) {
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState("ALL");
  const [focusNodeId, setFocusNodeId] = useState(null);
  const [selectedNode, setSelectedNode] = useState(null);
  const [viewMode, setViewMode] = useState("graph"); // "graph" | "list"

  const graph = useMemo(
    () =>
      buildApiDependencyGraph({
        endpoints,
        spec,
        schemas,
        search,
        kindFilter,
        focusNodeId,
        maxNodes: 60,
      }),
    [endpoints, spec, schemas, search, kindFilter, focusNodeId]
  );

  const impactedOps = useMemo(() => {
    if (!selectedNode || !["schema", "unknown_schema"].includes(selectedNode.data?.kind)) return [];
    return getSchemaDependentOperations(selectedNode.id, graph.allEdges, graph.allNodes);
  }, [selectedNode, graph.allEdges, graph.allNodes]);

  const impactedIds = useMemo(() => new Set(impactedOps.map((op) => op.id)), [impactedOps]);

  const styledNodes = useMemo(
    () =>
      graph.nodes.map((node) => ({
        ...node,
        style: {
          ...(NODE_STYLE_BY_KIND[node.data.kind] || NODE_STYLE_BY_KIND.schema),
          borderRadius: "6px",
          padding: "8px 10px",
          fontSize: "12px",
          minWidth: "160px",
          boxShadow:
            selectedNode?.id === node.id || impactedIds.has(node.id)
              ? "0 0 0 2px var(--sc-accent)"
              : undefined,
        },
      })),
    [graph.nodes, selectedNode, impactedIds]
  );

  const styledEdges = useMemo(
    () =>
      graph.edges.map((edge) => ({
        ...edge,
        style: {
          stroke: edge.data?.origin === "spec-declared" ? "#10b981" : "#8b5cf6",
          strokeDasharray: edge.data?.origin === "spec-declared" ? undefined : "4 3",
        },
        labelStyle: { fontSize: 10, fill: "var(--sc-text-secondary)" },
        labelBgStyle: { fill: "var(--sc-surface)", fillOpacity: 0.85 },
      })),
    [graph.edges]
  );

  const adjacentEdges = useMemo(() => {
    if (!selectedNode) return [];
    return graph.edges.filter((e) => e.source === selectedNode.id || e.target === selectedNode.id);
  }, [graph.edges, selectedNode]);

  if (graph.totalNodes === 0) {
    return (
      <div className="sc-card sc-dropzone text-center p-5">
        <p className="text-secondary small mb-0">
          Import code or generate an OpenAPI specification to visualize verified endpoint, schema, module, and security relationships.
        </p>
      </div>
    );
  }

  return (
    <div className="d-flex flex-column gap-3">
      {/* Toolbar */}
      <div className="sc-card p-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
        <div className="d-flex flex-wrap align-items-center gap-2">
          <div className="input-group input-group-sm" style={{ width: "240px" }}>
            <span className="input-group-text" aria-hidden="true">
              <Search size={13} />
            </span>
            <input
              type="search"
              className="form-control"
              placeholder="Filter nodes (endpoint, schema)..."
              aria-label="Filter dependency graph nodes"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                className="btn btn-outline-secondary"
                aria-label="Clear graph filter"
                onClick={() => setSearch("")}
              >
                <X size={12} />
              </button>
            )}
          </div>

          <select
            className="form-select form-select-sm"
            style={{ width: "auto" }}
            aria-label="Filter graph node kind"
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value)}
          >
            <option value="ALL">All Kinds</option>
            <option value="endpoint">Endpoints</option>
            <option value="schema">Schemas</option>
            <option value="module">Modules</option>
            <option value="security">Security</option>
          </select>

          {focusNodeId && (
            <button
              type="button"
              className="btn btn-sm btn-outline-warning"
              onClick={() => setFocusNodeId(null)}
            >
              Show Full Graph
            </button>
          )}

          <span className="small text-muted sc-tabular-nums">
            Showing {graph.nodes.length} of {graph.totalNodes} node(s)
            {graph.hiddenNodeCount > 0 ? ` (${graph.hiddenNodeCount} hidden — filter or focus to narrow)` : ""}
          </span>
        </div>

        <div className="d-flex align-items-center gap-2 flex-wrap">
          <span className="badge bg-secondary-subtle text-secondary border">
            Static AST &amp; spec refs only (not runtime trace)
          </span>
          <div className="sc-segmented" role="group" aria-label="Dependency view mode">
            <button
              type="button"
              className={`sc-segmented-btn ${viewMode === "graph" ? "active" : ""}`}
              onClick={() => setViewMode("graph")}
            >
              <Network size={13} aria-hidden="true" />
              <span>Graph</span>
            </button>
            <button
              type="button"
              className={`sc-segmented-btn ${viewMode === "list" ? "active" : ""}`}
              onClick={() => setViewMode("list")}
            >
              <List size={13} aria-hidden="true" />
              <span>Accessible List</span>
            </button>
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="d-flex flex-wrap gap-2 small px-1">
        <span className="badge bg-secondary-subtle text-secondary border">Source Module</span>
        <span className="badge bg-primary-subtle text-primary border border-primary-subtle">Endpoint</span>
        <span className="badge bg-success-subtle text-success border border-success-subtle">Schema</span>
        <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">Unresolved $ref</span>
        <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle">Security Scheme</span>
        <span className="text-muted">· Dashed edges = code-derived · Solid edges = spec-declared</span>
      </div>

      <div className="row g-3">
        <div className={selectedNode ? "col-12 col-lg-8" : "col-12"}>
          {viewMode === "graph" ? (
            <div
              className="sc-card overflow-hidden"
              style={{ height: "460px", background: "var(--sc-canvas)" }}
              aria-label="API dependency graph canvas"
            >
              <ReactFlow
                nodes={styledNodes}
                edges={styledEdges}
                fitView
                onNodeClick={(_evt, node) => setSelectedNode(node)}
              >
                <Background gap={18} size={1} />
                <Controls />
                <MiniMap zoomable pannable />
              </ReactFlow>
            </div>
          ) : (
            <div className="sc-card p-3" style={{ maxHeight: "460px", overflowY: "auto" }}>
              <h3 className="h6 fw-bold mb-2">Accessible Dependency Relationships ({graph.edges.length})</h3>
              {graph.edges.length === 0 ? (
                <p className="small text-muted mb-0">No relationships match the current filter.</p>
              ) : (
                <ul className="list-unstyled mb-0 d-flex flex-column gap-2 small">
                  {graph.edges.map((edge) => (
                    <li key={edge.id} className="p-2 rounded border" style={{ background: "var(--sc-elevated)" }}>
                      <code>{edge.source}</code>{" "}
                      <span className="badge bg-secondary-subtle text-secondary border mx-1">{edge.label}</span>{" "}
                      <code>{edge.target}</code>{" "}
                      <span className="text-muted">({edge.data?.origin})</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {selectedNode && (
          <div className="col-12 col-lg-4">
            <aside className="sc-card p-3 small h-100 d-flex flex-column gap-2" aria-label="Selected graph node details">
              <div className="d-flex justify-content-between align-items-start gap-2">
                <div>
                  <span className="badge bg-secondary-subtle text-secondary border text-uppercase mb-1">
                    {selectedNode.data.kind}
                  </span>
                  <h3 className="h6 fw-bold mb-0 text-break">{selectedNode.data.label}</h3>
                </div>
                <button
                  type="button"
                  className="btn-close btn-sm"
                  aria-label="Close node inspector"
                  onClick={() => setSelectedNode(null)}
                />
              </div>

              {selectedNode.data.meta?.source_file && (
                <div className="text-muted">
                  Source: <code>{selectedNode.data.meta.source_file}{selectedNode.data.meta.line_number ? `:${selectedNode.data.meta.line_number}` : ""}</code>
                </div>
              )}

              {impactedOps.length > 0 && (
                <div>
                  <div className="fw-semibold text-muted mb-1">
                    Dependent API Operations ({impactedOps.length})
                  </div>
                  <div className="d-flex flex-column gap-1">
                    {impactedOps.map((op) => (
                      <button
                        key={op.id}
                        type="button"
                        className="btn btn-sm btn-outline-secondary text-start py-1 px-2"
                        onClick={() =>
                          onInspectEndpoint?.({
                            method: op.meta?.method,
                            path: op.meta?.path,
                          })
                        }
                      >
                        <code>{op.label}</code>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="fw-semibold text-muted mb-1">Adjacent Relationships ({adjacentEdges.length})</div>
                <ul className="ps-3 mb-0">
                  {adjacentEdges.map((e) => (
                    <li key={e.id}>
                      <code>{e.source === selectedNode.id ? `${e.label} → ${e.target}` : `${e.source} → ${e.label}`}</code>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="d-flex flex-wrap gap-2 mt-auto pt-2">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  onClick={() => setFocusNodeId(selectedNode.id)}
                >
                  Focus Neighborhood
                </button>
                {selectedNode.data.kind === "endpoint" && onInspectEndpoint && (
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-primary"
                    onClick={() =>
                      onInspectEndpoint({
                        method: selectedNode.data.meta.method,
                        path: selectedNode.data.meta.path,
                      })
                    }
                  >
                    Inspect Endpoint
                  </button>
                )}
                {onAskAiAboutNode && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => onAskAiAboutNode(selectedNode)}
                  >
                    <Sparkles size={12} aria-hidden="true" />
                    <span className="ms-1">Ask AI</span>
                  </button>
                )}
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
