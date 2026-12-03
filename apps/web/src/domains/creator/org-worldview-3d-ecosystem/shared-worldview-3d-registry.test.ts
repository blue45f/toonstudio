import { describe, expect, it } from "vitest";

import {
  branchShared3dAssetVariant,
  computeSharedAssetBlastRadius,
  createShared3dAssetBase,
  resolveTitleWorldviewSceneGraph,
  type BaseWorldview,
  type RightsBomComplianceRecord,
  type Shared3dAssetVariantBranch,
  type TitleDeltaOverride,
} from "./index";

const FIXED_NOW_MS = Date.UTC(2026, 11, 2, 10, 0, 0);
const SAMPLE_GEOM_SHA = `sha256:${"a".repeat(64)}` as const;
const SAMPLE_C2PA_SHA = `sha256:${"c".repeat(64)}` as const;
const skinSha = (ch: string): `sha256:${string}` => `sha256:${ch.repeat(64)}`;

function makeCommercialRightsBom(
  overrides: Partial<RightsBomComplianceRecord> = {},
): RightsBomComplianceRecord {
  return {
    rightsBomId: "bom-castle-master-01",
    licenseTier: "enterprise_multi_media",
    allowedIpScopes: ["webtoon", "anime", "game", "merch", "publishing", "ar_vr"],
    c2paStatus: "verified_signed",
    c2paManifestHash: SAMPLE_C2PA_SHA,
    aiTrainingOptOut: true,
    commercialCleared: true,
    licenseExpiresAtMs: FIXED_NOW_MS + 86_400_000 * 365,
    ...overrides,
  };
}

function makeBaseCastleAsset() {
  return createShared3dAssetBase({
    assetId: "asset-imperial-palace",
    orgId: "org-blue-atelier",
    nameKo: "황궁 중앙 광장 3D 마스터",
    semanticVersion: "v1.0",
    geometryChecksum: SAMPLE_GEOM_SHA,
    defaultSkinId: "skin-daylight-marble",
    compression: {
      triangleCount: 48_000,
      maxTrianglesAllowed: 80_000,
      textureMemoryMb: 24,
      maxTextureMemoryMb: 64,
      meshoptCompressed: true,
      ktx2TexturesEncoded: true,
      nonManifoldEdgeCount: 0,
      looseVertexCount: 0,
      geometryBytes: 4_200_000,
    },
    rightsBom: makeCommercialRightsBom(),
    supportedLodLevels: [0, 1, 2],
    watertightWallThicknessMm: 2.0,
    createdAtMs: FIXED_NOW_MS,
  });
}

function makeStudioWorldview(): BaseWorldview {
  return {
    worldviewId: "wv-chronicle-prime",
    orgId: "org-blue-atelier",
    nameKo: "황국 연대기 통합 세계관",
    baseRevision: 4,
    baseEraYear: 1920,
    defaultSeason: "spring",
    defaultDestructionState: "intact",
    defaultLocale: "ko-KR",
    sharedAssetIds: ["asset-imperial-palace"],
    canonRules: [
      {
        ruleId: "rule-magic-conservation",
        category: "physics_magic",
        statementKo: "마력 방출은 시전자 수명과 등가 교환된다.",
        immutable: true,
      },
      {
        ruleId: "rule-weather-palette",
        category: "visual_tone",
        statementKo: "기본 계절 색온도는 봄철 온백광으로 유지한다.",
        immutable: false,
      },
    ],
    baselineCostumes: { "char-aria": "imperial-cadet-coat", "char-kain": "silver-knight-cloak" },
  };
}

describe("공유 3D 에셋 시맨틱 브랜칭 · 다작품 세계관 계승 · 파급 범위 분석", () => {
  it("비매니폴드·압축 미완료 에셋을 거부하고, 1 지오메트리 × 5 De-lit 스킨을 비복제 분기한다", () => {
    expect(() =>
      createShared3dAssetBase({
        assetId: "bad-mesh",
        orgId: "org-blue-atelier",
        nameKo: "결함 메쉬",
        semanticVersion: "v1.0",
        geometryChecksum: SAMPLE_GEOM_SHA,
        defaultSkinId: "skin-default",
        compression: {
          triangleCount: 10_000,
          maxTrianglesAllowed: 50_000,
          textureMemoryMb: 12,
          maxTextureMemoryMb: 32,
          meshoptCompressed: true,
          ktx2TexturesEncoded: false,
          nonManifoldEdgeCount: 2,
          looseVertexCount: 0,
          geometryBytes: 1_000_000,
        },
        rightsBom: makeCommercialRightsBom(),
        createdAtMs: FIXED_NOW_MS,
      }),
    ).toThrow(RangeError);

    const base = makeBaseCastleAsset();
    const variants: Shared3dAssetVariantBranch[] = [];
    for (let i = 1; i <= 5; i += 1) {
      const branch = branchShared3dAssetVariant(base, variants, {
        tier: "small_studio",
        variantId: `var-skin-${i}`,
        variantVersion: `v1.${i}`,
        kind: "delit_skin",
        labelKo: `De-lit 스킨 ${i}`,
        skinId: `skin-delit-${i}`,
        materialOverrideChecksum: skinSha(String(i)),
        createdAtMs: FIXED_NOW_MS + i * 1_000,
      });
      expect(branch.inheritedGeometryChecksum).toBe(base.geometryChecksum);
      expect(branch.geometryDuplicated).toBe(false);
      expect(branch.sharedGeometryBytesSaved).toBe(base.compression.geometryBytes);
      variants.push(branch);
    }

    expect(() =>
      branchShared3dAssetVariant(base, variants, {
        tier: "small_studio",
        variantId: "var-skin-6",
        variantVersion: "v1.6",
        kind: "delit_skin",
        labelKo: "상한 초과 스킨",
        skinId: "skin-delit-6",
        materialOverrideChecksum: skinSha("6"),
        createdAtMs: FIXED_NOW_MS + 9_000,
      }),
    ).toThrow(/상한/);

    expect(() =>
      branchShared3dAssetVariant(base, variants, {
        tier: "solo",
        variantId: "var-solo-seasonal",
        variantVersion: "v1.9",
        kind: "seasonal",
        labelKo: "1인 스튜디오 분기 차단",
        season: "winter",
        materialOverrideChecksum: skinSha("8"),
        createdAtMs: FIXED_NOW_MS + 9_500,
      }),
    ).toThrow(/지원하지 않습니다/);

    expect(() =>
      branchShared3dAssetVariant(base, variants, {
        tier: "small_studio",
        variantId: "var-downgrade",
        variantVersion: "v1.0",
        kind: "seasonal",
        labelKo: "버전 미증가 거부",
        season: "winter",
        materialOverrideChecksum: skinSha("9"),
        createdAtMs: FIXED_NOW_MS + 10_000,
      }),
    ).toThrow(RangeError);
  });

  it("다작품 공유 세계관(+10년 뒤 폐허 · 겨울 눈 · 일본 간판)을 결정론적으로 병합하고 불변 규칙을 보호한다", () => {
    const base = makeBaseCastleAsset();
    const ruinedWinterJp = branchShared3dAssetVariant(base, [], {
      tier: "enterprise",
      variantId: "var-palace-ruined-winter-jp",
      variantVersion: "v1.2",
      kind: "destruction_state",
      labelKo: "10년 뒤 겨울 폐허(일본 간판)",
      skinId: "skin-snow-ruins-jp",
      season: "winter",
      destructionState: "ruined",
      locale: "ja-JP",
      materialOverrideChecksum: skinSha("d"),
      createdAtMs: FIXED_NOW_MS + 2_000,
    });

    const worldview = makeStudioWorldview();
    const sequelDelta: TitleDeltaOverride = {
      titleId: "title-aftermath-1930",
      titleNameKo: "황국 연대기: 10년 뒤 폐허",
      orgId: worldview.orgId,
      parentWorldviewId: worldview.worldviewId,
      pinnedBaseRevision: 4,
      activeEpisodeCount: 24,
      totalCutCount: 1_200,
      eraOffsetYears: 10,
      seasonOverride: "winter",
      destructionStateOverride: "ruined",
      localeSignageOverride: "ja-JP",
      assetVariantBindings: { "asset-imperial-palace": ruinedWinterJp.variantId },
      pinnedAssetVersions: {},
      costumeOverrides: { "char-aria": "tattered-winter-cloak" },
      canonRuleOverrides: { "rule-weather-palette": "한겨울 청회광 톤으로 조정한다." },
    };

    const resolvedA = resolveTitleWorldviewSceneGraph({
      baseWorldview: worldview,
      titleDelta: sequelDelta,
      baseAssets: [base],
      variantBranches: [ruinedWinterJp],
    });
    const resolvedB = resolveTitleWorldviewSceneGraph({
      baseWorldview: worldview,
      titleDelta: sequelDelta,
      baseAssets: [base],
      variantBranches: [ruinedWinterJp],
    });

    expect(resolvedA.ok).toBe(true);
    expect(resolvedA.effectiveEraYear).toBe(1930);
    expect(resolvedA.effectiveSeason).toBe("winter");
    expect(resolvedA.effectiveDestructionState).toBe("ruined");
    expect(resolvedA.effectiveLocale).toBe("ja-JP");
    expect(resolvedA.effectiveAssets[0]?.activeSkinId).toBe("skin-snow-ruins-jp");
    expect(resolvedA.effectiveAssets[0]?.geometryDuplicated).toBe(false);
    expect(resolvedA.totalSharedGeometryBytesSaved).toBe(base.compression.geometryBytes);
    expect(resolvedA.effectiveCostumes["char-aria"]).toBe("tattered-winter-cloak");
    expect(resolvedA.effectiveCostumes["char-kain"]).toBe("silver-knight-cloak");
    expect(resolvedA.resolvedSceneHash).toBe(resolvedB.resolvedSceneHash);

    const illegalRule = resolveTitleWorldviewSceneGraph({
      baseWorldview: worldview,
      titleDelta: {
        ...sequelDelta,
        canonRuleOverrides: { "rule-magic-conservation": "대가 없이 마법을 쓴다." },
      },
      baseAssets: [base],
      variantBranches: [ruinedWinterJp],
    });
    expect(illegalRule.ok).toBe(false);
    expect(illegalRule.blockedImmutableRuleIds).toContain("rule-magic-conservation");

    const approvedStewardRule = resolveTitleWorldviewSceneGraph({
      baseWorldview: worldview,
      titleDelta: {
        ...sequelDelta,
        canonRuleOverrides: { "rule-magic-conservation": "평행 외전 한정 예외 규칙" },
        enterpriseStewardOverrideApproved: true,
      },
      baseAssets: [base],
      variantBranches: [ruinedWinterJp],
    });
    expect(approvedStewardRule.ok).toBe(true);
  });

  it("공유 3D 에셋 파손·스킨 갱신·라이선스 철회·규칙 변경의 다작품 파급 범위(Blast-Radius)를 산출한다", () => {
    const worldview = makeStudioWorldview();
    const titleMain: TitleDeltaOverride = {
      titleId: "title-main",
      titleNameKo: "본편",
      orgId: worldview.orgId,
      parentWorldviewId: worldview.worldviewId,
      pinnedBaseRevision: 4,
      activeEpisodeCount: 10,
      totalCutCount: 600,
      eraOffsetYears: 0,
      assetVariantBindings: {},
      pinnedAssetVersions: {},
      costumeOverrides: {},
      canonRuleOverrides: {},
    };
    const titleSpinoff: TitleDeltaOverride = {
      titleId: "title-spinoff",
      titleNameKo: "외전",
      orgId: worldview.orgId,
      parentWorldviewId: worldview.worldviewId,
      pinnedBaseRevision: 4,
      activeEpisodeCount: 5,
      totalCutCount: 250,
      eraOffsetYears: 10,
      assetVariantBindings: { "asset-imperial-palace": "var-palace-winter" },
      pinnedAssetVersions: { "asset-imperial-palace": "v1.0" },
      costumeOverrides: {},
      canonRuleOverrides: { "rule-weather-palette": "겨울 톤 오버라이드" },
    };

    const geomBreak = computeSharedAssetBlastRadius({
      baseWorldview: worldview,
      titleDeltas: [titleMain, titleSpinoff],
      changeKind: "asset_geometry_breaking",
      targetId: "asset-imperial-palace",
    });
    expect(geomBreak.overallSeverity).toBe("critical");
    expect(geomBreak.totalImpactedTitles).toBe(1);
    expect(geomBreak.totalShieldedTitles).toBe(1);
    expect(geomBreak.totalImpactedCuts).toBe(600);

    const skinUpdate = computeSharedAssetBlastRadius({
      baseWorldview: worldview,
      titleDeltas: [titleMain, titleSpinoff],
      changeKind: "asset_material_skin_update",
      targetId: "asset-imperial-palace",
      targetVariantId: "var-palace-winter",
    });
    expect(skinUpdate.totalImpactedTitles).toBe(1);
    expect(skinUpdate.totalImpactedCuts).toBe(250);

    const licenseRevoked = computeSharedAssetBlastRadius({
      baseWorldview: worldview,
      titleDeltas: [titleMain, titleSpinoff],
      changeKind: "asset_license_revoked",
      targetId: "asset-imperial-palace",
    });
    expect(licenseRevoked.overallSeverity).toBe("critical");
    expect(licenseRevoked.totalImpactedTitles).toBe(2);
    expect(licenseRevoked.totalShieldedTitles).toBe(0);
    expect(licenseRevoked.totalImpactedCuts).toBe(850);

    const ruleChange = computeSharedAssetBlastRadius({
      baseWorldview: worldview,
      titleDeltas: [titleMain, titleSpinoff],
      changeKind: "canon_rule_changed",
      targetId: "rule-weather-palette",
    });
    expect(ruleChange.totalImpactedTitles).toBe(1);
    expect(ruleChange.totalShieldedTitles).toBe(1);
  });
});
