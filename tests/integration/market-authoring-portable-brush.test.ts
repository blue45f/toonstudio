import { describe, expect, it } from "vitest";

import { validatePortableBrushDefinition } from "../../apps/web/src/domains/creator/workspace/studio-creator-pack-brush-hydration";
import { parseAuthoritativeMarketManifest } from "../../apps/web/src/domains/market/models/market-authority";
import { buildCanonicalBrushSnapshotFromMarketInput } from "../../apps/web/src/domains/market/models/market-canonical-payload";

describe("market authoring portable brush boundary integration", () => {
  it("produces portable brush definitions accepted by Studio pack hydration", () => {
    const importedSnapshot = {
      ...buildCanonicalBrushSnapshotFromMarketInput({
        presetFamily: "pencil",
        strokeWidth: 19,
        stabilizer: 6,
        color: "#223344",
      }),
      sourcePresetId: "studio-pencil-2b",
    };

    const envelope = {
      format: "toonstudio.creator-marketplace-authoring",
      schemaVersion: 2,
      resource: {
        draftId: "draft-brush-integration-test",
        kind: "brush",
        title: "한글 잉크 브러시",
        summary: "빠른 선과 필압 선화를 위한 브러시",
        description: "Brush Studio 원본 엔진 프로그램을 보존한 테스트 저작 초안입니다.",
        tags: ["선화", "잉크", "필압"],
      },
      source: {
        mode: "brush-studio",
        name: "한글 잉크 브러시",
        studioSnapshot: importedSnapshot,
      },
      brush: {
        deterministicSeed: 48821,
        presetFamily: "watercolor-wash",
        intendedUse: ["watercolor", "background"],
        originalSnapshot: importedSnapshot,
        engineNodes: [
          {
            id: "node-main",
            name: "Water Mix",
            engine: "watercolor-diffusion",
            enabled: true,
            blend: "multiply",
            backend: "webgl2",
            parameters: { size: 34, opacity: 0.78, flow: 0.65, spacing: 0.28, scatter: 0.35, jitter: 0.25 },
            mappings: [
              { id: "m-speed", channel: "velocity", target: "spacing", enabled: true, min: 0.5, max: 1.5, invert: true, curve: [0, 0.25, 1] },
            ],
            tipLayers: [
              { id: "t-1", name: "Soft wash", source: "procedural", blend: "multiply", opacity: 0.65, scale: 1.25, rotationDeg: 30, spacing: 0.28, scatter: 0 },
            ],
          },
        ],
      },
      technical: {
        qualityScenarios: ["brush-fast-slow", "brush-pressure", "brush-crossing"],
        containsAi: false,
      },
      compatibility: {
        canvas2d: true,
        webgl2: true,
        webgpu: false,
        minAppVersion: "1.0.0",
      },
      media: [{ id: "media-1", kind: "stroke-sheet", name: "필압 스트로크", alt: "빠른 선 비교" }],
      bundle: [],
      release: { mode: "new", version: "1.2.0", changelog: "Brush Studio handoff 공개", migrationNotes: "", breaking: false },
      rights: {
        license: "toonspectrum-standard",
        commercialUse: true,
        redistribution: false,
        aiTrainingAllowed: false,
        containsThirdPartyContent: false,
        thirdPartyAttribution: "",
        originalWorkAttested: true,
        previewRightsAttested: true,
      },
      reviewNotes: "",
    };

    const parsed = parseAuthoritativeMarketManifest(JSON.stringify(envelope));
    expect(parsed.state).toBe("valid");
    if (parsed.state !== "valid") return;
    const entry = parsed.manifest.entries[0];
    expect(entry?.delivery.mode).toBe("portable-json");
    if (!entry || entry.delivery.mode === "builtin-ref") return;
    const definition = entry.delivery.payload.definition as Record<string, unknown>;
    expect(validatePortableBrushDefinition(definition)).toEqual([]);
    const width = (definition.snapshot as { readonly brushDynamics: { readonly width: { readonly jitter?: { readonly mode: string; readonly amount: number } } } }).brushDynamics.width;
    expect(width.jitter).toEqual({ mode: "multiply", amount: 0.25 });
  });
});
