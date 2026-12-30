import { describe, expect, it, vi } from "vitest";

import { createStudioOpfsAssetStore } from "../../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../../wasm64/core-runtime/studio-opfs-filesystem";
import { createProductStudioOfflineBranchStorage } from "./studio-offline-branch-storage";
import { StudioOfflineBranchYjsEngine } from "./studio-offline-branch-yjs";

const fixture = vi.hoisted(() => ({
  rows: new Map<string, string>(),
  roots: new Map<string, unknown>(),
}));

vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({
    kvGet: async (namespace: string, key: string) => fixture.rows.get(JSON.stringify([namespace, key])) ?? null,
    kvSet: async (namespace: string, key: string, value: string) => { fixture.rows.set(JSON.stringify([namespace, key]), value); },
    kvDelete: async (namespace: string, key: string) => { fixture.rows.delete(JSON.stringify([namespace, key])); },
  }),
}));

vi.mock("../../wasm64/core-runtime/studio-opfs-filesystem", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../wasm64/core-runtime/studio-opfs-filesystem")>();
  return {
    ...actual,
    selectStudioOpfsFileSystem: async (_scope: unknown, options: { rootName: string }) => {
      const fs = fixture.roots.get(options.rootName) as ReturnType<typeof actual.createStudioOpfsMemoryFileSystem> | undefined;
      if (!fs) throw new Error("unexpected OPFS root");
      return { fs, kind: "opfs", durability: "durable", reason: "test fake root", cause: null };
    },
  };
});

describe("Yjs offline journal storage isolation", () => {
  it("never overwrites or sweeps a retired namespace, owner or payload on first open, save and delete", async () => {
    fixture.rows.clear();
    fixture.roots.clear();
    const oldFs = createStudioOpfsMemoryFileSystem();
    const newFs = createStudioOpfsMemoryFileSystem();
    fixture.roots.set("toonstudio-studio-offline-branch", oldFs);
    fixture.roots.set("toonstudio-studio-offline-branch-yjs", newFs);
    const oldAssets = createStudioOpfsAssetStore({ fs: oldFs });
    const newAssets = createStudioOpfsAssetStore({ fs: newFs });
    const oldBytes = new Uint8Array([4, 8, 12, 16]);
    const oldPayload = await oldAssets.put(oldBytes);
    await oldAssets.setOwnerRefs("offline-branch:scope:work", [oldPayload.ref.hash]);
    const oldRowKey = JSON.stringify(["studio-automerge-offline-branch-v1", JSON.stringify(["scope", "work"])]);
    const oldRow = '{"version":1,"documentBase64":"AQIDBA=="}';
    fixture.rows.set(oldRowKey, oldRow);

    const storage = await createProductStudioOfflineBranchStorage();
    expect(await storage.loadDocument("scope", "work")).toBeNull();
    const engine = StudioOfflineBranchYjsEngine.create({ id: "branch", scope: "scope", workId: "work", actorId: "actor", createdAt: 1 });
    const bytes = engine.save();
    const newPayload = await storage.putPayload(new Uint8Array([21, 22, 23]));
    await storage.setPayloadRefs("scope", "work", [newPayload.hash]);
    await storage.saveDocument("scope", "work", bytes, engine.snapshot());
    expect(await storage.loadDocument("scope", "work")).toEqual(bytes);
    expect(await storage.getPayload(oldPayload.ref.hash)).toBeNull();
    await storage.deleteDocument("scope", "work");
    await newAssets.sweep({ graceMs: 0 });
    await oldAssets.sweep({ graceMs: 0 });
    expect(await storage.loadDocument("scope", "work")).toBeNull();
    expect(fixture.rows.get(oldRowKey)).toBe(oldRow);
    expect(await oldAssets.get(oldPayload.ref.hash, { verify: true })).toEqual(oldBytes);
    engine.close();
  });
});
