/**
 * 아랍어 RTL 보호 미러링 가드 및 일본어 세로쓰기(Tategaki)·후리가나(Ruby)·縦中横 조판 엔진.
 */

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

function sanitizeFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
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
    if ((code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) continue;
    out += raw[i];
  }
  return out;
}

/** 아랍어 RTL 문장 내부의 라틴어/숫자 토큰을 LRI/PDI로 감싸고 전체를 RLI/PDI로 격리한다. */
export function isolateArabicBidiText(raw: string): string {
  const cleaned = stripRawBidiControls(raw).trim();
  if (cleaned.length === 0) return "";
  const withLtrRuns = cleaned.replace(
    /[A-Za-z0-9][A-Za-z0-9._:/+-]*(?:\s+[A-Za-z0-9][A-Za-z0-9._:/+-]*)*/g,
    (match) => `${UNICODE_LRI}${match}${UNICODE_PDI}`,
  );
  return `${UNICODE_RLI}${withLtrRuns}${UNICODE_PDI}`;
}

/** 아랍어 RTL 보호 미러링: 좌표는 우→좌로 반전하고 보호 요소의 내부 아트워크 반전은 금지한다. */
export function mirrorEpisodeForArabicRtl(page: RtlPageInput): ArabicRtlMirrorResult {
  const pageWidth = Math.max(1, sanitizeFinite(page.pageWidth, 800));
  const pageHeight = Math.max(1, sanitizeFinite(page.pageHeight, 1280));
  const auditNotesKo: string[] = [];

  let protectedElementCount = 0;
  let mirroredArtworkCount = 0;
  let bidiIsolatedCount = 0;

  const rawMirrored = page.panels.map((panel) => {
    const px = sanitizeFinite(panel.x, 0);
    const py = sanitizeFinite(panel.y, 0);
    const pw = Math.max(1, sanitizeFinite(panel.width, 100));
    const ph = Math.max(1, sanitizeFinite(panel.height, 100));

    const elements: MirroredRtlElement[] = panel.elements.map((el) => {
      const ex = sanitizeFinite(el.x, 0);
      const ey = sanitizeFinite(el.y, 0);
      const ew = Math.max(1, sanitizeFinite(el.width, 20));
      const eh = Math.max(1, sanitizeFinite(el.height, 20));
      const isProtected = el.flipPolicy === "preserve-orientation" || ALWAYS_PROTECTED_KINDS.has(el.kind);
      const effectiveFlipPolicy: RtlFlipPolicy = isProtected ? "preserve-orientation" : "mirror-artwork";

      if (isProtected) {
        protectedElementCount += 1;
        if (el.flipPolicy === "mirror-artwork" && ALWAYS_PROTECTED_KINDS.has(el.kind)) {
          auditNotesKo.push(`패널 ${panel.panelId}의 보호 요소 "${el.label}"(${el.kind}) 반전 요청을 자동 차단했습니다.`);
        }
      } else {
        mirroredArtworkCount += 1;
      }

      const isBalloon = el.isDialogueBalloon === true;
      const bidiIsolatedText = isBalloon && typeof el.text === "string" ? isolateArabicBidiText(el.text) : undefined;
      if (bidiIsolatedText && bidiIsolatedText.length > 0) bidiIsolatedCount += 1;

      return {
        elementId: el.elementId,
        label: el.label,
        kind: el.kind,
        effectiveFlipPolicy,
        mirroredX: mirrorX(pw, ex, ew),
        y: ey,
        width: ew,
        height: eh,
        mirrorArtworkX: !isProtected,
        isDialogueBalloon: isBalloon,
        mirroredTailSide: isBalloon && el.tailSide ? flipTailSide(el.tailSide) : undefined,
        bidiIsolatedText,
        protectionReasonKo: isProtected ? PROTECTED_REASON_KO[el.kind] : undefined,
      };
    });

    return {
      panelId: panel.panelId,
      originalReadingOrder: panel.readingOrder,
      originalX: px,
      mirroredX: mirrorX(pageWidth, px, pw),
      y: py,
      width: pw,
      height: ph,
      elements,
    };
  });

  const sortedForRtl = [...rawMirrored].sort((a, b) =>
    Math.abs(a.y - b.y) > 24 ? a.y - b.y : b.mirroredX + b.width - (a.mirroredX + a.width),
  );

  const mirroredPanels: MirroredRtlPanel[] = sortedForRtl.map((panel, idx) => ({
    ...panel,
    rtlReadingOrder: idx + 1,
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

interface AtomicVerticalToken {
  readonly displayText: string;
  readonly originalText: string;
  readonly cellSpan: number;
  readonly tateChuYoko: boolean;
  readonly rotatedPunctuation: boolean;
  readonly isForcedBreak: boolean;
  readonly rubyText?: string;
}

/** `漢字《かんじ》` 형식의 간편 루비 마크업을 세그먼트 배열로 파싱한다. */
export function parseJapaneseRubyMarkup(raw: string): readonly TategakiInputSegment[] {
  const segments: TategakiInputSegment[] = [];
  const regex = /([^\s《》「」『』、。！？]+)《([^《》]+)》/g;
  let lastIndex = 0;
  let match = regex.exec(raw);
  while (match !== null) {
    if (match.index > lastIndex) segments.push({ type: "text", text: raw.slice(lastIndex, match.index) });
    segments.push({ type: "ruby", base: match[1], ruby: match[2] });
    lastIndex = match.index + match[0].length;
    match = regex.exec(raw);
  }
  if (lastIndex < raw.length) segments.push({ type: "text", text: raw.slice(lastIndex) });
  return segments;
}

function tokenizeTategakiSegments(segments: readonly TategakiInputSegment[], autoTateChuYoko: boolean): AtomicVerticalToken[] {
  const tokens: AtomicVerticalToken[] = [];
  for (const seg of segments) {
    if (seg.type === "ruby") {
      const baseLen = Array.from(seg.base).length;
      if (baseLen > 0) {
        tokens.push({
          displayText: seg.base, originalText: seg.base, cellSpan: baseLen,
          tateChuYoko: false, rotatedPunctuation: false, isForcedBreak: false, rubyText: seg.ruby,
        });
      }
      continue;
    }

    const chars = Array.from(seg.text);
    for (let i = 0; i < chars.length; i += 1) {
      const ch = chars[i];
      if (ch === "\n") {
        tokens.push({ displayText: "", originalText: "\n", cellSpan: 0, tateChuYoko: false, rotatedPunctuation: false, isForcedBreak: true });
        continue;
      }
      if (autoTateChuYoko) {
        const next = chars[i + 1];
        const prev = i > 0 ? chars[i - 1] : "";
        const next2 = i + 2 < chars.length ? chars[i + 2] : "";
        const isTwoDigits = /^[0-9]$/.test(ch) && !!next && /^[0-9]$/.test(next) && !/^[0-9]$/.test(prev) && !/^[0-9]$/.test(next2);
        const isTwoMarks = (ch === "!" || ch === "?") && (next === "!" || next === "?");
        if (isTwoDigits || isTwoMarks) {
          const pair = `${ch}${next}`;
          tokens.push({ displayText: pair, originalText: pair, cellSpan: 1, tateChuYoko: true, rotatedPunctuation: false, isForcedBreak: false });
          i += 1;
          continue;
        }
      }
      const rotated = VERTICAL_GLYPH_MAP[ch];
      tokens.push({
        displayText: rotated ?? ch, originalText: ch, cellSpan: 1,
        tateChuYoko: false, rotatedPunctuation: rotated !== undefined, isForcedBreak: false,
      });
    }
  }
  return tokens;
}

/** 일본어 세로쓰기(우→좌 컬럼) + 후리가나(루비) + 縦中横 + 행두/행말 금칙 조판기. */
export function typesetJapaneseTategaki(
  segments: readonly TategakiInputSegment[],
  options: TategakiTypesetOptions,
): TategakiTypesetResult {
  const maxCharsPerColumn = Math.max(3, Math.floor(sanitizeFinite(options.maxCharsPerColumn, 10)));
  const maxColumns = Math.max(1, Math.floor(sanitizeFinite(options.maxColumns, 6)));
  const fontSizePx = Math.max(10, sanitizeFinite(options.fontSizePx ?? 20, 20));
  const rubyFontSizePx = Math.max(6, sanitizeFinite(options.rubyFontSizePx ?? Math.round(fontSizePx * 0.45), 9));
  const columnPitchPx = Math.max(fontSizePx + rubyFontSizePx + 4, sanitizeFinite(options.columnPitchPx ?? fontSizePx + rubyFontSizePx + 8, 37));

  const tokens = tokenizeTategakiSegments(segments, options.autoTateChuYoko !== false);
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
        if (HANGING_PUNCTUATION.has(token.originalText)) {
          hangingSet.add(token);
          currentCol.push(token);
          kinsokuAdjustments.push({
            kind: "gyoto-burasage", character: token.originalText, columnIndex: rawColumns.length - 1,
            noteKo: `구두점 "${token.originalText}"을(를) 열 말미에 매달아 행두 금칙을 준수했습니다.`,
          });
          rawColumns.push([]);
          continue;
        }
        const lastPrev = currentCol.length > 1 ? currentCol[currentCol.length - 1] : undefined;
        if (lastPrev && lastPrev.cellSpan + token.cellSpan <= maxCharsPerColumn) {
          currentCol.pop();
          rawColumns.push([lastPrev, token]);
          kinsokuAdjustments.push({
            kind: "gyoto-oidashi", character: token.originalText, columnIndex: rawColumns.length - 1,
            noteKo: `행두 금칙 "${token.originalText}" 보호를 위해 직전 글자 "${lastPrev.originalText}"을(를) 다음 열로 밀어냈습니다.`,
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
        rubyOverhangCells = Number(Math.max(0, (Array.from(tk.rubyText).length * rubyFontSizePx) / fontSizePx - tk.cellSpan).toFixed(2));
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
  const warningsKo = overflowColumnCount > 0
    ? [`세로쓰기 조판 결과(${totalColumns}열)가 말풍선 허용 열 수(${maxColumns}열)를 ${overflowColumnCount}열 초과했습니다.`]
    : [];

  return {
    writingMode: "vertical-rl", columns, totalColumns, maxColumns,
    hasOverflow: overflowColumnCount > 0, overflowColumnCount,
    tateChuYokoCount, rubyGroupCount, rotatedPunctuationCount, kinsokuAdjustments, warningsKo,
  };
}
