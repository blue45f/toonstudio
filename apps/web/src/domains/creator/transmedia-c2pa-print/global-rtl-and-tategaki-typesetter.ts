/**
 * 아랍어 RTL 보호 미러링 가드 및 일본어 세로쓰기(Tategaki)·후리가나(Ruby)·縦中横 조판 엔진.
 *
 * - Unicode 스크립트 인식 Bidi 격리(라틴 확장·키릴·그리스·결합 발음구별기호 보존 + 줄 단위 격리).
 * - 말풍선·텍스트 보유 요소 무조건 `mirrorArtworkX: false` 강제 + 추이적 행 버킷 RTL 정렬.
 * - O(n) 선형 루비 파서(`｜base《ruby》` 우선 + 한자 연속 매칭), Intl.Segmenter 그래핌 분할,
 *   전각 숫자/감탄부호 縦中横, 연속 금칙(`。」`) 루프 처리.
 */

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type RtlFlipPolicy = "mirror-artwork" | "preserve-orientation";
export type RtlBalloonTailSide = "left" | "right" | "center";
export type RtlElementKind =
  | "general"
  | "wristwatch"
  | "signage-text"
  | "heart-anatomy"
  | "handed-weapon"
  | "brand-logo"
  | "clock-dial"
  | "map-compass";

export interface RtlPanelElementInput {
  readonly elementId: string;
  readonly label: string;
  readonly kind: RtlElementKind;
  readonly flipPolicy?: RtlFlipPolicy;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly isDialogueBalloon?: boolean;
  readonly tailSide?: RtlBalloonTailSide;
  readonly text?: string;
}

export interface RtlPanelInput {
  readonly panelId: string;
  readonly readingOrder: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly elements: readonly RtlPanelElementInput[];
}

export interface RtlPageInput {
  readonly pageId: string;
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly panels: readonly RtlPanelInput[];
}

export interface MirroredRtlElement {
  readonly elementId: string;
  readonly label: string;
  readonly kind: RtlElementKind;
  readonly effectiveFlipPolicy: RtlFlipPolicy;
  readonly mirroredX: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly mirrorArtworkX: boolean;
  readonly isDialogueBalloon: boolean;
  readonly mirroredTailSide?: RtlBalloonTailSide;
  readonly bidiIsolatedText?: string;
  readonly protectionReasonKo?: string;
}

export interface MirroredRtlPanel {
  readonly panelId: string;
  readonly originalReadingOrder: number;
  readonly rtlReadingOrder: number;
  readonly originalX: number;
  readonly mirroredX: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly elements: readonly MirroredRtlElement[];
}

export interface ArabicRtlMirrorResult {
  readonly pageId: string;
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly readingDirection: "rtl";
  readonly mirroredPanels: readonly MirroredRtlPanel[];
  readonly protectedElementCount: number;
  readonly mirroredArtworkCount: number;
  readonly bidiIsolatedCount: number;
  readonly auditNotesKo: readonly string[];
}

const ALWAYS_PROTECTED_KINDS: ReadonlySet<RtlElementKind> = new Set([
  "wristwatch", "signage-text", "heart-anatomy", "handed-weapon", "brand-logo", "clock-dial", "map-compass",
]);

const PROTECTED_REASON_KO: Readonly<Record<RtlElementKind, string>> = Object.freeze({
  general: "작가가 좌우 반전 금지(preserve-orientation)를 지정했습니다.",
  wristwatch: "손목시계 문자판·착용 방향 보존을 위해 위치만 미러링하고 아트워크 반전을 금지했습니다.",
  "signage-text": "배경 간판 문자가 거울상으로 뒤집히지 않도록 아트워크 반전을 금지했습니다.",
  "heart-anatomy": "심장·해부학적 좌우 방향 보존을 위해 아트워크 반전을 금지했습니다.",
  "handed-weapon": "오른손 무기·도구 파지 연속성을 지키기 위해 아트워크 반전을 금지했습니다.",
  "brand-logo": "브랜드 로고·상표 변형을 막기 위해 위치만 미러링했습니다.",
  "clock-dial": "시계 바늘·숫자 진행 방향 보존을 위해 아트워크 반전을 금지했습니다.",
  "map-compass": "지도 방위표(동·서) 왜곡을 막기 위해 아트워크 반전을 금지했습니다.",
});

export const UNICODE_LRI = "\u2066";
export const UNICODE_RLI = "\u2067";
export const UNICODE_PDI = "\u2069";
export const MAX_RUBY_MARKUP_CODEPOINTS = 20_000;

const LTR_SCRIPT_RUN_REGEX =
  /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Nd}][\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Nd}\p{M}]*(?:[ \t._:/+-]+[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Nd}][\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Nd}\p{M}]*)*/gu;

function sanitizeFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function normalizeRect(
  x: number, y: number, w: number, h: number, labelKo: string, auditNotesKo: string[],
): { x: number; y: number; width: number; height: number } {
  let nx = sanitizeFinite(x, 0);
  let ny = sanitizeFinite(y, 0);
  let nw = sanitizeFinite(w, 1);
  let nh = sanitizeFinite(h, 1);
  if (nw < 0) { nx += nw; nw = -nw; auditNotesKo.push(`${labelKo}의 음수 너비를 정규화했습니다.`); }
  if (nh < 0) { ny += nh; nh = -nh; auditNotesKo.push(`${labelKo}의 음수 높이를 정규화했습니다.`); }
  return { x: Number(nx.toFixed(2)), y: Number(ny.toFixed(2)), width: Math.max(1, Number(nw.toFixed(2))), height: Math.max(1, Number(nh.toFixed(2))) };
}

function mirrorX(containerWidth: number, x: number, width: number): number {
  return Number((containerWidth - (x + width)).toFixed(2));
}

function flipTailSide(side: RtlBalloonTailSide): RtlBalloonTailSide {
  return side === "left" ? "right" : side === "right" ? "left" : "center";
}

function stripRawBidiControls(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code === 0x061c || code === 0x200e || code === 0x200f || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) {
      continue;
    }
    out += raw[i];
  }
  return out;
}

/**
 * 아랍어 RTL 문장 내부의 라틴(악센트/확장 포함)·키릴·그리스·숫자 토큰을 LRI/PDI로 감싸고,
 * 줄바꿈(`\n`) 단위마다 독립적으로 RLI/PDI 격리를 적용한다.
 */
export function isolateArabicBidiText(raw: string): string {
  const cleaned = stripRawBidiControls(raw);
  const lines = cleaned.split(/\r?\n/);
  const isolatedLines = lines.map((line) => {
    const trimmed = line.trim();
    if (trimmed.length === 0) return "";
    const withLtrRuns = trimmed.replace(LTR_SCRIPT_RUN_REGEX, (match) => `${UNICODE_LRI}${match}${UNICODE_PDI}`);
    return `${UNICODE_RLI}${withLtrRuns}${UNICODE_PDI}`;
  });
  return isolatedLines.join("\n").trim();
}

/** 아랍어 RTL 보호 미러링: 좌표는 우→좌로 반전하고 보호 요소·말풍선·텍스트는 내부 아트워크 반전을 금지한다. */
export function mirrorEpisodeForArabicRtl(page: RtlPageInput): ArabicRtlMirrorResult {
  const pageWidth = Math.max(1, sanitizeFinite(page.pageWidth, 800));
  const pageHeight = Math.max(1, sanitizeFinite(page.pageHeight, 1280));
  const auditNotesKo: string[] = [];

  let protectedElementCount = 0;
  let mirroredArtworkCount = 0;
  let bidiIsolatedCount = 0;

  const rawMirrored = page.panels.map((panel, panelIdx) => {
    const pRect = normalizeRect(panel.x, panel.y, panel.width, panel.height, `패널 ${panel.panelId}`, auditNotesKo);
    if (pRect.x < 0 || pRect.y < 0 || pRect.x + pRect.width > pageWidth || pRect.y + pRect.height > pageHeight) {
      auditNotesKo.push(`패널 ${panel.panelId}의 좌표가 페이지 경계(${pageWidth}×${pageHeight})를 벗어났습니다.`);
    }

    const elements: MirroredRtlElement[] = panel.elements.map((el) => {
      const eRect = normalizeRect(el.x, el.y, el.width, el.height, `요소 ${el.elementId}`, auditNotesKo);
      if (eRect.x < 0 || eRect.y < 0 || eRect.x + eRect.width > pRect.width || eRect.y + eRect.height > pRect.height) {
        auditNotesKo.push(resolveJosa(`패널 ${panel.panelId} 내부 요소 "${el.label}"이(가) 패널 경계를 벗어났습니다.`));
      }

      const isBalloon = el.isDialogueBalloon === true;
      const hasText = typeof el.text === "string" && el.text.trim().length > 0;
      const isProtected =
        isBalloon || hasText || el.flipPolicy === "preserve-orientation" || ALWAYS_PROTECTED_KINDS.has(el.kind);
      const effectiveFlipPolicy: RtlFlipPolicy = isProtected ? "preserve-orientation" : "mirror-artwork";

      if (isProtected) {
        protectedElementCount += 1;
        if (el.flipPolicy === "mirror-artwork") {
          auditNotesKo.push(`패널 ${panel.panelId}의 보호 요소 "${el.label}" 반전 요청을 가드가 자동 차단했습니다.`);
        }
      } else {
        mirroredArtworkCount += 1;
      }

      const bidiIsolatedText = (isBalloon || hasText) && typeof el.text === "string" ? isolateArabicBidiText(el.text) : undefined;
      if (bidiIsolatedText && bidiIsolatedText.length > 0) bidiIsolatedCount += 1;

      const reason = isBalloon || hasText
        ? "말풍선·문자 포함 요소는 글자 반전 방지를 위해 아트워크 수평 반전을 금지하고 꼬리 방향만 반전했습니다."
        : isProtected
          ? PROTECTED_REASON_KO[el.kind]
          : undefined;

      return {
        elementId: el.elementId, label: el.label, kind: el.kind, effectiveFlipPolicy,
        mirroredX: mirrorX(pRect.width, eRect.x, eRect.width), y: eRect.y, width: eRect.width, height: eRect.height,
        mirrorArtworkX: !isProtected, isDialogueBalloon: isBalloon,
        mirroredTailSide: isBalloon && el.tailSide ? flipTailSide(el.tailSide) : undefined,
        bidiIsolatedText, protectionReasonKo: reason,
      };
    });

    return {
      panelId: panel.panelId, originalReadingOrder: Number.isFinite(panel.readingOrder) ? panel.readingOrder : panelIdx + 1,
      originalIndex: panelIdx, originalX: pRect.x, mirroredX: mirrorX(pageWidth, pRect.x, pRect.width),
      y: pRect.y, width: pRect.width, height: pRect.height, elements,
    };
  });

  // 추이적(transitive) 행 버킷 생성: 상단 y 오름차순으로 스캔하며 겹침/32px 허용치 내 행 밴드 배정
  const byTop = [...rawMirrored].sort((a, b) => a.y - b.y || a.originalReadingOrder - b.originalReadingOrder || a.originalIndex - b.originalIndex);
  const bucketByPanelIndex = new Map<number, number>();
  let currentBucket = -1;
  let bandTopY = Number.NEGATIVE_INFINITY;
  let bandBottomY = Number.NEGATIVE_INFINITY;

  for (const panel of byTop) {
    const overlap = Math.min(bandBottomY, panel.y + panel.height) - Math.max(bandTopY, panel.y);
    const minH = Math.min(Math.max(1, bandBottomY - bandTopY), panel.height);
    const belongsToBand = currentBucket >= 0 && (panel.y - bandTopY <= 32 || overlap >= minH * 0.4);
    if (!belongsToBand) {
      currentBucket += 1;
      bandTopY = panel.y;
      bandBottomY = panel.y + panel.height;
    } else {
      bandBottomY = Math.max(bandBottomY, panel.y + panel.height);
    }
    bucketByPanelIndex.set(panel.originalIndex, currentBucket);
  }

  const sortedForRtl = [...rawMirrored].sort((a, b) => {
    const ba = bucketByPanelIndex.get(a.originalIndex) ?? 0;
    const bb = bucketByPanelIndex.get(b.originalIndex) ?? 0;
    if (ba !== bb) return ba - bb;
    const rightDiff = b.mirroredX + b.width - (a.mirroredX + a.width);
    if (Math.abs(rightDiff) > 0.01) return rightDiff;
    return a.originalReadingOrder - b.originalReadingOrder || a.originalIndex - b.originalIndex;
  });

  const mirroredPanels: MirroredRtlPanel[] = sortedForRtl.map((panel, idx) => ({
    panelId: panel.panelId,
    originalReadingOrder: panel.originalReadingOrder,
    rtlReadingOrder: idx + 1,
    originalX: panel.originalX,
    mirroredX: panel.mirroredX,
    y: panel.y,
    width: panel.width,
    height: panel.height,
    elements: panel.elements,
  }));

  if (protectedElementCount > 0) {
    auditNotesKo.push(`보호 대상 ${protectedElementCount}건은 좌표만 미러링하고 원본 아트워크 방향을 보존했습니다.`);
  }

  return {
    pageId: page.pageId,
    pageWidth,
    pageHeight,
    readingDirection: "rtl",
    mirroredPanels,
    protectedElementCount,
    mirroredArtworkCount,
    bidiIsolatedCount,
    auditNotesKo,
  };
}

// ---------------------------------------------------------------------------
// 일본어 세로쓰기(Tategaki) + 후리가나(Ruby) + 縦中横(Tate-chu-yoko) 조판기
// ---------------------------------------------------------------------------

export interface TategakiTextSegment {
  readonly type: "text";
  readonly text: string;
}

export interface TategakiRubySegment {
  readonly type: "ruby";
  readonly base: string;
  readonly ruby: string;
}

export type TategakiInputSegment = TategakiTextSegment | TategakiRubySegment;

export interface TategakiTypesetOptions {
  readonly maxCharsPerColumn: number;
  readonly maxColumns: number;
  readonly fontSizePx?: number;
  readonly rubyFontSizePx?: number;
  readonly columnPitchPx?: number;
  readonly autoTateChuYoko?: boolean;
}

export interface TategakiGlyphCell {
  readonly displayText: string;
  readonly originalText: string;
  readonly rowIndex: number;
  readonly cellSpan: number;
  readonly tateChuYoko: boolean;
  readonly rotatedPunctuation: boolean;
  readonly hangingPunctuation: boolean;
  readonly rubyText?: string;
  readonly rubyOffsetXFromCenterPx?: number;
  readonly rubyOverhangCells?: number;
}

export interface TategakiColumn {
  readonly columnIndex: number;
  readonly xPx: number;
  readonly usedCells: number;
  readonly glyphs: readonly TategakiGlyphCell[];
}

export interface KinsokuAdjustmentRecord {
  readonly kind: "gyoto-oidashi" | "gyoto-burasage" | "gyomatsu-oidashi";
  readonly character: string;
  readonly columnIndex: number;
  readonly noteKo: string;
}

export interface TategakiTypesetResult {
  readonly writingMode: "vertical-rl";
  readonly columns: readonly TategakiColumn[];
  readonly totalColumns: number;
  readonly maxColumns: number;
  readonly hasOverflow: boolean;
  readonly overflowColumnCount: number;
  readonly tateChuYokoCount: number;
  readonly rubyGroupCount: number;
  readonly rotatedPunctuationCount: number;
  readonly kinsokuAdjustments: readonly KinsokuAdjustmentRecord[];
  readonly warningsKo: readonly string[];
}

const VERTICAL_GLYPH_MAP: Readonly<Record<string, string>> = Object.freeze({
  "「": "﹁", "」": "﹂", "『": "﹃", "』": "﹄", "（": "︵", "）": "︶", "(": "︵", ")": "︶",
  "【": "︻", "】": "︼", "《": "︽", "》": "︾", "ー": "︱", "—": "︱", "…": "︙", "～": "︴",
});

const GYOTO_KINSOKU: ReadonlySet<string> = new Set([
  "。", "、", "，", "．", "！", "？", "」", "』", "）", ")", "】", "》",
  "っ", "ゃ", "ゅ", "ょ", "ッ", "ャ", "ュ", "ョ", "ー", "・", "々",
]);
const HANGING_PUNCTUATION: ReadonlySet<string> = new Set(["。", "、", "，", "．"]);
const GYOMATSU_KINSOKU: ReadonlySet<string> = new Set(["「", "『", "（", "(", "【", "《"]);
const HAN_CHAR_REGEX = /^[\p{Script=Han}々〆ヶヵ]$/u;

interface AtomicVerticalToken {
  readonly displayText: string;
  readonly originalText: string;
  readonly cellSpan: number;
  readonly tateChuYoko: boolean;
  readonly rotatedPunctuation: boolean;
  readonly isForcedBreak: boolean;
  readonly rubyText?: string;
}

function segmentJapaneseGraphemes(text: string): string[] {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });
    const out: string[] = [];
    for (const part of segmenter.segment(text)) out.push(part.segment);
    return out;
  }
  return Array.from(text);
}

function isDigitGrapheme(g: string): boolean {
  return /^[0-9０-９]$/.test(g);
}

function isBangQuestionGrapheme(g: string): boolean {
  return g === "!" || g === "?" || g === "！" || g === "？";
}

function isSingleCellTateChuYokoLigature(g: string): boolean {
  return g === "⁉" || g === "‼" || g === "⁈" || g === "⁇";
}

/**
 * O(n) 선형 루비 마크업 파서(ReDoS 원천 차단 · 입력 상한 20,000자).
 * 1) 명시적 `｜base《ruby》`(또는 `|base《ruby》`) 우선 지원
 * 2) `｜`가 없으면 직전 연속 한자(`[\p{Script=Han}々〆ヶヵ]+`)만 베이스로 분리(`私は漢字《かんじ》` -> `"私は"` + `{漢字, かんじ}`).
 */
export function parseJapaneseRubyMarkup(raw: string): readonly TategakiInputSegment[] {
  const codePoints = Array.from(raw);
  const bounded = codePoints.length > MAX_RUBY_MARKUP_CODEPOINTS ? codePoints.slice(0, MAX_RUBY_MARKUP_CODEPOINTS).join("") : raw;
  const segments: TategakiInputSegment[] = [];
  let cursor = 0;

  while (cursor < bounded.length) {
    const openIdx = bounded.indexOf("《", cursor);
    if (openIdx === -1) {
      if (cursor < bounded.length) segments.push({ type: "text", text: bounded.slice(cursor) });
      break;
    }
    const closeIdx = bounded.indexOf("》", openIdx + 1);
    if (closeIdx === -1) {
      segments.push({ type: "text", text: bounded.slice(cursor) });
      break;
    }

    const prefix = bounded.slice(cursor, openIdx);
    const rubyText = bounded.slice(openIdx + 1, closeIdx);
    if (rubyText.length === 0 || rubyText.includes("《")) {
      segments.push({ type: "text", text: bounded.slice(cursor, openIdx + 1) });
      cursor = openIdx + 1;
      continue;
    }

    const fullBar = prefix.lastIndexOf("｜");
    const asciiBar = prefix.lastIndexOf("|");
    const barIdx = Math.max(fullBar, asciiBar);

    if (barIdx !== -1 && barIdx < prefix.length - 1) {
      const before = prefix.slice(0, barIdx);
      const base = prefix.slice(barIdx + 1);
      if (before.length > 0) segments.push({ type: "text", text: before });
      segments.push({ type: "ruby", base, ruby: rubyText });
      cursor = closeIdx + 1;
      continue;
    }

    // 명시적 ｜가 없으면 직전 연속 한자만 베이스로 추출
    const prefixCps = Array.from(prefix);
    let hanStart = prefixCps.length;
    while (hanStart > 0 && HAN_CHAR_REGEX.test(prefixCps[hanStart - 1])) {
      hanStart -= 1;
    }

    if (hanStart < prefixCps.length) {
      const before = prefixCps.slice(0, hanStart).join("");
      const base = prefixCps.slice(hanStart).join("");
      if (before.length > 0) segments.push({ type: "text", text: before });
      segments.push({ type: "ruby", base, ruby: rubyText });
    } else {
      segments.push({ type: "text", text: bounded.slice(cursor, closeIdx + 1) });
    }
    cursor = closeIdx + 1;
  }

  return segments;
}

function tokenizeTategakiSegments(
  segments: readonly TategakiInputSegment[],
  autoTateChuYoko: boolean,
  maxCharsPerColumn: number,
  warningsKo: string[],
): AtomicVerticalToken[] {
  const tokens: AtomicVerticalToken[] = [];
  for (const seg of segments) {
    if (seg.type === "ruby") {
      const baseGraphemes = segmentJapaneseGraphemes(seg.base);
      if (baseGraphemes.length === 0) continue;
      if (baseGraphemes.length <= maxCharsPerColumn) {
        tokens.push({
          displayText: seg.base, originalText: seg.base, cellSpan: baseGraphemes.length,
          tateChuYoko: false, rotatedPunctuation: false, isForcedBreak: false, rubyText: seg.ruby,
        });
      } else {
        // 컬럼 최대 길이를 초과하는 장문 루비는 안전 분할하고 경고 기록
        warningsKo.push(`루비 베이스("${seg.base}", ${baseGraphemes.length}자)가 열 최대 길이(${maxCharsPerColumn}자)를 초과해 자동 분할했습니다.`);
        const rubyGraphemes = segmentJapaneseGraphemes(seg.ruby);
        const chunkCount = Math.ceil(baseGraphemes.length / maxCharsPerColumn);
        for (let c = 0; c < chunkCount; c += 1) {
          const bSlice = baseGraphemes.slice(c * maxCharsPerColumn, (c + 1) * maxCharsPerColumn);
          const rStart = Math.floor((c * rubyGraphemes.length) / chunkCount);
          const rEnd = Math.floor(((c + 1) * rubyGraphemes.length) / chunkCount);
          const rSlice = rubyGraphemes.slice(rStart, rEnd).join("");
          const textChunk = bSlice.join("");
          tokens.push({
            displayText: textChunk, originalText: textChunk, cellSpan: bSlice.length,
            tateChuYoko: false, rotatedPunctuation: false, isForcedBreak: false,
            rubyText: rSlice.length > 0 ? rSlice : undefined,
          });
        }
      }
      continue;
    }

    const graphemes = segmentJapaneseGraphemes(seg.text);
    for (let i = 0; i < graphemes.length; i += 1) {
      const g = graphemes[i];
      if (g === "\n" || g === "\r\n") {
        tokens.push({ displayText: "", originalText: "\n", cellSpan: 0, tateChuYoko: false, rotatedPunctuation: false, isForcedBreak: true });
        continue;
      }
      if (autoTateChuYoko) {
        if (isSingleCellTateChuYokoLigature(g)) {
          tokens.push({ displayText: g, originalText: g, cellSpan: 1, tateChuYoko: true, rotatedPunctuation: false, isForcedBreak: false });
          continue;
        }
        const next = graphemes[i + 1];
        const prev = i > 0 ? graphemes[i - 1] : "";
        const next2 = i + 2 < graphemes.length ? graphemes[i + 2] : "";
        const isTwoDigits = isDigitGrapheme(g) && !!next && isDigitGrapheme(next) && !isDigitGrapheme(prev) && !isDigitGrapheme(next2);
        const isTwoMarks = isBangQuestionGrapheme(g) && !!next && isBangQuestionGrapheme(next);
        if (isTwoDigits || isTwoMarks) {
          const pair = `${g}${next}`;
          tokens.push({ displayText: pair, originalText: pair, cellSpan: 1, tateChuYoko: true, rotatedPunctuation: false, isForcedBreak: false });
          i += 1;
          continue;
        }
      }
      const rotated = VERTICAL_GLYPH_MAP[g];
      tokens.push({
        displayText: rotated ?? g, originalText: g, cellSpan: 1,
        tateChuYoko: false, rotatedPunctuation: rotated !== undefined, isForcedBreak: false,
      });
    }
  }
  return tokens;
}

/** 일본어 세로쓰기(우→좌 컬럼) + 후리가나(루비) + 縦中横 + 연속 행두/행말 금칙 조판기. */
export function typesetJapaneseTategaki(
  segments: readonly TategakiInputSegment[],
  options: TategakiTypesetOptions,
): TategakiTypesetResult {
  const maxCharsPerColumn = Math.max(3, Math.floor(sanitizeFinite(options.maxCharsPerColumn, 10)));
  const maxColumns = Math.max(1, Math.floor(sanitizeFinite(options.maxColumns, 6)));
  const fontSizePx = Math.max(10, sanitizeFinite(options.fontSizePx ?? 20, 20));
  const rubyFontSizePx = Math.max(6, sanitizeFinite(options.rubyFontSizePx ?? Math.round(fontSizePx * 0.45), 9));
  const columnPitchPx = Math.max(fontSizePx + rubyFontSizePx + 4, sanitizeFinite(options.columnPitchPx ?? fontSizePx + rubyFontSizePx + 8, 37));

  const warningsKo: string[] = [];
  const tokens = tokenizeTategakiSegments(segments, options.autoTateChuYoko !== false, maxCharsPerColumn, warningsKo);
  const rawColumns: AtomicVerticalToken[][] = [[]];
  const kinsokuAdjustments: KinsokuAdjustmentRecord[] = [];
  const hangingSet = new WeakSet<AtomicVerticalToken>();
  const colUsed = (col: readonly AtomicVerticalToken[]): number => col.reduce((s, tk) => s + (hangingSet.has(tk) ? 0 : tk.cellSpan), 0);

  for (let idx = 0; idx < tokens.length; idx += 1) {
    const token = tokens[idx];
    if (token.isForcedBreak) {
      if (rawColumns[rawColumns.length - 1].length > 0) rawColumns.push([]);
      continue;
    }
    let currentCol = rawColumns[rawColumns.length - 1];
    let used = colUsed(currentCol);

    if (used > 0 && used + token.cellSpan > maxCharsPerColumn) {
      if (GYOTO_KINSOKU.has(token.originalText)) {
        const alreadyHasHanging = currentCol.length > 0 && hangingSet.has(currentCol[currentCol.length - 1]);
        if (HANGING_PUNCTUATION.has(token.originalText) && !alreadyHasHanging) {
          hangingSet.add(token);
          currentCol.push(token);
          kinsokuAdjustments.push({
            kind: "gyoto-burasage", character: token.originalText, columnIndex: rawColumns.length - 1,
            noteKo: `구두점("${token.originalText}")을 열 말미에 매달아 행두 금칙을 준수했습니다.`,
          });
          continue;
        }

        // 연속 금칙(예: 。」 또는 っ。」)까지 포함해 마지막 비금칙 기준 글자부터 통째로 다음 열로 追い出し
        let anchorIdx = currentCol.length - 1;
        while (anchorIdx > 0 && GYOTO_KINSOKU.has(currentCol[anchorIdx].originalText)) {
          anchorIdx -= 1;
        }
        const pulled = anchorIdx > 0 ? currentCol.slice(anchorIdx) : [];
        const pulledSpan = pulled.reduce((s, tk) => s + tk.cellSpan, 0);
        if (pulled.length > 0 && pulledSpan + token.cellSpan <= maxCharsPerColumn) {
          currentCol.splice(anchorIdx);
          for (const tk of pulled) hangingSet.delete(tk);
          rawColumns.push([...pulled, token]);
          kinsokuAdjustments.push({
            kind: "gyoto-oidashi", character: token.originalText, columnIndex: rawColumns.length - 1,
            noteKo: `연속 행두 금칙 "${token.originalText}" 보호를 위해 직전 묶음을 다음 열로 밀어냈습니다.`,
          });
          continue;
        }
      }
      rawColumns.push([]);
      currentCol = rawColumns[rawColumns.length - 1];
      used = 0;
    }

    const hasNextVisible = idx + 1 < tokens.length && !tokens[idx + 1].isForcedBreak;
    if (GYOMATSU_KINSOKU.has(token.originalText) && used > 0 && used + token.cellSpan === maxCharsPerColumn && hasNextVisible) {
      rawColumns.push([token]);
      kinsokuAdjustments.push({
        kind: "gyomatsu-oidashi", character: token.originalText, columnIndex: rawColumns.length - 1,
        noteKo: `여는 기호 "${token.originalText}"의 행말 고립을 막기 위해 다음 열로 이동했습니다.`,
      });
      continue;
    }
    currentCol.push(token);
  }

  const nonEmptyColumns = rawColumns.filter((col) => col.length > 0);
  const totalColumns = nonEmptyColumns.length;
  let tateChuYokoCount = 0;
  let rubyGroupCount = 0;
  let rotatedPunctuationCount = 0;
  const rubyOffsetX = Number((fontSizePx * 0.5 + rubyFontSizePx * 0.55).toFixed(1));

  const columns: TategakiColumn[] = nonEmptyColumns.map((colTokens, colIndex) => {
    const xPx = Number(((Math.max(1, totalColumns) - 1 - colIndex) * columnPitchPx).toFixed(1));
    let rowCursor = 0;
    const glyphs: TategakiGlyphCell[] = colTokens.map((tk) => {
      const isHanging = hangingSet.has(tk);
      const rowIndex = rowCursor;
      if (!isHanging) rowCursor += tk.cellSpan;
      if (tk.tateChuYoko) tateChuYokoCount += 1;
      if (tk.rotatedPunctuation) rotatedPunctuationCount += 1;
      let rubyOverhangCells: number | undefined;
      if (tk.rubyText) {
        rubyGroupCount += 1;
        rubyOverhangCells = Number(
          Math.max(0, (segmentJapaneseGraphemes(tk.rubyText).length * rubyFontSizePx) / fontSizePx - tk.cellSpan).toFixed(2),
        );
      }
      return {
        displayText: tk.displayText, originalText: tk.originalText, rowIndex, cellSpan: tk.cellSpan,
        tateChuYoko: tk.tateChuYoko, rotatedPunctuation: tk.rotatedPunctuation, hangingPunctuation: isHanging,
        rubyText: tk.rubyText, rubyOffsetXFromCenterPx: tk.rubyText ? rubyOffsetX : undefined, rubyOverhangCells,
      };
    });
    return { columnIndex: colIndex, xPx, usedCells: rowCursor, glyphs };
  });

  const overflowColumnCount = Math.max(0, totalColumns - maxColumns);
  if (overflowColumnCount > 0) {
    warningsKo.push(`세로쓰기 조판 결과(${totalColumns}열)가 말풍선 허용 열 수(${maxColumns}열)를 ${overflowColumnCount}열 초과했습니다.`);
  }

  return {
    writingMode: "vertical-rl", columns, totalColumns, maxColumns,
    hasOverflow: overflowColumnCount > 0, overflowColumnCount,
    tateChuYokoCount, rubyGroupCount, rotatedPunctuationCount, kinsokuAdjustments, warningsKo,
  };
}
