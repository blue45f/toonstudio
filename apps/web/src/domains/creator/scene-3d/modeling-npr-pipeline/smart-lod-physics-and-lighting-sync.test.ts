import { describe, expect, it } from "vitest";

import {
  GLOBAL_SIGNAGE_LOCALES,
  MAX_CONVEX_HULL_PROXY_VERTICES,
  MIN_STRUCTURAL_WALL_THICKNESS_M,
  SMART_LOD_DEVICE_BUDGETS,
  generatePhysicsProxyColliders,
  resolveLocaleSignageSlots,
  scoreSemantic3dAssets,
  selectSmartLodAndKtx2Budget,
  syncLightingDnaFrom2dCut,
  type GlobalSignageLocale,
  type Semantic3dAssetRecord,
} from "./index";

function buildFull8LocaleUris(prefix: string): Record<GlobalSignageLocale, string> {
  const out = {} as Record<GlobalSignageLocale, string>;
  for (const loc of GLOBAL_SIGNAGE_LOCALES) {
    out[loc] = `https://cdn.toonstudio.cloud/signage/${prefix}/${loc}.ktx2`;
  }
  return out;
}

describe("smart-lod-physics-and-lighting-sync", () => {
  it("1. 물리 프록시 콜라이더 생성기: OBB/Capsule/Convex-Hull 자동 선택 · 벽 두께·지면·회전 SAT 관통 검사", () => {
    const cleanScene = generatePhysicsProxyColliders([
      { assetId: "cafe-table", category: "furniture", boundsMin: [0, 0, 0], boundsMax: [1.4, 0.75, 0.8] },
      { assetId: "street-lamp", category: "prop", boundsMin: [3.0, 0, 0], boundsMax: [3.2, 2.8, 0.2] },
      {
        assetId: "teapot-prop",
        category: "character-prop",
        boundsMin: [0.5, 0.76, 0.2],
        boundsMax: [0.75, 0.96, 0.45],
        sampleVertexCount: 64,
      },
      { assetId: "wood-door", category: "door", boundsMin: [-2.0, 0, 0], boundsMax: [-1.1, 2.1, 0.05] },
    ]);

    expect(cleanScene.passedPhysicsGate).toBe(true);
    expect(cleanScene.colliders.find((c) => c.assetId === "cafe-table")?.shape).toBe("obb");
    expect(cleanScene.colliders.find((c) => c.assetId === "street-lamp")?.shape).toBe("capsule");
    const teapot = cleanScene.colliders.find((c) => c.assetId === "teapot-prop");
    expect(teapot?.shape).toBe("convex-hull");
    expect(teapot?.convexHullVertexBudget).toBe(MAX_CONVEX_HULL_PROXY_VERTICES);

    // 45° 회전 OBB SAT: 관통 쌍 + 박막 문 + 지면 침하 동시 검출
    const riskyScene = generatePhysicsProxyColliders([
      { assetId: "paper-door", category: "door", boundsMin: [-3, 0, 0], boundsMax: [-2, 2.1, 0.004] },
      { assetId: "sunken-chair", category: "furniture", boundsMin: [5, -0.08, 0], boundsMax: [5.5, 0.8, 0.5] },
      { assetId: "box-a", category: "furniture", boundsMin: [0, 0, 0], boundsMax: [1.0, 1.0, 1.0], rotationYDeg: 45 },
      { assetId: "box-b", category: "furniture", boundsMin: [0.7, 0, 0], boundsMax: [1.7, 1.0, 1.0], rotationYDeg: 45 },
    ]);
    expect(riskyScene.passedPhysicsGate).toBe(false);
    expect(riskyScene.wallThicknessRiskCount).toBe(1);
    expect(riskyScene.floorPenetrationCount).toBe(1);
    expect(riskyScene.penetrationIssues).toHaveLength(1);
    const doorProxy = riskyScene.colliders.find((c) => c.assetId === "paper-door");
    expect(doorProxy?.halfExtents[2]).toBeGreaterThanOrEqual(MIN_STRUCTURAL_WALL_THICKNESS_M * 0.5);

    // 비정상 경계·중복 ID 차단
    expect(() =>
      generatePhysicsProxyColliders([
        { assetId: "bad-box", category: "prop", boundsMin: [1, 0, 0], boundsMax: [0, 1, 1] },
      ]),
    ).toThrow(RangeError);
    expect(() =>
      generatePhysicsProxyColliders([
        { assetId: "dup", category: "prop", boundsMin: [0, 0, 0], boundsMax: [1, 1, 1] },
        { assetId: "dup", category: "prop", boundsMin: [2, 0, 0], boundsMax: [3, 1, 1] },
      ]),
    ).toThrow(RangeError);
  });

  it("2. Smart LOD & KTX2 VRAM 예산 선택기: 화면 점유율 LOD0/1/2 분기 · 모바일 60fps 자동 강등 · 초과 fail-closed", () => {
    const mobileBudget = selectSmartLodAndKtx2Budget({
      deviceTarget: "mobile-60fps",
      assets: [
        { assetId: "hero-char", baseTriangles: 95_000, screenCoverageRatio: 0.48, textureCount: 4, preferredKtx2Mode: "uastc" },
        { assetId: "mid-counter", baseTriangles: 80_000, screenCoverageRatio: 0.28, textureCount: 4, preferredKtx2Mode: "uastc" },
        { assetId: "far-building", baseTriangles: 60_000, screenCoverageRatio: 0.05, textureCount: 3 },
      ],
    });
    expect(mobileBudget.withinBudget).toBe(true);
    expect(mobileBudget.status).toBe("pass");
    expect(mobileBudget.totalEffectiveTriangles).toBeLessThanOrEqual(SMART_LOD_DEVICE_BUDGETS["mobile-60fps"].maxTriangles);
    expect(mobileBudget.totalKtx2VramMb).toBeLessThanOrEqual(SMART_LOD_DEVICE_BUDGETS["mobile-60fps"].maxVramMb);
    expect(mobileBudget.vramSavingsPct).toBeGreaterThan(75);
    expect(mobileBudget.downgradedAssetCount).toBeGreaterThan(0);
    // 점유율이 가장 높은 hero-char는 LOD0 유지, 중간 에셋이 먼저 강등됨
    expect(mobileBudget.decisions.find((d) => d.assetId === "hero-char")?.assignedLod).toBe("LOD0");
    expect(mobileBudget.decisions.find((d) => d.assetId === "far-building")?.assignedLod).toBe("LOD2");

    const desktopOk = selectSmartLodAndKtx2Budget({
      deviceTarget: "desktop-studio",
      assets: [
        { assetId: "hero-char", baseTriangles: 140_000, screenCoverageRatio: 0.45, textureCount: 4 },
        { assetId: "room-shell", baseTriangles: 180_000, screenCoverageRatio: 0.35, textureCount: 6 },
      ],
    });
    expect(desktopOk.withinBudget).toBe(true);
    expect(desktopOk.downgradedAssetCount).toBe(0);

    // LOD2 강등 후에도 모바일 상한(150k)을 넘으면 budget-exceeded 반환
    const impossible = selectSmartLodAndKtx2Budget({
      deviceTarget: "mobile-60fps",
      assets: [{ assetId: "ultra-dense-city", baseTriangles: 1_200_000, screenCoverageRatio: 0.9, textureCount: 8 }],
    });
    expect(impossible.withinBudget).toBe(false);
    expect(impossible.status).toBe("budget-exceeded");

    expect(() =>
      selectSmartLodAndKtx2Budget({
        deviceTarget: "mobile-60fps",
        assets: [{ assetId: "bad-cov", baseTriangles: 1000, screenCoverageRatio: 1.5, textureCount: 1 }],
      }),
    ).toThrow(RangeError);
  });

  it("3. 2D 컷 조명 DNA → 3D SunRig & MToon 램프 동기화: 노을/밤비/주간 색온도(K)·방위/고도·De-lit 스킨 결정론적 매칭", () => {
    const sunset = syncLightingDnaFrom2dCut({
      cutId: "ep04-cut12-sunset",
      litSampleRgb: [255, 182, 112],
      shadowSampleRgb: [88, 56, 78],
      lightCentroidNormalized: [-0.7, -0.4],
      backlitRimStrength: 0.35,
    });
    expect(sunset.sunRig.kelvin).toBeLessThanOrEqual(4300);
    expect(["candle-warm", "golden-hour"]).toContain(sunset.sunRig.temperatureBand);
    expect(sunset.sunRig.azimuthDeg).toBeLessThan(0);
    expect(Math.hypot(...sunset.sunRig.direction)).toBeCloseTo(1, 3);
    expect(sunset.recommendedRetextureSkinId).toBe("golden-sunset");
    expect(sunset.seasonalMoodId).toBe("autumn-dusk");
    expect(sunset.mtoonRamp.linearRampStops.at(-1)).toBe(1);

    const rainyNight = syncLightingDnaFrom2dCut({
      cutId: "ep07-cut03-rain",
      litSampleRgb: [96, 132, 224],
      shadowSampleRgb: [18, 26, 52],
      lightCentroidNormalized: [0.5, 0.2],
      backlitRimStrength: 0.85,
    });
    expect(rainyNight.sunRig.kelvin).toBeGreaterThanOrEqual(7500);
    expect(rainyNight.recommendedRetextureSkinId).toBe("rainy-night");
    expect(rainyNight.seasonalMoodId).toBe("midnight-rain");
    expect(rainyNight.sunRig.direction[2]).toBeLessThan(0);

    const daylight = syncLightingDnaFrom2dCut({
      cutId: "ep01-cut01-day",
      litSampleRgb: [246, 246, 244],
      shadowSampleRgb: [130, 140, 158],
      lightCentroidNormalized: [0.3, 0.6],
    });
    expect(daylight.sunRig.temperatureBand).toBe("neutral-daylight");
    expect(daylight.recommendedRetextureSkinId).toBe("day-clear");

    expect(() =>
      syncLightingDnaFrom2dCut({
        cutId: "bad-rgb",
        litSampleRgb: [300, 100, 100],
        shadowSampleRgb: [20, 20, 20],
        lightCentroidNormalized: [0, 0],
      }),
    ).toThrow(RangeError);
  });

  it("4. 8개 언어 3D 간판 UV 슬롯(`LOCALE_SIGN_*`) 검증: 재모델링 제로 교체 · 폴백 · 비정상 UV/경로/시크릿 차단", () => {
    const validRes = resolveLocaleSignageSlots({
      sceneId: "seoul-cafe-alley",
      slots: [
        {
          slotName: "LOCALE_SIGN_SIGNBOARD_01",
          uvChannel: 1,
          uvRect: [0, 0, 1, 1],
          physicalAspectRatio: 2.0,
          textureAspectRatio: 2.0,
          textureUriByLocale: buildFull8LocaleUris("cafe-board"),
        },
        {
          slotName: "LOCALE_SIGN_PHONE_SCREEN_01",
          uvChannel: 0,
          uvRect: [0.1, 0.1, 0.9, 0.9],
          physicalAspectRatio: 0.5625,
          textureAspectRatio: 0.56,
          textureUriByLocale: {
            "ko-KR": "https://cdn.toonstudio.cloud/signage/phone/ko.ktx2",
            "en-US": "https://cdn.toonstudio.cloud/signage/phone/en.ktx2",
          },
        },
      ],
    });

    expect(validRes.valid).toBe(true);
    expect(validRes.geometryRemodelRequired).toBe(false);
    expect(validRes.complete8LocaleCoverage).toBe(false);
    expect(validRes.slots[0]?.missingLocales).toHaveLength(0);
    expect(validRes.slots[1]?.missingLocales).toHaveLength(6);
    expect(validRes.slots[1]?.resolvedUriByLocale["ja-JP"]).toBe("https://cdn.toonstudio.cloud/signage/phone/en.ktx2");
    expect(validRes.manifestDigestSha256).toMatch(/^[0-9a-f]{64}$/u);

    const brokenRes = resolveLocaleSignageSlots({
      sceneId: "broken-signage",
      slots: [
        {
          slotName: "INVALID_SLOT_NAME",
          uvChannel: 0,
          uvRect: [0.8, 0, 0.2, 1.2],
          physicalAspectRatio: 4.0,
          textureAspectRatio: 1.0,
          textureUriByLocale: { "ko-KR": "https://cdn.toonstudio.cloud/../leak.png" },
        },
      ],
    });
    expect(brokenRes.valid).toBe(false);
    expect(brokenRes.geometryRemodelRequired).toBe(true);
    expect(brokenRes.slots[0]?.issuesKo.length).toBeGreaterThanOrEqual(4);

    // 시크릿 토큰 패턴 누출 시 fail-closed 차단
    expect(() =>
      resolveLocaleSignageSlots({
        sceneId: "secret-check",
        slots: [
          {
            slotName: "LOCALE_SIGN_POSTER_01",
            uvChannel: 0,
            uvRect: [0, 0, 1, 1],
            physicalAspectRatio: 1,
            textureAspectRatio: 1,
            textureUriByLocale: { "ko-KR": "https://cdn.toonstudio.cloud/sk-live-secret123456.ktx2" },
          },
        ],
      }),
    ).toThrow(/시크릿/u);
  });

  it("5. 시맨틱 3D 에셋 검색 점수기: 태그·바이옴·시대·분위기·폴리곤 예산 가중 순위 및 동점 결정론 정렬", () => {
    const catalog: Semantic3dAssetRecord[] = [
      {
        assetId: "hanok-courtyard-day",
        titleKo: "한옥 안마당",
        tags: ["한옥", "기와", "마당", "간판"],
        biome: "urban-korea",
        era: "modern",
        mood: "calm",
        triangleCount: 48_000,
        hasLocaleSignSlots: true,
      },
      {
        assetId: "alley-cafe-night",
        titleKo: "성수 카페 골목",
        tags: ["카페", "간판", "네온", "골목"],
        biome: "urban-korea",
        era: "modern",
        mood: "noir",
        triangleCount: 62_000,
        hasLocaleSignSlots: true,
      },
      {
        assetId: "palace-ballroom-heavy",
        titleKo: "대연회장 (고폴리곤)",
        tags: ["궁전", "샹들리에", "무도회"],
        biome: "palace-interior",
        era: "rofan",
        mood: "luminous",
        triangleCount: 240_000,
        hasLocaleSignSlots: false,
      },
      {
        assetId: "alley-cafe-lite",
        titleKo: "경량 카페 골목",
        tags: ["카페", "간판", "네온", "골목"],
        biome: "urban-korea",
        era: "modern",
        mood: "noir",
        triangleCount: 28_000,
        hasLocaleSignSlots: true,
      },
    ];

    const ranked = scoreSemantic3dAssets(catalog, {
      keywords: ["카페", "간판"],
      biome: "urban-korea",
      era: "modern",
      mood: "noir",
      maxTriangles: 100_000,
      requireLocaleSignSlots: true,
    });

    expect(ranked.map((r) => r.assetId)).toEqual(["alley-cafe-lite", "alley-cafe-night", "hanok-courtyard-day"]);
    expect(ranked[0]?.score).toBeGreaterThan(ranked[1]?.score ?? 0);
    expect(ranked[0]?.matchedTags).toEqual(["간판", "카페"]);

    // strictPolyBudget=false 시 고폴리곤 항목도 0점 예산 페널티로 포함됨
    const soft = scoreSemantic3dAssets(catalog, {
      keywords: ["궁전"],
      biome: "palace-interior",
      maxTriangles: 100_000,
      strictPolyBudget: false,
    });
    const heavy = soft.find((r) => r.assetId === "palace-ballroom-heavy");
    expect(heavy?.withinPolyBudget).toBe(false);
    expect(heavy?.score).toBeGreaterThan(0);
  });
});
