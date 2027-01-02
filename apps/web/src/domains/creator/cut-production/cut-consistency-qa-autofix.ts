import {
  assertCutRgbaBuffer,
  clamp01,
  CUT_LIGHTING_MOODS,
  parseHexRgb,
  type CutLightingMood,
  type CutProductionLayer,
  type CutRgb,
  type CutRgbaBuffer,
  type CutServerAiResult,
} from "./cut-production-types";

import type { CutRect } from "../auto-bg-crowd/auto-bg-crowd-crowd-layer";
import type { SerialExtractedAssetPack } from "../serial-asset-automation/serial-asset-automation-types";
import type { StudioServerAiCompletion, StudioServerAiResult } from "../workspace/server-ai-client";

export interface CutConsistencyIssue {
  readonly code: "palette-drift" | "line-weight-drift" | "contrast-drift" | "bubble-clearance";
  readonly severity: "ok" | "warn";
  readonly messageKo: string;
}

export interface CutConsistencyAuditInput {
  readonly lockedDna: SerialExtractedAssetPack | null;
  readonly baseColorLayer: CutProductionLayer;
  readonly lineartLayer: CutProductionLayer;
  readonly currentLineWidth: number;
  readonly currentMood: CutLightingMood;
  readonly speechBubbleBoxes?: readonly CutRect[];
}

export interface CutConsistencyAuditResult {
  readonly score: number;
  readonly paletteScore: number;
  readonly lineScore: number;
  readonly contrastScore: number;
  readonly clearanceScore: number;
  readonly issues: readonly CutConsistencyIssue[];
  readonly recommendedLineWidth: number;
  readonly recommendedMood: CutLightingMood;
  readonly recommendedCrowdDensity: "none" | "sparse" | "medium" | "bustling";
  readonly summaryKo: string;
}

function rgbDistance(a: CutRgb, b: CutRgb): number {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b) / 441.67;
}

function measureBufferStats(buf: CutRgbaBuffer): {
  readonly avgLum: number;
  readonly rmsContrast: number;
  readonly inkRatio: number;
  readonly samples: readonly CutRgb[];
} {
  assertCutRgbaBuffer(buf);
  const step = Math.max(1, Math.floor((buf.width * buf.height) / 600));
  const samples: CutRgb[] = [];
  let sumLum = 0;
  let ink = 0;
  let count = 0;
  for (let p = 0; p < buf.width * buf.height; p += step) {
    const i = p * 4;
    const a = buf.data[i + 3] ?? 0;
    if (a <= 20) continue;
    const r = buf.data[i] ?? 0;
    const g = buf.data[i + 1] ?? 0;
    const b = buf.data[i + 2] ?? 0;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    sumLum += lum;
    if (lum < 0.25 && a > 120) ink += 1;
    samples.push({ r, g, b });
    count += 1;
  }
  if (count === 0) return { avgLum: 0.5, rmsContrast: 0, inkRatio: 0, samples: [] };
  const avgLum = sumLum / count;
  let variance = 0;
  for (const s of samples) {
    const lum = (0.299 * s.r + 0.587 * s.g + 0.114 * s.b) / 255;
    const d = lum - avgLum;
    variance += d * d;
  }
  return { avgLum, rmsContrast: Math.sqrt(variance / count), inkRatio: ink / count, samples };
}

/** 잠금된 연재 화풍 DNA 대비 생성된 컷 레이어의 일관성(0~100점)과 자동 보정안을 계산한다. */
export function auditCutConsistencyLocal(
  input: CutConsistencyAuditInput,
): CutConsistencyAuditResult {
  const baseStats = measureBufferStats(input.baseColorLayer.rgba);
  const lineStats = measureBufferStats(input.lineartLayer.rgba);
  const issues: CutConsistencyIssue[] = [];
  const targetPalette = input.lockedDna?.paletteHexes.length
    ? input.lockedDna.paletteHexes.map((hex) => parseHexRgb(hex))
    : [parseHexRgb("#2E2A38"), parseHexRgb("#F6D8C6"), parseHexRgb("#3E5D82")];

  let paletteScore = 88;
  if (baseStats.samples.length > 0 && targetPalette.length > 0) {
    let totalMinDist = 0;
    for (const s of baseStats.samples) {
      let best = 1;
      for (const p of targetPalette) {
        best = Math.min(best, rgbDistance(s, p));
      }
      totalMinDist += best;
    }
    paletteScore = Math.round(clamp01(1 - (totalMinDist / baseStats.samples.length) * 1.65) * 100);
  }
  if (paletteScore < 65) {
    issues.push({
      code: "palette-drift",
      severity: "warn",
      messageKo: "잠금한 연재 대표 팔레트와 밑색 색감이 다소 어긋났어요.",
    });
  }

  const currentLineWidth = Number.isFinite(input.currentLineWidth) ? input.currentLineWidth : 1.5;
  const rawTargetLineWidth = input.lockedDna?.cutDirectingPayload.recommendedBrushWidthPx;
  const targetLineWidth = typeof rawTargetLineWidth === "number" && Number.isFinite(rawTargetLineWidth)
    ? rawTargetLineWidth
    : currentLineWidth;
  const lineDiff = Math.abs(currentLineWidth - targetLineWidth);
  const lineScore = lineStats.inkRatio <= 0.002
    ? 40
    : Math.round(clamp01(1 - lineDiff / 4) * 100);
  if (lineScore < 70) {
    issues.push({
      code: "line-weight-drift",
      severity: "warn",
      messageKo: `선 굵기를 ${targetLineWidth.toFixed(1)}px 근처로 맞추면 연재 톤과 더 잘 어울려요.`,
    });
  }

  const rawTargetContrast = input.lockedDna?.styleDna.rmsContrast;
  const targetContrast = typeof rawTargetContrast === "number" && Number.isFinite(rawTargetContrast)
    ? rawTargetContrast
    : 0.22;
  const contrastScore = Math.round(clamp01(1 - Math.abs(baseStats.rmsContrast - targetContrast) * 2.2) * 100);
  if (contrastScore < 60) {
    issues.push({
      code: "contrast-drift",
      severity: "warn",
      messageKo: "명암 대비가 잠금 화풍과 차이가 커서 조명 무드 조정을 권장해요.",
    });
  }

  const bubbleCount = input.speechBubbleBoxes?.length ?? 0;
  const clearanceScore = bubbleCount === 0 ? 100 : Math.max(70, 100 - Math.max(0, bubbleCount - 4) * 4);
  if (bubbleCount >= 4) {
    issues.push({
      code: "bubble-clearance",
      severity: "warn",
      messageKo: "말풍선이 많은 컷이라 군중 밀도를 낮춰 가독성을 지키는 게 좋아요.",
    });
  }

  const score = Math.round(
    paletteScore * 0.35 + lineScore * 0.25 + contrastScore * 0.2 + clearanceScore * 0.2,
  );
  const recommendedMood: CutLightingMood = contrastScore < 65
    ? targetContrast > 0.26
      ? "dramatic-rim"
      : "neutral-day"
    : input.currentMood;
  const recommendedCrowdDensity = bubbleCount >= 4 ? "sparse" : "medium";
  return {
    score,
    paletteScore,
    lineScore,
    contrastScore,
    clearanceScore,
    issues,
    recommendedLineWidth: Number(Math.max(0.8, Math.min(4.5, targetLineWidth)).toFixed(1)),
    recommendedMood,
    recommendedCrowdDensity,
    summaryKo: issues.length === 0
      ? `화풍 일관성 ${score}점 · 바로 캔버스에 넣기 좋은 상태예요.`
      : `화풍 일관성 ${score}점 · 보정 제안 ${issues.length}건`,
  };
}

export interface CutAiVisionCritiqueResult {
  readonly summaryKo: string;
  readonly suggestions: readonly string[];
  readonly recommendedMood?: CutLightingMood;
  readonly recommendedLineWidth?: number;
  readonly provider: string;
  readonly model: string;
}

export interface CutAiVisionCritiqueDeps {
  readonly completeText?: (
    input: { readonly system: string; readonly user: string; readonly operationId: string },
    signal?: AbortSignal,
  ) => Promise<StudioServerAiResult<StudioServerAiCompletion>>;
  readonly signal?: AbortSignal;
}

function parseCritiqueJson(content: string): Omit<CutAiVisionCritiqueResult, "provider" | "model"> | null {
  const match = /\{[\s\S]*\}/u.exec(content);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]) as Record<string, unknown>;
    const summaryKo = typeof parsed.summaryKo === "string" ? parsed.summaryKo.trim() : "";
    if (!summaryKo) return null;
    const suggestions = Array.isArray(parsed.suggestions)
      ? parsed.suggestions.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 4)
      : [];
    const moodCandidate = typeof parsed.recommendedMood === "string"
      ? CUT_LIGHTING_MOODS.find((m) => m === parsed.recommendedMood)
      : undefined;
    const lineCandidate = typeof parsed.recommendedLineWidth === "number" && Number.isFinite(parsed.recommendedLineWidth)
      ? Math.max(0.8, Math.min(4.5, Number(parsed.recommendedLineWidth.toFixed(1))))
      : undefined;
    return {
      summaryKo,
      suggestions,
      ...(moodCandidate ? { recommendedMood: moodCandidate } : {}),
      ...(lineCandidate === undefined ? {} : { recommendedLineWidth: lineCandidate }),
    };
  } catch (error) {
    void error;
    return null;
  }
}

/**
 * 사용자가 명시적으로 AI 검수를 요청했을 때만 호출한다(실패 시 숨은 로컬 폴백 없음).
 */
export async function requestAiVisionCutCritique(
  input: {
    readonly audit: CutConsistencyAuditResult;
    readonly pose: string;
    readonly mood: CutLightingMood;
    readonly lockedDnaSummaryKo?: string;
    readonly operationId?: string;
  },
  deps: CutAiVisionCritiqueDeps = {},
): Promise<CutServerAiResult<CutAiVisionCritiqueResult>> {
  if (!deps.completeText) {
    return {
      ok: false,
      code: "unconfigured",
      message: "AI 검수 클라이언트가 연결되지 않았어요.",
    };
  }
  const system = "한국 웹툰 편집 감독 역할로 JSON만 반환하라. 키: summaryKo(한 문장), suggestions(문자열 배열 최대 3개), recommendedMood(neutral-day|warm-sunset|cool-night|dramatic-rim|soft-romance), recommendedLineWidth(0.8..4.5 숫자).";
  const user = JSON.stringify({
    pose: input.pose,
    mood: input.mood,
    score: input.audit.score,
    issues: input.audit.issues.map((i) => i.messageKo),
    lockedDna: input.lockedDnaSummaryKo ?? "없음",
  });
  let response: StudioServerAiResult<StudioServerAiCompletion>;
  try {
    response = await deps.completeText({
      system,
      user,
      operationId: input.operationId ?? `cut-qa-${Date.now().toString(36)}`,
    }, deps.signal);
  } catch (error) {
    return {
      ok: false,
      code: deps.signal?.aborted ? "cancelled" : "network_error",
      message: error instanceof Error && error.message.trim()
        ? error.message
        : "AI 컷 검수 요청 중 오류가 발생했어요.",
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      code: "http_error",
      message: response.error || "AI 컷 검수 요청에 실패했어요.",
    };
  }
  const parsed = parseCritiqueJson(response.data.content);
  if (!parsed) {
    return {
      ok: false,
      code: "parse_error",
      message: "AI 검수 응답 형식을 해석하지 못했어요.",
    };
  }
  return {
    ok: true,
    data: {
      ...parsed,
      provider: response.data.provider,
      model: response.data.model,
    },
  };
}
