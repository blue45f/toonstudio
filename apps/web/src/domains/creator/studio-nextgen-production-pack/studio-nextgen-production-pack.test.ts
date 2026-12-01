import { describe, expect, it } from "vitest";
import {
  createSampleOpfsWalRecoveryScenario,
} from "../wasm64-wave158-opfs-wal-crash-recovery-and-quota-compactor";
import {
  createSampleHairlineInkScenario,
} from "../wasm64-wave162-600dpi-monochrome-ink-hairline-preservation-kernel";
import {
  auditCrossEpisodeContinuity,
  bundlePrintGoodsWithPreflight,
  computePortableDigestAsync,
  computePortableDigestSync,
  createSampleAuthorshipTelemetry,
  createSampleAuthorshipWalScenario,
  kelvinToApproximateSrgb,
  packageWalTimelapseHumanAuthorship,
  packageWalTimelapseHumanAuthorshipAsync,
  runNextgenProductionPackSelfCheck,
  verifyAuthorshipHashChain,
  type BrushStrokeTelemetryEvent,
  type CrossEpisodeContinuityInput,
} from "./index";

function makeSolidRgba(r: number, g: number, b: number, a = 255, count = 256): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i += 1) {
    const p = i * 4;
    rgba[p] = r;
    rgba[p + 1] = g;
    rgba[p + 2] = b;
    rgba[p + 3] = a;
  }
  return rgba;
}

describe("1) OPFS WAL 타임랩스 및 인간 창작 증명 패키저 (Wave 158 실연동)", () => {
  it("15초/30초/60초 목표 길이와 균등·밀도 가중 샘플링, 휴지 구간 압축을 결정적으로 생성한다", () => {
    const wave158Scenario = createSampleOpfsWalRecoveryScenario();
    const scenario = createSampleAuthorshipWalScenario();
    const telemetry = scenario.telemetry;

    const wave158Pkg = packageWalTimelapseHumanAuthorship({
      walStream: wave158Scenario.walStream,
      strokeTelemetry: createSampleAuthorshipTelemetry(),
    });
    expect(wave158Pkg.walReplay.tornWriteTruncated).toBe(true);
    expect(verifyAuthorshipHashChain(wave158Pkg.manifest).valid).toBe(true);

    const pkg15 = packageWalTimelapseHumanAuthorship({
      walStream: scenario.walStream,
      workTitleKo: "42화 옥상 추격전",
      creatorHandle: "artist-kim",
      strokeTelemetry: telemetry,
      timelineOptions: { targetDurationSec: 15, samplingMode: "uniform" },
    });
    const pkg30A = packageWalTimelapseHumanAuthorship({
      walStream: scenario.walStream,
      workTitleKo: "42화 옥상 추격전",
      creatorHandle: "artist-kim",
      strokeTelemetry: telemetry,
      timelineOptions: { targetDurationSec: 30, samplingMode: "density-weighted" },
    });
    const pkg30B = packageWalTimelapseHumanAuthorship({
      walStream: scenario.walStream,
      workTitleKo: "42화 옥상 추격전",
      creatorHandle: "artist-kim",
      strokeTelemetry: telemetry,
      timelineOptions: { targetDurationSec: 30, samplingMode: "density-weighted" },
    });
    const pkg60 = packageWalTimelapseHumanAuthorship({
      walStream: scenario.walStream,
      workTitleKo: "42화 옥상 추격전",
      creatorHandle: "artist-kim",
      strokeTelemetry: telemetry,
      timelineOptions: { targetDurationSec: 60, samplingMode: "density-weighted" },
    });

    // Wave 158 크래시 복구(끝단 잘림 절단 + 중단 트랜잭션 격리)가 실제로 동작했는지 검증
    expect(pkg30A.walReplay.tornWriteTruncated).toBe(true);
    expect(pkg30A.walReplay.abortedTxCount).toBe(1);
    expect(pkg30A.walReplay.committedTxCount).toBe(2);

    // 휴지 구간(2분)이 자동 압축되고 타임라인 길이가 목표 재생 시간에 맞는지 검증
    expect(pkg15.timeline.targetDurationSec).toBe(15);
    expect(pkg30A.timeline.targetDurationSec).toBe(30);
    expect(pkg60.timeline.targetDurationSec).toBe(60);
    expect(pkg30A.timeline.idleGapsCompressed.length).toBeGreaterThanOrEqual(1);
    expect(pkg30A.timeline.compressedIdleMs).toBeGreaterThan(100_000);
    expect(pkg30A.timeline.activeWorkMs).toBeLessThan(pkg30A.timeline.rawElapsedMs);

    // 결정성: 동일 입력에 대해 매니페스트 해시 체인과 타임라인 해시가 비트 단위로 동일
    expect(pkg30A.timeline.timelineSha256Hex).toBe(pkg30B.timeline.timelineSha256Hex);
    expect(pkg30A.manifest.hashChainHeadHex).toBe(pkg30B.manifest.hashChainHeadHex);

    // C2PA 호환 로컬 매니페스트 정직성: 외부 CA 미서명 명시 + 해시 체인 검증 통과
    expect(pkg30A.manifest.externalCaSigned).toBe(false);
    expect(pkg30A.manifest.trustDisclaimerKo).toContain("외부 인증기관");
    expect(verifyAuthorshipHashChain(pkg30A.manifest).valid).toBe(true);
    expect(pkg30A.metrics.classification).toBe("human-primary");
    expect(pkg30A.metrics.pressureEntropyBits).toBeGreaterThan(1.5);
    expect(pkg30A.metrics.velocityEntropyBits).toBeGreaterThan(0.5);
    expect(pkg30A.metrics.revisionAndUndoRatio).toBeGreaterThan(0);
  });

  it("WebCrypto SHA-256과 순수 TS FIPS 180-4 폴백이 동일한 256비트·64비트 다이제스트를 산출한다", async () => {
    const scenario = createSampleOpfsWalRecoveryScenario();
    const syncDigest = computePortableDigestSync(scenario.walStream);
    const webCryptoDigest = await computePortableDigestAsync(scenario.walStream);
    const forcedFallback = await computePortableDigestAsync(scenario.walStream, {
      forceFallback: true,
    });

    expect(webCryptoDigest.sha256Hex).toBe(syncDigest.sha256Hex);
    expect(forcedFallback.sha256Hex).toBe(syncDigest.sha256Hex);
    expect(forcedFallback.engine).toBe("pure-ts-fips180-4");
    expect(forcedFallback.fallback64Hex).toBe(syncDigest.fallback64Hex);
    expect(forcedFallback.fallback64Hex).toMatch(/^[0-9a-f]{16}$/);

    const asyncPkg = await packageWalTimelapseHumanAuthorshipAsync({
      walStream: scenario.walStream,
      forceFallbackHash: true,
    });
    expect(asyncPkg.manifest.hashEngine).toBe("pure-ts-fips180-4");
    expect(verifyAuthorshipHashChain(asyncPkg.manifest).valid).toBe(true);
  });

  it("해시 체인 변조를 즉시 탐지하고 AI 보조 비율이 높으면 ai-heavy로 분류한다", () => {
    const scenario = createSampleOpfsWalRecoveryScenario();
    const aiHeavyStrokes: BrushStrokeTelemetryEvent[] = [0, 1, 2, 3].map((idx) => ({
      strokeId: `ai-stroke-${String(idx)}`,
      layerId: "layer-ai-fill",
      timestampMs: 1764300001000 + idx * 500,
      durationMs: 80,
      source: "ai-assist",
      samples: [
        { x: 0, y: 0, pressure: 0.5, timestampMs: 1764300001000 + idx * 500 },
        { x: 20, y: 0, pressure: 0.5, timestampMs: 1764300001050 + idx * 500 },
      ],
    }));

    const pkg = packageWalTimelapseHumanAuthorship({
      walStream: scenario.walStream,
      strokeTelemetry: aiHeavyStrokes,
      aiLayerIds: ["layer-ai-fill", "layer-ink"],
    });
    expect(pkg.metrics.classification).toBe("ai-heavy");
    expect(pkg.metrics.pressureEntropyBits).toBe(0);
    expect(pkg.metrics.aiAssistedLayerRatio).toBe(1);

    const tamperedManifest = {
      ...pkg.manifest,
      chainLinks: pkg.manifest.chainLinks.map((link, idx) =>
        idx === 0 ? { ...link, linkHashHex: "0".repeat(64) } : link,
      ),
    };
    const tamperedCheck = verifyAuthorshipHashChain(tamperedManifest);
    expect(tamperedCheck.valid).toBe(false);
    expect(tamperedCheck.failureReasonKo).toContain("변조");
  });
});

describe("2) 다회차 연속성 가디언 브리지 (Wave 123 · 139 · 102 실연동)", () => {
  function buildBaseSeriesInput(): CrossEpisodeContinuityInput {
    return {
      seriesId: "seoul-noir",
      seriesTitleKo: "서울 누아르",
      currentEpisodeNumber: 3,
      characters: [
        {
          characterId: "seo-jin",
          nameKo: "서진",
          birthYear: 2000,
          birthMonth: 5,
          birthDay: 10,
          initialLocationId: "seoul",
          wardrobePresets: [
            {
              characterId: "seo-jin",
              characterNameKo: "서진",
              outfitId: "trench",
              outfitLabelKo: "다크 트렌치",
              slots: [
                {
                  slotId: "coat",
                  category: "outerwear",
                  labelKo: "다크 네이비 코트",
                  required: true,
                  canonicalSrgb: [36, 48, 72],
                  maxAllowedOklabDeltaE: 0.06,
                  importance: "signature",
                },
              ],
            },
          ],
          facialMarks: [
            {
              markId: "right-brow-scar",
              labelKo: "오른쪽 눈썹 흉터",
              kind: "scar",
              side: "right",
              permanent: true,
            },
          ],
          signatureProps: [
            {
              propId: "silver-watch",
              labelKo: "은장 손목시계",
              handedness: "left",
              required: true,
              canonicalSrgb: [190, 195, 204],
            },
          ],
        },
      ],
      episodes: [
        {
          episodeNumber: 1,
          episodeId: "EP-01",
          titleKo: "1화 빗속의 단서",
          worldDateIso: "2026-06-01",
          locationId: "seoul",
          depictedSeason: "summer",
          sceneColorTemperatureKelvin: 3600,
          depictedAges: { "seo-jin": 26 },
          cuts: [
            {
              cutId: "cut-01",
              cutIndex: 1,
              characterId: "seo-jin",
              events: [{ kind: "damage-torn", characterId: "seo-jin", slotId: "coat" }],
              slots: [
                { slotId: "coat", present: true, condition: "damage-torn", observedSrgb: [38, 50, 74] },
                { slotId: "right-brow-scar", present: true, observedHandedness: "right" },
                { slotId: "silver-watch", present: true, observedHandedness: "left", observedSrgb: [188, 194, 202] },
              ],
            },
          ],
        },
        {
          episodeNumber: 2,
          episodeId: "EP-02",
          titleKo: "2화 이어지는 추격",
          worldDateIso: "2026-06-01",
          locationId: "seoul",
          depictedSeason: "summer",
          sceneColorTemperatureKelvin: 3800,
          continuesPreviousEpisodeScene: true,
          depictedAges: { "seo-jin": 26 },
          cuts: [
            {
              cutId: "cut-01",
              cutIndex: 1,
              characterId: "seo-jin",
              slots: [
                { slotId: "coat", present: true, condition: "damage-torn", observedSrgb: [37, 49, 73] },
                { slotId: "right-brow-scar", present: true, observedHandedness: "right" },
                { slotId: "silver-watch", present: true, observedHandedness: "left", observedSrgb: [192, 196, 204] },
              ],
            },
          ],
        },
      ],
    };
  }

  it("일관된 다회차 원고는 pass 판정과 결정적 보고서 해시를 반환한다", () => {
    const input = buildBaseSeriesInput();
    const reportA = auditCrossEpisodeContinuity(input);
    const reportB = auditCrossEpisodeContinuity(input);

    expect(reportA.verdict).toBe("pass");
    expect(reportA.criticalCount).toBe(0);
    expect(reportA.warningCount).toBe(0);
    expect(reportA.reportSha256Hex).toBe(reportB.reportSha256Hex);
    expect(kelvinToApproximateSrgb(3200)[0]).toBeGreaterThan(kelvinToApproximateSrgb(3200)[2]);
  });

  it("흉터 좌우 반전·손상 미설명 복구·색상 이탈·나이/계절 모순·색온도 급변을 정확히 적발하고 수정안을 제시한다", () => {
    const base = buildBaseSeriesInput();
    const brokenInput: CrossEpisodeContinuityInput = {
      ...base,
      episodes: [
        base.episodes[0],
        {
          ...base.episodes[1],
          depictedSeason: "winter", // 6월인데 겨울 묘사 (Wave 139)
          depictedAges: { "seo-jin": 21 }, // 실제 26세인데 21세 오기 (Wave 139)
          sceneColorTemperatureKelvin: 7400, // 3600K -> 7400K 연속 씬 3800K 급변
          colorScriptScenes: [
            {
              sceneId: "ep2-sc1",
              titleKo: "저대비 말풍선 장면",
              emotionArc: "climax",
              moodPreset: "neon-rain-midnight",
              baseSwatches: [
                { swatchId: "bg", labelKo: "배경", role: "background", srgb: { r: 30, g: 38, b: 64 } },
                { swatchId: "skin", labelKo: "피부", role: "skin", srgb: { r: 232, g: 194, b: 170 } },
              ],
              balloonTextSrgb: { r: 190, g: 192, b: 196 },
              balloonBgSrgb: { r: 215, g: 218, b: 222 }, // 의도적 저대비 (< 4.5:1)
            },
          ],
          cuts: [
            {
              cutId: "cut-01",
              cutIndex: 1,
              characterId: "seo-jin",
              slots: [
                // 1화에서 찢어진 코트가 설명 없이 intact + 색까지 빨갛게 변함 (Wave 123)
                { slotId: "coat", present: true, condition: "intact", observedSrgb: [210, 42, 42] },
                // 오른쪽 눈썹 흉터가 왼쪽으로 좌우 반전 (Wave 123)
                { slotId: "right-brow-scar", present: true, observedHandedness: "left" },
                // 필수 소품 시계 누락 (Wave 123)
                { slotId: "silver-watch", present: false },
              ],
            },
          ],
        },
      ],
    };

    const report = auditCrossEpisodeContinuity(brokenInput);
    expect(report.verdict).toBe("block");
    expect(report.criticalCount).toBeGreaterThanOrEqual(5);

    const codes = new Set(report.issues.map((i) => i.code));
    expect(codes.has("spontaneous-damage-healing")).toBe(true);
    expect(codes.has("accessory-handedness-flip")).toBe(true);
    expect(codes.has("missing-signature-prop")).toBe(true);
    expect(codes.has("palette-color-drift")).toBe(true);
    expect(codes.has("character-age-mismatch")).toBe(true);
    expect(codes.has("season-calendar-contradiction")).toBe(true);
    expect(codes.has("scene-color-temperature-jump")).toBe(true);
    expect(codes.has("color-script-balloon-contrast")).toBe(true);
    expect(report.issues.every((item) => item.suggestedFixKo.length > 0)).toBe(true);
  });
});

describe("3) 단행본·굿즈 통합 CMYK 300%/320% · 600DPI 번들러 (Wave 85 · 127 · 162 실연동)", () => {
  it("단행본·아크릴 스탠드·포토카드·엽서 4종 규격 매니페스트와 책등/크립/세선 검수를 수행한다", () => {
    const safeColor = makeSolidRgba(180, 165, 152);
    const ink600 = createSampleHairlineInkScenario({ dpi: 600 }).grayscale;

    const bookRes = bundlePrintGoodsWithPreflight({
      workSlug: "seoul-noir-vol1",
      workTitleKo: "서울 누아르 단행본 1권",
      targetKind: "tankobon-book",
      bleedMm: 3,
      artworkDpi: 300,
      maxTotalInkLimitPercent: 320,
      colorArtworkRgba: safeColor,
      monochromeInkPlate: ink600,
      bookOptions: { rawPageCount: 200, bindingMethod: "perfect-bound-pur" },
      rightsBomAssets: [
        {
          assetId: "cover-art",
          assetName: "1권 표지 원화",
          assetKind: "character-art",
          licenseStatus: "verified-commercial",
          licenseHolder: "작가 본인",
          commercialMerchAllowed: true,
        },
      ],
    });
    expect(bookRes.releaseApproved).toBe(true);
    expect(bookRes.specification.maxTotalInkLimitPercent).toBe(320);
    expect(bookRes.specification.bleedMm).toBe(3);
    expect(bookRes.specification.estimatedSpineWidthMm).toBeGreaterThan(10);
    expect(bookRes.bookImpositionPlan?.paddedPageCount).toBe(208);
    expect(bookRes.monochromeInkOutput?.comparison.parallelStrandsPreserved).toBe(true);
    expect(bookRes.specification.namingConvention.coverWithSpineFilename).toContain("spine-");

    const standeeRes = bundlePrintGoodsWithPreflight({
      workSlug: "seoul-noir-standee",
      workTitleKo: "서진 아크릴 스탠드",
      targetKind: "acrylic-standee",
      colorArtworkRgba: safeColor,
    });
    expect(standeeRes.releaseApproved).toBe(true);
    expect(standeeRes.specification.requiresWhiteUnderbase).toBe(true);
    expect(standeeRes.standeeTabGeometry?.widthMm).toBe(28);
    expect(standeeRes.specification.namingConvention.cutContourSvgFilename).toContain("cutcontour");

    const photocardRes = bundlePrintGoodsWithPreflight({
      workSlug: "seoul-noir-pc",
      workTitleKo: "서진 홀로그램 포토카드",
      targetKind: "photocard",
      colorArtworkRgba: safeColor,
    });
    expect(photocardRes.releaseApproved).toBe(true);
    expect(photocardRes.photocardGeometry?.trimWidthMm).toBe(55);
    expect(photocardRes.photocardGeometry?.trimHeightMm).toBe(85);

    const postcardRes = bundlePrintGoodsWithPreflight({
      workSlug: "seoul-noir-card",
      workTitleKo: "옥상 일러스트 엽서",
      targetKind: "postcard",
      colorArtworkRgba: safeColor,
    });
    expect(postcardRes.releaseApproved).toBe(true);
    expect(postcardRes.specification.trimWidthMm).toBe(100);
    expect(postcardRes.specification.trimHeightMm).toBe(148);
  });

  it("도련 3mm 미달, 해상도 미달, 비면허 Rights BOM, 책등 먹힘 시 즉시 block 판정한다", () => {
    const heavyInkRgba = makeSolidRgba(0, 0, 0);
    const lowDpiInk = createSampleHairlineInkScenario({ dpi: 300 }).grayscale;

    const blocked = bundlePrintGoodsWithPreflight({
      workSlug: "blocked-book",
      workTitleKo: "차단 검수 단행본",
      targetKind: "tankobon-book",
      bleedMm: 1.5,
      artworkDpi: 150,
      maxTotalInkLimitPercent: 300,
      colorArtworkRgba: heavyInkRgba,
      monochromeInkPlate: lowDpiInk,
      bookOptions: {
        rawPageCount: 32,
        bindingMethod: "perfect-bound-pur",
        pages: [
          {
            pageNumber: 1,
            hasFullBleedArt: true,
            bleedMm: 1.5,
            importantBoxes: [
              {
                id: "face-in-gutter",
                kind: "character-face",
                label: "주인공 얼굴",
                xMm: 1.0, // 좌철 홀수 페이지의 왼쪽 책등 금지대(8mm) 침범
                yMm: 60,
                widthMm: 30,
                heightMm: 30,
              },
            ],
          },
        ],
      },
      rightsBomAssets: [
        {
          assetId: "font-editorial",
          assetName: "비상업 전용 폰트",
          assetKind: "font",
          licenseStatus: "editorial-only",
          licenseHolder: "외부 폰트사",
          commercialMerchAllowed: false,
        },
      ],
    });

    expect(blocked.verdict).toBe("block");
    expect(blocked.releaseApproved).toBe(false);
    expect(blocked.blockingReasonsKo.length).toBeGreaterThanOrEqual(4);
    expect(blocked.checks.some((c) => c.checkId === "spec-bleed-min-3mm" && c.status === "block")).toBe(true);
    expect(blocked.checks.some((c) => c.checkId === "wave85-rights-bom" && c.status === "block")).toBe(true);
    expect(blocked.checks.some((c) => c.checkId === "wave127-book-safety" && c.status === "block")).toBe(true);
    expect(blocked.checks.some((c) => c.checkId === "wave162-ink-dpi" && c.status === "block")).toBe(true);
  });
});

describe("5) 차세대 제작 팩 통합 자가 점검 (`runNextgenProductionPackSelfCheck`)", () => {
  it("4개 서브시스템 자가 점검이 결정적으로 전체 통과한다", () => {
    const first = runNextgenProductionPackSelfCheck();
    const second = runNextgenProductionPackSelfCheck();

    expect(first.healthy).toBe(true);
    expect(first.passedCount).toBe(4);
    expect(first.totalCount).toBe(4);
    expect(first.selfCheckSha256Hex).toBe(second.selfCheckSha256Hex);
  });
});
