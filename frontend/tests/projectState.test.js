import { beforeEach, describe, expect, it, vi } from "vitest";
import { synchronizeSpecification } from "../src/utils/specSynchronization.js";
import { applyDraft, applyImport, applyEndpointDocs } from "../src/utils/projectState.js";
import { createDefaultState, loadState, saveState, STORAGE_KEY, getStorageWarning } from "../src/utils/localStorage.js";

describe("project reliability", () => {
  beforeEach(() => {
    const values = new Map();
    vi.stubGlobal("localStorage", {
      getItem: key => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
    });
  });
  const spec = { openapi: "3.0.3", info: { title: "Authored", version: "1" }, paths: {}, "x-owner": "team" };
  const source = { origin: "https://github.com/example/a", endpoints: [{ method: "GET", path: "/a" }], schemas: { Item: { type: "object" } }, diagnostics: [{ message: "Skipped file", severity: "warning" }] };

  it("restores drafts, schemas and diagnostics without losing the last valid document", () => {
    let state = applyImport(createDefaultState(), source, "rev1");
    state = applyDraft(state, { text: JSON.stringify(spec), format: "json", status: "valid" }, spec);
    state = applyDraft(state, { text: "{broken", format: "json", status: "invalid" });
    expect(saveState(state).ok).toBe(true);
    const restored = loadState();
    expect(restored.draft.text).toBe("{broken");
    expect(restored.specs["parsed-preview"]).toEqual(spec);
    expect(restored.parseMetadata.schemas).toEqual(source.schemas);
    expect(restored.parseMetadata.diagnostics).toEqual(source.diagnostics);
  });

  it("retains authored content on same-origin re-import but isolates a replacement project", () => {
    let state = applyImport(createDefaultState(), source, "rev1");
    state.project.specSourceRevision = "rev1";
    state = applyDraft(state, { text: JSON.stringify(spec), format: "json", status: "valid" }, spec);
    state.diff = { report: { changes: ["old"] } };
    const updated = applyImport(state, { ...source, endpoints: [] }, "rev2");
    expect(updated.specs["parsed-preview"]).toEqual(spec);
    expect(updated.project.specSourceRevision).toBe("rev1");
    expect(updated.project.sourceRevision).toBe("rev2");
    expect(updated.diff).toBeNull();
    const replacement = applyImport(updated, { origin: "https://github.com/example/b" }, "rev3");
    expect(replacement.specs).toEqual({});
    expect(replacement.draft).toBeNull();
    expect(replacement.parseMetadata.schemas).toEqual({});
    expect(replacement.project.projectId).toBe("rev3");
  });

  it("migrates legacy YAML into a pending draft without treating text as a valid document", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 1, specs: { "parsed-preview": "openapi: 3.0.3" } }));
    const migrated = loadState();
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.draft).toEqual({ text: "openapi: 3.0.3", format: "yaml", status: "pending" });
    expect(migrated.specs["parsed-preview"]).toBeUndefined();
  });

  it("leaves corrupt storage intact and exposes recovery guidance", () => {
    localStorage.setItem(STORAGE_KEY, "{bad");
    loadState();
    expect(getStorageWarning()).toContain("left intact");
    expect(localStorage.getItem(STORAGE_KEY)).toBe("{bad");
  });

  it("retains a comparison and revision on unchanged revalidation but invalidates them on edits", () => {
    const draft = { text: JSON.stringify(spec), format: "json", status: "valid" };
    let state = applyDraft(createDefaultState(), draft, spec);
    state.diff = { report: { changes: [] } };
    const unchanged = applyDraft(state, { ...draft, report: { is_valid: true } }, structuredClone(spec));
    expect(unchanged.diff).toEqual(state.diff);
    expect(unchanged.project.specRevision).toBe(state.project.specRevision);
    const edited = applyDraft(unchanged, { ...draft, text: "{broken", status: "pending" });
    expect(edited.diff).toBeNull();
    expect(edited.specs["parsed-preview"]).toEqual(spec);
  });
});

describe("deliberate source synchronization", () => {
  it("updates contracts while retaining authored descriptions and extensions", () => {
    const previous = { info: { title: "Human" }, paths: { "/a": { get: { operationId: "read", description: "Keep", "x-owner": "team", responses: { "200": { description: "Human response" } } } } } };
    const generated = { info: { title: "Generated" }, paths: { "/a": { get: { operationId: "read", responses: { "200": { description: "Generated", content: {} } } } } } };
    const result = synchronizeSpecification(previous, generated);
    expect(result.info.title).toBe("Human");
    expect(result.paths["/a"].get.description).toBe("Keep");
    expect(result.paths["/a"].get.responses["200"].content).toEqual({});
    expect(result.paths["/a"].get.responses["200"].description).toBe("Human response");
    expect(result.paths["/a"].get["x-owner"]).toBe("team");
  });
  it("rejects ambiguous identities and documented array changes", () => {
    const previous = { paths: { "/a": { get: { operationId: "old" } } } };
    expect(() => synchronizeSpecification(previous, { paths: { "/a": { get: { operationId: "new" } } } })).toThrow("Ambiguous");
    expect(() => synchronizeSpecification({ paths: { "/a": { get: { parameters: [{ name: "a", description: "Human" }] } } } }, { paths: { "/a": { get: { parameters: [{ name: "b" }] } } } })).toThrow("array");
  });
});


it("retains authored security, raw edits and nested extensions across a source change", () => {
  const base = { paths: { "/a": { get: { operationId: "a", responses: { "200": { description: "OK" } } } } } };
  const draft = structuredClone(base);
  draft.paths["/a"].get.security = [{ oauth: ["read"] }];
  draft.paths["/a"].get.responses["200"]["x-review"] = { reviewed: true };
  const generated = structuredClone(base);
  generated.paths["/a"].get.responses["404"] = { description: "Missing" };
  const merged = synchronizeSpecification(draft, generated, base);
  expect(merged.paths["/a"].get.security).toEqual(draft.paths["/a"].get.security);
  expect(merged.paths["/a"].get.responses["200"]["x-review"]).toEqual({ reviewed: true });
  expect(merged.paths["/a"].get.responses["404"]).toEqual({ description: "Missing" });
});

it("binds visual documentation edits to the canonical operation and preserves source revision", () => {
  let state = applyImport(createDefaultState(), { origin: "snippet", endpoints: [{ method: "GET", path: "/a" }] }, "source");
  const spec = { paths: { "/a": { get: { responses: { "200": { description: "OK" } } } } } };
  state = applyDraft(state, { status: "valid", text: JSON.stringify(spec), format: "json" }, spec);
  const changed = applyEndpointDocs(state, [{ ...state.endpoints[0], description: "Authored" }]);
  expect(JSON.parse(changed.draft.text).paths["/a"].get.description).toBe("Authored");
  expect(changed.project.sourceRevision).toBe("source");
});
