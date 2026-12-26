/**
 * 색채 접근성·안료 혼색·인쇄 망점·스크롤 호흡 심층 점검 지연 번들 헬퍼.
 * - 단일 동적 청크로 색채·호흡·모바일 가독성·세로 리듬 진단 모듈 7종을 묶어 로드한다.
 */
import * as spectralMix from "../wasm64/lufs-mastering-kubelka-homography";
import * as cadenceWarmth from "../wasm64/oklch-color-script-hangul-bm25";
import * as cvdSolver from "../wasm64/cvd-palette-impasto-raking-light";
import * as mobileReadability from "../wasm64/cvd-mobile-readability-oracle";
import * as dotProof from "../wasm64/subpixel-halftone-color-proof";
import * as scrollRhythm from "../wasm64/scroll-pacing-eye-flow";
import * as verticalScrollRhythm from "../wasm64/vertical-scroll-panel-rhythm-optimizer";

export interface ColorPacingDeepCheckInput {
  readonly colorA: { readonly r: number; readonly g: number; readonly b: number };
  readonly colorB: { readonly r: number; readonly g: number; readonly b: number };
  readonly actIds: readonly string[];
}

export interface ColorPacingDeepCheckResult {
  readonly confusionPairCount: number;
  readonly mixedSrgb: readonly [number, number, number];
  readonly warmth: number;
  readonly platePct: number;
  readonly totalEstimatedReadTimeSec: number;
  readonly mobileWorstCvdDeltaE: number;
  readonly outdoorWcagRatio: number;
  readonly spoilerLeakCount: number;
  readonly scrollPacingHealthScore: number;
}

export function runColorPacingDeepCheck(
  input: ColorPacingDeepCheckInput,
): ColorPacingDeepCheckResult {
  const colA = {
    r: Math.round(input.colorA.r * 255),
    g: Math.round(input.colorA.g * 255),
    b: Math.round(input.colorA.b * 255),
  };
  const colB = {
    r: Math.round(input.colorB.r * 255),
    g: Math.round(input.colorB.g * 255),
    b: Math.round(input.colorB.b * 255),
  };
  const solved = cvdSolver.solveOklchDaltonizedPalette(
    [
      { id: "a", labelKo: "주색", role: "faction", srgb: colA },
      { id: "b", labelKo: "보조색", role: "balloon", srgb: colB },
    ],
    { minDistinguishableDeltaE: 0.09 },
  );
  const mix = spectralMix.mixKubelkaMunkSpectralPigments([
    { srgb: [colA.r, colA.g, colA.b], concentration: 0.5 },
    { srgb: [colB.r, colB.g, colB.b], concentration: 0.5 },
  ]);
  const warmth = cadenceWarmth.computePerceptualWarmth(cadenceWarmth.srgbToOklab(colA));
  const plate = dotProof.compensateDotGainForPlate(
    0.5,
    dotProof.PAPER_DOT_GAIN_PROFILES["uncoated-comic-80g"],
  );
  const rhythm = scrollRhythm.analyzeScrollTensionRhythm({
    episodeId: "color-lab-diag",
    genre: "romance",
    cuts: input.actIds.map((actId, idx) => ({
      cutId: actId,
      heightPx: 540,
      gutterAfterPx: 140,
      dialogueCharCount: 20 + idx * 4,
      balloonCount: 1,
      role: "dialogue",
    })),
  });
  const cvdSeparation = mobileReadability.computeCvdSeparationSnapshot(colA, colB);
  const outdoorWcagRatio = mobileReadability.computeOutdoorWcagRatio(
    colA,
    colB,
    mobileReadability.DEFAULT_OUTDOOR_GLARE_VEIL,
    1,
  );
  const verticalLayout = verticalScrollRhythm.optimizeVerticalScrollPanelLayout(
    input.actIds.map((actId, idx) => ({
      cutId: actId,
      beatKind: idx === input.actIds.length - 1 ? "cliffhanger-end" : "dialogue-volley",
      dialogueCharCount: 20 + idx * 4,
      speechBubbleCount: 1,
    })),
    { episodeId: "color-lab-diag" },
  );
  const verticalAudit = verticalScrollRhythm.auditVerticalScrollPacingRhythm(verticalLayout);
  return {
    confusionPairCount: solved.afterAudit.confusionPairs.length,
    mixedSrgb: [mix.srgb[0], mix.srgb[1], mix.srgb[2]],
    warmth,
    platePct: Math.round(plate * 100),
    totalEstimatedReadTimeSec: rhythm.totalEstimatedReadTimeSec,
    mobileWorstCvdDeltaE: cvdSeparation.worstCoreCvdDeltaE,
    outdoorWcagRatio,
    spoilerLeakCount: verticalAudit.spoilerLeaks.length,
    scrollPacingHealthScore: verticalAudit.pacingHealthScore,
  };
}
