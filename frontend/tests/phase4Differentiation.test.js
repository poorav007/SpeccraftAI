import { describe, expect, it } from "vitest";
import {
  appendVersionSnapshot,
  createVersionSnapshot,
  normalizeVersions,
} from "../src/utils/projectHistory.js";
import { detectDocumentationDrift } from "../src/utils/driftDetector.js";
import { buildApiDependencyGraph, getSchemaDependentOperations } from "../src/utils/dependencyGraph.js";
import {
  redactEvidencePreview,
  validateRuntimeRequest,
  validateRuntimeResponse,
} from "../src/utils/contractVerifier.js";

describe("Phase 4 Differentiation Utilities", () => {
  it("creates, trims, and normalizes project version snapshots safely", () => {
    const spec = { openapi: "3.0.3", info: { title: "Demo", version: "1.0.0" }, paths: {} };
    const snap = createVersionSnapshot({
      spec,
      project: { origin: "inline", sourceRevision: "sr-1", specRevision: 2 },
      label: "Initial v1",
    });
    expect(snap).not.toBeNull();
    expect(snap.label).toBe("Initial v1");
    expect(snap.specRevision).toBe(2);

    let versions = [];
    for (let i = 0; i < 18; i += 1) {
      const s = createVersionSnapshot({ spec, label: `v${i}` });
      const res = appendVersionSnapshot(versions, s, 15);
      versions = res.versions;
    }
    expect(versions.length).toBe(15);
    expect(versions[0].label).toBe("v17");

    const normalized = normalizeVersions([null, { id: "bad" }, snap]);
    expect(normalized.length).toBe(1);
    expect(normalized[0].id).toBe(snap.id);
  });

  it("detects contract drift, doc divergence, ambiguous renames, and guards extraction errors", () => {
    const prev = [
      { method: "get", path: "/v1/items", operation_id: "list_items", source_file: "items.py", parameters: [] },
      { method: "post", path: "/orders", operation_id: "create_order", parameters: [{ name: "dry_run", in: "query", required: false }] },
    ];
    const curr = [
      { method: "get", path: "/v2/items", operation_id: "list_items", source_file: "items.py", parameters: [] },
      {
        method: "post",
        path: "/orders",
        operation_id: "create_order",
        parameters: [{ name: "dry_run", in: "query", required: true }],
        provenance: { diverged_from_code: true },
      },
    ];
    const drift = detectDocumentationDrift({ previousEndpoints: prev, currentEndpoints: curr });
    expect(drift.summary.added).toBe(1);
    expect(drift.summary.removed).toBe(1);
    expect(drift.summary.contractChanged).toBe(1);
    expect(drift.summary.docDiverged).toBe(1);
    expect(drift.ambiguousMatches.length).toBe(1);

    const errored = detectDocumentationDrift({
      previousEndpoints: prev,
      currentEndpoints: [],
      hasExtractionError: true,
    });
    expect(errored.extractionIncomplete).toBe(true);
    expect(errored.summary.removed).toBe(0);
  });

  it("builds deterministic dependency graph nodes/edges and detects unresolved refs", () => {
    const graph = buildApiDependencyGraph({
      endpoints: [
        {
          method: "post",
          path: "/orders",
          source_file: "orders.py",
          request_body: { schema_ref: "#/components/schemas/OrderInput" },
          responses: { "201": { schema_ref: "#/components/schemas/MissingSchema" } },
        },
      ],
      spec: {
        openapi: "3.0.3",
        components: {
          schemas: {
            OrderInput: { type: "object", properties: { item: { $ref: "#/components/schemas/Item" } } },
            Item: { type: "object", properties: { id: { type: "string" } } },
          },
          securitySchemes: { BearerAuth: { type: "http", scheme: "bearer" } },
        },
        paths: {
          "/orders": {
            post: { security: [{ BearerAuth: [] }], responses: { "201": { description: "Created" } } },
          },
        },
      },
    });
    expect(graph.nodes.some((n) => n.data.kind === "module")).toBe(true);
    expect(graph.nodes.some((n) => n.data.kind === "endpoint")).toBe(true);
    expect(graph.nodes.some((n) => n.data.kind === "unknown_schema")).toBe(true);
    expect(graph.nodes.some((n) => n.data.kind === "security")).toBe(true);
    expect(graph.edges.some((e) => e.data.relationship === "references")).toBe(true);

    const focused = buildApiDependencyGraph({
      endpoints: [
        { method: "get", path: "/a", source_file: "a.py" },
        { method: "get", path: "/b", source_file: "b.py" },
      ],
      focusNodeId: "op:GET:/a",
    });
    expect(focused.nodes.every((n) => n.id === "op:GET:/a" || n.id === "module:a.py")).toBe(true);
  });

  it("validates runtime HTTP responses against OpenAPI schemas cleanly", () => {
    const spec = {
      openapi: "3.0.3",
      components: {
        schemas: {
          Order: {
            type: "object",
            required: ["id", "total"],
            properties: {
              id: { type: "string" },
              total: { type: "number" },
            },
          },
          Poly: { oneOf: [{ type: "string" }, { type: "integer" }] },
        },
      },
      paths: {
        "/orders/{id}": {
          get: {
            responses: {
              "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Order" } } } },
              "202": { description: "Poly", content: { "application/json": { schema: { $ref: "#/components/schemas/Poly" } } } },
            },
          },
        },
      },
    };
    const ep = { method: "get", path: "/orders/{id}" };

    expect(
      validateRuntimeResponse({
        endpoint: ep,
        spec,
        status: 200,
        contentType: "application/json",
        bodyText: JSON.stringify({ id: "ord_1", total: 24.5 }),
      }).verdict
    ).toBe("matched");

    const mismatch = validateRuntimeResponse({
      endpoint: ep,
      spec,
      status: 200,
      contentType: "application/json",
      bodyText: JSON.stringify({ id: "ord_1", total: "not-a-number" }),
    });
    expect(mismatch.verdict).toBe("mismatched");
    expect(mismatch.mismatches[0]).toContain("$.total");

    expect(
      validateRuntimeResponse({
        endpoint: ep,
        spec,
        status: 500,
        contentType: "application/json",
        bodyText: "{}",
      }).verdict
    ).toBe("undocumented_status");

    expect(
      validateRuntimeResponse({
        endpoint: ep,
        spec,
        status: 202,
        contentType: "application/json",
        bodyText: JSON.stringify("hello"),
      }).verdict
    ).toBe("inconclusive");

    expect(
      validateRuntimeResponse({
        endpoint: ep,
        spec,
        status: 200,
        contentType: "application/json",
        bodyText: "",
      }).verdict
    ).toBe("mismatched");

    const reqCheck = validateRuntimeRequest({
      endpoint: { method: "post", path: "/orders", request_body: { schema_ref: "#/components/schemas/Order" } },
      spec,
      requestBodyText: JSON.stringify({ id: "ord_1", total: "bad" }),
    });
    expect(reqCheck.ok).toBe(false);
    expect(reqCheck.mismatches[0]).toContain("$.total");

    expect(redactEvidencePreview('{"token":"secret123","bearer":"Bearer abc.def"}')).not.toContain("secret123");
  });

  it("computes schema impact across shared refs and cycles without infinite loops", () => {
    const graph = buildApiDependencyGraph({
      endpoints: [
        { method: "get", path: "/orders", responses: { "200": { schema_ref: "#/components/schemas/Order" } } },
        { method: "post", path: "/orders", request_body: { schema_ref: "#/components/schemas/Order" } },
      ],
      spec: {
        openapi: "3.0.3",
        components: {
          schemas: {
            Order: { type: "object", properties: { item: { $ref: "#/components/schemas/Item" } } },
            Item: { type: "object", properties: { parent: { $ref: "#/components/schemas/Order" } } },
          },
        },
      },
    });
    const impacted = getSchemaDependentOperations("schema:Item", graph.allEdges, graph.allNodes);
    expect(impacted.map((n) => n.label).sort()).toEqual(["GET /orders", "POST /orders"]);
  });
});
