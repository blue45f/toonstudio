import { describe, expect, it } from "vitest";

import {
  GLOBAL_8_LOCALES,
  GLOBAL_LOCALE_CURRENCY_CODES,
  bindForensicOutsourceWatermark,
  computeCostCenterChargebackLedger,
  createShared3dAssetBase,
  evaluateEnterpriseRbacAndIpScope,
  evaluateGlobal8LocalePreflight,
  evaluateMultiMediaExportGate,
  settleDuoRevenueAndCreditLedger,
  validateDuoSplitRoleHandshake,
  verifyForensicOutsourceWatermark,
  type DuoPartnerAssignment,
  type GlobalLocaleAssetEntry,
  type MultiMediaExportTarget,
  type RightsBomComplianceRecord,
} from "./index";

const FIXED_NOW_MS = Date.UTC(2026, 11, 2, 11, 30, 0);
const TEST_HMAC_SECRET = "toonstudio-enterprise-test-hmac-key-2026";
const SAMPLE_GEOM_SHA = `sha256:${"b".repeat(64)}` as const;
const SAMPLE_C2PA_SHA = `sha256:${"f".repeat(64)}` as const;

function makeEnterpriseAsset(overrides: Partial<RightsBomComplianceRecord> = {}) {
  return createShared3dAssetBase({
    assetId: "asset-hero-mech-01",
    orgId: "org-mega-ip",
    nameKo: "주인공 기동 갑주 마스터",
    semanticVersion: "v1.0",
    geometryChecksum: SAMPLE_GEOM_SHA,
    defaultSkinId: "skin-titanium-npr",
    compression: {
      triangleCount: 36_000,
      maxTrianglesAllowed: 80_000,
      textureMemoryMb: 16,
      maxTextureMemoryMb: 64,
      meshoptCompressed: true,
      ktx2TexturesEncoded: true,
      nonManifoldEdgeCount: 0,
      looseVertexCount: 0,
      geometryBytes: 3_100_000,
    },
    rightsBom: {
      rightsBomId: "bom-enterprise-mech-01",
      licenseTier: "enterprise_multi_media",
      allowedIpScopes: ["webtoon", "anime", "game", "merch", "publishing", "ar_vr"],
      c2paStatus: "verified_signed",
      c2paManifestHash: SAMPLE_C2PA_SHA,
      aiTrainingOptOut: true,
      commercialCleared: true,
      licenseExpiresAtMs: FIXED_NOW_MS + 86_400_000 * 180,
      ...overrides,
    },
    supportedLodLevels: [0, 1, 2],
    watertightWallThicknessMm: 2.4,
    createdAtMs: FIXED_NOW_MS,
  });
}

describe("2인 듀오 분리 역할 핸드셰이크 · 영역 잠금 · 정수 정산 원장", () => {
  const writer: DuoPartnerAssignment = {
    partnerId: "partner-writer",
    displayNameKo: "글작가",
    roleKind: "script_director",
    writeScopes: ["story_camera_beat", "bg3d_lighting_rig"],
  };
  const artist: DuoPartnerAssignment = {
    partnerId: "partner-artist",
    displayNameKo: "그림작가",
    roleKind: "main_artist",
    writeScopes: ["ink_paint_layer", "lettering_sfx"],
  };

  it("비충돌 영역 핸드셰이크를 승인하고 대본-3D 시간대·날씨·의상 어긋남 3종을 탐지한다", () => {
    const result = validateDuoSplitRoleHandshake({
      episodeId: "ep-14",
      cutId: "ep14-cut-07",
      actingPartnerId: "partner-writer",
      requestedWriteScope: "story_camera_beat",
      partners: [writer, artist],
      activeLocks: [
        { scope: "ink_paint_layer", holderPartnerId: "partner-artist", expiresAtMs: FIXED_NOW_MS + 60_000 },
      ],
      serverNowMs: FIXED_NOW_MS,
      cameraPlacement: { cameraRigId: "cam-hero-low", focalLengthMm: 35, pinLayerX: 420, pinLayerY: 180 },
      scriptStageCanon: {
        timeOfDay: "night",
        weather: "rain",
        characterWardrobes: { "char-aria": "raincoat-dark" },
      },
      live3dStageState: {
        lightingTimeOfDay: "day",
        weatherPreset: "clear",
        characterCostumes: { "char-aria": "school-uniform" },
      },
    });

    expect(result.allowed).toBe(true);
    expect(result.pinLayerSyncHash).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(result.canonDriftAlerts.map((item) => item.category)).toEqual([
      "time_of_day",
      "weather",
      "character_wardrobe",
    ]);
  });

  it("겹치는 쓰기 권한·권한 외 쓰기·상대 활성 잠금·비유한 카메라 값을 Fail-Closed로 거부한다", () => {
    const overlap = validateDuoSplitRoleHandshake({
      episodeId: "ep-14",
      cutId: "ep14-cut-08",
      actingPartnerId: "partner-writer",
      requestedWriteScope: "ink_paint_layer",
      partners: [writer, { ...artist, writeScopes: ["ink_paint_layer", "story_camera_beat"] }],
      activeLocks: [],
      serverNowMs: FIXED_NOW_MS,
      cameraPlacement: { cameraRigId: "cam-1", focalLengthMm: 50, pinLayerX: 0, pinLayerY: 0 },
      scriptStageCanon: { timeOfDay: "day", weather: "clear", characterWardrobes: {} },
      live3dStageState: { lightingTimeOfDay: "day", weatherPreset: "clear", characterCostumes: {} },
    });
    expect(overlap.allowed).toBe(false);
    expect(overlap.reasonCode).toBe("OVERLAPPING_WRITE_SCOPES");

    const unauthorized = validateDuoSplitRoleHandshake({
      episodeId: "ep-14",
      cutId: "ep14-cut-08",
      actingPartnerId: "partner-artist",
      requestedWriteScope: "story_camera_beat",
      partners: [writer, artist],
      activeLocks: [],
      serverNowMs: FIXED_NOW_MS,
      cameraPlacement: { cameraRigId: "cam-1", focalLengthMm: 50, pinLayerX: 0, pinLayerY: 0 },
      scriptStageCanon: { timeOfDay: "day", weather: "clear", characterWardrobes: {} },
      live3dStageState: { lightingTimeOfDay: "day", weatherPreset: "clear", characterCostumes: {} },
    });
    expect(unauthorized.allowed).toBe(false);
    expect(unauthorized.reasonCode).toBe("WRITE_SCOPE_UNAUTHORIZED");

    const lockedByPartner = validateDuoSplitRoleHandshake({
      episodeId: "ep-14",
      cutId: "ep14-cut-08",
      actingPartnerId: "partner-writer",
      requestedWriteScope: "bg3d_lighting_rig",
      partners: [writer, artist],
      activeLocks: [
        { scope: "bg3d_lighting_rig", holderPartnerId: "partner-artist", expiresAtMs: FIXED_NOW_MS + 30_000 },
      ],
      serverNowMs: FIXED_NOW_MS,
      cameraPlacement: { cameraRigId: "cam-1", focalLengthMm: 50, pinLayerX: 0, pinLayerY: 0 },
      scriptStageCanon: { timeOfDay: "day", weather: "clear", characterWardrobes: {} },
      live3dStageState: { lightingTimeOfDay: "day", weatherPreset: "clear", characterCostumes: {} },
    });
    expect(lockedByPartner.allowed).toBe(false);
    expect(lockedByPartner.reasonCode).toBe("WRITE_SCOPE_LOCKED_BY_PARTNER");
  });

  it("BigInt 최대 잉여법으로 KRW와 크레딧을 정확히 10,000 bps 합계 보존 분배하고 오합계를 차단한다", () => {
    const exact6040 = settleDuoRevenueAndCreditLedger({
      titleId: "title-duo-hit",
      episodeId: "ep-01",
      grossRevenueKrw: 1_000_003,
      sharedCreditPool: 101,
      stakeholders: [
        { stakeholderId: "artist-main", displayName: "그림작가", role: "original-creator", shareBps: 6_000 },
        { stakeholderId: "writer-co", displayName: "글작가", role: "co-writer", shareBps: 4_000 },
      ],
      rightsBomIds: ["bom-bg-01", "bom-font-02", "bom-bg-01"],
      settledAtMs: FIXED_NOW_MS,
    });
    expect(exact6040.ok).toBe(true);
    expect(exact6040.krwAllocations.reduce((sum, r) => sum + r.amountKrw, 0)).toBe(1_000_003);
    expect(exact6040.creditAllocations.reduce((sum, r) => sum + r.allocatedCredits, 0)).toBe(101);
    expect(exact6040.rightsBomIds).toEqual(["bom-bg-01", "bom-font-02"]);
    expect(exact6040.ledgerDigest).toMatch(/^sha256:[0-9a-f]{64}$/u);

    const badBps = settleDuoRevenueAndCreditLedger({
      titleId: "title-duo-hit",
      episodeId: "ep-01",
      grossRevenueKrw: 500_000,
      sharedCreditPool: 50,
      stakeholders: [
        { stakeholderId: "artist-main", displayName: "그림작가", role: "original-creator", shareBps: 5_000 },
        { stakeholderId: "writer-co", displayName: "글작가", role: "co-writer", shareBps: 4_999 },
      ],
      rightsBomIds: ["bom-bg-01"],
      settledAtMs: FIXED_NOW_MS,
    });
    expect(badBps.ok).toBe(false);
  });
});

describe("기업 RBAC · 글로벌 8개 권역 · 포렌식 워터마크 · C2PA 출고 · 코스트센터 배부", () => {
  it("기업 RBAC 및 6대 IP 라이선스 범위를 Fail-Closed로 강제하고 글로벌 8개 권역을 검수한다", () => {
    expect(
      evaluateEnterpriseRbacAndIpScope({
        role: "label_director",
        action: "export_cross_media_master",
        requestedIpScope: "anime",
        grantedIpScopes: ["webtoon", "anime", "merch"],
      }).allowed,
    ).toBe(true);

    expect(
      evaluateEnterpriseRbacAndIpScope({
        role: "external_vendor",
        action: "download_unwatermarked_master",
        requestedIpScope: "webtoon",
        grantedIpScopes: ["webtoon"],
      }).reasonCode,
    ).toBe("RBAC_ACTION_DENIED");

    expect(
      evaluateEnterpriseRbacAndIpScope({
        role: "label_director",
        action: "export_cross_media_master",
        requestedIpScope: "game",
        grantedIpScopes: ["webtoon", "anime"],
      }).reasonCode,
    ).toBe("IP_SCOPE_NOT_LICENSED");

    const all8Entries: GlobalLocaleAssetEntry[] = GLOBAL_8_LOCALES.map((locale) => ({
      locale,
      signageTextureRef: `ktx2://signage/${locale}/street-pack.ktx2`,
      currencyCode: GLOBAL_LOCALE_CURRENCY_CODES[locale],
      contentAgeRating: "15+",
      targetPlatformMaxAgeRating: "15+",
    }));
    expect(evaluateGlobal8LocalePreflight(all8Entries).readyForGlobalRelease).toBe(true);

    const faultyGlobal = evaluateGlobal8LocalePreflight([
      ...all8Entries.slice(0, 6),
      {
        locale: "fr-FR",
        signageTextureRef: "ktx2://signage/fr-FR/street.ktx2",
        currencyCode: "KRW",
        contentAgeRating: "19+",
        targetPlatformMaxAgeRating: "15+",
      },
    ]);
    expect(faultyGlobal.readyForGlobalRelease).toBe(false);
    expect(faultyGlobal.missingLocales).toEqual(["es-ES"]);
    expect(faultyGlobal.issuesKo.length).toBeGreaterThanOrEqual(3);
  });

  it("외주 포렌식 워터마크가 결정론적이며 원본 PII·비밀키를 원천 차단하고 위변조를 탐지한다", () => {
    const wmA = bindForensicOutsourceWatermark({
      vendorId: "vendor-seoul-bg-09",
      titleId: "title-chronicle",
      episodeId: "ep-42",
      assetId: "asset-hero-mech-01",
      assetChecksum: SAMPLE_GEOM_SHA,
      issuedAtMs: FIXED_NOW_MS,
      signingSecret: TEST_HMAC_SECRET,
    });
    const wmB = bindForensicOutsourceWatermark({
      vendorId: "vendor-seoul-bg-09",
      titleId: "title-chronicle",
      episodeId: "ep-42",
      assetId: "asset-hero-mech-01",
      assetChecksum: SAMPLE_GEOM_SHA,
      issuedAtMs: FIXED_NOW_MS,
      signingSecret: TEST_HMAC_SECRET,
    });

    expect(wmA).toEqual(wmB);
    expect(JSON.stringify(wmA)).not.toContain(TEST_HMAC_SECRET);
    expect(verifyForensicOutsourceWatermark(wmA, TEST_HMAC_SECRET)).toBe(true);
    expect(verifyForensicOutsourceWatermark(wmA, "wrong-secret-value")).toBe(false);
    expect(
      verifyForensicOutsourceWatermark({ ...wmA, vendorId: "vendor-spoofed" }, TEST_HMAC_SECRET),
    ).toBe(false);

    const piiAndSecretInputs = [
      "artist@example.invalid",
      "010-1234-5678",
      "900101-1234567",
      `Bearer ${"session-redacted"}`,
      TEST_HMAC_SECRET,
    ];
    for (const badVendorId of piiAndSecretInputs) {
      expect(() =>
        bindForensicOutsourceWatermark({
          vendorId: badVendorId,
          titleId: "title-chronicle",
          episodeId: "ep-42",
          assetId: "asset-hero-mech-01",
          assetChecksum: SAMPLE_GEOM_SHA,
          issuedAtMs: FIXED_NOW_MS,
          signingSecret: TEST_HMAC_SECRET,
        }),
      ).toThrow();
    }
  });

  it("Fail-Closed C2PA + Rights BOM + 외주 워터마크 크로스미디어 5종 출고 게이트를 검증한다", () => {
    const asset = makeEnterpriseAsset();
    const watermark = bindForensicOutsourceWatermark({
      vendorId: "vendor-outsource-01",
      titleId: "title-chronicle",
      episodeId: "ep-42",
      assetId: asset.assetId,
      assetChecksum: asset.geometryChecksum,
      issuedAtMs: FIXED_NOW_MS,
      signingSecret: TEST_HMAC_SECRET,
    });

    const targets: readonly MultiMediaExportTarget[] = [
      "webtoon_npr",
      "anime_vrma",
      "game_glb_lod",
      "ar_usdz",
      "merch_3mf",
    ];
    for (const target of targets) {
      const ok = evaluateMultiMediaExportGate({
        tier: "enterprise",
        target,
        asset,
        commercialExport: true,
        recipientKind: "external_vendor",
        forensicWatermark: watermark,
        watermarkVerificationSecret: TEST_HMAC_SECRET,
        serverNowMs: FIXED_NOW_MS,
      });
      expect(ok.allowed).toBe(true);
    }

    const personalBlocked = evaluateMultiMediaExportGate({
      tier: "enterprise",
      target: "anime_vrma",
      asset: makeEnterpriseAsset({
        licenseTier: "personal_non_commercial",
        c2paStatus: "missing_manifest",
        c2paManifestHash: null,
        allowedIpScopes: ["webtoon"],
      }),
      commercialExport: true,
      recipientKind: "external_vendor",
      forensicWatermark: null,
      serverNowMs: FIXED_NOW_MS,
    });
    expect(personalBlocked.allowed).toBe(false);
    expect(personalBlocked.blockCodes).toEqual(
      expect.arrayContaining([
        "C2PA_MANIFEST_REQUIRED",
        "PERSONAL_OR_UNCLEARED_LICENSE",
        "IP_SCOPE_NOT_COVERED",
        "ENTERPRISE_CROSS_MEDIA_LICENSE_REQUIRED",
        "OUTSOURCE_WATERMARK_REQUIRED",
      ]),
    );
  });

  it("부서별 코스트센터 정수 KRW·크레딧 비용 배부와 월 예산 상한 초과를 정확히 판정한다", () => {
    const within = computeCostCenterChargebackLedger({
      orgId: "org-mega-ip",
      billingMonth: "2026-12",
      orgBudgetCapKrw: 10_000_000,
      orgCreditCap: 50_000,
      entries: [
        {
          costCenterId: "cc-label-a",
          departmentNameKo: "A레이블 제작본부",
          monthlyBudgetKrw: 4_000_000,
          monthlyCreditCap: 20_000,
          byokGpuComputeKrw: 1_250_000,
          cloudMcpBurstKrw: 450_000,
          licenseSeatKrw: 800_000,
          creditsConsumed: 9_500,
        },
        {
          costCenterId: "cc-global-loc",
          departmentNameKo: "글로벌 로컬라이징팀",
          monthlyBudgetKrw: 3_000_000,
          monthlyCreditCap: 15_000,
          byokGpuComputeKrw: 600_000,
          cloudMcpBurstKrw: 300_000,
          licenseSeatKrw: 500_000,
          creditsConsumed: 6_200,
        },
      ],
    });
    expect(within.withinAllCaps).toBe(true);
    expect(within.orgTotalKrw).toBe(3_900_000);
    expect(within.orgTotalCredits).toBe(15_700);
    expect(within.ledgerHash).toMatch(/^sha256:[0-9a-f]{64}$/u);

    const exceeded = computeCostCenterChargebackLedger({
      orgId: "org-mega-ip",
      billingMonth: "2026-12",
      orgBudgetCapKrw: 2_000_000,
      orgCreditCap: 10_000,
      entries: [
        {
          costCenterId: "cc-label-a",
          departmentNameKo: "A레이블 제작본부",
          monthlyBudgetKrw: 1_500_000,
          monthlyCreditCap: 8_000,
          byokGpuComputeKrw: 1_000_000,
          cloudMcpBurstKrw: 1_200_000,
          licenseSeatKrw: 300_000,
          creditsConsumed: 12_000,
        },
      ],
    });
    expect(exceeded.withinAllCaps).toBe(false);
    expect(exceeded.orgOverBudgetKrw).toBe(true);
    expect(exceeded.orgOverCreditCap).toBe(true);
    expect(exceeded.overBudgetCostCenterIds).toEqual(["cc-label-a"]);
    expect(exceeded.overCreditCapCostCenterIds).toEqual(["cc-label-a"]);

    expect(() =>
      computeCostCenterChargebackLedger({
        orgId: "org-mega-ip",
        billingMonth: "2026-12",
        orgBudgetCapKrw: 1_000_000,
        orgCreditCap: 5_000,
        entries: [
          {
            costCenterId: "cc-float",
            departmentNameKo: "부동소수점 거부",
            monthlyBudgetKrw: 100_000,
            monthlyCreditCap: 1_000,
            byokGpuComputeKrw: 100.5,
            cloudMcpBurstKrw: 0,
            licenseSeatKrw: 0,
            creditsConsumed: 10,
          },
        ],
      }),
    ).toThrow(RangeError);
  });

  it("SEC-007/SEC-009: watermarkId 치환, NaN Fail-Open 출고 우회, 프로토타입 toString 조회, 공백 패딩 중복 파트너 ID를 Fail-Closed 차단한다", () => {
    // 1) 포렌식 워터마크 watermarkId 치환 및 잘못된 메타데이터 차단
    const wm = bindForensicOutsourceWatermark({
      vendorId: "vendor-seoul-bg-09",
      titleId: "title-chronicle",
      episodeId: "ep-42",
      assetId: "asset-hero-mech-01",
      assetChecksum: SAMPLE_GEOM_SHA,
      issuedAtMs: FIXED_NOW_MS,
      signingSecret: TEST_HMAC_SECRET,
    });
    expect(verifyForensicOutsourceWatermark(wm, TEST_HMAC_SECRET)).toBe(true);
    expect(
      verifyForensicOutsourceWatermark({ ...wm, watermarkId: "fwm-0000000000000000" }, TEST_HMAC_SECRET),
    ).toBe(false);
    expect(
      verifyForensicOutsourceWatermark({ ...wm, assetChecksum: "sha256:bad" }, TEST_HMAC_SECRET),
    ).toBe(false);
    expect(
      verifyForensicOutsourceWatermark({ ...wm, issuedAtMs: Number.NaN }, TEST_HMAC_SECRET),
    ).toBe(false);
    expect(
      verifyForensicOutsourceWatermark({ ...wm, channels: [] }, TEST_HMAC_SECRET),
    ).toBe(false);

    // 2) evaluateMultiMediaExportGate: NaN 라이선스 만료·NaN 비매니폴드·NaN 벽두께 Fail-Closed 차단
    const baseAsset = makeEnterpriseAsset();
    const nanExpiryDecision = evaluateMultiMediaExportGate({
      tier: "enterprise",
      target: "merch_3mf",
      asset: {
        ...baseAsset,
        rightsBom: { ...baseAsset.rightsBom, licenseExpiresAtMs: Number.NaN },
        compression: {
          ...baseAsset.compression,
          nonManifoldEdgeCount: Number.NaN,
          looseVertexCount: Number.NaN,
        },
        watertightWallThicknessMm: Number.NaN,
      },
      commercialExport: true,
      recipientKind: "internal_team",
      serverNowMs: FIXED_NOW_MS,
    });
    expect(nanExpiryDecision.allowed).toBe(false);
    expect(nanExpiryDecision.blockCodes).toEqual(
      expect.arrayContaining([
        "LICENSE_EXPIRED",
        "NON_MANIFOLD_TOPOLOGY",
        "MERCH_WALL_THICKNESS_UNSAFE",
      ]),
    );

    // 3) duo-split-role-handshake: 공백 패딩 중복 partnerId, NaN lock 만료, cameraRigId 공백, partners 길이, toString 프로토타입 조회 방어
    const writer: DuoPartnerAssignment = {
      partnerId: "partner-writer",
      displayNameKo: "글작가",
      roleKind: "script_director",
      writeScopes: ["story_camera_beat", "bg3d_lighting_rig"],
    };
    const artist: DuoPartnerAssignment = {
      partnerId: "partner-artist",
      displayNameKo: "그림작가",
      roleKind: "main_artist",
      writeScopes: ["ink_paint_layer", "lettering_sfx"],
    };

    const paddedDup = validateDuoSplitRoleHandshake({
      episodeId: "ep-14",
      cutId: "ep14-cut-09",
      actingPartnerId: "partner-writer",
      requestedWriteScope: "story_camera_beat",
      partners: [writer, { ...artist, partnerId: "  partner-writer  " }],
      activeLocks: [],
      serverNowMs: FIXED_NOW_MS,
      cameraPlacement: { cameraRigId: "cam-1", focalLengthMm: 35, pinLayerX: 10, pinLayerY: 20 },
      scriptStageCanon: { timeOfDay: "day", weather: "clear", characterWardrobes: {} },
      live3dStageState: { lightingTimeOfDay: "day", weatherPreset: "clear", characterCostumes: {} },
    });
    expect(paddedDup.allowed).toBe(false);
    expect(paddedDup.reasonCode).toBe("INVALID_INPUT");

    const nanLock = validateDuoSplitRoleHandshake({
      episodeId: "ep-14",
      cutId: "ep14-cut-09",
      actingPartnerId: "partner-writer",
      requestedWriteScope: "bg3d_lighting_rig",
      partners: [writer, artist],
      activeLocks: [
        { scope: "bg3d_lighting_rig", holderPartnerId: "partner-artist", expiresAtMs: Number.NaN },
      ],
      serverNowMs: FIXED_NOW_MS,
      cameraPlacement: { cameraRigId: "cam-1", focalLengthMm: 35, pinLayerX: 10, pinLayerY: 20 },
      scriptStageCanon: { timeOfDay: "day", weather: "clear", characterWardrobes: {} },
      live3dStageState: { lightingTimeOfDay: "day", weatherPreset: "clear", characterCostumes: {} },
    });
    expect(nanLock.allowed).toBe(false);
    expect(nanLock.reasonCode).toBe("INVALID_INPUT");

    const emptyCamRig = validateDuoSplitRoleHandshake({
      episodeId: "ep-14",
      cutId: "ep14-cut-09",
      actingPartnerId: "partner-writer",
      requestedWriteScope: "story_camera_beat",
      partners: [writer, artist],
      activeLocks: [],
      serverNowMs: FIXED_NOW_MS,
      cameraPlacement: { cameraRigId: "   ", focalLengthMm: 35, pinLayerX: 10, pinLayerY: 20 },
      scriptStageCanon: { timeOfDay: "day", weather: "clear", characterWardrobes: {} },
      live3dStageState: { lightingTimeOfDay: "day", weatherPreset: "clear", characterCostumes: {} },
    });
    expect(emptyCamRig.allowed).toBe(false);
    expect(emptyCamRig.reasonCode).toBe("INVALID_INPUT");

    const wrongPartnerLen = validateDuoSplitRoleHandshake({
      episodeId: "ep-14",
      cutId: "ep14-cut-09",
      actingPartnerId: "partner-writer",
      requestedWriteScope: "story_camera_beat",
      partners: [writer] as unknown as readonly [DuoPartnerAssignment, DuoPartnerAssignment],
      activeLocks: [],
      serverNowMs: FIXED_NOW_MS,
      cameraPlacement: { cameraRigId: "cam-1", focalLengthMm: 35, pinLayerX: 10, pinLayerY: 20 },
      scriptStageCanon: { timeOfDay: "day", weather: "clear", characterWardrobes: {} },
      live3dStageState: { lightingTimeOfDay: "day", weatherPreset: "clear", characterCostumes: {} },
    });
    expect(wrongPartnerLen.allowed).toBe(false);
    expect(wrongPartnerLen.reasonCode).toBe("INVALID_INPUT");

    // 프로토타입 키("toString")가 characterCostumes에서 함수로 읽히지 않고 "미배치"로 처리된다
    const protoLookup = validateDuoSplitRoleHandshake({
      episodeId: "ep-14",
      cutId: "ep14-cut-10",
      actingPartnerId: "partner-writer",
      requestedWriteScope: "story_camera_beat",
      partners: [writer, artist],
      activeLocks: [],
      serverNowMs: FIXED_NOW_MS,
      cameraPlacement: { cameraRigId: "cam-1", focalLengthMm: 35, pinLayerX: 10, pinLayerY: 20 },
      scriptStageCanon: {
        timeOfDay: "day",
        weather: "clear",
        characterWardrobes: { toString: "hero-cape" },
      },
      live3dStageState: {
        lightingTimeOfDay: "day",
        weatherPreset: "clear",
        characterCostumes: {},
      },
    });
    expect(protoLookup.allowed).toBe(true);
    const toStringAlert = protoLookup.canonDriftAlerts.find((a) => a.targetId === "toString");
    expect(toStringAlert?.actualValue).toBe("미배치");

    // settleDuoRevenueAndCreditLedger는 빈 titleId/episodeId를 거부한다
    expect(
      settleDuoRevenueAndCreditLedger({
        titleId: "   ",
        episodeId: "ep-01",
        grossRevenueKrw: 10_000,
        sharedCreditPool: 10,
        stakeholders: [
          { stakeholderId: "a", displayName: "A", role: "original-creator", shareBps: 10_000 },
        ],
        rightsBomIds: [],
        settledAtMs: FIXED_NOW_MS,
      }).ok,
    ).toBe(false);
    expect(
      settleDuoRevenueAndCreditLedger({
        titleId: "title-1",
        episodeId: "",
        grossRevenueKrw: 10_000,
        sharedCreditPool: 10,
        stakeholders: [
          { stakeholderId: "a", displayName: "A", role: "original-creator", shareBps: 10_000 },
        ],
        rightsBomIds: [],
        settledAtMs: FIXED_NOW_MS,
      }).ok,
    ).toBe(false);
  });
});
