/**
 * SpecCraft AI — Deterministic Runtime Contract Verification (Task 4.4)
 *
 * Compares an actual HTTP response (status, content-type, parsed JSON body)
 * against the documented OpenAPI 3.0 operation schema.
 * Distinguishes matched, mismatched, undocumented_status, non_json, and inconclusive.
 */

function resolveRef(schema, rootSpec, visited = new Set()) {
  if (!schema || typeof schema !== "object") return { resolved: null, inconclusive: "Missing schema definition." };
  if (typeof schema.$ref === "string") {
    if (!schema.$ref.startsWith("#/components/schemas/")) {
      return { resolved: null, inconclusive: `External or unsupported schema $ref '${schema.$ref}'.` };
    }
    const name = schema.$ref.slice("#/components/schemas/".length);
    if (visited.has(name)) {
      return { resolved: null, inconclusive: `Cyclic schema reference '${name}'.` };
    }
    const target = rootSpec?.components?.schemas?.[name];
    if (!target) {
      return { resolved: null, inconclusive: `Unresolved local schema '${name}'.` };
    }
    const next = new Set(visited);
    next.add(name);
    return resolveRef(target, rootSpec, next);
  }
  for (const kw of ["allOf", "oneOf", "anyOf"]) {
    if (Array.isArray(schema[kw]) && schema[kw].length > 0) {
      return { resolved: null, inconclusive: `Schema composition '${kw}' is not covered by runtime verification.` };
    }
  }
  return { resolved: schema, inconclusive: null };
}

function validateValueAgainstSchema(value, schemaRaw, rootSpec, path = "$", mismatches = [], inconclusiveNotes = []) {
  const { resolved: schema, inconclusive } = resolveRef(schemaRaw, rootSpec);
  if (inconclusive) {
    inconclusiveNotes.push(`${path}: ${inconclusive}`);
    return;
  }
  if (!schema) return;

  if (value === null) {
    if (schema.nullable) return;
    mismatches.push(`${path}: value is null, expected ${schema.type || "non-null"}`);
    return;
  }

  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    if (!schema.enum.includes(value)) {
      mismatches.push(`${path}: value ${JSON.stringify(value)} is not in enum [${schema.enum.join(", ")}]`);
    }
  }

  const expectedType = schema.type;
  if (expectedType === "string" && typeof value !== "string") {
    mismatches.push(`${path}: expected string, got ${typeof value}`);
    return;
  }
  if (expectedType === "boolean" && typeof value !== "boolean") {
    mismatches.push(`${path}: expected boolean, got ${typeof value}`);
    return;
  }
  if (expectedType === "number" && typeof value !== "number") {
    mismatches.push(`${path}: expected number, got ${typeof value}`);
    return;
  }
  if (expectedType === "integer" && (typeof value !== "number" || !Number.isInteger(value))) {
    mismatches.push(`${path}: expected integer, got ${typeof value === "number" ? "float" : typeof value}`);
    return;
  }
  if (expectedType === "array") {
    if (!Array.isArray(value)) {
      mismatches.push(`${path}: expected array, got ${typeof value}`);
      return;
    }
    if (schema.items && value.length > 0) {
      value.slice(0, 10).forEach((item, idx) => {
        validateValueAgainstSchema(item, schema.items, rootSpec, `${path}[${idx}]`, mismatches, inconclusiveNotes);
      });
    }
    return;
  }
  if (expectedType === "object" || schema.properties) {
    if (typeof value !== "object" || Array.isArray(value)) {
      mismatches.push(`${path}: expected object, got ${Array.isArray(value) ? "array" : typeof value}`);
      return;
    }
    const reqFields = Array.isArray(schema.required) ? schema.required : [];
    for (const reqKey of reqFields) {
      if (!Object.prototype.hasOwnProperty.call(value, reqKey)) {
        mismatches.push(`${path}.${reqKey}: missing required property`);
      }
    }
    const props = schema.properties && typeof schema.properties === "object" ? schema.properties : {};
    for (const [propKey, propSchema] of Object.entries(props)) {
      if (Object.prototype.hasOwnProperty.call(value, propKey)) {
        validateValueAgainstSchema(value[propKey], propSchema, rootSpec, `${path}.${propKey}`, mismatches, inconclusiveNotes);
      }
    }
  }
}

export function validateRuntimeResponse({
  endpoint,
  spec = null,
  status,
  contentType = "",
  bodyText = "",
} = {}) {
  const methodLower = String(endpoint?.method || "get").toLowerCase();
  const path = String(endpoint?.path || "/");
  const specOp = spec?.paths?.[path]?.[methodLower] || null;
  const responses = specOp?.responses || endpoint?.responses || null;

  if (!responses || Object.keys(responses).length === 0) {
    return {
      verdict: "inconclusive",
      summary: "No documented responses exist in the specification to verify against.",
      mismatches: [],
      inconclusiveNotes: ["Operation has no documented response schema."],
    };
  }

  const statusKey = String(status);
  const documentedResp = responses[statusKey] || responses.default || null;
  if (!documentedResp) {
    return {
      verdict: "undocumented_status",
      summary: `HTTP ${statusKey} is not documented for ${methodLower.toUpperCase()} ${path}.`,
      mismatches: [`HTTP status ${statusKey} is absent from documented responses (${Object.keys(responses).join(", ")}).`],
      inconclusiveNotes: [],
    };
  }

  const jsonContent = documentedResp?.content?.["application/json"];
  const respSchema =
    jsonContent?.schema ||
    (documentedResp.schema_ref ? { $ref: documentedResp.schema_ref } : null) ||
    (documentedResp.schema_name ? { $ref: `#/components/schemas/${documentedResp.schema_name}` } : null);

  if (!respSchema) {
    return {
      verdict: "inconclusive",
      summary: `HTTP ${statusKey} matched documented status, but no JSON response schema is defined.`,
      mismatches: [],
      inconclusiveNotes: ["Status matched; response body schema not specified."],
    };
  }

  if (contentType && !String(contentType).toLowerCase().includes("json")) {
    return {
      verdict: "mismatched",
      summary: `Expected JSON response for HTTP ${statusKey}, received '${contentType}'.`,
      mismatches: [`Content-Type '${contentType}' does not match expected application/json.`],
      inconclusiveNotes: [],
    };
  }

  if (!bodyText || !String(bodyText).trim()) {
    return {
      verdict: "mismatched",
      summary: `Response body for HTTP ${statusKey} is empty, expected JSON matching schema.`,
      mismatches: ["$: empty response body, expected JSON payload."],
      inconclusiveNotes: [],
    };
  }

  let parsedBody;
  try {
    parsedBody = JSON.parse(bodyText);
  } catch {
    return {
      verdict: "mismatched",
      summary: `Response body for HTTP ${statusKey} is not valid JSON.`,
      mismatches: ["Response body could not be parsed as JSON."],
      inconclusiveNotes: [],
    };
  }

  const mismatches = [];
  const inconclusiveNotes = [];
  validateValueAgainstSchema(parsedBody, respSchema, spec, "$", mismatches, inconclusiveNotes);

  if (mismatches.length > 0) {
    return {
      verdict: "mismatched",
      summary: `Found ${mismatches.length} schema contract mismatch(es) on HTTP ${statusKey}.`,
      mismatches,
      inconclusiveNotes,
    };
  }
  if (inconclusiveNotes.length > 0) {
    return {
      verdict: "inconclusive",
      summary: `HTTP ${statusKey} passed checked fields, but unsupported schema constructs prevented full verification.`,
      mismatches: [],
      inconclusiveNotes,
    };
  }
  return {
    verdict: "matched",
    summary: `HTTP ${statusKey} status and response body matched the documented schema (single sample check).`,
    mismatches: [],
    inconclusiveNotes: [],
  };
}

export function validateRuntimeRequest({ endpoint, spec = null, requestBodyText = "" } = {}) {
  const methodLower = String(endpoint?.method || "get").toLowerCase();
  if (!["post", "put", "patch"].includes(methodLower)) {
    return { ok: true, mismatches: [], inconclusiveNotes: [] };
  }
  const specOp = spec?.paths?.[String(endpoint?.path || "/")]?.[methodLower] || null;
  const reqSchema =
    specOp?.requestBody?.content?.["application/json"]?.schema ||
    endpoint?.request_body?.schema_dict ||
    (endpoint?.request_body?.schema_ref ? { $ref: endpoint.request_body.schema_ref } : null);
  if (!reqSchema) return { ok: true, mismatches: [], inconclusiveNotes: [] };

  let parsed;
  try {
    parsed = requestBodyText ? JSON.parse(requestBodyText) : null;
  } catch {
    return { ok: false, mismatches: ["$: request body is not valid JSON."], inconclusiveNotes: [] };
  }
  const mismatches = [];
  const inconclusiveNotes = [];
  validateValueAgainstSchema(parsed, reqSchema, spec, "$", mismatches, inconclusiveNotes);
  return { ok: mismatches.length === 0, mismatches, inconclusiveNotes };
}

export function redactEvidencePreview(text = "", maxLen = 1000) {
  const cleaned = String(text || "")
    .replace(/(bearer\s+)[A-Za-z0-9._-]+/gi, "$1[REDACTED]")
    .replace(/(["']?(?:api[_-]?key|token|secret|password|authorization)["']?\s*[:=]\s*["']?)[^"',}\s]+/gi, "$1[REDACTED]")
    .replace(/(?:sk-|github_pat_|gh[pousr]_|AIza)[A-Za-z0-9_-]+/g, "[REDACTED]");
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen)}\n... [truncated]` : cleaned;
}
