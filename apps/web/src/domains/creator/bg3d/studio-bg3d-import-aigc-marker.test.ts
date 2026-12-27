import { beforeEach, describe, expect, it, vi } from "vitest";

import { hasStudioBg3dPositiveAigcMarker, mergeImportWriteStatus, persistStudioBg3dVerifiedImportAiUse } from "./studio-bg3d-import-aigc-marker";
import { DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES, validateStudioBg3dGlb } from "./studio-bg3d-glb-validation";
import type { Bg3dVerifiedStoredRecord } from "./bg3d-model-library";
import type { StudioBg3dAssetMetadata } from "./studio-bg3d-asset-metadata";

const storage = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("./studio-bg3d-asset-metadata-store", () => ({
  getStudioBg3dAssetMetadata: storage.get,
  putStudioBg3dAssetMetadataAtomically: storage.put,
}));

const AIGC = JSON.stringify({
  Label: "1", ContentProducer: "synthetic-generator", ProduceID: "synthetic-task-id",
  ContentPropagator: "synthetic-generator", PropagateID: "synthetic-propagator-id",
});

function glb(marker: unknown, extra = ""): Blob {
  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: "2.0", generator: "synthetic-test", extras: { AIGC: marker } },
    scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] }],
    extras: { padding: extra },
  }));
  const length = Math.ceil(json.length / 4) * 4;
  const bytes = new Uint8Array(20 + length + 8 + 36);
  const view = new DataView(bytes.buffer);
  [0x46546c67, 2, bytes.length, length, 0x4e4f534a].forEach((v, i) => view.setUint32(i * 4, v, true));
  bytes.fill(0x20, 20, 20 + length); bytes.set(json, 20);
  view.setUint32(20 + length, 36, true); view.setUint32(24 + length, 0x004e4942, true);
  [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((v, i) => view.setFloat32(28 + length + i * 4, v, true));
  return new Blob([bytes], { type: "model/gltf-binary" });
}

async function verified(blob: Blob, name = "model.glb"): Promise<Bg3dVerifiedStoredRecord> {
  const sha = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())), b => b.toString(16).padStart(2, "0")).join("");
  const validated = await validateStudioBg3dGlb(await blob.arrayBuffer(), {
    declared: { byteSize: blob.size, sha256: sha, mimeType: "model/gltf-binary" },
    cumulative: { usedBytes: 0, maximumBytes: 128 * 1024 * 1024 },
    profile: "desktop", budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
  });
  if (!validated.ok) throw new Error(validated.code);
  return {
    name, blob: new Blob([Uint8Array.from(validated.verifiedBytes).buffer]), byteSize: blob.size,
    contentHash: validated.verifiedSha256, format: "glb", validatorMetrics: validated.metrics,
    rights: { status: "unknown", commercialUse: false, attributionRequired: false },
  } as Bg3dVerifiedStoredRecord;
}

beforeEach(() => {
  vi.resetAllMocks();
  storage.get.mockResolvedValue(null);
  storage.put.mockImplementation(async (values) => values);
});

function save(records: readonly Bg3dVerifiedStoredRecord[], choice: Parameters<typeof persistStudioBg3dVerifiedImportAiUse>[1] = {}) {
  return persistStudioBg3dVerifiedImportAiUse(records, choice, new AbortController().signal, () => true);
}

describe("verified GLB positive AI marker", () => {
  it("reads the actual marker without changing the original bytes", async () => {
    const blob = glb(AIGC); const before = new Uint8Array(await blob.arrayBuffer());
    await expect(hasStudioBg3dPositiveAigcMarker(blob)).resolves.toBe(true);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(before);
  });

  it.each([undefined, "invalid JSON", JSON.stringify({ Label: "1" }), AIGC.replace('"1"', '"0"'), JSON.stringify({ ...JSON.parse(AIGC), ProduceID: "" }), AIGC + " ".repeat(4096)])(
    "does not infer positive AI provenance from incomplete, negative or oversized marker %#", async marker => {
      await expect(hasStudioBg3dPositiveAigcMarker(glb(marker))).resolves.toBe(false);
    },
  );

  it("caps the GLB JSON read before allocating an oversized chunk", async () => {
    const blob = glb(AIGC, "x".repeat(4 * 1024 * 1024));
    const slices = vi.spyOn(blob, "slice");
    await expect(hasStudioBg3dPositiveAigcMarker(blob)).resolves.toBe(false);
    expect(slices.mock.calls).toEqual([[0, 20]]);
  });

  it("handles mixed files with the same filename, distinct content hashes and an exact duplicate", async () => {
    const marked = await verified(glb(AIGC)); const plain = await verified(glb(undefined));
    const duplicate = { ...marked, name: "renamed.glb" };
    await expect(save([plain, marked, duplicate])).resolves.toBe("saved");
    expect(storage.put).toHaveBeenCalledOnce();
    const written = storage.put.mock.calls[0]?.[0] as StudioBg3dAssetMetadata[];
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ contentHash: marked.contentHash, rights: { status: "unknown", commercialUse: false, teamShareAllowed: false, aiGenerated: "yes" } });
    expect(written[0]?.rights.aiTraining).toBeUndefined();
    expect(written[0]?.rights.license).toBeUndefined();
  });

  it("keeps a manual training answer separate and does not mark an unlabelled model as AI", async () => {
    const marked = await verified(glb(AIGC)); const plain = await verified(glb(undefined));
    await expect(save([marked, plain], { aiTraining: "allowed" })).resolves.toBe("saved");
    const rows = storage.put.mock.calls.flatMap(call => call[0] as StudioBg3dAssetMetadata[]);
    expect(rows).toHaveLength(2);
    expect(rows.find(row => row.contentHash === marked.contentHash)?.rights)
      .toMatchObject({ aiGenerated: "yes", aiTraining: "allowed" });
    expect(rows.find(row => row.contentHash === plain.contentHash)?.rights.aiGenerated).toBeUndefined();
    expect(rows.find(row => row.contentHash === plain.contentHash)?.rights.aiTraining).toBe("allowed");
  });

  it("reports explicit no contradiction and preserves unrelated manual declarations", async () => {
    const marked = await verified(glb(AIGC)); const plain = await verified(glb(undefined));
    await expect(save([marked, plain], { aiGenerated: "no", aiTraining: "prohibited" })).resolves.toBe("marker-conflict");
    const rows = storage.put.mock.calls.flatMap(call => call[0] as StudioBg3dAssetMetadata[]);
    expect(rows.find(row => row.contentHash === plain.contentHash)?.rights)
      .toMatchObject({ aiGenerated: "no", aiTraining: "prohibited" });
    expect(rows.find(row => row.contentHash === marked.contentHash)?.rights.aiGenerated).toBeUndefined();
    expect(rows.find(row => row.contentHash === marked.contentHash)?.rights.aiTraining).toBe("prohibited");
  });

  it("keeps earlier successful writes visible when a later group fails", async () => {
    const marked = await verified(glb(AIGC)); const plain = await verified(glb(undefined));
    storage.put
      .mockImplementationOnce(async (values) => values)
      .mockRejectedValueOnce(new Error("disk"));
    await expect(save([marked, plain], { aiTraining: "allowed" })).resolves.toBe("partial");
    expect(storage.put).toHaveBeenCalledTimes(2);
  });

  it("reports partial symmetrically when an earlier group fails and a later group succeeds", async () => {
    const marked = await verified(glb(AIGC)); const plain = await verified(glb(undefined));
    storage.put
      .mockRejectedValueOnce(new Error("disk"))
      .mockImplementationOnce(async (values) => values);
    await expect(save([marked, plain], { aiTraining: "allowed" })).resolves.toBe("partial");
    expect(storage.put).toHaveBeenCalledTimes(2);
  });

  it("merges write and incomplete outcomes symmetrically across batch orders", () => {
    expect(mergeImportWriteStatus("failed", "saved")).toBe("partial");
    expect(mergeImportWriteStatus("saved", "failed")).toBe("partial");
    expect(mergeImportWriteStatus("cancelled", "existing")).toBe("partial");
    expect(mergeImportWriteStatus("existing", "cancelled")).toBe("partial");
    expect(mergeImportWriteStatus("failed", "partial")).toBe("partial");
    expect(mergeImportWriteStatus("partial", "failed")).toBe("partial");
    expect(mergeImportWriteStatus("marker-conflict", "saved")).toBe("marker-conflict");
    expect(mergeImportWriteStatus("saved", "marker-conflict")).toBe("marker-conflict");
    expect(mergeImportWriteStatus("failed", "cancelled")).toBe("failed");
    expect(mergeImportWriteStatus("skipped", "saved")).toBe("saved");
  });

  it("never overwrites existing user metadata even with positive marker evidence", async () => {
    const marked = await verified(glb(AIGC));
    const existing = { contentHash: marked.contentHash, rights: { aiGenerated: "no" } };
    storage.get.mockResolvedValue(existing);
    await expect(save([marked])).resolves.toBe("existing");
    expect(storage.get).toHaveBeenCalledOnce();
    expect(storage.put).not.toHaveBeenCalled();
    expect(existing.rights.aiGenerated).toBe("no");
  });

  it("does not open storage on malformed markers or mismatched verified byte count", async () => {
    const marked = await verified(glb(AIGC)); const malformed = await verified(glb("broken"));
    await expect(save([{ ...marked, byteSize: marked.byteSize + 4 }, malformed])).resolves.toBe("skipped");
    expect(storage.get).not.toHaveBeenCalled();
    expect(storage.put).not.toHaveBeenCalled();
  });

  it("does not write after a stale import scope", async () => {
    const marked = await verified(glb(AIGC));
    await expect(persistStudioBg3dVerifiedImportAiUse([marked], {}, new AbortController().signal, () => false)).resolves.toBe("cancelled");
    expect(storage.put).not.toHaveBeenCalled();
  });
});
