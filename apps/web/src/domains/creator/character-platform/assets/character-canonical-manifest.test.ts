import { describe, expect, it } from "vitest";

import {
  assertCanonicalManifestMatchesModel,
  canonicalManifestCapabilityIds,
  parseCharacterCanonicalManifestV2,
} from "./character-canonical-manifest";

function manifest() {
  return {
    schemaVersion: 2,
    identity: {
      assetId: "character:lumi",
      version: "1.0.0",
      topologyFamily: "toon-standard",
      topologyRevision: "topology-1",
      rigRevision: "rig-1",
      morphRevision: "morph-1",
      rendererRevision: "render-1",
    },
    runtime: {
      format: "vrm-1.0",
      modelFile: "lumi.vrm",
      unitScale: 1,
      upAxis: "Y",
      forwardAxis: "-Z",
    },
    semantics: {
      nodes: { face: ["Face"] },
      materials: { face: ["Skin"] },
      renderIds: { face: 1 },
    },
    morphs: {
      eyeSize: {
        positiveTarget: "eyeSizePlus",
        negativeTarget: "eyeSizeMinus",
        minimum: -1,
        maximum: 1,
        safeMinimum: -0.7,
        safeMaximum: 0.7,
        defaultValue: 0,
        affectedParts: ["eyes"],
      },
    },
    fitting: {
      bodyMeasurements: { height: 1.7 },
      sockets: [{
        id: "head-top",
        node: "Head",
        position: [0, 0.2, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
        tags: ["head"],
      }],
      colliders: [{
        id: "head",
        node: "Head",
        kind: "sphere",
        size: [0.12, 0.12, 0.12],
        offset: [0, 0.05, 0],
      }],
    },
    exports: {
      supportedPasses: ["beauty", "flat", "line-outer", "line-inner"],
      psdLayerMap: { beauty: "미리보기", flat: "밑색", "line-outer": "외곽선", "line-inner": "내부선" },
    },
    quality: {
      reportFile: "quality-report.json",
      minimumScore: 90,
      acceptedAt: "2026-09-08T00:00:00.000Z",
      acceptedBy: "character-quality-gate",
      goldenPoseIds: ["pose:standing"],
      goldenCameraIds: ["camera:front"],
    },
    provenance: {
      creatorId: "toonstudio",
      sourceLicense: "toonstudio-original",
      commercialUse: true,
      redistribution: true,
      contentSha256: "a".repeat(64),
    },
  } as const;
}

describe("canonical character manifest", () => {
  it("accepts a bounded production manifest and exposes capabilities", () => {
    const parsed = parseCharacterCanonicalManifestV2(manifest());
    expect(parsed.identity.topologyFamily).toBe("toon-standard");
    expect(canonicalManifestCapabilityIds(parsed)).toEqual([
      "attachment-sockets",
      "canonical-character",
      "collision-profile",
      "humanoid-pose",
      "semantic-morphs",
      "semantic-psd",
      "surface-ink",
      "surface-paint",
    ]);
  });

  it("rejects unsafe morph ranges", () => {
    const value = structuredClone(manifest()) as any;
    value.morphs.eyeSize.safeMaximum = 2;
    expect(() => parseCharacterCanonicalManifestV2(value)).toThrow("매니페스트");
  });

  it("rejects duplicate socket identities", () => {
    const value = structuredClone(manifest()) as any;
    value.fitting.sockets.push({ ...value.fitting.sockets[0] });
    expect(() => parseCharacterCanonicalManifestV2(value)).toThrow("중복");
  });

  it("rejects arbitrary pass names in exports.supportedPasses and exports.psdLayerMap", () => {
    const badSupported = structuredClone(manifest()) as any;
    badSupported.exports.supportedPasses.push("custom-pass");
    expect(() => parseCharacterCanonicalManifestV2(badSupported)).toThrow("매니페스트");

    const badPsdKey = structuredClone(manifest()) as any;
    badPsdKey.exports.psdLayerMap = { "not-a-pass": "Layer" };
    expect(() => parseCharacterCanonicalManifestV2(badPsdKey)).toThrow("매니페스트");
  });

  it("verifies loaded model version and SHA-256 digest against the manifest", () => {
    const parsed = parseCharacterCanonicalManifestV2(manifest());
    expect(() => assertCanonicalManifestMatchesModel(
      parsed,
      "character:lumi",
      { version: "1.0.0", contentSha256: "A".repeat(64) },
      "import",
    )).not.toThrow();
    expect(() => assertCanonicalManifestMatchesModel(
      parsed,
      "character:lumi",
      { version: "2.0.0", contentSha256: "a".repeat(64) },
      "import",
    )).toThrow("버전");
    expect(() => assertCanonicalManifestMatchesModel(
      parsed,
      "character:lumi",
      { version: "1.0.0", contentSha256: "b".repeat(64) },
      "stored",
    )).toThrow("SHA-256");
  });
});
