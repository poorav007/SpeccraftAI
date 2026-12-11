import { describe, expect, it } from "vitest";
import sampleCards from "../../mobile/src/sampleCards.json";
import {
  buildDemoReviewPackage,
  exportDecisionBundle,
  recordReviewDecision,
  validateReviewPackage,
} from "../../mobile/src/cardUtils.js";
import { buildApiDependencyGraph, getSchemaDependentOperations } from "../src/utils/dependencyGraph.js";
import { redactEvidencePreview, validateRuntimeRequest, validateRuntimeResponse } from "../src/utils/contractVerifier.js";
import { buildMobileReviewPackage, reconcileDesktopDecisions } from "../src/utils/mobileReviewContract.js";
import { createVersionSnapshot } from "../src/utils/projectHistory.js";
import { applyDraft, applyEndpointDocs, applyImport } from "../src/utils/projectState.js";
import { buildSyncReviewPlan } from "../src/utils/specSynchronization.js";
import { createDefaultState } from "../src/utils/localStorage.js";

describe("Phase 6E end-to-end frontend lifecycle acceptance", () => {
  it("exercises import, doc edit, sync plan cancel/accept, runtime check, impact graph, mobile review, and stale guards", () => {
    // 1. Source import + Spec-only isolated project
    let state = applyImport(
      createDefaultState(),
      {
        origin: "https://github.com/acme/commerce-api",
        ref: "main",
        endpoints: [
          {
            method: "POST",
            path: "/orders",
            summary: "Create order",
            source_file: "app/orders_router.py",
            line_number: 14,
            request_body: { schema_ref: "#/components/schemas/OrderInput" },
            responses: { "201": { schema_ref: "#/components/schemas/OrderOut" } },
          },
          {
            method: "GET",
            path: "/orders",
            summary: "List orders",
            source_file: "app/orders_router.py",
            line_number: 8,
            responses: { "200": { schema_ref: "#/components/schemas/OrderOut" } },
          },
        ],
        schemas: {
          Address: { type: "object", properties: { city: { type: "string" } } },
          OrderInput: { type: "object", properties: { address: { $ref: "#/components/schemas/Address" } } },
          OrderOut: {
            type: "object",
            required: ["id", "total"],
            properties: { id: { type: "string" }, total: { type: "number" } },
          },
        },
        fingerprint: "src-v1",
      },
      "imp-1"
    );

    const specV1 = {
      openapi: "3.0.3",
      info: { title: "Commerce API", version: "1.0.0" },
      components: { schemas: state.parseMetadata.schemas },
      paths: {
        "/orders": {
          get: {
            summary: "List orders",
            responses: { "200": { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/OrderOut" } } } } },
          },
          post: {
            summary: "Create order",
            requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/OrderInput" } } } },
            responses: { "201": { description: "Created", content: { "application/json": { schema: { $ref: "#/components/schemas/OrderOut" } } } } },
          },
        },
      },
    };
    state = applyDraft(state, { text: JSON.stringify(specV1, null, 2), format: "json", status: "valid", report: { is_valid: true, errors: [], warnings: [] } }, specV1);

    // 2. Manual doc edit + snapshot
    state = applyEndpointDocs(state, [
      { ...state.endpoints[0], description: "Authored checkout docs" },
      state.endpoints[1],
    ]);
    const snapA = createVersionSnapshot({ spec: state.specs["parsed-preview"], project: state.project, label: "Version A", reason: "baseline" });
    expect(snapA.reason).toBe("baseline");

    // 3. Runtime verification (matching, type mismatch on 200, request validation, redaction)
    expect(
      validateRuntimeResponse({
        endpoint: state.endpoints[1],
        spec: state.specs["parsed-preview"],
        status: 200,
        contentType: "application/json",
        bodyText: JSON.stringify({ id: "ord_1", total: 42.5 }),
      }).verdict
    ).toBe("matched");
    expect(
      validateRuntimeResponse({
        endpoint: state.endpoints[1],
        spec: state.specs["parsed-preview"],
        status: 200,
        contentType: "application/json",
        bodyText: JSON.stringify({ id: "ord_1", total: "wrong-type" }),
      }).verdict
    ).toBe("mismatched");
    expect(validateRuntimeRequest({ endpoint: state.endpoints[0], spec: state.specs["parsed-preview"], requestBodyText: "{" }).ok).toBe(false);
    expect(redactEvidencePreview("Authorization: Bearer top_secret_jwt")).not.toContain("top_secret_jwt");

    // 4. Impact graph
    const graph = buildApiDependencyGraph({ endpoints: state.endpoints, spec: state.specs["parsed-preview"], schemas: state.parseMetadata.schemas });
    const impacted = getSchemaDependentOperations("schema:Address", graph.allEdges, graph.allNodes);
    expect(impacted.map((n) => n.label)).toEqual(["POST /orders"]);

    // 5. Sync review plan preserves authored docs
    const generatedV2 = {
      ...specV1,
      paths: {
        ...specV1.paths,
        "/health": { get: { summary: "Health", responses: { "200": { description: "OK" } } } },
      },
    };
    const plan = buildSyncReviewPlan(state.specs["parsed-preview"], generatedV2, null, state.project);
    expect(plan.additions).toEqual(["GET /health"]);
    expect(plan.candidate.paths["/orders"].post.description).toBe("Authored checkout docs");

    // 6. Mobile review round trip + tampered/demo rejection + stale invalidation
    const pkg = buildMobileReviewPackage({
      diffReport: {
        baselineId: "rev-a",
        targetId: "rev-b",
        changes: [
          { method: "POST", path: "/orders", field: "shipping_tier", change_type: "required_property_added", severity: "breaking", old_value: false, new_value: true, description: "Required shipping_tier added" },
          { method: "POST", path: "/orders", field: "note", change_type: "description_updated", severity: "documentation_only", old_value: "a", new_value: "b", description: "Doc updated" },
        ],
      },
      project: state.project,
    });
    expect(validateReviewPackage(pkg).ok).toBe(true);
    let mobDecisions = {};
    mobDecisions = recordReviewDecision(mobDecisions, pkg, pkg.changes[0], { status: "changes_requested", reason: "Make optional" }).decisionsByChangeId;
    mobDecisions = recordReviewDecision(mobDecisions, pkg, pkg.changes[1], { status: "approved", reason: "Doc fix ok" }).decisionsByChangeId;
    const bundle = exportDecisionBundle(pkg, mobDecisions);
    const session = { id: pkg.session_id, package: pkg, importedDecisions: [], decisionsByChangeId: {} };

    // Tampered fingerprint rejected
    expect(reconcileDesktopDecisions({ session, bundleRaw: { ...bundle, comparison_fingerprint: "cmp-tampered" } }).ok).toBe(false);
    // Demo rejected
    expect(reconcileDesktopDecisions({ session, bundleRaw: exportDecisionBundle(buildDemoReviewPackage(sampleCards), {}) }).ok).toBe(false);
    // Valid reconciliation
    const reconciled = reconcileDesktopDecisions({ session, bundleRaw: bundle, currentComparisonFingerprint: pkg.comparison_fingerprint });
    expect(reconciled.ok).toBe(true);
    expect(reconciled.summary.changes_requested).toBe(1);
    expect(reconciled.summary.approved).toBe(1);
    // Stale target check
    const staleReconciled = reconcileDesktopDecisions({ session, bundleRaw: bundle, currentComparisonFingerprint: "cmp-newer-target" });
    expect(staleReconciled.isStale).toBe(true);
  });
});
