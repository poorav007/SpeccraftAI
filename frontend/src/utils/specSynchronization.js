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
