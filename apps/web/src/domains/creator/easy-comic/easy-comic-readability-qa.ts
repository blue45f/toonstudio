/**
 * 쉬운 웹툰 제작실 컷 가독성 사전 점검 엔진.
 *
 * - ₩0 로컬 결정론 점검: 말풍선·얼굴·효과음 가림, 시선 흐름(역행·꼬리 교차),
 *   한국어 문장부호·연속 공백·따옴표 짝 오탈자, 9:16 중앙 크롭 안전선(폭 31.640625%),
 *   모바일 글자 크기·대비를 구조화된 리뷰 핀(`EasyComicQaPin`)과 자동 좌표 보정으로 반환한다.
 * - Gemini 비전 심화 점검: `gemini-native-client`로 엄격한 `responseSchema`를 전송해
 *   활성 컷 또는 업로드한 PNG/WebP/JPEG 컷 이미지를 분석한다(무료 한도·유료 BYOK fail-closed).
 */

import { getFreeAiRuntimeBudgetSnapshot } from "@/shared/ai/free-ai-runtime-budget";
import {
  buildGeminiNativeEndpoint, callGeminiNativeGenerateContent, compressImageFileForGeminiVision,
  isGeminiNativeBaseUrl, redactGeminiSecret,
  type GeminiContentPart, type GeminiInlineMimeType, type GeminiResponseSchema,
} from "@/shared/ai/gemini-native-client";
import { getUserAiSnapshot } from "@/shared/ai/user-ai-store";
import { userAiConnectionApiKeys, type UserAiConfiguration, type UserAiConnection } from "@/shared/ai/user-ai-types";

import {
  getEasyComicFormat, getEasyComicShotAngle,
  type EasyComicCharacter, type EasyComicFormatId, type EasyComicPanel, type EasyComicSpeakerSlot,
} from "./easy-comic-catalog";
import { computeSmartBubbleLayout, renderComicPanelSvg } from "./easy-comic-svg-renderer";

export const GEMINI_VISION_FREE_MODEL = "gemini-2.5-flash" as const;
export const GEMINI_VISION_MAX_OUTPUT_TOKENS = 320 as const;
export const GEMINI_VISION_UPLOAD_MAX_OUTPUT_TOKENS = 512 as const;
export const GEMINI_GENERATE_CONTENT_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent" as const;
export const NO_GEMINI_KEY_NOTICE_KO = "₩0 로컬 기하 점검 완료 · AI 심화는 AI 설정(/studio/ai-lab)에서 본인 무료 Gemini 키 연결 시 활성화" as const;

/** 375px 모바일 뷰포트에서 좌우 여백을 제외한 세로 스크롤 콘텐츠 기준 폭(px). */
export const MOBILE_SCROLL_CONTENT_WIDTH_PX = 360;
export const MOBILE_MIN_FONT_PX = 11.5;
export const MAX_RECOMMENDED_LINES = 3;
export const MAX_RECOMMENDED_CHARS = 42;
export const MAX_BUBBLE_AREA_RATIO = 0.28;
export const MIN_EDGE_CLEARANCE_PX = 12;

/** 16:9 가로 컷에서 9:16 세로 쇼츠 중앙 크롭 시 남는 안전 폭 비율(81 / 256 = 31.640625%). */
export const CROP_9X16_SAFE_WIDTH_PCT = 31.640625 as const;
export const CROP_9X16_LEFT_PCT = (100 - CROP_9X16_SAFE_WIDTH_PCT) / 2;
export const CROP_9X16_RIGHT_PCT = 100 - CROP_9X16_LEFT_PCT;

export type EasyComicQaPinCategory = "occlusion" | "eye-flow" | "typo" | "crop-9x16" | "contrast";
export type EasyComicQaPinSeverity = "error" | "warn" | "info";
export interface EasyComicQaPin {
  readonly id: string; readonly xPct: number; readonly yPct: number;
  readonly category: EasyComicQaPinCategory; readonly severity: EasyComicQaPinSeverity;
  readonly titleKo: string; readonly fixKo: string;
}
export interface EasyComicQaCanvasOverlay {
  readonly pins: readonly EasyComicQaPin[]; readonly activePinId: string | null; readonly showCrop9x16Guide: boolean;
}
export interface AuditComicPanelOptions { readonly checkCrop9x16?: boolean }
export interface KoreanTypoHint {
  readonly kind: "double-space" | "unclosed-quote" | "punctuation"; readonly detailKo: string; readonly fixKo: string;
}
export interface RectBox { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface CharacterFaceBox {
  readonly characterId: string; readonly slot: EasyComicSpeakerSlot; readonly bounds: RectBox; readonly areaPx: number;
}
export interface FaceOverlapReport {
  readonly characterId: string; readonly slot: EasyComicSpeakerSlot;
  readonly overlapAreaPx: number; readonly overlapRatioPct: number; readonly intersection: RectBox;
}
export type ReadabilityIssueCode =
  | "face-overlap" | "sfx-overlap" | "mobile-font-small" | "dialogue-too-long"
  | "dialogue-lines-dense" | "dialogue-truncated" | "bubble-density-high" | "edge-crowding" | "empty-dialogue"
  | "eye-flow-reversed" | "eye-flow-tail-cross" | "korean-typo" | "crop-9x16-overflow" | "contrast-low";
export interface ReadabilityIssue {
  readonly code: ReadabilityIssueCode; readonly severity: "error" | "warn";
  readonly titleKo: string; readonly detailKo: string; readonly canAutoFix: boolean;
}
export interface ReadabilityAutoFixPatch {
  readonly offsetX: number; readonly offsetY: number; readonly changed: boolean;
  readonly beforeOverlapAreaPx: number; readonly afterOverlapAreaPx: number;
  readonly resolvesCollision: boolean; readonly reasonKo: string;
}
export interface PanelReadabilityAuditResult {
  readonly panelId: string; readonly panelNumber: number; readonly formatId: EasyComicFormatId;
  readonly panelWidth: number; readonly panelHeight: number;
  readonly bubbleBounds: RectBox; readonly faceBoxes: readonly CharacterFaceBox[]; readonly sfxBounds: RectBox | null;
  readonly faceOverlaps: readonly FaceOverlapReport[];
  readonly totalFaceOverlapAreaPx: number; readonly hasFaceCollision: boolean;
  readonly sfxOverlapAreaPx: number; readonly hasSfxCollision: boolean;
  readonly charCount: number; readonly lineCount: number; readonly wrappedTruncated: boolean;
  readonly effectiveMobileFontPx: number; readonly bubbleAreaRatio: number; readonly minEdgeClearancePx: number;
  readonly eyeFlowScore: number; readonly crop9x16Safe: boolean; readonly pins: readonly EasyComicQaPin[];
  readonly issues: readonly ReadabilityIssue[]; readonly issueCount: number; readonly passed: boolean;
  readonly autoFixPatch: ReadabilityAutoFixPatch; readonly summaryKo: string;
}
export interface GeminiFreeKeyResolution {
  readonly available: boolean; readonly reason: "ready" | "no-key" | "paid-blocked" | "budget-blocked";
  readonly connectionId: string | null; readonly model: typeof GEMINI_VISION_FREE_MODEL;
  readonly maxOutputTokens: number; readonly paidOverageBlocked: true;
  readonly noticeKo: string; readonly remainingRequests: number | null;
}
export interface GeminiVisionAuditRequestSpec {
  readonly endpoint: string; readonly model: typeof GEMINI_VISION_FREE_MODEL;
  readonly maxOutputTokens: number; readonly paidOverageBlocked: true;
  readonly body: {
    readonly contents: readonly [{ readonly role: "user"; readonly parts: readonly GeminiContentPart[] }];
    readonly generationConfig: {
      readonly temperature: number; readonly maxOutputTokens: number;
      readonly responseMimeType: "application/json"; readonly responseSchema: GeminiResponseSchema;
    };
  };
}
export interface GeminiVisionReadabilityResult {
  readonly ok: boolean;
  readonly status: "completed" | "no-key" | "paid-blocked" | "budget-blocked" | "quota-blocked" | "http-error" | "network-error";
  readonly model: typeof GEMINI_VISION_FREE_MODEL; readonly maxOutputTokens: number; readonly paidOverageBlocked: boolean;
  readonly noticeKo: string; readonly summaryKo: string; readonly suggestionsKo: readonly string[];
  readonly eyeFlowScore: number | null; readonly crop9x16Safe: boolean | null; readonly pins: readonly EasyComicQaPin[];
}

export const GEMINI_VISION_QA_RESPONSE_SCHEMA: GeminiResponseSchema = {
  type: "OBJECT",
  required: ["summaryKo", "eyeFlowScore", "crop9x16Safe", "pins"],
  properties: {
    summaryKo: { type: "STRING", description: "컷 가독성 핵심 요약(한국어 1~2문장)" },
    eyeFlowScore: { type: "INTEGER", minimum: 0, maximum: 100, description: "독자 시선 흐름 점수(0~100)" },
    crop9x16Safe: { type: "BOOLEAN", description: "중앙 9:16 세로 크롭 안전선(폭 31.6%) 내 주요 요소 보존 여부" },
    pins: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["id", "xPct", "yPct", "category", "severity", "titleKo", "fixKo"],
        properties: {
          id: { type: "STRING" }, xPct: { type: "NUMBER", minimum: 0, maximum: 100 }, yPct: { type: "NUMBER", minimum: 0, maximum: 100 },
          category: { type: "STRING", enum: ["occlusion", "eye-flow", "typo", "crop-9x16", "contrast"] },
          severity: { type: "STRING", enum: ["error", "warn", "info"] }, titleKo: { type: "STRING" }, fixKo: { type: "STRING" },
        },
      },
    },
  },
};

const VALID_PIN_CATEGORIES = new Set<EasyComicQaPinCategory>(["occlusion", "eye-flow", "typo", "crop-9x16", "contrast"]);
const VALID_PIN_SEVERITIES = new Set<EasyComicQaPinSeverity>(["error", "warn", "info"]);
const clampPct = (value: number): number => Math.round(Math.max(4, Math.min(96, Number.isFinite(value) ? value : 50)) * 10) / 10;
const boxCenterPct = (box: RectBox, w: number, h: number) => ({
  xPct: clampPct(((box.x + box.width / 2) / Math.max(1, w)) * 100),
  yPct: clampPct(((box.y + box.height / 2) / Math.max(1, h)) * 100),
});

export function computeRectIntersection(a: RectBox, b: RectBox): RectBox | null {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const width = Math.round(Math.min(a.x + a.width, b.x + b.width) - x);
  const height = Math.round(Math.min(a.y + a.height, b.y + b.height) - y);
  return width > 0 && height > 0 ? { x: Math.round(x), y: Math.round(y), width, height } : null;
}

/** `renderCharacterSprite` 기하와 동일한 기준으로 각 출연 인물의 얼굴 경계 상자를 계산한다. */
export function computeCharacterFaceBoxes(panel: EasyComicPanel, formatId: EasyComicFormatId): readonly CharacterFaceBox[] {
  const format = getEasyComicFormat(formatId);
  const angleSpec = getEasyComicShotAngle(panel.shotAngle);
  return panel.cast.map((slot) => {
    const cx = Math.round(format.panelWidth * (slot.slot === "left" ? 0.3 : slot.slot === "right" ? 0.7 : 0.5));
    const cy = Math.round(format.panelHeight * 0.62 + angleSpec.verticalShift + (slot.pose === "sit" ? 20 : slot.pose === "bow" ? 14 : 0));
    const scale = angleSpec.characterScale;
    const width = Math.round(64 * scale);
    const height = Math.round(68 * scale);
    return { characterId: slot.characterId, slot: slot.slot, bounds: { x: Math.round(cx - 32 * scale), y: Math.round(cy - 36 * scale), width, height }, areaPx: width * height };
  });
}

/** 한국어 효과음 스탬프의 회전·외곽선 영역을 포괄하는 경계 상자를 계산한다. */
export function computeSfxStampBounds(panel: EasyComicPanel, formatId: EasyComicFormatId): RectBox | null {
  const trimmed = panel.sfxText.trim();
  if (!trimmed) return null;
  const format = getEasyComicFormat(formatId);
  const lines = trimmed.split(/\r?\n/u);
  const approxWidth = Math.max(36, Math.max(...lines.map((line) => line.length), 1) * 23 + 12);
  const height = lines.length * 30 + 4 + Math.round(approxWidth * 0.16);
  return { x: Math.round(format.panelWidth * 0.16) - 6, y: Math.round(format.panelHeight * 0.84) - height + 6, width: approxWidth + 8, height };
}

/** 한국어 대사의 연속 공백, 닫히지 않은 따옴표·괄호, 문장부호 오타를 ₩0 결정론 규칙으로 탐지한다. */
export function detectKoreanDialogueTypoHints(text: string): readonly KoreanTypoHint[] {
  const hints: KoreanTypoHint[] = [];
  if (!text.trim()) return hints;
  if (/[ \t]{2,}/u.test(text)) {
    hints.push({ kind: "double-space", detailKo: "대사 안에 공백이 두 칸 이상 연속으로 들어가 있어요.", fixKo: "불필요한 연속 공백을 한 칸으로 정리해 주세요." });
  }
  const countChar = (ch: string) => text.split(ch).length - 1;
  const pairs: readonly [string, string][] = [["“", "”"], ["‘", "’"], ["「", "」"], ["『", "』"], ["(", ")"], ["[", "]"]];
  const straightSingle = text.replace(/(?<=[A-Za-z])'(?=[A-Za-z])/gu, "");
  if (countChar('"') % 2 === 1 || (straightSingle.split("'").length - 1) % 2 === 1 || pairs.some(([open, close]) => countChar(open) !== countChar(close))) {
    hints.push({ kind: "unclosed-quote", detailKo: "열린 따옴표나 괄호의 닫는 짝이 맞지 않아요.", fixKo: "빠진 닫는 따옴표·괄호를 채워 문장 경계를 마무리해 주세요." });
  }
  const hasSpaceBeforePunct = /[가-힣A-Za-z0-9] [,.?!](?:\s|$)/u.test(text);
  const hasAwkwardRepeat = /(?<!\.)\.\.(?!\.)/u.test(text) || /([!?.,])\1{3,}/u.test(text);
  if (hasSpaceBeforePunct || hasAwkwardRepeat) {
    hints.push({
      kind: "punctuation",
      detailKo: hasSpaceBeforePunct ? "문장부호(.,?!) 앞의 어색한 띄어쓰기가 감지됐어요." : "마침표 두 개(..)나 4회 이상 반복된 문장부호가 보여요.",
      fixKo: hasSpaceBeforePunct ? "문장부호 앞 공백을 없애 호흡을 깔끔하게 맞춰 주세요." : "말줄임표는 '…' 또는 '...'로, 강조 부호는 2~3개 이내로 다듬어 주세요.",
    });
  }
  return hints;
}

function countFullWrappedLines(text: string, style: EasyComicPanel["bubble"]["style"], panelWidth: number, fontSize: number): number {
  const cleaned = text.replace(/\r\n?/gu, "\n").trim();
  if (!cleaned) return 1;
  const limit = Math.max(8, Math.floor((Math.round(panelWidth * (style === "narration" ? 0.78 : 0.64)) - 32) / (fontSize * 0.96)));
  let total = 0;
  for (const paragraph of cleaned.split("\n")) {
    let lineLen = 0;
    for (const word of paragraph.trim().split(/\s+/u).filter(Boolean)) {
      if (lineLen > 0 && lineLen + 1 + word.length <= limit) { lineLen += 1 + word.length; continue; }
      if (lineLen > 0) total += 1;
      total += Math.floor((word.length - 1) / limit);
      lineLen = ((word.length - 1) % limit) + 1;
    }
    if (lineLen > 0) total += 1;
  }
  return Math.max(1, total);
}

function evaluateCandidateMetrics(
  panel: EasyComicPanel, formatId: EasyComicFormatId, faceBoxes: readonly CharacterFaceBox[], sfxBounds: RectBox | null, offsetX: number, offsetY: number,
) {
  const format = getEasyComicFormat(formatId);
  const layout = computeSmartBubbleLayout({ ...panel.bubble, offsetX, offsetY }, panel.shotAngle, format.panelWidth, format.panelHeight);
  const bubbleBounds: RectBox = { x: layout.x, y: layout.y, width: layout.width, height: layout.height };
  const faceOverlaps: FaceOverlapReport[] = [];
  let totalFaceOverlapAreaPx = 0;
  for (const face of faceBoxes) {
    const intersection = computeRectIntersection(bubbleBounds, face.bounds);
    if (!intersection) continue;
    const overlapAreaPx = intersection.width * intersection.height;
    totalFaceOverlapAreaPx += overlapAreaPx;
    faceOverlaps.push({ characterId: face.characterId, slot: face.slot, overlapAreaPx, overlapRatioPct: Math.round((overlapAreaPx / Math.max(1, face.areaPx)) * 100), intersection });
  }
  const sfxHit = sfxBounds ? computeRectIntersection(bubbleBounds, sfxBounds) : null;
  const sfxOverlapAreaPx = sfxHit ? sfxHit.width * sfxHit.height : 0;
  const minEdgeClearancePx = Math.min(bubbleBounds.x, bubbleBounds.y, format.panelWidth - (bubbleBounds.x + bubbleBounds.width), format.panelHeight - (bubbleBounds.y + bubbleBounds.height));
  return { layout, bubbleBounds, faceOverlaps, totalFaceOverlapAreaPx, sfxHit, sfxOverlapAreaPx, minEdgeClearancePx };
}

function hasEyeFlowDisplacement(panel: EasyComicPanel, bubbleBounds: RectBox, centerX: number, mouthY: number, panelWidth: number) {
  if (panel.bubble.style === "narration") return { reversed: false, tailCross: false };
  const reversed = bubbleBounds.y + bubbleBounds.height > mouthY - 8;
  const tailCross = panel.cast.length >= 2
    && ((panel.bubble.speakerSlot === "left" && centerX > panelWidth * 0.58)
      || (panel.bubble.speakerSlot === "right" && centerX < panelWidth * 0.42));
  return { reversed, tailCross };
}

/** 겹침과 경계 밀집·시선 역행을 최소화하는 안전한 말풍선 상대 좌표(`offsetX`, `offsetY`) 패치를 계산한다. */
export function computeReadabilityAutoFixPatch(panel: EasyComicPanel, formatId: EasyComicFormatId): ReadabilityAutoFixPatch {
  const panelWidth = getEasyComicFormat(formatId).panelWidth;
  const faceBoxes = computeCharacterFaceBoxes(panel, formatId);
  const sfxBounds = computeSfxStampBounds(panel, formatId);
  const current = evaluateCandidateMetrics(panel, formatId, faceBoxes, sfxBounds, panel.bubble.offsetX, panel.bubble.offsetY);
  const beforeOverlap = current.totalFaceOverlapAreaPx + current.sfxOverlapAreaPx;
  const beforeFlow = hasEyeFlowDisplacement(panel, current.bubbleBounds, current.layout.centerX, current.layout.mouthAnchor.y, panelWidth);
  if (beforeOverlap === 0 && current.minEdgeClearancePx >= MIN_EDGE_CLEARANCE_PX && !beforeFlow.reversed && !beforeFlow.tailCross) {
    return { offsetX: panel.bubble.offsetX, offsetY: panel.bubble.offsetY, changed: false, beforeOverlapAreaPx: 0, afterOverlapAreaPx: 0, resolvesCollision: true, reasonKo: "이미 인물 얼굴·효과음과 겹치지 않는 안전 구역에 있어요." };
  }
  const candidateX = [...new Set([panel.bubble.offsetX, 0, -110, -88, -66, -44, -22, 22, 44, 66, 88, 110])];
  const candidateY = [...new Set([-24, -18, -12, -6, 0, 12, 24, 36, 48, 64, 80, 96, panel.bubble.offsetY])];
  let best = { x: panel.bubble.offsetX, y: panel.bubble.offsetY, overlap: beforeOverlap, score: Number.POSITIVE_INFINITY };
  for (const cy of candidateY) {
    for (const cx of candidateX) {
      const m = evaluateCandidateMetrics(panel, formatId, faceBoxes, sfxBounds, cx, cy);
      const totalOverlap = m.totalFaceOverlapAreaPx + m.sfxOverlapAreaPx;
      const edgePenalty = m.minEdgeClearancePx < 16 ? (16 - m.minEdgeClearancePx) * 200 : 0;
      const flow = hasEyeFlowDisplacement(panel, m.bubbleBounds, m.layout.centerX, m.layout.mouthAnchor.y, panelWidth);
      const flowPenalty = (flow.reversed ? 1500 : 0) + (flow.tailCross ? 1500 : 0);
      const movePenalty = Math.abs(cx - panel.bubble.offsetX) * 0.6 + Math.abs(cy - panel.bubble.offsetY) * 0.4;
      const score = totalOverlap * 1000 + edgePenalty + flowPenalty + movePenalty + Math.abs(cx) * 0.25 + Math.max(0, cy) * 0.2;
      if (score < best.score) best = { x: cx, y: cy, overlap: totalOverlap, score };
    }
  }
  return {
    offsetX: best.x, offsetY: best.y, changed: best.x !== panel.bubble.offsetX || best.y !== panel.bubble.offsetY,
    beforeOverlapAreaPx: beforeOverlap, afterOverlapAreaPx: best.overlap, resolvesCollision: best.overlap === 0,
    reasonKo: best.overlap === 0
      ? `겹침 ${beforeOverlap.toLocaleString("en-US")}px²를 해소한 안전 좌표(${best.x}, ${best.y})로 옮겼어요.`
      : `겹침 면적을 ${beforeOverlap.toLocaleString("en-US")}px²에서 ${best.overlap.toLocaleString("en-US")}px²로 줄였어요.`,
  };
}

/** 컷 한 장의 말풍선·얼굴·효과음·시선 흐름·오탈자·9:16 안전선·모바일 가독성을 즉시 결정론적으로 점검한다. */
export function auditComicPanelReadability(
  panel: EasyComicPanel, formatId: EasyComicFormatId, panelNumber = 1, options: AuditComicPanelOptions = {},
): PanelReadabilityAuditResult {
  const { panelWidth: w, panelHeight: h } = getEasyComicFormat(formatId);
  const faceBoxes = computeCharacterFaceBoxes(panel, formatId);
  const sfxBounds = computeSfxStampBounds(panel, formatId);
  const m = evaluateCandidateMetrics(panel, formatId, faceBoxes, sfxBounds, panel.bubble.offsetX, panel.bubble.offsetY);
  const charCount = panel.bubble.text.trim().length;
  const fullLines = countFullWrappedLines(panel.bubble.text, panel.bubble.style, w, m.layout.fontSize);
  const wrappedTruncated = fullLines > 5;
  const lineCount = m.layout.lines.length;
  const effectiveMobileFontPx = Math.round(m.layout.fontSize * Math.min(1, MOBILE_SCROLL_CONTENT_WIDTH_PX / w) * 10) / 10;
  const bubbleAreaRatio = (m.bubbleBounds.width * m.bubbleBounds.height) / (w * h);
  const bubblePos = boxCenterPct(m.bubbleBounds, w, h);

  const issues: ReadabilityIssue[] = [];
  const pins: EasyComicQaPin[] = [];
  let eyeFlowScore = 100;
  const addPin = (id: string, xPct: number, yPct: number, category: EasyComicQaPinCategory, severity: EasyComicQaPinSeverity, titleKo: string, fixKo: string) =>
    pins.push({ id, xPct: clampPct(xPct), yPct: clampPct(yPct), category, severity, titleKo, fixKo });
  const flag = (
    penalty: number, code: ReadabilityIssueCode, severity: "error" | "warn", titleKo: string, detailKo: string,
    pin: readonly [string, number, number, EasyComicQaPinCategory, string, string], canAutoFix = false,
  ) => {
    eyeFlowScore -= penalty;
    issues.push({ code, severity, titleKo, detailKo, canAutoFix });
    addPin(pin[0], pin[1], pin[2], pin[3], severity, pin[4], pin[5]);
  };

  if (charCount === 0) flag(12, "empty-dialogue", "warn", "비어 있는 대사", "대사를 입력하면 독자가 장면 맥락을 바로 읽을 수 있어요.", ["local-empty-dialogue", bubblePos.xPct, bubblePos.yPct, "eye-flow", "비어 있는 대사", "짧은 대사를 채워 시선 진입점을 만들어 주세요."]);
  if (m.totalFaceOverlapAreaPx > 0) {
    const hitPos = boxCenterPct(m.faceOverlaps[0]?.intersection ?? m.bubbleBounds, w, h);
    flag(30, "face-overlap", "error", "말풍선이 인물 얼굴을 가림", `말풍선이 인물 얼굴 영역과 ${m.totalFaceOverlapAreaPx.toLocaleString("en-US")}px² 겹쳐 표정이 가려져요.`, ["local-face-overlap", hitPos.xPct, hitPos.yPct, "occlusion", "말풍선이 인물 얼굴을 가림", "원클릭 말풍선 위치 자동 다듬기나 위쪽 여백 이동으로 얼굴을 비켜 주세요."], true);
  }
  if (m.sfxOverlapAreaPx > 0) {
    const sfxPos = boxCenterPct(m.sfxHit ?? m.bubbleBounds, w, h);
    flag(20, "sfx-overlap", "error", "말풍선과 효과음 스탬프 충돌", `'${panel.sfxText.trim()}' 효과음과 말풍선이 ${m.sfxOverlapAreaPx.toLocaleString("en-US")}px² 겹쳤어요.`, ["local-sfx-overlap", sfxPos.xPct, sfxPos.yPct, "occlusion", "말풍선·효과음 충돌", "말풍선을 위쪽으로 옮겨 효과음 스탬프와 겹침을 풀어 주세요."], true);
  }
  if (wrappedTruncated) {
    flag(25, "dialogue-truncated", "error", "대사 5줄 초과 잘림 위험", `대사가 ${fullLines}줄로 늘어나 5줄까지만 렌더되고 뒷부분이 잘려요.`, ["local-dialogue-truncated", bubblePos.xPct, ((m.bubbleBounds.y + m.bubbleBounds.height) / h) * 100, "occlusion", "대사 5줄 초과 잘림", "대사를 5줄 이하로 줄이거나 컷을 세로 2분할해 나누어 주세요."]);
  } else if (lineCount > MAX_RECOMMENDED_LINES) {
    flag(10, "dialogue-lines-dense", "warn", "모바일 대사 줄 수 밀집", `모바일 세로 스크롤에서는 한 말풍선 ${MAX_RECOMMENDED_LINES}줄 이하를 권장해요(현재 ${lineCount}줄).`, ["local-lines-dense", bubblePos.xPct, bubblePos.yPct, "eye-flow", "모바일 줄 수 밀집", "문장을 3줄 이내로 끊어 세로 스크롤 호흡을 가볍게 만들어 주세요."]);
  }
  if (charCount > MAX_RECOMMENDED_CHARS) flag(8, "dialogue-too-long", "warn", "긴 대사 호흡", `모바일 컷당 ${MAX_RECOMMENDED_CHARS}자 이하로 줄이면 한눈에 읽혀요(현재 ${charCount}자).`, ["local-dialogue-long", bubblePos.xPct, bubblePos.yPct, "eye-flow", "긴 대사 호흡", `대사를 ${MAX_RECOMMENDED_CHARS}자 안쪽으로 줄이거나 다음 컷으로 나눠 보세요.`]);
  if (effectiveMobileFontPx < MOBILE_MIN_FONT_PX) flag(10, "mobile-font-small", "warn", "모바일 실측 글자 작음", `375px 모바일 화면 환산 글자 크기가 ${effectiveMobileFontPx.toFixed(1)}px로 권장선(${MOBILE_MIN_FONT_PX}px)보다 작아요.`, ["local-mobile-font", bubblePos.xPct, bubblePos.yPct, "contrast", "모바일 글자 작음", "대사 글자 수를 36자 이하로 줄이거나 기본·외침 말풍선으로 바꿔 글자를 키워 주세요."]);
  if (bubbleAreaRatio > MAX_BUBBLE_AREA_RATIO) flag(10, "bubble-density-high", "warn", "말풍선 면적 과밀", `말풍선이 컷 면적의 ${Math.round(bubbleAreaRatio * 100)}%를 차지해 배경 여백이 좁아요.`, ["local-bubble-density", bubblePos.xPct, bubblePos.yPct, "occlusion", "말풍선 면적 과밀", "대사를 압축해 말풍선이 배경과 인물 동선을 가리지 않게 줄여 주세요."]);
  if (m.minEdgeClearancePx < MIN_EDGE_CLEARANCE_PX) flag(8, "edge-crowding", "warn", "컷 테두리 여백 부족", `말풍선과 컷 프레임 사이 여백이 ${m.minEdgeClearancePx}px로 좁아요.`, ["local-edge-crowding", bubblePos.xPct, bubblePos.yPct, "occlusion", "컷 테두리 여백 부족", "말풍선을 안쪽으로 12px 이상 당겨 테두리 답답함을 줄여 주세요."], true);

  const flow = hasEyeFlowDisplacement(panel, m.bubbleBounds, m.layout.centerX, m.layout.mouthAnchor.y, w);
  if (flow.reversed) flag(22, "eye-flow-reversed", "warn", "시선 흐름 역행 (말풍선이 화자 아래)", "말풍선 하단이 화자 입 높이까지 내려와 독자 시선이 아래로 먼저 떨어져요.", ["local-eye-flow-reversed", bubblePos.xPct, bubblePos.yPct, "eye-flow", "시선 흐름 역행", "말풍선을 화자 머리 위쪽으로 올려 위→아래 자연스러운 읽기 순서를 맞춰 주세요."], true);
  if (flow.tailCross) flag(20, "eye-flow-tail-cross", "warn", "말풍선 꼬리가 반대 인물 쪽으로 교차", "말풍선이 화자 반대편으로 치우쳐 꼬리가 다른 인물을 가로질러요.", ["local-eye-flow-cross", ((m.layout.centerX + m.layout.mouthAnchor.x) / 2 / w) * 100, ((m.layout.centerY + m.layout.mouthAnchor.y) / 2 / h) * 100, "eye-flow", "화자 꼬리 교차", "말풍선을 화자 쪽 상단으로 옮겨 좌→우 시선과 화자 연결을 바로잡아 주세요."], true);

  const typoHints = detectKoreanDialogueTypoHints(panel.bubble.text);
  if (typoHints.length > 0) flag(8, "korean-typo", "warn", "한국어 대사 표기 점검 필요", typoHints.map((item) => item.detailKo).join(" "), ["local-korean-typo", bubblePos.xPct, bubblePos.yPct, "typo", "대사 문장부호·띄어쓰기 점검", typoHints[0]!.fixKo]);
  if (panel.filterValues && (panel.filterValues.contrastPct < 70 || panel.filterValues.brightnessPct < 65 || panel.filterValues.brightnessPct > 145)) {
    flag(12, "contrast-low", "warn", "장면 명암·대비 약함", "보정 필터의 밝기나 대비가 극단적이어서 인물과 대사 경계가 흐려질 수 있어요.", ["local-contrast-low", 50, 50, "contrast", "장면 대비 약함", "밝기 80~125%, 대비 85% 이상으로 조절해 모바일 화면 가독성을 확보해 주세요."]);
  }

  // 9:16 중앙 세로 크롭 안전선(폭 31.640625%) 점검
  const safeLeftPx = w * (CROP_9X16_LEFT_PCT / 100);
  const safeRightPx = w * (CROP_9X16_RIGHT_PCT / 100);
  const bubbleOutside9x16 = m.bubbleBounds.x < safeLeftPx - 2 || m.bubbleBounds.x + m.bubbleBounds.width > safeRightPx + 2;
  const outsideFaces = faceBoxes.filter((face) => face.bounds.x < safeLeftPx - 2 || face.bounds.x + face.bounds.width > safeRightPx + 2);
  const crop9x16Safe = !bubbleOutside9x16 && outsideFaces.length === 0;
  if (options.checkCrop9x16 && !crop9x16Safe) {
    eyeFlowScore -= 12;
    const parts: string[] = [];
    if (bubbleOutside9x16) {
      parts.push("말풍선");
      const edgeX = m.bubbleBounds.x < safeLeftPx ? m.bubbleBounds.x + 12 : m.bubbleBounds.x + m.bubbleBounds.width - 12;
      addPin("local-crop-9x16-bubble", (edgeX / w) * 100, bubblePos.yPct, "crop-9x16", "error", "9:16 안전선 밖 말풍선", "중앙 9:16 안전선(폭 31.6%) 안으로 말풍선을 모으거나 대사를 짧게 줄여 세로 영상 잘림을 막아 주세요.");
    }
    if (outsideFaces.length > 0) {
      parts.push(`주요 인물(${outsideFaces.length}명)`);
      for (const face of outsideFaces) {
        const pos = boxCenterPct(face.bounds, w, h);
        addPin(`local-crop-9x16-face-${face.slot}`, pos.xPct, pos.yPct, "crop-9x16", "warn", "9:16 안전선 밖 인물", "인물 얼굴이 9:16 세로 크롭 영역 밖으로 잘려요. 1인 중앙 구도나 클로즈업으로 모아 보세요.");
      }
    }
    issues.push({ code: "crop-9x16-overflow", severity: bubbleOutside9x16 ? "error" : "warn", titleKo: "9:16 세로 크롭 안전선 이탈", detailKo: `${parts.join("과 ")}이 중앙 31.6% 세로 크롭 구역 밖에 걸쳐 있어요.`, canAutoFix: false });
  }

  const autoFixPatch = computeReadabilityAutoFixPatch(panel, formatId);
  const passed = issues.length === 0;
  return {
    panelId: panel.id, panelNumber, formatId, panelWidth: w, panelHeight: h,
    bubbleBounds: m.bubbleBounds, faceBoxes, sfxBounds, faceOverlaps: m.faceOverlaps,
    totalFaceOverlapAreaPx: m.totalFaceOverlapAreaPx, hasFaceCollision: m.totalFaceOverlapAreaPx > 0,
    sfxOverlapAreaPx: m.sfxOverlapAreaPx, hasSfxCollision: m.sfxOverlapAreaPx > 0,
    charCount, lineCount, wrappedTruncated, effectiveMobileFontPx, bubbleAreaRatio, minEdgeClearancePx: m.minEdgeClearancePx,
    eyeFlowScore: Math.max(0, Math.min(100, Math.round(eyeFlowScore))), crop9x16Safe, pins, issues, issueCount: issues.length, passed, autoFixPatch,
    summaryKo: passed ? `${panelNumber}번 컷 가독성 점검 통과 (₩0 로컬 기하)` : `${panelNumber}번 컷에서 점검 항목 ${issues.length}건을 찾았어요.`,
  };
}

function findGeminiConnection(configuration: UserAiConfiguration): { readonly free: UserAiConnection | null; readonly paidOnly: UserAiConnection | null } {
  const assignedId = configuration.assignments.text ?? configuration.assignments.inference;
  const sorted = configuration.connections
    .filter((conn) => conn.enabled !== false && isGeminiNativeBaseUrl(conn.baseUrl))
    .sort((a, b) => (a.id === assignedId ? -1 : b.id === assignedId ? 1 : (a.priority ?? 100) - (b.priority ?? 100)));
  let paidOnly: UserAiConnection | null = null;
  for (const conn of sorted) {
    const activeKey = userAiConnectionApiKeys(conn)[0]?.apiKey?.trim() || conn.apiKey.trim();
    if (!activeKey) continue;
    if (conn.costPolicy === "provider-free-tier") return { free: { ...conn, apiKey: activeKey }, paidOnly };
    paidOnly ??= { ...conn, apiKey: activeKey };
  }
  return { free: null, paidOnly };
}

/** `getUserAiSnapshot()`에서 본인 Gemini 무료 키 등록 여부와 무료 한도 차단 상태를 판정한다. */
export function resolveGeminiFreeVisionAvailability(configuration: UserAiConfiguration = getUserAiSnapshot().configuration, now = Date.now()): GeminiFreeKeyResolution {
  const { free, paidOnly } = findGeminiConnection(configuration);
  if (!free) return { available: false, reason: paidOnly ? "paid-blocked" : "no-key", connectionId: paidOnly?.id ?? null, model: GEMINI_VISION_FREE_MODEL, maxOutputTokens: GEMINI_VISION_MAX_OUTPUT_TOKENS, paidOverageBlocked: true, noticeKo: paidOnly ? `유료 청구 키는 자동 차단돼요 · ${NO_GEMINI_KEY_NOTICE_KO}` : NO_GEMINI_KEY_NOTICE_KO, remainingRequests: null };
  const budget = getFreeAiRuntimeBudgetSnapshot(free, now);
  if (budget.blockedReason || (budget.remainingRequests !== null && budget.remainingRequests <= 0)) return { available: false, reason: "budget-blocked", connectionId: free.id, model: GEMINI_VISION_FREE_MODEL, maxOutputTokens: GEMINI_VISION_MAX_OUTPUT_TOKENS, paidOverageBlocked: true, noticeKo: "Gemini 무료 일일 안전 한도에 도달해 유료 초과 과금 없이 차단했어요.", remainingRequests: 0 };
  return { available: true, reason: "ready", connectionId: free.id, model: GEMINI_VISION_FREE_MODEL, maxOutputTokens: GEMINI_VISION_MAX_OUTPUT_TOKENS, paidOverageBlocked: true, noticeKo: `본인 Gemini 무료 키 연결됨 · ${GEMINI_VISION_FREE_MODEL} (출력 <= ${GEMINI_VISION_MAX_OUTPUT_TOKENS}토큰 · 유료 초과 차단)`, remainingRequests: budget.remainingRequests };
}

/** `gemini-2.5-flash` 무료 한도(`maxOutputTokens <= 320`) 비전 점검 요청 페이로드를 생성한다. */
export function buildGeminiFreeVisionRequest(input: {
  readonly panel: EasyComicPanel; readonly audit: PanelReadabilityAuditResult;
  readonly panelImageBase64?: string | null; readonly imageMimeType?: GeminiInlineMimeType;
  readonly maxOutputTokens?: number; readonly checkCrop9x16?: boolean;
}): GeminiVisionAuditRequestSpec {
  const maxOutputTokens = Math.min(GEMINI_VISION_MAX_OUTPUT_TOKENS, Math.max(64, Math.trunc(input.maxOutputTokens ?? GEMINI_VISION_MAX_OUTPUT_TOKENS)));
  const promptText = [
    "한국어 모바일 웹툰 컷 가독성을 분석하고 지정된 JSON 스키마(summaryKo, eyeFlowScore, crop9x16Safe, pins)로만 답하세요.",
    `규격: ${input.audit.panelWidth}x${input.audit.panelHeight}, 화자: ${input.panel.bubble.speakerSlot}, 대사(${input.audit.charCount}자/${input.audit.lineCount}줄): "${input.panel.bubble.text}"`,
    `로컬 기하: 얼굴 겹침 ${input.audit.totalFaceOverlapAreaPx}px², 효과음 겹침 ${input.audit.sfxOverlapAreaPx}px², 모바일 글자 ${input.audit.effectiveMobileFontPx}px, 시선 점수 ${input.audit.eyeFlowScore}.`,
    input.checkCrop9x16 ? "중앙 9:16 세로 크롭 안전선(폭 31.64%) 이탈 여부도 pins와 crop9x16Safe에 꼭 반영하세요." : "가림, 시선 흐름, 한국어 오탈자, 대비 문제를 좌표(xPct, yPct)와 수정안(fixKo)으로 짚어 주세요.",
  ].join("\n");
  const parts: readonly GeminiContentPart[] = input.panelImageBase64
    ? [{ text: promptText }, { inlineData: { mimeType: input.imageMimeType ?? "image/png", data: input.panelImageBase64 } }]
    : [{ text: promptText }];
  return {
    endpoint: buildGeminiNativeEndpoint(GEMINI_VISION_FREE_MODEL), model: GEMINI_VISION_FREE_MODEL, maxOutputTokens, paidOverageBlocked: true,
    body: { contents: [{ role: "user", parts }], generationConfig: { temperature: 0.2, maxOutputTokens, responseMimeType: "application/json", responseSchema: GEMINI_VISION_QA_RESPONSE_SCHEMA } },
  };
}

async function rasterizeSvgToPngBase64(svgMarkup: string): Promise<string | null> {
  const isUnmockedJsdomImage =
    typeof navigator !== "undefined"
    && /\bjsdom\b/iu.test(navigator.userAgent)
    && typeof Image === "function"
    && typeof HTMLImageElement === "function"
    && (Image === HTMLImageElement || Image.prototype === HTMLImageElement.prototype);
  if (
    typeof document === "undefined"
    || typeof Image === "undefined"
    || typeof URL.createObjectURL !== "function"
    || isUnmockedJsdomImage
  ) {
    return null;
  }
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext?.("2d") ?? null;
  if (!ctx) return null;
  const objectUrl = URL.createObjectURL(new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("svg_decode_timeout")), 1500);
      img.onload = () => { clearTimeout(timer); resolve(); };
      img.onerror = () => { clearTimeout(timer); reject(new Error("svg_decode_error")); };
      img.src = objectUrl;
    });
    canvas.width = img.width || 420;
    canvas.height = img.height || 330;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    return dataUrl.includes(",") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : null;
  } catch { return null; } finally { URL.revokeObjectURL(objectUrl); }
}

const visionFailure = (
  status: GeminiVisionReadabilityResult["status"], noticeKo: string, summaryKo: string,
  maxOutputTokens: number = GEMINI_VISION_MAX_OUTPUT_TOKENS, paidOverageBlocked = true,
): GeminiVisionReadabilityResult => ({
  ok: false, status, model: GEMINI_VISION_FREE_MODEL, maxOutputTokens, paidOverageBlocked,
  noticeKo, summaryKo, suggestionsKo: [], eyeFlowScore: null, crop9x16Safe: null, pins: [],
});

function normalizeGeminiPins(rawPins: unknown, prefix: string): readonly EasyComicQaPin[] {
  if (!Array.isArray(rawPins)) return [];
  const normalized: EasyComicQaPin[] = [];
  for (let idx = 0; idx < rawPins.length && normalized.length < 8; idx += 1) {
    const item = rawPins[idx];
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const titleKo = typeof rec.titleKo === "string" ? redactGeminiSecret(rec.titleKo.trim()) : "";
    const fixKo = typeof rec.fixKo === "string" ? redactGeminiSecret(rec.fixKo.trim()) : "";
    if (!titleKo && !fixKo) continue;
    const rawCat = typeof rec.category === "string" ? rec.category : "";
    const rawSev = typeof rec.severity === "string" ? rec.severity : "";
    const rawId = typeof rec.id === "string" && rec.id.trim() ? rec.id.trim().replace(/[^A-Za-z0-9_-]/gu, "-") : `${prefix}-${idx + 1}`;
    normalized.push({
      id: rawId.startsWith(prefix) ? rawId : `${prefix}-${rawId}`,
      xPct: clampPct(typeof rec.xPct === "number" ? rec.xPct : 50),
      yPct: clampPct(typeof rec.yPct === "number" ? rec.yPct : 30 + idx * 12),
      category: VALID_PIN_CATEGORIES.has(rawCat as EasyComicQaPinCategory) ? (rawCat as EasyComicQaPinCategory) : "eye-flow",
      severity: VALID_PIN_SEVERITIES.has(rawSev as EasyComicQaPinSeverity) ? (rawSev as EasyComicQaPinSeverity) : "warn",
      titleKo: titleKo || "비전 점검 포인트", fixKo: fixKo || titleKo,
    });
  }
  return normalized;
}

function parseVisionStructuredResponse(rawText: string, parsedJson: unknown, fallbackSummaryKo: string, pinPrefix: string) {
  const rec = parsedJson && typeof parsedJson === "object" && !Array.isArray(parsedJson) ? (parsedJson as Record<string, unknown>) : null;
  if (!rec) return { summaryKo: rawText || fallbackSummaryKo, suggestionsKo: rawText ? [rawText.slice(0, 180)] : [], eyeFlowScore: null, crop9x16Safe: null, pins: [] as readonly EasyComicQaPin[] };
  const summaryKo = typeof rec.summaryKo === "string" && rec.summaryKo.trim() ? redactGeminiSecret(rec.summaryKo.trim()) : (rawText || fallbackSummaryKo);
  const eyeFlowScore = typeof rec.eyeFlowScore === "number" && Number.isFinite(rec.eyeFlowScore) ? Math.max(0, Math.min(100, Math.round(rec.eyeFlowScore))) : null;
  const crop9x16Safe = typeof rec.crop9x16Safe === "boolean" ? rec.crop9x16Safe : null;
  const pins = normalizeGeminiPins(rec.pins, pinPrefix);
  const explicitSuggestions = Array.isArray(rec.suggestionsKo)
    ? rec.suggestionsKo.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => redactGeminiSecret(item.trim())).slice(0, 4)
    : [];
  return { summaryKo, suggestionsKo: explicitSuggestions.length > 0 ? explicitSuggestions : pins.map((pin) => `${pin.titleKo}: ${pin.fixKo}`).slice(0, 4), eyeFlowScore, crop9x16Safe, pins };
}

function mapNativeFailure(status: string): GeminiVisionReadabilityResult["status"] {
  return status === "no-key" || status === "paid-blocked" || status === "budget-blocked" || status === "quota-blocked" || status === "http-error" ? status : "network-error";
}

function finishVisionNativeCall(
  native: Awaited<ReturnType<typeof callGeminiNativeGenerateContent>>,
  opts: {
    readonly snapshotRevision: number; readonly explicitConfig: boolean; readonly fallbackSummary: string;
    readonly fallbackError: string; readonly maxOutputTokens: number; readonly pinPrefix: string; readonly modeLabel: string;
  },
): GeminiVisionReadabilityResult {
  if (!opts.explicitConfig && opts.snapshotRevision !== getUserAiSnapshot().revision) {
    return visionFailure("network-error", "AI 설정이 잠기거나 변경되어 비전 점검 결과를 반영하지 않았어요.", opts.fallbackSummary, opts.maxOutputTokens, native.paidOverageBlocked);
  }
  if (!native.ok) {
    return visionFailure(mapNativeFailure(native.status), native.errorKo ?? opts.fallbackError, opts.fallbackSummary, opts.maxOutputTokens, native.paidOverageBlocked);
  }
  const parsed = parseVisionStructuredResponse(native.text, native.parsedJson, opts.fallbackSummary, opts.pinPrefix);
  return {
    ok: true, status: "completed", model: GEMINI_VISION_FREE_MODEL, maxOutputTokens: native.maxOutputTokens,
    paidOverageBlocked: native.paidOverageBlocked, noticeKo: `${GEMINI_VISION_FREE_MODEL} ${opts.modeLabel}`,
    summaryKo: parsed.summaryKo, suggestionsKo: parsed.suggestionsKo, eyeFlowScore: parsed.eyeFlowScore, crop9x16Safe: parsed.crop9x16Safe, pins: parsed.pins,
  };
}

/** 본인 Gemini 무료 키가 등록된 경우에만 `gemini-2.5-flash` 비전 심화 점검을 실행하고 유료 초과를 차단한다. */
export async function runGeminiFreeVisionReadabilityAudit(options: {
  readonly panel: EasyComicPanel; readonly characters: readonly EasyComicCharacter[]; readonly formatId: EasyComicFormatId;
  readonly panelNumber?: number; readonly panelImageBase64?: string | null; readonly imageMimeType?: GeminiInlineMimeType;
  readonly checkCrop9x16?: boolean; readonly maxOutputTokens?: number;
  readonly configuration?: UserAiConfiguration; readonly fetchImpl?: typeof fetch; readonly signal?: AbortSignal;
}): Promise<GeminiVisionReadabilityResult> {
  const snapshot = getUserAiSnapshot();
  const configuration = options.configuration ?? snapshot.configuration;
  const localAudit = auditComicPanelReadability(options.panel, options.formatId, options.panelNumber ?? 1, { checkCrop9x16: options.checkCrop9x16 });
  const availability = resolveGeminiFreeVisionAvailability(configuration);
  if (!availability.available) return visionFailure(availability.reason === "ready" ? "no-key" : availability.reason, availability.noticeKo, localAudit.summaryKo);
  const { free } = findGeminiConnection(configuration);
  if (!free) return visionFailure("no-key", NO_GEMINI_KEY_NOTICE_KO, localAudit.summaryKo);

  const pngBase64 = options.panelImageBase64 !== undefined
    ? options.panelImageBase64
    : await rasterizeSvgToPngBase64(renderComicPanelSvg(options.panel, options.characters, options.formatId, options.panelNumber ?? 1));
  const spec = buildGeminiFreeVisionRequest({
    panel: options.panel, audit: localAudit, panelImageBase64: pngBase64, imageMimeType: options.imageMimeType,
    maxOutputTokens: options.maxOutputTokens, checkCrop9x16: options.checkCrop9x16,
  });
  const native = await callGeminiNativeGenerateContent({
    connection: free, model: GEMINI_VISION_FREE_MODEL, parts: spec.body.contents[0].parts,
    generationConfig: spec.body.generationConfig, maxOutputTokensCap: GEMINI_VISION_MAX_OUTPUT_TOKENS,
    fetchImpl: options.fetchImpl, signal: options.signal,
  });
  return finishVisionNativeCall(native, {
    snapshotRevision: snapshot.revision, explicitConfig: Boolean(options.configuration), fallbackSummary: localAudit.summaryKo,
    fallbackError: "Gemini 무료 비전 점검을 완료하지 못했어요.", maxOutputTokens: spec.maxOutputTokens, pinPrefix: "gemini", modeLabel: "무료 비전 점검 완료 (유료 초과 차단)",
  });
}

/** 업로드한 외부 PNG/WebP/JPEG 컷 이미지를 180 KiB 이하로 경량화해 Gemini 비전 가독성 점검을 실행한다. */
export async function analyzeUploadedCutImageWithGemini(options: {
  readonly file: File; readonly checkCrop9x16?: boolean; readonly maxOutputTokens?: number;
  readonly configuration?: UserAiConfiguration; readonly allowUserFundedByok?: boolean;
  readonly fetchImpl?: typeof fetch; readonly signal?: AbortSignal;
}): Promise<GeminiVisionReadabilityResult> {
  const snapshot = getUserAiSnapshot();
  const configuration = options.configuration ?? snapshot.configuration;
  const fallbackSummary = "외부 컷 비전 점검을 완료하지 못했어요.";
  const { free, paidOnly } = findGeminiConnection(configuration);
  const selectedConnection = free ?? (options.allowUserFundedByok === true ? paidOnly : null);
  if (!selectedConnection || (selectedConnection.costPolicy === "provider-free-tier" && !resolveGeminiFreeVisionAvailability(configuration).available)) {
    const availability = resolveGeminiFreeVisionAvailability(configuration);
    return visionFailure(availability.reason === "ready" ? "no-key" : availability.reason, availability.noticeKo, fallbackSummary);
  }
  let compressed: Awaited<ReturnType<typeof compressImageFileForGeminiVision>>;
  try { compressed = await compressImageFileForGeminiVision(options.file); } catch (error) {
    return visionFailure("http-error", error instanceof Error ? error.message : "업로드한 이미지를 읽을 수 없어요.", fallbackSummary, GEMINI_VISION_UPLOAD_MAX_OUTPUT_TOKENS, selectedConnection.costPolicy === "provider-free-tier");
  }
  const maxOutputTokens = Math.min(GEMINI_VISION_UPLOAD_MAX_OUTPUT_TOKENS, Math.max(96, Math.trunc(options.maxOutputTokens ?? GEMINI_VISION_UPLOAD_MAX_OUTPUT_TOKENS)));
  const promptText = [
    "업로드된 한국어 웹툰 컷 이미지를 점검하고 지정된 JSON 스키마(summaryKo, eyeFlowScore, crop9x16Safe, pins)로만 답하세요.",
    "말풍선·인물 가림(occlusion), 시선 흐름(eye-flow), 한국어 대사 오탈자·띄어쓰기(typo), 대비·가독성(contrast)을 좌표(xPct, yPct 0~100)와 수정안(fixKo)으로 짚어 주세요.",
    options.checkCrop9x16
      ? "특히 9:16 세로 쇼츠 중앙 크롭 안전선(가로 중앙 31.640625%) 밖으로 말풍선이나 핵심 인물이 잘리는지도 pins(crop-9x16)와 crop9x16Safe에 반드시 포함하세요."
      : "중앙 9:16 세로 크롭 안전성(crop9x16Safe)도 함께 판정해 주세요.",
  ].join("\n");
  const native = await callGeminiNativeGenerateContent({
    connection: selectedConnection, model: GEMINI_VISION_FREE_MODEL,
    parts: [{ text: promptText }, { inlineData: { mimeType: compressed.mimeType, data: compressed.base64 } }],
    generationConfig: { temperature: 0.2, maxOutputTokens, responseMimeType: "application/json", responseSchema: GEMINI_VISION_QA_RESPONSE_SCHEMA },
    allowUserFundedByok: options.allowUserFundedByok === true, maxOutputTokensCap: GEMINI_VISION_UPLOAD_MAX_OUTPUT_TOKENS,
    fetchImpl: options.fetchImpl, signal: options.signal,
  });
  return finishVisionNativeCall(native, {
    snapshotRevision: snapshot.revision, explicitConfig: Boolean(options.configuration), fallbackSummary: "업로드한 컷 비전 점검을 마쳤어요.",
    fallbackError: fallbackSummary, maxOutputTokens, pinPrefix: "upload-gemini",
    modeLabel: selectedConnection.costPolicy === "provider-free-tier" ? "무료 비전 점검 완료 (유료 초과 차단)" : "BYOK 비전 점검 완료",
  });
}
