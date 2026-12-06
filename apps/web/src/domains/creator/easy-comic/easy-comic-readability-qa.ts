/**
 * 쉬운 웹툰 제작실 컷 가독성 사전 점검 엔진.
 *
 * - ₩0 로컬 기하 점검(즉시 결정론): 말풍선·인물 얼굴 겹침 면적, 효과음 스탬프 충돌,
 *   모바일 세로 스크롤 기준 대사 길이·줄 수·여백 밀도·실효 폰트 크기를 계산하고
 *   충돌을 해소하는 안전 좌표 패치(`computeReadabilityAutoFixPatch`)를 반환한다.
 * - Gemini 무료 티어 비전 어댑터: `getUserAiSnapshot()`에서 본인 Gemini 무료 키가
 *   등록된 경우에만 `gemini-2.5-flash`(`maxOutputTokens <= 320`, 유료 초과 차단) 요청을
 *   생성·호출하며, 미등록 시 AI 설정(/studio/ai-lab) 연결 안내를 정직하게 반환한다.
 */

import { getFreeAiRuntimeBudgetSnapshot, recordFreeAiRuntimeResponse } from "@/shared/ai/free-ai-runtime-budget";
import { getUserAiSnapshot } from "@/shared/ai/user-ai-store";
import { userAiConnectionApiKeys, type UserAiConfiguration, type UserAiConnection } from "@/shared/ai/user-ai-types";

import {
  getEasyComicFormat, getEasyComicShotAngle,
  type EasyComicCharacter, type EasyComicFormatId, type EasyComicPanel, type EasyComicSpeakerSlot,
} from "./easy-comic-catalog";
import { computeSmartBubbleLayout, renderComicPanelSvg } from "./easy-comic-svg-renderer";

export const GEMINI_VISION_FREE_MODEL = "gemini-2.5-flash" as const;
export const GEMINI_VISION_MAX_OUTPUT_TOKENS = 320 as const;
export const GEMINI_GENERATE_CONTENT_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent" as const;
export const NO_GEMINI_KEY_NOTICE_KO = "₩0 로컬 기하 점검 완료 · AI 심화는 AI 설정(/studio/ai-lab)에서 본인 무료 Gemini 키 연결 시 활성화" as const;

/** 375px 모바일 뷰포트에서 좌우 여백을 제외한 세로 스크롤 콘텐츠 기준 폭(px). */
export const MOBILE_SCROLL_CONTENT_WIDTH_PX = 360;
export const MOBILE_MIN_FONT_PX = 11.5;
export const MAX_RECOMMENDED_LINES = 3;
export const MAX_RECOMMENDED_CHARS = 42;
export const MAX_BUBBLE_AREA_RATIO = 0.28;
export const MIN_EDGE_CLEARANCE_PX = 12;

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
  | "dialogue-lines-dense" | "dialogue-truncated" | "bubble-density-high" | "edge-crowding" | "empty-dialogue";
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
    readonly contents: readonly [{
      readonly role: "user";
      readonly parts: readonly ({ readonly text: string } | { readonly inlineData: { readonly mimeType: "image/png"; readonly data: string } })[];
    }];
    readonly generationConfig: { readonly temperature: number; readonly maxOutputTokens: number; readonly responseMimeType: "application/json" };
  };
}
export interface GeminiVisionReadabilityResult {
  readonly ok: boolean;
  readonly status: "completed" | "no-key" | "paid-blocked" | "budget-blocked" | "quota-blocked" | "http-error" | "network-error";
  readonly model: typeof GEMINI_VISION_FREE_MODEL; readonly maxOutputTokens: number; readonly paidOverageBlocked: true;
  readonly noticeKo: string; readonly summaryKo: string; readonly suggestionsKo: readonly string[];
}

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
  const tiltLift = Math.round(approxWidth * 0.16);
  const height = lines.length * 30 + 4 + tiltLift;
  return { x: Math.round(format.panelWidth * 0.16) - 6, y: Math.round(format.panelHeight * 0.84) - height + 6, width: approxWidth + 8, height };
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
  panel: EasyComicPanel,
  formatId: EasyComicFormatId,
  faceBoxes: readonly CharacterFaceBox[],
  sfxBounds: RectBox | null,
  offsetX: number,
  offsetY: number,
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
  return { layout, bubbleBounds, faceOverlaps, totalFaceOverlapAreaPx, sfxOverlapAreaPx, minEdgeClearancePx };
}

/** 겹침과 경계 밀집을 최소화하는 안전한 말풍선 상대 좌표(`offsetX`, `offsetY`) 패치를 계산한다. */
export function computeReadabilityAutoFixPatch(panel: EasyComicPanel, formatId: EasyComicFormatId): ReadabilityAutoFixPatch {
  const faceBoxes = computeCharacterFaceBoxes(panel, formatId);
  const sfxBounds = computeSfxStampBounds(panel, formatId);
  const current = evaluateCandidateMetrics(panel, formatId, faceBoxes, sfxBounds, panel.bubble.offsetX, panel.bubble.offsetY);
  const beforeOverlap = current.totalFaceOverlapAreaPx + current.sfxOverlapAreaPx;
  if (beforeOverlap === 0 && current.minEdgeClearancePx >= MIN_EDGE_CLEARANCE_PX) {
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
      const movePenalty = Math.abs(cx - panel.bubble.offsetX) * 0.6 + Math.abs(cy - panel.bubble.offsetY) * 0.4;
      const score = totalOverlap * 1000 + edgePenalty + movePenalty + Math.abs(cx) * 0.25 + Math.max(0, cy) * 0.2;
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

/** 컷 한 장의 말풍선·얼굴·효과음·모바일 스크롤 가독성을 즉시 결정론적으로 점검한다. */
export function auditComicPanelReadability(panel: EasyComicPanel, formatId: EasyComicFormatId, panelNumber = 1): PanelReadabilityAuditResult {
  const format = getEasyComicFormat(formatId);
  const faceBoxes = computeCharacterFaceBoxes(panel, formatId);
  const sfxBounds = computeSfxStampBounds(panel, formatId);
  const m = evaluateCandidateMetrics(panel, formatId, faceBoxes, sfxBounds, panel.bubble.offsetX, panel.bubble.offsetY);
  const charCount = panel.bubble.text.trim().length;
  const fullLines = countFullWrappedLines(panel.bubble.text, panel.bubble.style, format.panelWidth, m.layout.fontSize);
  const wrappedTruncated = fullLines > 5;
  const lineCount = m.layout.lines.length;
  const effectiveMobileFontPx = Math.round(m.layout.fontSize * Math.min(1, MOBILE_SCROLL_CONTENT_WIDTH_PX / format.panelWidth) * 10) / 10;
  const bubbleAreaRatio = (m.bubbleBounds.width * m.bubbleBounds.height) / (format.panelWidth * format.panelHeight);

  const issues: ReadabilityIssue[] = [];
  const add = (code: ReadabilityIssueCode, severity: "error" | "warn", titleKo: string, detailKo: string, canAutoFix = false) =>
    issues.push({ code, severity, titleKo, detailKo, canAutoFix });
  if (charCount === 0) add("empty-dialogue", "warn", "비어 있는 대사", "대사를 입력하면 독자가 장면 맥락을 바로 읽을 수 있어요.");
  if (m.totalFaceOverlapAreaPx > 0) add("face-overlap", "error", "말풍선이 인물 얼굴을 가림", `말풍선이 인물 얼굴 영역과 ${m.totalFaceOverlapAreaPx.toLocaleString("en-US")}px² 겹쳐 표정이 가려져요.`, true);
  if (m.sfxOverlapAreaPx > 0) add("sfx-overlap", "error", "말풍선과 효과음 스탬프 충돌", `'${panel.sfxText.trim()}' 효과음과 말풍선이 ${m.sfxOverlapAreaPx.toLocaleString("en-US")}px² 겹쳤어요.`, true);
  if (wrappedTruncated) add("dialogue-truncated", "error", "대사 5줄 초과 잘림 위험", `대사가 ${fullLines}줄로 늘어나 5줄까지만 렌더되고 뒷부분이 잘려요.`);
  else if (lineCount > MAX_RECOMMENDED_LINES) add("dialogue-lines-dense", "warn", "모바일 대사 줄 수 밀집", `모바일 세로 스크롤에서는 한 말풍선 ${MAX_RECOMMENDED_LINES}줄 이하를 권장해요(현재 ${lineCount}줄).`);
  if (charCount > MAX_RECOMMENDED_CHARS) add("dialogue-too-long", "warn", "긴 대사 호흡", `모바일 컷당 ${MAX_RECOMMENDED_CHARS}자 이하로 줄이면 한눈에 읽혀요(현재 ${charCount}자).`);
  if (effectiveMobileFontPx < MOBILE_MIN_FONT_PX) add("mobile-font-small", "warn", "모바일 실측 글자 작음", `375px 모바일 화면 환산 글자 크기가 ${effectiveMobileFontPx.toFixed(1)}px로 권장선(${MOBILE_MIN_FONT_PX}px)보다 작아요.`);
  if (bubbleAreaRatio > MAX_BUBBLE_AREA_RATIO) add("bubble-density-high", "warn", "말풍선 면적 과밀", `말풍선이 컷 면적의 ${Math.round(bubbleAreaRatio * 100)}%를 차지해 배경 여백이 좁아요.`);
  if (m.minEdgeClearancePx < MIN_EDGE_CLEARANCE_PX) add("edge-crowding", "warn", "컷 테두리 여백 부족", `말풍선과 컷 프레임 사이 여백이 ${m.minEdgeClearancePx}px로 좁아요.`, true);

  const autoFixPatch = computeReadabilityAutoFixPatch(panel, formatId);
  const passed = issues.length === 0;
  return {
    panelId: panel.id, panelNumber, formatId, panelWidth: format.panelWidth, panelHeight: format.panelHeight,
    bubbleBounds: m.bubbleBounds, faceBoxes, sfxBounds, faceOverlaps: m.faceOverlaps,
    totalFaceOverlapAreaPx: m.totalFaceOverlapAreaPx, hasFaceCollision: m.totalFaceOverlapAreaPx > 0,
    sfxOverlapAreaPx: m.sfxOverlapAreaPx, hasSfxCollision: m.sfxOverlapAreaPx > 0,
    charCount, lineCount, wrappedTruncated, effectiveMobileFontPx, bubbleAreaRatio, minEdgeClearancePx: m.minEdgeClearancePx,
    issues, issueCount: issues.length, passed, autoFixPatch,
    summaryKo: passed ? `${panelNumber}번 컷 가독성 점검 통과 (₩0 로컬 기하)` : `${panelNumber}번 컷에서 점검 항목 ${issues.length}건을 찾았어요.`,
  };
}

function isGeminiEndpoint(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash && url.hostname.toLowerCase() === "generativelanguage.googleapis.com";
  } catch { return false; }
}

function findGeminiConnection(configuration: UserAiConfiguration): { readonly free: UserAiConnection | null; readonly paidOnly: UserAiConnection | null } {
  const assignedId = configuration.assignments.text ?? configuration.assignments.inference;
  const sorted = configuration.connections
    .filter((conn) => conn.enabled !== false && isGeminiEndpoint(conn.baseUrl))
    .sort((a, b) => (a.id === assignedId ? -1 : b.id === assignedId ? 1 : (a.priority ?? 100) - (b.priority ?? 100)));
  let paidOnly: UserAiConnection | null = null;
  for (const conn of sorted) {
    const activeKey = userAiConnectionApiKeys(conn)[0]?.apiKey?.trim() || conn.apiKey.trim();
    if (!activeKey) continue;
    if (conn.costPolicy === "provider-free-tier") return { free: { ...conn, apiKey: activeKey }, paidOnly };
    paidOnly ??= conn;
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
  readonly panel: EasyComicPanel; readonly audit: PanelReadabilityAuditResult; readonly panelImageBase64?: string | null; readonly maxOutputTokens?: number;
}): GeminiVisionAuditRequestSpec {
  const maxOutputTokens = Math.min(GEMINI_VISION_MAX_OUTPUT_TOKENS, Math.max(64, Math.trunc(input.maxOutputTokens ?? GEMINI_VISION_MAX_OUTPUT_TOKENS)));
  const promptText = [
    "한국어 모바일 웹툰 컷 가독성을 짧게 점검하고 JSON({\"summaryKo\":\"...\",\"suggestionsKo\":[\"...\",\"...\"]})만 답하세요.",
    `규격: ${input.audit.panelWidth}x${input.audit.panelHeight}, 화자: ${input.panel.bubble.speakerSlot}, 대사(${input.audit.charCount}자/${input.audit.lineCount}줄): "${input.panel.bubble.text}"`,
    `로컬 기하: 얼굴 겹침 ${input.audit.totalFaceOverlapAreaPx}px², 효과음 겹침 ${input.audit.sfxOverlapAreaPx}px², 모바일 글자 ${input.audit.effectiveMobileFontPx}px.`,
  ].join("\n");
  const parts = input.panelImageBase64
    ? [{ text: promptText }, { inlineData: { mimeType: "image/png" as const, data: input.panelImageBase64 } }] as const
    : [{ text: promptText }] as const;
  return {
    endpoint: GEMINI_GENERATE_CONTENT_URL, model: GEMINI_VISION_FREE_MODEL, maxOutputTokens, paidOverageBlocked: true,
    body: { contents: [{ role: "user", parts }], generationConfig: { temperature: 0.2, maxOutputTokens, responseMimeType: "application/json" } },
  };
}

async function rasterizeSvgToPngBase64(svgMarkup: string): Promise<string | null> {
  if (typeof document === "undefined" || typeof Image === "undefined" || typeof URL.createObjectURL !== "function") return null;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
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

const visionFailure = (status: GeminiVisionReadabilityResult["status"], noticeKo: string, summaryKo: string, maxOutputTokens: number = GEMINI_VISION_MAX_OUTPUT_TOKENS): GeminiVisionReadabilityResult => ({
  ok: false, status, model: GEMINI_VISION_FREE_MODEL, maxOutputTokens, paidOverageBlocked: true, noticeKo, summaryKo, suggestionsKo: [],
});

/** 본인 Gemini 무료 키가 등록된 경우에만 `gemini-2.5-flash` 비전 심화 점검을 실행하고 유료 초과를 차단한다. */
export async function runGeminiFreeVisionReadabilityAudit(options: {
  readonly panel: EasyComicPanel; readonly characters: readonly EasyComicCharacter[]; readonly formatId: EasyComicFormatId;
  readonly panelNumber?: number; readonly panelImageBase64?: string | null; readonly maxOutputTokens?: number;
  readonly configuration?: UserAiConfiguration; readonly fetchImpl?: typeof fetch; readonly signal?: AbortSignal;
}): Promise<GeminiVisionReadabilityResult> {
  const snapshot = getUserAiSnapshot();
  const configuration = options.configuration ?? snapshot.configuration;
  const localAudit = auditComicPanelReadability(options.panel, options.formatId, options.panelNumber ?? 1);
  const availability = resolveGeminiFreeVisionAvailability(configuration);
  if (!availability.available) return visionFailure(availability.reason === "ready" ? "no-key" : availability.reason, availability.noticeKo, localAudit.summaryKo);
  const { free } = findGeminiConnection(configuration);
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (!free || typeof fetchFn !== "function") return visionFailure("network-error", NO_GEMINI_KEY_NOTICE_KO, localAudit.summaryKo);

  const pngBase64 = options.panelImageBase64 !== undefined
    ? options.panelImageBase64
    : await rasterizeSvgToPngBase64(renderComicPanelSvg(options.panel, options.characters, options.formatId, options.panelNumber ?? 1));
  const spec = buildGeminiFreeVisionRequest({ panel: options.panel, audit: localAudit, panelImageBase64: pngBase64, maxOutputTokens: options.maxOutputTokens });

  try {
    const response = await fetchFn(spec.endpoint, {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": free.apiKey },
      body: JSON.stringify(spec.body), credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store", signal: options.signal,
    });
    await recordFreeAiRuntimeResponse(free, response.status, response.headers);
    if (!options.configuration && snapshot.revision !== getUserAiSnapshot().revision) {
      return visionFailure("network-error", "AI 설정이 잠기거나 변경되어 비전 점검 결과를 반영하지 않았어요.", localAudit.summaryKo, spec.maxOutputTokens);
    }
    if (response.status === 402 || response.status === 429) return visionFailure("quota-blocked", `Gemini 무료 한도 초과(HTTP ${response.status})로 유료 전환 없이 즉시 중단했어요.`, localAudit.summaryKo, spec.maxOutputTokens);
    if (!response.ok) return visionFailure("http-error", `Gemini 비전 응답을 받지 못했어요 (HTTP ${response.status}).`, localAudit.summaryKo, spec.maxOutputTokens);
    const json = (await response.json()) as { readonly candidates?: readonly { readonly content?: { readonly parts?: readonly { readonly text?: string }[] } }[] };
    const sanitized = (json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "").replaceAll(free.apiKey, "[비밀정보 제거]");
    let summaryKo = sanitized || localAudit.summaryKo;
    let suggestionsKo: string[] = [];
    try {
      const parsed = JSON.parse(sanitized) as { summaryKo?: unknown; suggestionsKo?: unknown };
      if (typeof parsed.summaryKo === "string" && parsed.summaryKo.trim()) summaryKo = parsed.summaryKo.trim();
      if (Array.isArray(parsed.suggestionsKo)) suggestionsKo = parsed.suggestionsKo.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 4);
    } catch { suggestionsKo = sanitized ? [sanitized.slice(0, 180)] : []; }
    return { ok: true, status: "completed", model: GEMINI_VISION_FREE_MODEL, maxOutputTokens: spec.maxOutputTokens, paidOverageBlocked: true, noticeKo: `${GEMINI_VISION_FREE_MODEL} 무료 비전 점검 완료 (유료 초과 차단)`, summaryKo, suggestionsKo };
  } catch {
    return visionFailure("network-error", "Gemini 무료 비전 요청 중 네트워크 연결에 실패했어요. 로컬 점검 결과는 그대로 유지돼요.", localAudit.summaryKo, spec.maxOutputTokens);
  }
}
