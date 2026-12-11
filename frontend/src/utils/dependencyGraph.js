/**
 * SpecCraft AI — Deterministic API Dependency Graph Builder (Task 4.3)
 *
 * Builds React Flow nodes and edges strictly from verified extracted metadata
 * and OpenAPI $ref declarations. Never fabricates runtime call graphs.
 */

function extractSchemaRefs(node, refs = new Set()) {
  if (!node || typeof node !== "object") return refs;
  if (typeof node.$ref === "string") {
    refs.add(node.$ref);
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === "object") {
      extractSchemaRefs(val, refs);
    }
  }
  return refs;
}

function refToSchemaName(refStr) {
  if (typeof refStr !== "string") return null;
  if (refStr.startsWith("#/components/schemas/")) {
    return refStr.slice("#/components/schemas/".length);
  }
  return refStr;
}

export function getSchemaDependentOperations(schemaNodeId, allEdges = [], allNodes = []) {
  if (!schemaNodeId) return [];
  const nodeById = new Map(allNodes.map((n) => [n.id, n]));
  const incoming = new Map();
  for (const e of allEdges) {
    if (!incoming.has(e.target)) incoming.set(e.target, []);
    incoming.get(e.target).push(e.source);
  }
  const visited = new Set([schemaNodeId]);
  const queue = [schemaNodeId];
  const ops = [];
  while (queue.length > 0) {
    const curr = queue.shift();
    for (const src of incoming.get(curr) || []) {
      if (visited.has(src)) continue;
      visited.add(src);
      const node = nodeById.get(src);
      if (node?.kind === "endpoint") ops.push(node);
      queue.push(src);
    }
  }
  return ops;
}

export function buildApiDependencyGraph({
  endpoints = [],
  spec = null,
  schemas = {},
  search = "",
  kindFilter = "ALL",
  focusNodeId = null,
  maxNodes = 60,
} = {}) {
  const allNodesMap = new Map();
  const edges = [];
  const edgeKeys = new Set();

  const componentSchemas = {
    ...(schemas && typeof schemas === "object" ? schemas : {}),
    ...(spec?.components?.schemas && typeof spec.components.schemas === "object" ? spec.components.schemas : {}),
  };

  function addNode(id, kind, label, meta = {}) {
    if (!allNodesMap.has(id)) {
      allNodesMap.set(id, {
        id,
        kind,
        label,
        meta,
      });
    }
    return id;
  }

  function addEdge(source, target, relationship, origin = "code-derived") {
    const key = `${source}->${target}:${relationship}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({
      id: key,
      source,
      target,
      label: relationship,
      data: { relationship, origin },
    });
  }

  // 1. Endpoint nodes + Source Module + Code-derived / Spec-declared Request/Response & Security links
  for (const ep of endpoints || []) {
    const methodUpper = String(ep.method || "GET").toUpperCase();
    const epId = addNode(`op:${methodUpper}:${ep.path}`, "endpoint", `${methodUpper} ${ep.path}`, {
      method: methodUpper,
      path: ep.path,
      summary: ep.summary || "",
      source_file: ep.source_file || null,
      line_number: ep.line_number || null,
      origin_type: ep.provenance?.origin_type || (ep.source_file ? "code-derived" : "unknown"),
    });

    if (ep.source_file) {
      const modId = addNode(`module:${ep.source_file}`, "module", ep.source_file, {
        source_file: ep.source_file,
        origin_type: "code-derived",
      });
      addEdge(modId, epId, "declares", "code-derived");
    }

    const reqName =
      ep.request_body?.schema_name || refToSchemaName(ep.request_body?.schema_ref);
    if (reqName) {
      const resolved = Boolean(componentSchemas[reqName]);
      const schemaId = addNode(`schema:${reqName}`, resolved ? "schema" : "unknown_schema", reqName, {
        resolved,
        origin_type: "code-derived",
      });
      addEdge(epId, schemaId, "accepts", "code-derived");
    }

    for (const [statusCode, resp] of Object.entries(ep.responses || {})) {
      const respName = resp?.schema_name || refToSchemaName(resp?.schema_ref);
      if (respName) {
        const resolved = Boolean(componentSchemas[respName]);
        const schemaId = addNode(`schema:${respName}`, resolved ? "schema" : "unknown_schema", respName, {
          resolved,
          origin_type: "code-derived",
        });
        addEdge(epId, schemaId, `returns ${statusCode}`, "code-derived");
      }
    }

    const specOp = spec?.paths?.[ep.path]?.[methodUpper.toLowerCase()];
    if (specOp) {
      // Spec-declared requestBody / responses $refs
      const specReqRefs = extractSchemaRefs(specOp.requestBody);
      for (const r of specReqRefs) {
        const name = refToSchemaName(r);
        if (name) {
          const resolved = Boolean(componentSchemas[name]);
          const schemaId = addNode(`schema:${name}`, resolved ? "schema" : "unknown_schema", name, {
            resolved,
            origin_type: "spec-declared",
          });
          addEdge(epId, schemaId, "accepts", "spec-declared");
        }
      }
      for (const [code, respObj] of Object.entries(specOp.responses || {})) {
        for (const r of extractSchemaRefs(respObj)) {
          const name = refToSchemaName(r);
          if (name) {
            const resolved = Boolean(componentSchemas[name]);
            const schemaId = addNode(`schema:${name}`, resolved ? "schema" : "unknown_schema", name, {
              resolved,
              origin_type: "spec-declared",
            });
            addEdge(epId, schemaId, `returns ${code}`, "spec-declared");
          }
        }
      }
      const secList = Array.isArray(specOp.security)
        ? specOp.security
        : Array.isArray(spec?.security)
          ? spec.security
          : [];
      for (const secObj of secList) {
        for (const schemeName of Object.keys(secObj || {})) {
          const defined = Boolean(spec?.components?.securitySchemes?.[schemeName]);
          const authId = addNode(`auth:${schemeName}`, "security", schemeName, {
            defined,
            origin_type: "spec-declared",
          });
          addEdge(epId, authId, "requires", "spec-declared");
        }
      }
    }
  }

  // 2. Schema-to-schema $ref edges
  for (const [schemaName, schemaObj] of Object.entries(componentSchemas)) {
    const srcId = addNode(`schema:${schemaName}`, "schema", schemaName, {
      resolved: true,
      origin_type: "spec-declared",
    });
    for (const refStr of extractSchemaRefs(schemaObj)) {
      const targetName = refToSchemaName(refStr);
      if (targetName && targetName !== schemaName) {
        const resolved = Boolean(componentSchemas[targetName]);
        const targetId = addNode(`schema:${targetName}`, resolved ? "schema" : "unknown_schema", targetName, {
          resolved,
          origin_type: "spec-declared",
        });
        addEdge(srcId, targetId, "references", "spec-declared");
      }
    }
  }

  // 3. Apply kind, search & focus neighborhood filtering
  let visibleIds = new Set(allNodesMap.keys());
  if (kindFilter && kindFilter !== "ALL") {
    visibleIds = new Set(
      Array.from(allNodesMap.values())
        .filter((n) => n.kind === kindFilter || (kindFilter === "schema" && n.kind === "unknown_schema"))
        .map((n) => n.id)
    );
  }
  const q = String(search || "").trim().toLowerCase();
  if (q) {
    const matched = new Set(
      Array.from(allNodesMap.values())
        .filter((n) => n.label.toLowerCase().includes(q) || n.kind.toLowerCase().includes(q))
        .map((n) => n.id)
    );
    const expanded = new Set(matched);
    for (const e of edges) {
      if (matched.has(e.source) || matched.has(e.target)) {
        expanded.add(e.source);
        expanded.add(e.target);
      }
    }
    visibleIds = expanded;
  }

  if (focusNodeId && allNodesMap.has(focusNodeId)) {
    const neighborhood = new Set([focusNodeId]);
    for (const e of edges) {
      if (e.source === focusNodeId) neighborhood.add(e.target);
      if (e.target === focusNodeId) neighborhood.add(e.source);
    }
    visibleIds = new Set([...visibleIds].filter((id) => neighborhood.has(id)));
  }

  const orderedVisible = Array.from(visibleIds).slice(0, maxNodes);
  const keptSet = new Set(orderedVisible);
  const hiddenNodeCount = Math.max(0, visibleIds.size - orderedVisible.length);

  // 4. Deterministic column layout: module (x=40), endpoint (x=320), schema (x=640), security (x=940)
  const columns = {
    module: { x: 30, count: 0 },
    endpoint: { x: 310, count: 0 },
    schema: { x: 640, count: 0 },
    unknown_schema: { x: 640, count: 0 },
    security: { x: 940, count: 0 },
  };

  const flowNodes = orderedVisible.map((id) => {
    const raw = allNodesMap.get(id);
    const col = columns[raw.kind] || columns.schema;
    const y = 30 + col.count * 84;
    col.count += 1;
    return {
      id: raw.id,
      type: "default",
      position: { x: col.x, y },
      data: {
        label: raw.label,
        kind: raw.kind,
        meta: raw.meta,
      },
    };
  });

  const flowEdges = edges
    .filter((e) => keptSet.has(e.source) && keptSet.has(e.target))
    .map((e) => ({
      ...e,
      animated: false,
    }));

  return {
    nodes: flowNodes,
    edges: flowEdges,
    allNodes: Array.from(allNodesMap.values()),
    allEdges: edges,
    totalNodes: allNodesMap.size,
    hiddenNodeCount,
  };
}
