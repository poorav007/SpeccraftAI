import { describe, expect, it } from "vitest";
import { applySelectedAiPatchEdits, validateAiPatch } from "../src/utils/aiPatch.js";
import { analyzeDocumentationQuality } from "../src/utils/docQuality.js";
import {
  buildBoundedAssistantContext,
  getProviderBadge,
  redactSecretsForAi,
} from "../src/utils/aiHelpers.js";
import {
  compareSpecsClientSide,
  filterChanges,
  getSeverityBadge,
} from "../src/utils/diffHelpers.js";

describe("Phase 3 Intelligence Utilities", () => {
  it("enforces allowlist, unsafe-key rejection, and stale revision guards on AI patches", () => {
    const baseSpec = {
      openapi: "3.0.3",
      info: { title: "Shop", version: "1.0.0" },
      paths: {
        "/orders": {
          post: {
            operationId: "create_order",
            summary: "",
            description: "",
            tags: [],
            responses: { "200": { description: "OK" } },
          },
        },
      },
    };
    const endpoints = [
      {
        method: "post",
        path: "/orders",
        operation_id: "create_order",
        summary: "",
        description: "",
        tags: [],
        provenance: { origin_type: "code-derived", source_file: "orders.py", line_number: 12 },
      },
    ];

    // 1. Stale revision rejection
    const staleRes = validateAiPatch(
      {
        baseRevision: 1,
        method: "post",
        path: "/orders",
        edits: [{ id: "e1", field: "summary", before: "", after: "Create order" }],
      },
      { currentRevision: 2, currentSpec: baseSpec, currentEndpoints: endpoints }
    );
    expect(staleRes.ok).toBe(false);
    expect(staleRes.stale).toBe(true);

    // 2. Forbidden field rejection
    const badField = validateAiPatch(
      {
        baseRevision: 2,
        method: "post",
        path: "/orders",
        edits: [{ id: "e1", field: "parameters", before: [], after: [{ name: "evil" }] }],
      },
      { currentRevision: 2, currentSpec: baseSpec, currentEndpoints: endpoints }
    );
    expect(badField.ok).toBe(false);

    // 3. Prototype pollution guard
    const protoPayload = JSON.parse(
      '{"baseRevision":2,"method":"post","path":"/orders","edits":[{"id":"e1","field":"summary","before":"","after":"Safe"}],"__proto__":{"polluted":true}}'
    );
    expect(
      validateAiPatch(protoPayload, {
        currentRevision: 2,
        currentSpec: baseSpec,
        currentEndpoints: endpoints,
      }).ok
    ).toBe(false);

    // 4. Atomic apply + subset selection + undo snapshot
    const patch = {
      baseRevision: 2,
      method: "post",
      path: "/orders",
      edits: [
        { id: "e1", field: "summary", before: "", after: "Create order" },
        { id: "e2", field: "description", before: "", after: "Creates a validated order." },
        { id: "e3", field: "tags", before: [], after: ["orders"] },
      ],
    };
    const applied = applySelectedAiPatchEdits({
      patch,
      selectedEditIds: ["e1", "e3"],
      currentRevision: 2,
      spec: baseSpec,
      endpoints,
    });
    expect(applied.ok).toBe(true);
    expect(applied.appliedCount).toBe(2);
    expect(applied.nextSpec.paths["/orders"].post.summary).toBe("Create order");
    expect(applied.nextSpec.paths["/orders"].post.tags).toEqual(["orders"]);
    expect(applied.nextSpec.paths["/orders"].post.description).toBe("");
    expect(applied.nextEndpoints[0].provenance.origin_type).toBe("ai-suggested");
    expect(applied.snapshot.spec.paths["/orders"].post.summary).toBe("");
  });

  it("analyzes documentation quality separately from structural validity with accurate denominator", () => {
    const partialSpec = {
      openapi: "3.0.3",
      info: { title: "Shop API", version: "1.0.0", description: "" },
      components: {
        schemas: {
          Order: {
            type: "object",
            properties: {
              total: { type: "number" },
            },
          },
        },
      },
      paths: {
        "/orders": {
          post: {
            summary: "",
            description: "",
            responses: { "200": { description: "" } },
          },
        },
      },
    };
    const report = analyzeDocumentationQuality(partialSpec, [
      { method: "post", path: "/orders", summary: "", description: "" },
    ]);
    expect(report.isDocumentationMeasureOnly).toBe(true);
    expect(report.totalApplicable).toBeGreaterThan(0);
    expect(report.passedChecks).toBeLessThan(report.totalApplicable);
    expect(report.issues.some((i) => i.category === "missing-doc")).toBe(true);
    expect(report.issues.some((i) => i.category === "missing-response-doc")).toBe(true);
  });

  it("redacts secrets cleanly and bounds assistant context payload", () => {
    const cleaned = redactSecretsForAi(
      "Use Authorization: Bearer superSecret12345 or sk-abc1234567890xyz with ghp_1234567890abcdef"
    );
    expect(cleaned).not.toContain("superSecret12345");
    expect(cleaned).not.toContain("sk-abc1234567890xyz");
    expect(cleaned).not.toContain("ghp_1234567890abcdef");
    expect(getProviderBadge("openai").label).toBe("OpenAI");

    const { payload, sharedSummary } = buildBoundedAssistantContext({
      prompt: "Explain endpoint",
      project: { id: "p1", title: "Demo", origin: "codebase", specRevision: 3 },
      screen: "analysis",
      selectedEndpoint: {
        method: "get",
        path: "/secret",
        provenance: {
          origin_type: "code-derived",
          snippet_excerpt: "TOKEN = 'sk-secretkey999999999'\n@app.get('/secret')",
        },
      },
      history: Array.from({ length: 12 }, (_, idx) => ({ role: "user", text: `Q${idx}` })),
    });
    expect(payload.history.length).toBe(6);
    expect(JSON.stringify(payload)).not.toContain("sk-secretkey999999999");
    expect(sharedSummary.secretsRedacted).toBe(true);
  });

  it("detects enum, security, doc-only, and unknown composition diffs client-side", () => {
    const s1 = {
      openapi: "3.0.3",
      paths: {
        "/orders": {
          post: {
            summary: "Old summary",
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      tier: { type: "string", enum: ["free", "pro", "enterprise"] },
                    },
                  },
                },
              },
            },
            responses: {
              "200": {
                description: "OK",
                content: { "application/json": { schema: { oneOf: [{ type: "string" }] } } },
              },
            },
          },
        },
      },
    };
    const s2 = {
      openapi: "3.0.3",
      paths: {
        "/orders": {
          post: {
            summary: "Updated summary",
            security: [{ ApiKeyAuth: [] }],
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      tier: { type: "string", enum: ["free", "pro"] },
                    },
                  },
                },
              },
            },
            responses: {
              "200": {
                description: "OK",
                content: { "application/json": { schema: { oneOf: [{ type: "string" }] } } },
              },
            },
          },
        },
      },
    };

    const report = compareSpecsClientSide(s1, s2);
    expect(report.summary.breaking_changes).toBeGreaterThanOrEqual(2);
    expect(report.summary.documentation_only_changes).toBe(1);
    expect(report.summary.unknown_changes).toBe(1);
    expect(report.coverage_notes.length).toBe(1);
    expect(filterChanges(report.changes, { filterType: "documentation_only" }).length).toBe(1);
    expect(getSeverityBadge("documentation_only").label).toContain("DOCS ONLY");
    expect(getSeverityBadge("potentially_breaking").label).toContain("POTENTIALLY BREAKING");
  });
});
