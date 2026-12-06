import { beforeEach, describe, expect, it } from "vitest";
import { STORAGE_KEY } from "../src/utils/localStorage.js";
import {
  WORKSPACES_STORAGE_KEY,
  createWorkspace,
  deleteWorkspace,
  duplicateWorkspace,
  listWorkspaces,
  renameWorkspace,
  switchWorkspace,
  syncActiveWorkspaceState,
} from "../src/utils/workspaces.js";

function installMockStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

describe("Phase 5 Multiple Device-Local Workspaces", () => {
  beforeEach(() => {
    installMockStorage();
  });

  it("migrates legacy single-project storage safely without data loss", () => {
    globalThis.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 2,
        project: { projectId: "legacy-1", name: "Legacy API", origin: "inline" },
        endpoints: [{ method: "get", path: "/legacy" }],
        specs: { "parsed-preview": { openapi: "3.0.3", paths: { "/legacy": {} } } },
      })
    );
    const list = listWorkspaces();
    expect(list.length).toBe(1);
    expect(list[0].id).toBe("legacy-1");
    expect(list[0].endpointCount).toBe(1);
    expect(globalThis.localStorage.getItem(WORKSPACES_STORAGE_KEY)).toBeTruthy();
  });

  it("isolates A and B workspaces across create, switch, rename, duplicate, and delete", () => {
    const a = createWorkspace("Workspace A");
    expect(a.ok).toBe(true);
    syncActiveWorkspaceState({
      ...a.state,
      endpoints: [{ method: "get", path: "/only-a" }],
    });

    const b = createWorkspace("Workspace B");
    expect(b.ok).toBe(true);
    syncActiveWorkspaceState({
      ...b.state,
      endpoints: [{ method: "post", path: "/only-b" }],
    });

    expect(listWorkspaces().length).toBe(3); // Default + A + B
    const switched = switchWorkspace(a.workspaceId);
    expect(switched.ok).toBe(true);
    expect(switched.state.endpoints[0].path).toBe("/only-a");

    const renamed = renameWorkspace(a.workspaceId, "Renamed A");
    expect(renamed.ok).toBe(true);
    expect(listWorkspaces().find((w) => w.id === a.workspaceId).title).toBe("Renamed A");

    const dup = duplicateWorkspace(a.workspaceId);
    expect(dup.ok).toBe(true);
    expect(dup.state.endpoints[0].path).toBe("/only-a");
    expect(dup.workspaceId).not.toBe(a.workspaceId);

    const del = deleteWorkspace(a.workspaceId);
    expect(del.ok).toBe(true);
    expect(listWorkspaces().some((w) => w.id === b.workspaceId)).toBe(true);
  });

  it("refuses to delete the last remaining workspace", () => {
    const list = listWorkspaces();
    expect(list.length).toBe(1);
    const res = deleteWorkspace(list[0].id);
    expect(res.ok).toBe(false);
  });
});
