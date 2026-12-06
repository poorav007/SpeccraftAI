const METHODS = new Set(["get", "post", "put", "patch", "delete", "head", "options", "trace"]);
const DOCUMENTATION = new Set(["description", "summary", "example", "examples", "externalDocs", "tags"]);

// Only named object locations are matched. Arrays (parameters, alternatives) are
// deliberately not matched by index, which could attach docs to a different input.
function retainDocumentation(previous, generated) {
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
    else if (key in generated) result[key] = retainDocumentation(value, generated[key]);
  }
  return result;
}

export function synchronizeSpecification(previous, generated) {
  for (const [path, item] of Object.entries(generated.paths || {})) {
    for (const [method, operation] of Object.entries(item)) {
      if (!METHODS.has(method)) continue;
      const old = previous.paths?.[path]?.[method];
      if (old?.operationId && operation.operationId && old.operationId !== operation.operationId) {
        throw new Error(`Ambiguous operation identity: ${method.toUpperCase()} ${path}. Review the changed operation IDs before regenerating.`);
      }
    }
  }
  const result = retainDocumentation(previous, generated);
  // Source extraction cannot infer authored API identity, servers or security.
  result.info = previous.info || generated.info;
  for (const field of ["servers", "security"]) if (field in previous) result[field] = previous[field];
  result.components = { ...previous.components, ...result.components };
  result.components.schemas = { ...previous.components?.schemas, ...result.components?.schemas };
  return result;
}
