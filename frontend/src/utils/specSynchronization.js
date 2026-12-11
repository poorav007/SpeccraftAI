const METHODS = new Set(["get", "post", "put", "patch", "delete", "head", "options", "trace"]);
const DOCUMENTATION = new Set(["description", "summary", "example", "examples", "externalDocs", "tags"]);

// Only named object locations are matched. Arrays (parameters, alternatives) are
// deliberately not matched by index, which could attach docs to a different input.
function retainDocumentation(previous, generated, base, location = []) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (base !== undefined && !same(previous, base)) {
    if (same(generated, base) || same(previous, generated)) return previous;
    if (typeof previous !== "object" || previous === null || Array.isArray(previous)) {
      throw new Error("Both source and author changed /" + location.join("/") + ". Review before synchronizing.");
    }
  }
  if (Array.isArray(previous) && Array.isArray(generated)) {
    if (JSON.stringify(previous) === JSON.stringify(generated)) return previous;
    if (previous.some(value => value && typeof value === "object" && /"(?:description|summary|example|examples|x-[^"]+)":/.test(JSON.stringify(value)))) {
      throw new Error("An array containing authored documentation changed. Review parameters or schema alternatives before regenerating; synchronization was not applied.");
    }
    return generated;
  }
  if (!previous || !generated || typeof previous !== "object" || typeof generated !== "object") return generated;
  const result = { ...generated };
  for (const [key, value] of Object.entries(previous)) {
    if (DOCUMENTATION.has(key) || key.startsWith("x-")) result[key] = value;
    else if (Object.hasOwn(generated, key)) result[key] = retainDocumentation(value, generated[key], base?.[key], [...location, key]);
    else if (!base || !Object.hasOwn(base, key)) {
      if (location[0] === "paths" && location.length <= 2 && (key.startsWith("/") || METHODS.has(key))) {
        throw new Error("Source no longer contains " + [...location, key].join(" ") + ". Review the removal or rename before synchronizing.");
      }
      result[key] = value;
    } else if (!same(value, base[key])) {
      throw new Error("Source removed an authored field at /" + [...location, key].join("/") + ". Review before synchronizing.");
    }
  }
  if (base) {
    for (const key of Object.keys(base)) {
      if (!Object.hasOwn(previous, key) && Object.hasOwn(generated, key)) {
        if (!same(generated[key], base[key])) throw new Error("Source changed a deleted field at /" + [...location, key].join("/"));
        delete result[key];
      }
    }
  }
  return result;
}

export function synchronizeSpecification(previous, generated, base) {
  for (const [path, item] of Object.entries(generated.paths || {})) {
    for (const [method, operation] of Object.entries(item)) {
      if (!METHODS.has(method)) continue;
      const old = previous.paths?.[path]?.[method];
      if (old?.operationId && operation.operationId && old.operationId !== operation.operationId) {
        throw new Error(`Ambiguous operation identity: ${method.toUpperCase()} ${path}. Review the changed operation IDs before regenerating.`);
      }
    }
  }
  const result = retainDocumentation(previous, generated, base);
  // Source extraction cannot infer authored API identity, servers or security.
  result.info = previous.info || generated.info;
  for (const field of ["servers", "security"]) if (field in previous) result[field] = previous[field];
  result.components = base ? (result.components || {}) : { ...previous.components, ...result.components };
  if (!base) result.components.schemas = { ...previous.components?.schemas, ...result.components?.schemas };
  return result;
}

export function buildSyncReviewPlan(previous, generated, base = null, project = null) {
  const prevPaths = previous?.paths || {};
  const genPaths = generated?.paths || {};
  const additions = [];
  const removals = [];
  const changes = [];
  const retainedDocs = [];
  const conflicts = [];
  const unknowns = [];

  for (const [path, item] of Object.entries(genPaths)) {
    for (const [method, op] of Object.entries(item || {})) {
      if (!METHODS.has(method)) continue;
      const key = `${method.toUpperCase()} ${path}`;
      const oldOp = prevPaths[path]?.[method];
      if (!oldOp) {
        additions.push(key);
      } else {
        const hasAuthoredDocs = Boolean(oldOp.summary || oldOp.description || (oldOp.tags && oldOp.tags.length));
        if (hasAuthoredDocs) retainedDocs.push(key);
        const structChanged =
          JSON.stringify(oldOp.parameters || []) !== JSON.stringify(op?.parameters || []) ||
          JSON.stringify(oldOp.requestBody || null) !== JSON.stringify(op?.requestBody || null) ||
          JSON.stringify(Object.keys(oldOp.responses || {}).sort()) !== JSON.stringify(Object.keys(op?.responses || {}).sort());
        if (structChanged) changes.push(key);
      }
    }
  }

  for (const [path, item] of Object.entries(prevPaths)) {
    for (const method of Object.keys(item || {})) {
      if (!METHODS.has(method)) continue;
      if (!genPaths[path]?.[method]) {
        removals.push(`${method.toUpperCase()} ${path}`);
      }
    }
  }

  if (additions.length > 0 && removals.length > 0) {
    unknowns.push(
      `Possible rename or route move: ${removals.length} removed (${removals.slice(0, 3).join(", ")}) alongside ${additions.length} added (${additions.slice(0, 3).join(", ")}).`
    );
  }

  let candidate = null;
  try {
    candidate = previous ? synchronizeSpecification(previous, generated, base) : generated;
  } catch (err) {
    conflicts.push(err?.message || "Synchronization conflict requires manual review.");
  }

  return {
    baselineIdentity: project?.specSourceRevision
      ? `rev ${project.specRevision || 1} (${String(project.specSourceRevision).slice(0, 8)})`
      : "Initial spec",
    targetIdentity: project?.sourceRevision
      ? `source ${String(project.sourceRevision).slice(0, 8)}`
      : "Current extracted source",
    additions,
    removals,
    changes,
    retainedDocs,
    conflicts,
    unknowns,
    candidate,
    generated,
  };
}
