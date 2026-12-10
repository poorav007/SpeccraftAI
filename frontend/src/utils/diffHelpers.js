/**
 * SpecCraft AI — Specification Diff Helper Utilities
 *
 * Provides change filtering, aggregate statistics calculation,
 * badge formatting, and client-side fallback spec comparison.
 */

/**
 * Filters a list of diff change records based on filter tab and search query.
 *
 * @param {Array<object>} changes - List of DiffChangeRecord objects.
 * @param {object} options
 * @param {string} [options.filterType="all"] - 'all' | 'breaking' | 'potentially_breaking' | 'non_breaking' | 'documentation_only' | 'unknown' | 'added' | 'removed' | 'modified'
 * @param {string} [options.search=""] - Text search string matched against path, method, description, location.
 * @returns {Array<object>} Filtered list of change records.
 */
export function filterChanges(changes = [], { filterType = "all", search = "" } = {}) {
  if (!Array.isArray(changes)) return [];

  const query = (search || "").trim().toLowerCase();

  return changes.filter((change) => {
    const severity = change.severity || (change.is_breaking ? "breaking" : "non_breaking");
    // 1. Filter type check
    if (filterType === "breaking" && !change.is_breaking) return false;
    if (filterType === "potentially_breaking" && severity !== "potentially_breaking") return false;
    if (filterType === "non_breaking" && severity !== "non_breaking") return false;
    if (filterType === "documentation_only" && severity !== "documentation_only") return false;
    if (filterType === "unknown" && severity !== "unknown" && change.change_type !== "unknown_construct") return false;
    if (filterType === "added" && change.change_type !== "added") return false;
    if (filterType === "removed" && change.change_type !== "removed") return false;
    if (filterType === "modified" && change.change_type !== "modified") return false;

    // 2. Search query check
    if (query) {
      const path = (change.path || "").toLowerCase();
      const method = (change.method || "").toLowerCase();
      const desc = (change.description || "").toLowerCase();
      const loc = (change.location || "").toLowerCase();
      const category = (change.category || "").toLowerCase();

      const matches =
        path.includes(query) ||
        method.includes(query) ||
        desc.includes(query) ||
        loc.includes(query) ||
        category.includes(query);

      if (!matches) return false;
    }

    return true;
  });
}

/**
 * Computes aggregate diff summary statistics.
 *
 * @param {Array<object>} changes - List of DiffChangeRecord objects.
 * @returns {{ total: number, breaking: number, nonBreaking: number, added: number, removed: number, modified: number }}
 */
export function computeDiffStats(changes = []) {
  if (!Array.isArray(changes)) {
    return {
      total: 0,
      breaking: 0,
      potentiallyBreaking: 0,
      nonBreaking: 0,
      documentationOnly: 0,
      unknown: 0,
      added: 0,
      removed: 0,
      modified: 0,
    };
  }

  return {
    total: changes.length,
    breaking: changes.filter((c) => c.is_breaking).length,
    potentiallyBreaking: changes.filter((c) => c.severity === "potentially_breaking").length,
    nonBreaking: changes.filter((c) => (c.severity || (c.is_breaking ? "breaking" : "non_breaking")) === "non_breaking").length,
    documentationOnly: changes.filter((c) => c.severity === "documentation_only").length,
    unknown: changes.filter((c) => c.severity === "unknown" || c.change_type === "unknown_construct").length,
    added: changes.filter((c) => c.change_type === "added").length,
    removed: changes.filter((c) => c.change_type === "removed").length,
    modified: changes.filter((c) => c.change_type === "modified").length,
  };
}

/**
 * Returns badge label, class, and icon for a given change type.
 *
 * @param {string} changeType - 'added' | 'removed' | 'modified' | 'unknown_construct'
 * @returns {{ label: string, bgClass: string, icon: string }}
 */
export function getChangeBadge(changeType) {
  switch (changeType) {
    case "added":
      return {
        label: "+ ADDED",
        bgClass: "bg-success text-white",
        icon: "+",
      };
    case "removed":
      return {
        label: "- REMOVED",
        bgClass: "bg-danger text-white",
        icon: "-",
      };
    case "modified":
      return {
        label: "~ MODIFIED",
        bgClass: "bg-warning text-dark",
        icon: "~",
      };
    case "unknown_construct":
      return {
        label: "? UNANALYZED",
        bgClass: "bg-secondary text-white",
        icon: "?",
      };
    default:
      return {
        label: changeType?.toUpperCase() || "CHANGE",
        bgClass: "bg-secondary text-white",
        icon: "•",
      };
  }
}

/**
 * Returns dual-channel breaking change badge descriptor.
 * Follows modern-web-guidance accessibility: never relies on color alone.
 *
 * @param {boolean} isBreaking
 * @returns {{ label: string, bgClass: string, ariaLabel: string }}
 */
export function getSeverityBadge(severity, isBreaking = false) {
  const normalized = severity || (isBreaking ? "breaking" : "non_breaking");
  if (normalized === "breaking") {
    return {
      label: "🚨 BREAKING",
      bgClass: "bg-danger text-white border border-danger",
      ariaLabel: "Breaking change: potentially breaks API consumers",
    };
  }
  if (normalized === "potentially_breaking") {
    return {
      label: "⚠ POTENTIALLY BREAKING",
      bgClass: "bg-warning-subtle text-warning-emphasis border border-warning",
      ariaLabel: "Potentially breaking change: depends on client strictness",
    };
  }
  if (normalized === "documentation_only") {
    return {
      label: "📝 DOCS ONLY",
      bgClass: "bg-info-subtle text-info-emphasis border border-info-subtle",
      ariaLabel: "Documentation-only change: no wire-contract change",
    };
  }
  if (normalized === "unknown") {
    return {
      label: "? UNKNOWN",
      bgClass: "bg-secondary-subtle text-dark border border-secondary",
      ariaLabel: "Unanalyzed construct: requires manual review",
    };
  }
  return {
    label: "✓ NON-BREAKING",
    bgClass: "bg-success-subtle text-success border border-success-subtle",
    ariaLabel: "Non-breaking change: backwards compatible update",
  };
}

export function getBreakingBadge(isBreaking) {
  return getSeverityBadge(isBreaking ? "breaking" : "non_breaking", isBreaking);
}

/**
 * Returns Bootstrap badge background class for HTTP methods.
 *
 * @param {string} method
 * @returns {string}
 */
export function getMethodBadgeClass(method) {
  const m = (method || "").toUpperCase();
  switch (m) {
    case "GET":
      return "bg-primary text-white";
    case "POST":
      return "bg-success text-white";
    case "PUT":
      return "bg-warning text-dark";
    case "DELETE":
      return "bg-danger text-white";
    case "PATCH":
      return "bg-info text-dark";
    default:
      return "bg-secondary text-white";
  }
}

function resolveLocalSchemaClient(schema, rootSpec, visited = new Set()) {
  if (!schema || typeof schema !== "object") {
    return { resolved: {}, unanalyzedReason: null };
  }
  if (typeof schema.$ref === "string") {
    const ref = schema.$ref;
    if (!ref.startsWith("#/components/schemas/")) {
      return { resolved: schema, unanalyzedReason: `External or unsupported schema $ref '${ref}'` };
    }
    const name = ref.slice("#/components/schemas/".length);
    if (visited.has(name)) {
      return { resolved: schema, unanalyzedReason: `Cyclic schema reference '#components/schemas/${name}'` };
    }
    const nextVisited = new Set(visited);
    nextVisited.add(name);
    const target = rootSpec?.components?.schemas?.[name];
    if (!target || typeof target !== "object") {
      return { resolved: schema, unanalyzedReason: `Unresolved local schema $ref '${ref}'` };
    }
    return resolveLocalSchemaClient(target, rootSpec, nextVisited);
  }
  for (const keyword of ["allOf", "oneOf", "anyOf"]) {
    if (Array.isArray(schema[keyword]) && schema[keyword].length > 0) {
      return { resolved: schema, unanalyzedReason: `Schema composition '${keyword}' requires manual review` };
    }
  }
  return { resolved: schema, unanalyzedReason: null };
}

function compareSchemaPairClient({
  bSchemaRaw,
  tSchemaRaw,
  bRoot,
  tRoot,
  path,
  method,
  locationPrefix,
  direction,
  changes,
  coverageNotes,
}) {
  const bRes = resolveLocalSchemaClient(bSchemaRaw, bRoot);
  const tRes = resolveLocalSchemaClient(tSchemaRaw, tRoot);
  const unknownReason = bRes.unanalyzedReason || tRes.unanalyzedReason;
  if (unknownReason) {
    coverageNotes.push(`${method} ${path} (${locationPrefix}): ${unknownReason}`);
    changes.push({
      change_type: "unknown_construct",
      category: direction === "request" ? "request_body" : "response",
      path,
      method,
      location: locationPrefix,
      description: `Unanalyzed schema construct at ${locationPrefix}: ${unknownReason}.`,
      is_breaking: false,
      severity: "unknown",
      old_value: bSchemaRaw,
      new_value: tSchemaRaw,
    });
    return;
  }

  const bS = bRes.resolved || {};
  const tS = tRes.resolved || {};

  if (bS.type && tS.type && bS.type !== tS.type) {
    changes.push({
      change_type: "modified",
      category: direction === "request" ? "request_body" : "response",
      path,
      method,
      location: `${locationPrefix}.type`,
      description: `${direction === "request" ? "Request" : "Response"} schema type changed from '${bS.type}' to '${tS.type}'.`,
      is_breaking: true,
      severity: "breaking",
      old_value: bS.type,
      new_value: tS.type,
    });
  }

  if (Array.isArray(bS.enum) || Array.isArray(tS.enum)) {
    const bEnum = Array.isArray(bS.enum) ? bS.enum.map(String) : [];
    const tEnum = Array.isArray(tS.enum) ? tS.enum.map(String) : [];
    const removedVals = bEnum.filter((v) => !tEnum.includes(v));
    const addedVals = tEnum.filter((v) => !bEnum.includes(v));
    if (removedVals.length > 0 && bEnum.length > 0) {
      const breaking = direction === "request";
      changes.push({
        change_type: "modified",
        category: "schema",
        path,
        method,
        location: `${locationPrefix}.enum`,
        description: `Enum values removed (${removedVals.join(", ")}) in ${direction} schema.`,
        is_breaking: breaking,
        severity: breaking ? "breaking" : "potentially_breaking",
        old_value: bS.enum,
        new_value: tS.enum,
      });
    } else if (addedVals.length > 0 && tEnum.length > 0) {
      changes.push({
        change_type: "modified",
        category: "schema",
        path,
        method,
        location: `${locationPrefix}.enum`,
        description: `Enum values added (${addedVals.join(", ")}) in ${direction} schema.`,
        is_breaking: false,
        severity: direction === "response" ? "potentially_breaking" : "non_breaking",
        old_value: bS.enum,
        new_value: tS.enum,
      });
    }
  }

  const bProps = bS.properties && typeof bS.properties === "object" ? bS.properties : {};
  const tProps = tS.properties && typeof tS.properties === "object" ? tS.properties : {};
  const bReq = new Set(Array.isArray(bS.required) ? bS.required : []);
  const tReq = new Set(Array.isArray(tS.required) ? tS.required : []);

  for (const propName of Object.keys(tProps)) {
    if (!Object.prototype.hasOwnProperty.call(bProps, propName)) {
      const isReq = tReq.has(propName);
      const isBreaking = direction === "request" && isReq;
      changes.push({
        change_type: "added",
        category: "schema",
        path,
        method,
        location: `${locationPrefix}.properties.${propName}`,
        description: `Property '${propName}' added to ${direction} schema (${isReq ? "required" : "optional"}).`,
        is_breaking: isBreaking,
        severity: isBreaking ? "breaking" : "non_breaking",
        old_value: null,
        new_value: tProps[propName],
      });
    }
  }

  for (const propName of Object.keys(bProps)) {
    if (!Object.prototype.hasOwnProperty.call(tProps, propName)) {
      const isBreaking = direction === "response";
      changes.push({
        change_type: "removed",
        category: "schema",
        path,
        method,
        location: `${locationPrefix}.properties.${propName}`,
        description: `Property '${propName}' removed from ${direction} schema.`,
        is_breaking: isBreaking,
        severity: isBreaking ? "breaking" : "potentially_breaking",
        old_value: bProps[propName],
        new_value: null,
      });
    }
  }

  for (const propName of Object.keys(bProps)) {
    if (!Object.prototype.hasOwnProperty.call(tProps, propName)) continue;
    const wasReq = bReq.has(propName);
    const nowReq = tReq.has(propName);
    if (wasReq !== nowReq) {
      const isBreaking = (direction === "request" && nowReq) || (direction === "response" && !nowReq);
      changes.push({
        change_type: "modified",
        category: "schema",
        path,
        method,
        location: `${locationPrefix}.properties.${propName}.required`,
        description: `Property '${propName}' changed from ${wasReq ? "required" : "optional"} to ${nowReq ? "required" : "optional"} in ${direction}.`,
        is_breaking: isBreaking,
        severity: isBreaking ? "breaking" : "non_breaking",
        old_value: wasReq,
        new_value: nowReq,
      });
    }
    compareSchemaPairClient({
      bSchemaRaw: bProps[propName],
      tSchemaRaw: tProps[propName],
      bRoot,
      tRoot,
      path,
      method,
      locationPrefix: `${locationPrefix}.properties.${propName}`,
      direction,
      changes,
      coverageNotes,
    });
  }
}

/**
 * Client-side fallback spec comparison engine.
 * Used when backend FastAPI bridge is temporarily unreachable.
 *
 * @param {object|string} baseline - S1 spec
 * @param {object|string} target - S2 spec
 * @returns {object} DiffReport
 */
export function compareSpecsClientSide(baseline, target) {
  const b = typeof baseline === "string" ? JSON.parse(baseline) : baseline || {};
  const t = typeof target === "string" ? JSON.parse(target) : target || {};

  const bPaths = b.paths || {};
  const tPaths = t.paths || {};

  const changes = [];
  const coverageNotes = [];
  const httpMethods = ["get", "post", "put", "delete", "patch", "options", "head"];

  const allPathKeys = Array.from(new Set([...Object.keys(bPaths), ...Object.keys(tPaths)]));

  for (const path of allPathKeys) {
    const bOps = bPaths[path] || {};
    const tOps = tPaths[path] || {};

    for (const method of httpMethods) {
      const upperMethod = method.toUpperCase();
      const bOp = bOps[method];
      const tOp = tOps[method];

      if (bOp && !tOp) {
        changes.push({
          change_type: "removed",
          category: "operation",
          path,
          method: upperMethod,
          location: `paths.${path}.${method}`,
          description: `Endpoint ${upperMethod} ${path} was removed.`,
          is_breaking: true,
          severity: "breaking",
          old_value: { summary: bOp.summary || "", operationId: bOp.operationId || "" },
          new_value: null,
        });
      } else if (!bOp && tOp) {
        changes.push({
          change_type: "added",
          category: "operation",
          path,
          method: upperMethod,
          location: `paths.${path}.${method}`,
          description: `Endpoint ${upperMethod} ${path} was added.`,
          is_breaking: false,
          severity: "non_breaking",
          old_value: null,
          new_value: { summary: tOp.summary || "", operationId: tOp.operationId || "" },
        });
      } else if (bOp && tOp) {
        // 1. Parameters
        const bParams = bOp.parameters || [];
        const tParams = tOp.parameters || [];

        const bParamMap = new Map(bParams.map((p) => [`${p.name}:${p.in}`, p]));
        const tParamMap = new Map(tParams.map((p) => [`${p.name}:${p.in}`, p]));

        for (const [key, tP] of tParamMap.entries()) {
          if (!bParamMap.has(key)) {
            const isReq = Boolean(tP.required);
            changes.push({
              change_type: "added",
              category: "parameter",
              path,
              method: upperMethod,
              location: `paths.${path}.${method}.parameters[${tP.name}]`,
              description: `Parameter '${tP.name}' in ${tP.in} added (${isReq ? "REQUIRED" : "optional"}).`,
              is_breaking: isReq,
              severity: isReq ? "breaking" : "non_breaking",
              old_value: null,
              new_value: tP,
            });
          } else {
            const bP = bParamMap.get(key);
            if (!bP.required && tP.required) {
              changes.push({
                change_type: "modified",
                category: "parameter",
                path,
                method: upperMethod,
                location: `paths.${path}.${method}.parameters[${tP.name}].required`,
                description: `Parameter '${tP.name}' changed from optional to required.`,
                is_breaking: true,
                severity: "breaking",
                old_value: false,
                new_value: true,
              });
            }
            const bType = bP.schema?.type;
            const tType = tP.schema?.type;
            if (bType && tType && bType !== tType) {
              changes.push({
                change_type: "modified",
                category: "parameter",
                path,
                method: upperMethod,
                location: `paths.${path}.${method}.parameters[${tP.name}].schema.type`,
                description: `Parameter '${tP.name}' schema type altered from '${bType}' to '${tType}'.`,
                is_breaking: true,
                severity: "breaking",
                old_value: bType,
                new_value: tType,
              });
            }
          }
        }

        for (const [key, bP] of bParamMap.entries()) {
          if (!tParamMap.has(key)) {
            const isBreaking = Boolean(bP.required);
            changes.push({
              change_type: "removed",
              category: "parameter",
              path,
              method: upperMethod,
              location: `paths.${path}.${method}.parameters[${bP.name}]`,
              description: `Parameter '${bP.name}' in ${bP.in} removed.`,
              is_breaking: isBreaking,
              severity: isBreaking ? "breaking" : "potentially_breaking",
              old_value: bP,
              new_value: null,
            });
          }
        }

        // 2. Request Body schema
        const bBodySchema = bOp.requestBody?.content?.["application/json"]?.schema;
        const tBodySchema = tOp.requestBody?.content?.["application/json"]?.schema;
        if (!bOp.requestBody && tOp.requestBody && tOp.requestBody.required) {
          changes.push({
            change_type: "added",
            category: "request_body",
            path,
            method: upperMethod,
            location: `paths.${path}.${method}.requestBody`,
            description: "Required request body added.",
            is_breaking: true,
            severity: "breaking",
            old_value: null,
            new_value: tOp.requestBody,
          });
        } else if (bBodySchema && tBodySchema) {
          compareSchemaPairClient({
            bSchemaRaw: bBodySchema,
            tSchemaRaw: tBodySchema,
            bRoot: b,
            tRoot: t,
            path,
            method: upperMethod,
            locationPrefix: `paths.${path}.${method}.requestBody.schema`,
            direction: "request",
            changes,
            coverageNotes,
          });
        }

        // 3. Responses: check removed success response + response schema changes
        const bResps = bOp.responses || {};
        const tResps = tOp.responses || {};
        for (const code of Object.keys(bResps)) {
          if (!tResps[code] && (code.startsWith("2") || code === "default")) {
            changes.push({
              change_type: "removed",
              category: "response",
              path,
              method: upperMethod,
              location: `paths.${path}.${method}.responses.${code}`,
              description: `Documented response status '${code}' was removed.`,
              is_breaking: true,
              severity: "breaking",
              old_value: bResps[code],
              new_value: null,
            });
          } else if (tResps[code]) {
            const bRSchema = bResps[code]?.content?.["application/json"]?.schema;
            const tRSchema = tResps[code]?.content?.["application/json"]?.schema;
            if (bRSchema && tRSchema) {
              compareSchemaPairClient({
                bSchemaRaw: bRSchema,
                tSchemaRaw: tRSchema,
                bRoot: b,
                tRoot: t,
                path,
                method: upperMethod,
                locationPrefix: `paths.${path}.${method}.responses.${code}.schema`,
                direction: "response",
                changes,
                coverageNotes,
              });
            }
          }
        }

        // 4. Security changes
        const bSec = JSON.stringify(bOp.security || b.security || []);
        const tSec = JSON.stringify(tOp.security || t.security || []);
        if (bSec !== tSec) {
          const addedAuth = bSec === "[]" && tSec !== "[]";
          changes.push({
            change_type: "modified",
            category: "security",
            path,
            method: upperMethod,
            location: `paths.${path}.${method}.security`,
            description: addedAuth
              ? `Authentication requirement added to ${upperMethod} ${path}.`
              : `Authentication requirement modified on ${upperMethod} ${path}.`,
            is_breaking: true,
            severity: "breaking",
            old_value: bOp.security || b.security || [],
            new_value: tOp.security || t.security || [],
          });
        }

        // 5. Documentation & deprecation changes
        if (Boolean(bOp.deprecated) !== Boolean(tOp.deprecated)) {
          changes.push({
            change_type: "modified",
            category: "operation",
            path,
            method: upperMethod,
            location: `paths.${path}.${method}.deprecated`,
            description: tOp.deprecated
              ? `Endpoint ${upperMethod} ${path} marked deprecated.`
              : `Deprecation flag removed from ${upperMethod} ${path}.`,
            is_breaking: false,
            severity: tOp.deprecated ? "potentially_breaking" : "non_breaking",
            old_value: Boolean(bOp.deprecated),
            new_value: Boolean(tOp.deprecated),
          });
        }
        if ((bOp.summary || "") !== (tOp.summary || "") || (bOp.description || "") !== (tOp.description || "")) {
          changes.push({
            change_type: "modified",
            category: "documentation",
            path,
            method: upperMethod,
            location: `paths.${path}.${method}.documentation`,
            description: `Documentation updated for ${upperMethod} ${path} (no wire-contract change).`,
            is_breaking: false,
            severity: "documentation_only",
            old_value: { summary: bOp.summary || "", description: bOp.description || "" },
            new_value: { summary: tOp.summary || "", description: tOp.description || "" },
          });
        }
      }
    }
  }

  const stats = computeDiffStats(changes);
  return {
    baseline_version: b.info?.version || "1.0.0",
    target_version: t.info?.version || "2.0.0",
    coverage_notes: Array.from(new Set(coverageNotes)),
    summary: {
      total_changes: stats.total,
      breaking_changes: stats.breaking,
      potentially_breaking_changes: stats.potentiallyBreaking,
      non_breaking_changes: stats.nonBreaking,
      documentation_only_changes: stats.documentationOnly,
      unknown_changes: stats.unknown,
      added_endpoints: changes.filter((c) => c.category === "operation" && c.change_type === "added").length,
      removed_endpoints: changes.filter((c) => c.category === "operation" && c.change_type === "removed").length,
      modified_endpoints: changes.filter((c) => c.category === "operation" && c.change_type === "modified").length,
      parameter_changes: changes.filter((c) => c.category === "parameter").length,
      schema_changes: changes.filter((c) => c.category === "schema" || c.category === "request_body").length,
      response_changes: changes.filter((c) => c.category === "response").length,
      security_changes: changes.filter((c) => c.category === "security").length,
    },
    changes,
  };
}

