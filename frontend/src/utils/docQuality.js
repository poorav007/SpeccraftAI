/**
 * SpecCraft AI — Deterministic Documentation Quality Checks (Task 3.4)
 *
 * Evaluates documentation completeness independently from OpenAPI syntax/schema validity.
 * Never claims missing authentication proves an API is insecure or asserts standards compliance.
 */

const HTTP_METHODS = new Set(["get", "post", "put", "patch", "delete", "options", "head"]);

function extractSchemaRefNames(node, found = new Set()) {
  if (!node || typeof node !== "object") return found;
  if (typeof node.$ref === "string") {
    found.add(node.$ref);
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === "object") extractSchemaRefNames(val, found);
  }
  return found;
}

export function analyzeDocumentationQuality(spec = null, endpoints = []) {
  const issues = [];
  let totalApplicable = 0;
  let passedChecks = 0;

  function record(passed, issue) {
    totalApplicable += 1;
    if (passed) passedChecks += 1;
    else issues.push(issue);
  }

  const hasValidSpec = Boolean(spec && typeof spec === "object" && spec.paths && typeof spec.paths === "object");
  const componentSchemas = spec?.components?.schemas || {};
  const securitySchemes = spec?.components?.securitySchemes || {};

  if (hasValidSpec) {
    const operationIds = new Map();
    const checkedSchemaProps = new Set();

    for (const [path, pathItem] of Object.entries(spec.paths)) {
      if (!pathItem || typeof pathItem !== "object") continue;
      for (const [method, op] of Object.entries(pathItem)) {
        const methodLower = method.toLowerCase();
        if (!HTTP_METHODS.has(methodLower) || !op || typeof op !== "object") continue;
        const opKey = `${methodLower}:${path}`;

        // 1. Summary & description
        const hasSummary = Boolean(String(op.summary || "").trim());
        const hasDescription = Boolean(String(op.description || "").trim());
        record(hasSummary && hasDescription, {
          id: `doc-op-${opKey}`,
          severity: "warning",
          category: "missing-doc",
          operationKey: opKey,
          method: methodLower,
          path,
          field: !hasSummary ? "summary" : "description",
          reason: !hasSummary && !hasDescription
            ? "Operation is missing both summary and description."
            : !hasSummary
              ? "Operation is missing a short summary."
              : "Operation is missing a developer description.",
          nextAction: "Add summary/description in API Explorer or ask AI Assistant to draft a patch.",
        });

        // 2. Duplicate operationId
        if (op.operationId) {
          const prev = operationIds.get(op.operationId);
          record(!prev, {
            id: `dup-opid-${opKey}`,
            severity: "warning",
            category: "duplicate-operation-id",
            operationKey: opKey,
            method: methodLower,
            path,
            field: "operationId",
            reason: `Duplicate operationId '${op.operationId}' (also used on ${prev}).`,
            nextAction: "Assign a unique operationId in Specification or Metadata Editor.",
          });
          if (!prev) operationIds.set(op.operationId, `${methodLower.toUpperCase()} ${path}`);
        }

        // 3. Parameters description & examples
        const params = Array.isArray(op.parameters) ? op.parameters : [];
        for (const p of params) {
          if (!p || !p.name) continue;
          const hasParamDesc = Boolean(String(p.description || "").trim());
          record(hasParamDesc, {
            id: `param-desc-${opKey}-${p.name}`,
            severity: "info",
            category: "missing-param-doc",
            operationKey: opKey,
            method: methodLower,
            path,
            field: `parameters.${p.name}`,
            reason: `Parameter '${p.name}' (${p.in || "query"}) has no description.`,
            nextAction: "Document expected parameter purpose or constraints.",
          });

          const hasParamExample = p.example !== undefined || p.examples !== undefined || p.schema?.example !== undefined;
          record(hasParamExample, {
            id: `param-ex-${opKey}-${p.name}`,
            severity: "info",
            category: "missing-example",
            operationKey: opKey,
            method: methodLower,
            path,
            field: `parameters.${p.name}.example`,
            reason: `Parameter '${p.name}' has no example value.`,
            nextAction: "Add an example value to improve interactive reference docs.",
          });
        }

        // 4. Unresolved $ref & referenced schema property descriptions
        const refs = extractSchemaRefNames(op);
        for (const ref of refs) {
          if (ref.startsWith("#/components/schemas/")) {
            const schemaName = ref.split("/").pop();
            const resolved = componentSchemas[schemaName];
            record(Boolean(resolved), {
              id: `unresolved-ref-${opKey}-${schemaName}`,
              severity: "warning",
              category: "unresolved-ref",
              operationKey: opKey,
              method: methodLower,
              path,
              field: ref,
              reason: `Referenced schema '${ref}' does not exist in components.schemas.`,
              nextAction: "Define the schema in components.schemas or fix the $ref target.",
            });
            if (resolved?.properties && !checkedSchemaProps.has(schemaName)) {
              checkedSchemaProps.add(schemaName);
              for (const [propName, propSchema] of Object.entries(resolved.properties)) {
                const hasPropDesc = Boolean(String(propSchema?.description || "").trim());
                record(hasPropDesc, {
                  id: `schema-prop-${schemaName}-${propName}`,
                  severity: "info",
                  category: "missing-schema-doc",
                  operationKey: opKey,
                  method: methodLower,
                  path,
                  field: `${schemaName}.${propName}`,
                  reason: `Schema property '${schemaName}.${propName}' is missing a description.`,
                  nextAction: "Document the schema field purpose in Specification.",
                });
              }
            }
          }
        }

        // 5. Response descriptions & examples
        const responses = op.responses || {};
        const respEntries = Object.entries(responses);
        if (respEntries.length > 0) {
          const allGenericOrEmpty = respEntries.every(([, r]) => {
            const d = String(r?.description || "").trim();
            return !d || d === "Successful Response";
          });
          record(!allGenericOrEmpty, {
            id: `resp-doc-${opKey}`,
            severity: "info",
            category: "missing-response-doc",
            operationKey: opKey,
            method: methodLower,
            path,
            field: "responses",
            reason: "Response documentation only uses empty or generic placeholder text.",
            nextAction: "Describe what the response returns and include error responses if known.",
          });
        }

        // 6. Undocumented declared authentication schemes (only when security is declared)
        const secList = Array.isArray(op.security) ? op.security : Array.isArray(spec.security) ? spec.security : [];
        for (const secObj of secList) {
          if (!secObj || typeof secObj !== "object") continue;
          for (const schemeName of Object.keys(secObj)) {
            const schemeDef = securitySchemes[schemeName];
            record(Boolean(schemeDef), {
              id: `auth-scheme-${opKey}-${schemeName}`,
              severity: "warning",
              category: "undocumented-auth",
              operationKey: opKey,
              method: methodLower,
              path,
              field: `security.${schemeName}`,
              reason: `Security scheme '${schemeName}' is referenced on this operation without a matching definition in components.securitySchemes.`,
              nextAction: "Define the security scheme in components.securitySchemes.",
            });
          }
        }
      }
    }
  } else {
    // Fallback over extracted endpoints before an OpenAPI spec is generated
    const seenOpIds = new Set();
    for (const ep of endpoints || []) {
      const methodLower = String(ep.method || "get").toLowerCase();
      const opKey = `${methodLower}:${ep.path}`;
      const hasDoc = Boolean(String(ep.summary || "").trim()) && Boolean(String(ep.description || "").trim());
      record(hasDoc, {
        id: `doc-ep-${opKey}`,
        severity: "warning",
        category: "missing-doc",
        operationKey: opKey,
        method: methodLower,
        path: ep.path,
        field: "summary/description",
        reason: "Extracted endpoint is missing a full summary or description.",
        nextAction: "Edit Metadata or ask AI Assistant to draft documentation.",
      });
      if (ep.operation_id) {
        const dup = seenOpIds.has(ep.operation_id);
        record(!dup, {
          id: `dup-ep-${opKey}`,
          severity: "warning",
          category: "duplicate-operation-id",
          operationKey: opKey,
          method: methodLower,
          path: ep.path,
          field: "operation_id",
          reason: `Duplicate operation_id '${ep.operation_id}' detected.`,
          nextAction: "Rename one operation_id in Metadata Editor.",
        });
        seenOpIds.add(ep.operation_id);
      }
      for (const p of ep.parameters || []) {
        record(Boolean(String(p.description || "").trim()), {
          id: `param-ep-${opKey}-${p.name}`,
          severity: "info",
          category: "missing-param-doc",
          operationKey: opKey,
          method: methodLower,
          path: ep.path,
          field: `parameters.${p.name}`,
          reason: `Parameter '${p.name}' has no extracted description.`,
          nextAction: "Generate the OpenAPI spec and document parameters.",
        });
      }
    }
  }

  const completenessPercent =
    totalApplicable > 0 ? Math.round((passedChecks / totalApplicable) * 100) : 100;

  return {
    checksRun: totalApplicable,
    passedChecks,
    totalApplicable,
    completenessPercent,
    isDocumentationMeasureOnly: true,
    issues,
  };
}
