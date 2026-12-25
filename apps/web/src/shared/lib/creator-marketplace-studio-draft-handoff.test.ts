import { describe, expect, it } from "vitest";

import {
  CreatorMarketplacePortablePayloadSchema,
  type CreatorMarketplaceResourceRecord,
} from "./creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "./creator-marketplace-starter-catalog";
import {
  CUSTOM_PNG_TIP_PUBLISH_ERROR_MESSAGE,
  createMarketplaceAuthoringDraftFromPublishedRecord,
  createMarketplaceAuthoringDraftFromStudioCandidate,
  decodePortableBuiltinGrainTileId,
  encodePortableBuiltinGrainTileId,
  nextPatchSemVer,
  sanitizeBrushSnapshotForMarketplacePortable,
  sanitizeBrushSnapshotForMarketplacePortableWithReport,
} from "./creator-marketplace-studio-draft-handoff";

function expectPortableBrushValid(snapshot: Record<string, unknown>) {
  const parsed = CreatorMarketplacePortablePayloadSchema.safeParse({
    schemaVersion: 1,
    resourceKind: "brush",
    runtime: "studio-brush-v1",
    definition: { snapshot },
  });
  expect(parsed.success).toBe(true);
}

describe("creator-marketplace-studio-draft-handoff", () => {
  it("sourcePresetId의 콜론을 --로 치환해 portable payload URI scheme 차단을 통과한다", () => {
    const sanitized = sanitizeBrushSnapshotForMarketplacePortable({
      brushId: "gpen",
      sourcePresetId: "v6:csp-real-gpen-aa",
      sourcePresetName: "리얼 G펜",
      strokeWidth: 9,
      brushOpacity: 0.95,
      color: "#111827",
    });

    expect(sanitized.sourcePresetId).toBe("v6--csp-real-gpen-aa");
    expectPortableBrushValid(sanitized);
  });

  it("900자를 초과하는 사용자 PNG 펜촉은 publish 모드에서 안내 오류를 던지고 workshop 모드에서는 안전하게 제거한다", () => {
    const hugeBase64 = "A".repeat(905);
    const snapshotWithPrimaryTip = {
      brushId: "ink-particle",
      brushDynamics: {
        brushTip: { shape: "round", alphaMapBase64: hugeBase64, alphaMapSize: 64 },
      },
    };
    const snapshotWithDualPicture = {
      brushId: "ink-particle",
      brushDynamics: {
        dualBrush: {
          enabled: true,
          tip: { shape: "round", alphaPicture: { size: 128, data: hugeBase64 } },
        },
      },
    };

    expect(() =>
      sanitizeBrushSnapshotForMarketplacePortable(snapshotWithPrimaryTip, { mode: "publish" }),
    ).toThrow(CUSTOM_PNG_TIP_PUBLISH_ERROR_MESSAGE);
    expect(() =>
      sanitizeBrushSnapshotForMarketplacePortable(snapshotWithDualPicture, { mode: "publish" }),
    ).toThrow(CUSTOM_PNG_TIP_PUBLISH_ERROR_MESSAGE);

    const workshopPrimary = sanitizeBrushSnapshotForMarketplacePortable(snapshotWithPrimaryTip, {
      mode: "workshop",
    });
    expect((workshopPrimary.brushDynamics as Record<string, Record<string, unknown>>).brushTip.alphaMapBase64).toBeNull();
    expectPortableBrushValid(workshopPrimary);

    const workshopDual = sanitizeBrushSnapshotForMarketplacePortable(snapshotWithDualPicture, {
      mode: "workshop",
    });
    const dualTip = (
      (workshopDual.brushDynamics as Record<string, Record<string, unknown>>).dualBrush
    ).tip as Record<string, unknown>;
    expect(dualTip).not.toHaveProperty("alphaPicture");
    expectPortableBrushValid(workshopDual);
  });

  it("Studio 브러시·팔레트·필터 후보를 워크숍 핸드오프 초안으로 변환한다", () => {
    const brushDraft = createMarketplaceAuthoringDraftFromStudioCandidate({
      id: "local-brush-1",
      kind: "brush",
      name: "   ",
      definition: {
        snapshot: {
          brushId: "ink-particle",
          sourcePresetId: "v6:ink-rough",
          sourcePresetName: "거친 잉크펜",
          strokeWidth: 14,
          brushDynamics: {
            tip: { shape: "round", alphaMapBase64: "B".repeat(950) },
          },
        },
      },
    });
    expect(brushDraft.kind).toBe("brush");
    expect(brushDraft.title).toBe("거친 잉크펜");
    expect(brushDraft.source.name).toBe("거친 잉크펜");
    expect(brushDraft.source.name).not.toBe("Brush Studio brush");
    expect(brushDraft.rights.license).toBe("toonstudio-standard");
    expect((brushDraft.brush.originalSnapshot as Record<string, unknown>).sourcePresetId).toBe(
      "v6--ink-rough",
    );

    const fallbackBrushDraft = createMarketplaceAuthoringDraftFromStudioCandidate({
      id: "local-brush-2",
      kind: "brush",
      name: "",
      definition: { snapshot: { brushId: "gpen" } },
    });
    expect(fallbackBrushDraft.title).toBe("gpen");
    expect(fallbackBrushDraft.source.name).toBe("gpen");

    const paletteDraft = createMarketplaceAuthoringDraftFromStudioCandidate({
      id: "local-palette-1",
      kind: "palette",
      name: "새벽 안개",
      definition: { colors: ["#111827", "#64748b", "#f8fafc"] },
    });
    expect(paletteDraft.kind).toBe("palette");
    expect(paletteDraft.title).toBe("새벽 안개");
    expect(paletteDraft.technical.colors).toEqual(["#111827", "#64748b", "#f8fafc"]);
    expect(paletteDraft.rights.license).toBe("toonstudio-standard");

    const filterDraft = createMarketplaceAuthoringDraftFromStudioCandidate({
      id: "local-filter-1",
      kind: "filter",
      name: "노을 필름",
      definition: {
        engine: "film-camera-style",
        values: { amount: 68, warmth: 14 },
      },
    });
    expect(filterDraft.kind).toBe("tone");
    expect(filterDraft.title).toBe("노을 필름");
    expect(filterDraft.technical.filterEngine).toBe("film-camera-style");
    expect(filterDraft.technical.filterStrength).toBe(68);
    expect(filterDraft.technical.filterWarmth).toBe(14);
    expect(filterDraft.source.studioSnapshot).toEqual({
      engine: "film-camera-style",
      values: { amount: 68, warmth: 14 },
    });
  });

  it("nextPatchSemVer는 patch 버전을 올리고 잘못된 문자열은 1.0.1로 폴백한다", () => {
    expect(nextPatchSemVer("1.0.0")).toBe("1.0.1");
    expect(nextPatchSemVer("2.4.9")).toBe("2.4.10");
    expect(nextPatchSemVer("1.2.3-rc.1")).toBe("1.2.4");
    expect(nextPatchSemVer("invalid")).toBe("1.0.1");
    expect(nextPatchSemVer("")).toBe("1.0.1");
  });

  it("게시된 브러시 레코드를 업데이트 워크숍 초안으로 변환하고 toonspectrum-standard를 toonstudio-standard로 정규화한다", () => {
    const starterBrush = CREATOR_MARKETPLACE_STARTER_RECORDS.find((item) => item.kind === "brush")!;
    const brushRecord: CreatorMarketplaceResourceRecord = {
      ...starterBrush,
      id: "22222222-2222-4222-8222-222222222222",
      name: "수묵 거친 펜",
      description: "필압 반응이 뚜렷한 수묵 선화 브러시입니다.",
      tags: ["브러시", "선화", "수묵"],
      resourceVersion: "1.4.2",
      license: "toonspectrum-standard",
      attributionText: "",
      entries: [
        {
          id: "ink-rough/main",
          kind: "brush",
          name: "수묵 거친 펜",
          delivery: {
            mode: "portable-json",
            mediaType: "application/vnd.toonstudio.brush+json",
            byteSize: 200,
            sha256: "a".repeat(64),
            payload: {
              schemaVersion: 1,
              resourceKind: "brush",
              runtime: "studio-brush-v1",
              definition: {
                snapshot: {
                  brushId: "ink-particle",
                  sourcePresetId: "v6:ink-rough",
                  strokeWidth: 12,
                  brushDynamics: {
                    tip: { shape: "round", alphaMapBase64: "C".repeat(950) },
                  },
                },
              },
            },
          },
        },
      ],
    };

    const draft = createMarketplaceAuthoringDraftFromPublishedRecord(brushRecord);
    expect(draft.kind).toBe("brush");
    expect(draft.title).toBe("수묵 거친 펜");
    expect(draft.summary).toBe("필압 반응이 뚜렷한 수묵 선화 브러시입니다.");
    expect(draft.description).toBe("필압 반응이 뚜렷한 수묵 선화 브러시입니다.");
    expect(draft.tags).toEqual(["브러시", "선화", "수묵"]);
    expect(draft.source.mode).toBe("marketplace-update");
    expect(draft.source.name).toBe("수묵 거친 펜");
    expect(draft.source.sourceResourceId).toBe(brushRecord.id);
    expect(draft.release).toMatchObject({
      mode: "update",
      version: "1.4.3",
      previousResourceId: brushRecord.id,
      changelog: "",
      migrationNotes: "",
      breaking: false,
    });
    expect(draft.rights.license).toBe("toonstudio-standard");
    expect(draft.rights.commercialUse).toBe(true);
    expect(draft.rights.redistribution).toBe(false);
    expect(draft.rights.thirdPartyAttribution).toBe("");

    const sanitizedOriginal = draft.brush.originalSnapshot as Record<string, unknown>;
    expect(sanitizedOriginal.sourcePresetId).toBe("v6--ink-rough");
    expect(
      (sanitizedOriginal.brushDynamics as Record<string, Record<string, unknown>>).tip.alphaMapBase64,
    ).toBeNull();
    expect(draft.source.studioSnapshot).toEqual({
      ...sanitizedOriginal,
      publishedReleaseSnapshot: {
        kind: brushRecord.kind,
        packageId: brushRecord.packageId,
        provenance: brushRecord.provenance,
        entries: brushRecord.entries,
      },
    });
  });

  it("게시된 팔레트·필터·3D·템플릿·2D 소재 레코드를 각 워크숍 종류와 기술 메타로 변환한다", () => {
    const base = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;

    const paletteRecord: CreatorMarketplaceResourceRecord = {
      ...base,
      id: "33333333-3333-4333-8333-333333333333",
      kind: "palette",
      name: "황혼 팔레트",
      description: "",
      tags: ["팔레트", "배경"],
      resourceVersion: "1.0.0",
      license: "cc-by-4.0",
      attributionText: "홍길동 스튜디오",
      entries: [
        {
          id: "sunset/main",
          kind: "palette",
          name: "황혼 팔레트",
          delivery: {
            mode: "portable-json",
            mediaType: "application/vnd.toonstudio.palette+json",
            byteSize: 80,
            sha256: "b".repeat(64),
            payload: {
              schemaVersion: 1,
              resourceKind: "palette",
              runtime: "studio-palette-v1",
              definition: { colors: ["#1f2937", "#d97706", "#fef3c7"] },
            },
          },
        },
      ],
    };

    const paletteDraft = createMarketplaceAuthoringDraftFromPublishedRecord(paletteRecord, "2.0.0");
    expect(paletteDraft.kind).toBe("palette");
    expect(paletteDraft.summary).toBe("황혼 팔레트");
    expect(paletteDraft.technical).toEqual({
      colors: ["#1f2937", "#d97706", "#fef3c7"],
      colorCount: 3,
    });
    expect(paletteDraft.source.studioSnapshot).toEqual({
      colors: ["#1f2937", "#d97706", "#fef3c7"],
      publishedReleaseSnapshot: {
        kind: paletteRecord.kind,
        packageId: paletteRecord.packageId,
        provenance: paletteRecord.provenance,
        entries: paletteRecord.entries,
      },
    });
    expect(paletteDraft.release.mode).toBe("update");
    expect(paletteDraft.release.version).toBe("2.0.0");
    expect(paletteDraft.release.previousResourceId).toBe(paletteRecord.id);
    expect(paletteDraft.rights.license).toBe("cc-by-4.0");
    expect(paletteDraft.rights.commercialUse).toBe(true);
    expect(paletteDraft.rights.redistribution).toBe(true);
    expect(paletteDraft.rights.thirdPartyAttribution).toBe("홍길동 스튜디오");

    const filterRecord: CreatorMarketplaceResourceRecord = {
      ...base,
      id: "44444444-4444-4444-8444-444444444444",
      kind: "filter",
      name: "따뜻한 필름 보정",
      description: "역광 컷에 쓰는 색보정 프리셋",
      tags: ["필터", "색보정"],
      resourceVersion: "1.1.0",
      license: "cc-by-nc-4.0",
      attributionText: "비상업 출처",
      entries: [
        {
          id: "warm-film/main",
          kind: "filter",
          name: "따뜻한 필름 보정",
          delivery: {
            mode: "portable-json",
            mediaType: "application/vnd.toonstudio.filter+json",
            byteSize: 96,
            sha256: "c".repeat(64),
            payload: {
              schemaVersion: 1,
              resourceKind: "filter",
              runtime: "studio-filter-v1",
              definition: {
                engine: "film-camera-style",
                values: { strength: 72, warmth: 18 },
              },
            },
          },
        },
      ],
    };

    const filterDraft = createMarketplaceAuthoringDraftFromPublishedRecord(filterRecord);
    expect(filterDraft.kind).toBe("tone");
    expect(filterDraft.technical).toEqual({
      filterEngine: "film-camera-style",
      filterStrength: 72,
      filterWarmth: 18,
    });
    expect(filterDraft.source.studioSnapshot).toEqual({
      engine: "film-camera-style",
      values: { strength: 72, warmth: 18 },
      publishedReleaseSnapshot: {
        kind: filterRecord.kind,
        packageId: filterRecord.packageId,
        provenance: filterRecord.provenance,
        entries: filterRecord.entries,
      },
    });
    expect(filterDraft.release.version).toBe("1.1.1");
    expect(filterDraft.rights.commercialUse).toBe(false);
    expect(filterDraft.rights.redistribution).toBe(true);

    const procedural3dRecord = CREATOR_MARKETPLACE_STARTER_RECORDS.find(
      (item) =>
        item.kind === "3d-asset" &&
        item.entries.some((entry) => entry.delivery.mode === "procedural-recipe"),
    )!;
    const procedural3dDraft = createMarketplaceAuthoringDraftFromPublishedRecord(procedural3dRecord);
    expect(procedural3dDraft.kind).toBe("3d");
    expect(procedural3dDraft.release.mode).toBe("update");
    expect(procedural3dDraft.release.previousResourceId).toBe(procedural3dRecord.id);
    expect(procedural3dDraft.source.studioSnapshot).toBeDefined();

    const preset3dDraft = createMarketplaceAuthoringDraftFromPublishedRecord({
      ...procedural3dRecord,
      kind: "3d-preset",
    });
    expect(preset3dDraft.kind).toBe("3d");

    const templateRecord: CreatorMarketplaceResourceRecord = {
      ...base,
      kind: "template",
      entries: [
        {
          id: "tpl/main",
          kind: "template",
          name: "4컷 템플릿",
          delivery: {
            mode: "builtin-ref",
            runtimeRef: "studio-scene-template:four-cut",
            byteSize: 0,
            sha256: "d".repeat(64),
          },
        },
      ],
    };
    const templateDraft = createMarketplaceAuthoringDraftFromPublishedRecord(templateRecord);
    expect(templateDraft.kind).toBe("template");
    expect(templateDraft.technical).toEqual({
      canvasPreset: "four-cut",
    });
    expect(templateDraft.source.studioSnapshot).toEqual({
      publishedReleaseSnapshot: {
        kind: "template",
        packageId: templateRecord.packageId,
        provenance: templateRecord.provenance,
        entries: templateRecord.entries,
      },
    });

    const assetRecord: CreatorMarketplaceResourceRecord = {
      ...base,
      kind: "asset",
      entries: [
        {
          id: "asset/main",
          kind: "asset",
          name: "속도선 소재",
          delivery: {
            mode: "procedural-recipe",
            mediaType: "application/vnd.toonstudio.asset+json",
            byteSize: 64,
            sha256: "e".repeat(64),
            payload: {
              schemaVersion: 1,
              resourceKind: "asset",
              runtime: "studio-procedural-asset-v1",
              definition: { recipeId: "speed-lines", parameters: { density: 0.7 } },
            },
          },
        },
      ],
    };
    const assetDraft = createMarketplaceAuthoringDraftFromPublishedRecord(assetRecord);
    expect(assetDraft.kind).toBe("material");
    expect(assetDraft.technical).toEqual({ recipeId: "speed-lines" });
    expect(assetDraft.source.studioSnapshot).toEqual({
      recipeId: "speed-lines",
      parameters: { density: 0.7 },
      publishedReleaseSnapshot: {
        kind: "asset",
        packageId: assetRecord.packageId,
        provenance: assetRecord.provenance,
        entries: assetRecord.entries,
      },
    });

    const cc0ModelRecord: CreatorMarketplaceResourceRecord = {
      ...base,
      kind: "3d-asset",
      license: "cc0-1.0",
      provenance: {
        origin: "permissive",
        authoredByPublisher: false,
        sourceName: "Poly Haven",
        sourceUrl: "https://polyhaven.com/a/street_lamp_02",
        sourceLicenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      },
      entries: [
        {
          id: "3d-asset/polyhaven-street-lamp-02",
          kind: "3d-asset",
          name: "유럽풍 가로등",
          delivery: {
            mode: "builtin-ref",
            runtimeRef: "studio-3d-asset:cc0/polyhaven-street-lamp-02",
            byteSize: 0,
            sha256: "f".repeat(64),
          },
        },
      ],
    };
    const cc0ModelDraft = createMarketplaceAuthoringDraftFromPublishedRecord(cc0ModelRecord);
    expect(cc0ModelDraft.kind).toBe("3d");
    expect(cc0ModelDraft.technical).toEqual({ recipeId: "polyhaven-street-lamp-02" });
    expect(cc0ModelDraft.rights).toMatchObject({
      license: "cc0-1.0",
      commercialUse: true,
      redistribution: true,
    });
  });

  it("내장 grain 타일 paper:/pattern: ID를 콜론 없이 인코딩·복원하고 로컬 grain.source를 제거한다", () => {
    expect(encodePortableBuiltinGrainTileId("paper:cold-press")).toBe("builtin-paper--cold-press");
    expect(encodePortableBuiltinGrainTileId("pattern:dot")).toBe("builtin-pattern--dot");
    expect(decodePortableBuiltinGrainTileId("builtin-paper--cold-press")).toBe("paper:cold-press");
    expect(decodePortableBuiltinGrainTileId("builtin-pattern--dot")).toBe("pattern:dot");

    const { snapshot, report } = sanitizeBrushSnapshotForMarketplacePortableWithReport({
      brushId: "pencil",
      brushDynamics: {
        grain: {
          amount: 0.65,
          scale: 16,
          tile: { kind: "builtin", id: "paper:cold-press" },
          source: { kind: "r8-texture", asset: { assetId: "local-opfs-grain" } },
        },
      },
    });
    const grain = (snapshot.brushDynamics as Record<string, Record<string, unknown>>).grain;
    expect(grain).not.toHaveProperty("source");
    expect(grain.tile).toEqual({ kind: "builtin", id: "builtin-paper--cold-press" });
    expect(report.strippedLocalGrainSource).toBe(true);
    expectPortableBrushValid(snapshot);
  });

  it("900자를 넘는 실제 64x64 스탬프 alphaMapBase64를 24x24로 결정적 축소하고 보고 플래그를 반환한다", () => {
    const raw64 = new Uint8Array(64 * 64);
    for (let i = 0; i < raw64.length; i += 1) raw64[i] = (i * 13) & 255;
    let binary = "";
    for (let i = 0; i < raw64.length; i += 1) binary += String.fromCharCode(raw64[i]!);
    const largeAlphaBase64 = btoa(binary);
    expect(largeAlphaBase64.length).toBeGreaterThan(900);

    const { snapshot, report } = sanitizeBrushSnapshotForMarketplacePortableWithReport(
      {
        brushId: "ink-brush",
        brushDynamics: {
          tip: { shape: "round", alphaMapBase64: largeAlphaBase64, alphaMapSize: 64 },
          grain: {
            amount: 0.5,
            scale: 12,
            tile: { kind: "picture", width: 64, height: 64, data: "X".repeat(950) },
          },
        },
      },
      { mode: "publish" },
    );

    const dynamics = snapshot.brushDynamics as Record<string, Record<string, unknown>>;
    expect(report.downsampled).toBe(true);
    expect(report.downsampledFields).toContain("brushDynamics.tip.alphaMapBase64");
    expect(dynamics.tip.alphaMapSize).toBe(24);
    expect(typeof dynamics.tip.alphaMapBase64).toBe("string");
    expect((dynamics.tip.alphaMapBase64 as string).length).toBeLessThanOrEqual(900);
    // 해석 불가한 대용량 picture grain은 안전하게 제거되고 dropped=true로 보고된다.
    expect(report.dropped).toBe(true);
    expect(report.droppedFields).toContain("brushDynamics.grain.tile");
    expect(dynamics.grain).not.toHaveProperty("tile");
    expectPortableBrushValid(snapshot);
  });

  it("DCT alphaPicture는 PNG 폴백에 넘기지 않고 코덱 콜백이 있을 때만 축소해 워크숍 초안에 보존한다", () => {
    const raw64 = new Uint8Array(64 * 64).fill(180);
    let binary = "";
    for (let i = 0; i < raw64.length; i += 1) binary += String.fromCharCode(raw64[i]!);
    const largeBase64 = btoa(binary);
    expect(largeBase64.length).toBeGreaterThan(900);

    const candidate = {
      id: "local-dct-tip",
      kind: "brush" as const,
      name: "DCT 팁 브러시",
      definition: {
        snapshot: {
          brushId: "ink-particle",
          brushDynamics: {
            tip: { shape: "round", alphaPicture: { size: 64, data: largeBase64 } },
            grain: {
              amount: 0.5,
              scale: 16,
              tile: { kind: "picture", width: 64, height: 64, data: largeBase64 },
            },
          },
        },
      },
    };

    // 콜백이 없으면 PNG 폴백을 쓰지 않고 publish에서는 오류, workshop에서는 안전 제거한다.
    expect(() =>
      sanitizeBrushSnapshotForMarketplacePortable(
        candidate.definition.snapshot as Record<string, unknown>,
        { mode: "publish" },
      ),
    ).toThrow(CUSTOM_PNG_TIP_PUBLISH_ERROR_MESSAGE);

    const withoutCodec = createMarketplaceAuthoringDraftFromStudioCandidate(candidate);
    const droppedDynamics = (withoutCodec.brush.originalSnapshot as Record<string, unknown>)
      .brushDynamics as Record<string, Record<string, unknown>>;
    expect(droppedDynamics.tip).not.toHaveProperty("alphaPicture");
    expect(droppedDynamics.grain).not.toHaveProperty("tile");

    // 코덱 콜백을 주입하면 candidate / published record 양쪽 모두 축소된 코덱 결과를 보존한다.
    const withCodec = createMarketplaceAuthoringDraftFromStudioCandidate(candidate, {
      resamplePicture: () => ({ width: 24, height: 24, data: "AAAA" }),
      resampleTipPicture: () => ({ size: 24, data: "BBBB" }),
    });
    const preservedDynamics = (withCodec.brush.originalSnapshot as Record<string, unknown>)
      .brushDynamics as Record<string, Record<string, unknown>>;
    expect(preservedDynamics.tip.alphaPicture).toEqual({ size: 24, data: "BBBB" });
    expect(preservedDynamics.grain.tile).toEqual({
      kind: "picture",
      width: 24,
      height: 24,
      data: "AAAA",
    });

    const starterBrush = CREATOR_MARKETPLACE_STARTER_RECORDS.find((item) => item.kind === "brush")!;
    const publishedDraft = createMarketplaceAuthoringDraftFromPublishedRecord(
      {
        ...starterBrush,
        entries: [{
          id: "brush/dct-tip",
          kind: "brush",
          name: "DCT 팁 브러시",
          delivery: {
            mode: "portable-json",
            mediaType: "application/vnd.toonstudio.brush+json",
            byteSize: 256,
            sha256: "a".repeat(64),
            payload: {
              schemaVersion: 1,
              resourceKind: "brush",
              runtime: "studio-brush-v1",
              definition: candidate.definition,
            },
          },
        }],
      },
      "2.0.0",
      {
        resamplePicture: () => ({ width: 16, height: 16, data: "CCCC" }),
        resampleTipPicture: () => ({ size: 16, data: "DDDD" }),
      },
    );
    const publishedDynamics = (publishedDraft.brush.originalSnapshot as Record<string, unknown>)
      .brushDynamics as Record<string, Record<string, unknown>>;
    expect(publishedDynamics.tip.alphaPicture).toEqual({ size: 16, data: "DDDD" });
    expect(publishedDynamics.grain.tile).toEqual({
      kind: "picture",
      width: 16,
      height: 16,
      data: "CCCC",
    });
  });
});
