/**
 * 스튜디오 실서비스 AI 팝오버용 동적 지연 코파일럿 · 화풍 동기화 · 어투 검사 · 배치 매크로 브리지.
 * 무거운 로컬 엔진은 정적 import 없이 `await import(...)`로 지연 연결해 스튜디오 정적 번들 예산을 지킨다.
 */
import type { OnDeviceStrokeHabitReport, OnDeviceStrokeSample, StudioDrawPageLike } from "../creator-trust/ondevice-stroke-habit-analyzer";
import type { SyntheticStylePresetId } from "../auto-style-dna-pipeline/auto-style-dna-color-extract";
import type { DialogueSpeechToneKind, DialogueToneAuditReport, DialogueToneCutInput } from "./studio-artist-style-dna";

export interface StudioPageCopilotInput {
  readonly id: string;
  readonly elements: readonly {
    readonly id: string;
    readonly type: string;
    readonly text?: unknown;
    readonly dialogue?: unknown;
    readonly mode?: unknown;
    readonly brush?: unknown;
    readonly stroke?: unknown;
    readonly points?: unknown;
    readonly pressures?: unknown;
  }[];
}

function toDrawPageLike(pages: readonly StudioPageCopilotInput[]): readonly StudioDrawPageLike[] {
  return pages.map((page) => ({
    id: page.id,
    elements: page.elements.map((el) => {
      const rec = el as Record<string, unknown>;
      return {
        id: el.id,
        type: el.type,
        mode: typeof rec.mode === "string" ? rec.mode : undefined,
        brush: typeof rec.brush === "string" ? rec.brush : undefined,
        stroke: typeof rec.stroke === "string" ? rec.stroke : undefined,
        points: Array.isArray(rec.points) ? (rec.points as readonly number[]) : undefined,
        pressures: Array.isArray(rec.pressures) ? (rec.pressures as readonly number[]) : undefined,
      };
    }),
  }));
}

export interface SignatureOklchSwatchBridge {
  readonly id: string;
  readonly cssOklch: string;
  readonly hex: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly sharePercent: number;
}

export interface CopilotHabitAndStrokeSnapshot {
  readonly sourceKind: "live-canvas" | "baseline-sample";
  readonly sampleStrokeCount: number;
  readonly swatches: readonly SignatureOklchSwatchBridge[];
  readonly nextBrush: {
    readonly brushId: string;
    readonly labelKo: string;
    readonly labelEn: string;
    readonly confidencePercent: number;
    readonly rationaleKo: string;
    readonly rationaleEn: string;
  } | null;
  readonly jitter: {
    readonly jitterIndex: number;
    readonly stabilityTier: "steady" | "moderate-tremor" | "high-tremor";
    readonly recommendedStabilizationLevel: number;
    readonly recommendedStabilizationWindowPx: number;
  };
  readonly pressure: {
    readonly touchStyle: "feather-touch" | "balanced" | "heavy-handed";
    readonly recommendedPressureGamma: number;
  };
  readonly topMacro: {
    readonly macroId: string;
    readonly titleKo: string;
    readonly titleEn: string;
    readonly clicksSaved: number;
  } | null;
  readonly suggestionsKo: readonly string[];
}

export interface StyleDnaSyncBridgeSnapshot {
  readonly preset: SyntheticStylePresetId;
  readonly beforePaletteDeltaE: number;
  readonly afterPaletteDeltaE: number;
  readonly deltaEReduction: number;
  readonly scoreImprovement: number;
  readonly alertCountBefore: number;
  readonly alertCountAfter: number;
  readonly summaryKo: string;
  readonly summaryEn: string;
}

export interface EpisodeMacroExecutionBridgeResult {
  readonly macroNameKo: string;
  readonly status: string;
  readonly totalCuts: number;
  readonly appliedCount: number;
  readonly skippedCount: number;
  readonly failedCount: number;
  readonly rolledBack: boolean;
  readonly summaryKo: string;
  readonly summaryEn: string;
}

function toHexByte(linearChannel: number): string {
  const gamma = linearChannel <= 0.0031308 ? 12.92 * linearChannel : 1.055 * Math.pow(linearChannel, 1 / 2.4) - 0.055;
  const clamped = gamma < 0 ? 0 : gamma > 1 ? 1 : gamma;
  return Math.round(clamped * 255).toString(16).padStart(2, "0");
}

export function oklchToHex(
  color: { readonly l: number; readonly c: number; readonly h: number } | { readonly L: number; readonly C: number; readonly H: number },
): string {
  const lightness = "l" in color ? color.l : color.L;
  const chroma = "c" in color ? color.c : color.C;
  const hue = "h" in color ? color.h : color.H;
  const rad = ((Number.isFinite(hue) ? hue : 0) * Math.PI) / 180;
  const a = (Number.isFinite(chroma) ? chroma : 0) * Math.cos(rad);
  const b = (Number.isFinite(chroma) ? chroma : 0) * Math.sin(rad);
  const L0 = Number.isFinite(lightness) ? lightness : 0.5;
  const l_ = L0 + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L0 - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L0 - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(bl)}`;
}

function buildBaselineSyntheticStrokes(): readonly OnDeviceStrokeSample[] {
  return Object.freeze([{
    strokeId: "baseline-line-1", brushId: "g-pen", colorHex: "#1c2438", startedAtMs: 1_000, endedAtMs: 1_480,
    points: [
      { x: 10, y: 20, pressure: 0.42, tMs: 1_000 }, { x: 28, y: 27, pressure: 0.56, tMs: 1_120 },
      { x: 48, y: 21, pressure: 0.62, tMs: 1_240 }, { x: 68, y: 31, pressure: 0.54, tMs: 1_360 },
      { x: 92, y: 28, pressure: 0.44, tMs: 1_480 },
    ],
  }]);
}

export function extractDialogueInputsFromPages(
  pages: readonly StudioPageCopilotInput[],
  manualLines?: string,
): readonly DialogueToneCutInput[] {
  const cleanManual = (manualLines ?? "").split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
  if (cleanManual.length > 0) {
    return cleanManual.map((dialogue, index) => ({ cutId: `manual-${index + 1}`, cutIndex: index + 1, dialogue }));
  }
  const fromPages: DialogueToneCutInput[] = [];
  pages.forEach((page, pageIdx) => {
    for (const el of page.elements) {
      const rec = el as Record<string, unknown>;
      const content = typeof rec.text === "string" ? rec.text : typeof rec.dialogue === "string" ? rec.dialogue : "";
      if (content.trim().length > 0) {
        fromPages.push({ cutId: el.id || `${page.id}-${fromPages.length + 1}`, cutIndex: pageIdx + 1, dialogue: content.trim() });
      }
    }
  });
  return fromPages;
}

export async function runCreatorHabitAndStrokeCopilot(options: {
  readonly pages: readonly StudioPageCopilotInput[];
  readonly currentBrushId?: string;
}): Promise<CopilotHabitAndStrokeSnapshot> {
  const [habitMod, strokeMod] = await Promise.all([
    import("../local-creator-copilot/local-habit-learner"),
    import("../creator-trust/ondevice-stroke-habit-analyzer"),
  ]);
  const liveStrokes = strokeMod.extractStrokeSamplesFromPages(toDrawPageLike(options.pages));
  const hasLive = liveStrokes.length > 0;
  const strokeReport: OnDeviceStrokeHabitReport = strokeMod.analyzeOnDeviceStrokeHabits({
    sessionId: "studio-popover-live",
    strokes: hasLive ? liveStrokes : buildBaselineSyntheticStrokes(),
  });
  const habitState = habitMod.buildSampleLocalHabitState();
  const insights = habitMod.generateLocalCopilotInsights(habitState, {
    currentBrushId: options.currentBrushId ?? strokeReport.brushAndColorProfile.primaryBrushId ?? "g-pen",
    paletteSize: 5,
  });
  const topMacro = insights.macros[0] ?? null;
  return {
    sourceKind: hasLive ? "live-canvas" : "baseline-sample",
    sampleStrokeCount: liveStrokes.length,
    swatches: insights.signaturePalette.swatches.map((swatch) => ({
      id: swatch.id,
      cssOklch: swatch.cssOklch,
      hex: oklchToHex(swatch.oklch),
      labelKo: swatch.labelKo,
      labelEn: swatch.labelEn,
      sharePercent: swatch.sharePercent,
    })),
    nextBrush: insights.nextBrush
      ? {
          brushId: insights.nextBrush.recommendedBrush.id,
          labelKo: insights.nextBrush.recommendedBrush.labelKo,
          labelEn: insights.nextBrush.recommendedBrush.labelEn,
          confidencePercent: insights.nextBrush.evidence.confidencePercent,
          rationaleKo: insights.nextBrush.evidence.rationaleKo,
          rationaleEn: insights.nextBrush.evidence.rationaleEn,
        }
      : null,
    jitter: {
      jitterIndex: strokeReport.jitterProfile.jitterIndex,
      stabilityTier: strokeReport.jitterProfile.stabilityTier,
      recommendedStabilizationLevel: strokeReport.jitterProfile.recommendedStabilizationLevel,
      recommendedStabilizationWindowPx: strokeReport.jitterProfile.recommendedStabilizationWindowPx,
    },
    pressure: {
      touchStyle: strokeReport.pressureProfile.touchStyle,
      recommendedPressureGamma: strokeReport.pressureProfile.recommendedPressureGamma,
    },
    topMacro: topMacro
      ? { macroId: topMacro.macroId, titleKo: topMacro.titleKo, titleEn: topMacro.titleEn, clicksSaved: topMacro.estimatedClicksSavedPerRun }
      : null,
    suggestionsKo: strokeReport.workRhythmSuggestionsKo,
  };
}

export async function runStyleDnaDriftAndHarmonize(options?: {
  readonly preset?: SyntheticStylePresetId;
  readonly strength?: number;
}): Promise<StyleDnaSyncBridgeSnapshot> {
  const [dnaLibMod, colorMod] = await Promise.all([
    import("../auto-style-dna-pipeline/auto-style-dna-library"),
    import("../auto-style-dna-pipeline/auto-style-dna-color-extract"),
  ]);
  const preset = options?.preset ?? "cool-noir-atelier";
  const library = new dnaLibMod.LocalStyleDnaLibrary();
  const dna = library.ingestCompletedFrame("studio-active-series", colorMod.createSyntheticStyleFrame({ frameId: "master-ref", preset, variant: "master" })).profile;
  const drifted = colorMod.createSyntheticStyleFrame({ frameId: "cut-candidate", preset, variant: "drifted" });
  const harmonized = dnaLibMod.autoHarmonizeFrameToStyleDna(dna, drifted, { strength: options?.strength ?? 0.9 });
  const beforeDe = Number(harmonized.beforeDrift.paletteDeltaE.toFixed(1));
  const afterDe = Number(harmonized.afterDrift.paletteDeltaE.toFixed(1));
  return {
    preset,
    beforePaletteDeltaE: beforeDe,
    afterPaletteDeltaE: afterDe,
    deltaEReduction: Number(harmonized.deltaEReduction.toFixed(1)),
    scoreImprovement: Number(harmonized.scoreImprovement.toFixed(1)),
    alertCountBefore: harmonized.beforeDrift.alerts.length,
    alertCountAfter: harmonized.afterDrift.alerts.length,
    summaryKo: `ΔE ${beforeDe} → ${afterDe} 보정 완료 (${harmonized.beforeDrift.alerts.length}건 경고 → ${harmonized.afterDrift.alerts.length}건)`,
    summaryEn: `Color drift ΔE ${beforeDe} → ${afterDe} harmonized (${harmonized.beforeDrift.alerts.length} alerts → ${harmonized.afterDrift.alerts.length})`,
  };
}

export async function runEpisodeConditionalMacro(options: {
  readonly blurOnlyOn3dCuts: boolean;
  readonly excludeSilentCutsForTone: boolean;
  readonly includeLineTintAllCuts?: boolean;
  readonly totalCuts?: number;
}): Promise<EpisodeMacroExecutionBridgeResult> {
  const macroMod = await import("../batch-macro-automation/conditional-episode-batch-macro");
  const macro = macroMod.buildConditionalBatchMacro({
    blurOnlyOn3dCuts: options.blurOnlyOn3dCuts,
    excludeSilentCutsForTone: options.excludeSilentCutsForTone,
    includeLineTintAllCuts: options.includeLineTintAllCuts ?? true,
  });
  const cuts = macroMod.createBatchMacroCutsFromStoryboard([], options.totalCuts ?? 24);
  const report = macroMod.executeEpisodeBatchMacro({ cuts, macro, commitPolicy: "isolate-failures" });
  return {
    macroNameKo: report.macroNameKo,
    status: report.status,
    totalCuts: report.totalCuts,
    appliedCount: report.appliedCount,
    skippedCount: report.skippedCount,
    failedCount: report.failedCount,
    rolledBack: report.rolledBack,
    summaryKo: `${report.totalCuts}컷 중 ${report.appliedCount}컷 적용 · ${report.skippedCount}컷 조건 스킵`,
    summaryEn: `Applied ${report.appliedCount}/${report.totalCuts} cuts (${report.skippedCount} conditionally skipped)`,
  };
}

export async function runDialogueSpeechToneCheck(options: {
  readonly pages?: readonly StudioPageCopilotInput[];
  readonly manualLines?: string;
  readonly preferredTone?: DialogueSpeechToneKind | "auto";
}): Promise<DialogueToneAuditReport> {
  const dnaMod = await import("./studio-artist-style-dna");
  const extracted = extractDialogueInputsFromPages(options.pages ?? [], options.manualLines);
  const fallbackInputs: readonly DialogueToneCutInput[] = extracted.length > 0
    ? extracted
    : [
        { cutId: "sample-1", cutIndex: 1, dialogue: "어제 약속 잊은 건 아니지?" },
        { cutId: "sample-2", cutIndex: 2, dialogue: "당연히 기억하죠!" },
        { cutId: "sample-3", cutIndex: 3, dialogue: "그럼 지금 바로 출발하자." },
      ];
  return dnaMod.auditDialogueSpeechToneConsistency(fallbackInputs, options.preferredTone ?? "auto");
}
