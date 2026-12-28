/**
 * 쉬운 웹툰 제작실 스마트 말풍선 기하 계산 및 벡터 SVG 렌더러.
 *
 * 화자 입/얼굴 좌표를 계산해 말풍선 꼬리가 자동으로 화자를 향하도록 고정하고,
 * 한국어 어절 줄바꿈과 비겹침 안전 구역을 적용해 Crisp SVG를 생성한다.
 */

import {
  getEasyComicBackground,
  getEasyComicFormat,
  getEasyComicShotAngle,
  type EasyComicBackgroundSpec,
  type EasyComicBubble,
  type EasyComicBubbleStyleId,
  type EasyComicCharacter,
  type EasyComicCharacterSlot,
  type EasyComicEffectId,
  type EasyComicExpressionId,
  type EasyComicFormatId,
  type EasyComicPanel,
  type EasyComicProject,
  type EasyComicPoseId,
  type EasyComicSpeakerSlot,
} from "./easy-comic-catalog";
import { buildPanelVfxSvgMarkup } from "./easy-comic-vfx";

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface SmartBubbleLayout {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly lines: readonly string[];
  /** 그림에 들어가는 줄 수로 자르기 전의 전체 줄 수. `lines`보다 많으면 뒷부분이 그림에서 잘린다. */
  readonly fullLineCount: number;
  readonly mouthAnchor: Point2D;
  readonly tailTip: Point2D;
  readonly tailBaseLeft: Point2D;
  readonly tailBaseRight: Point2D;
  readonly thoughtDots: readonly { readonly cx: number; readonly cy: number; readonly r: number }[];
  readonly hasTail: boolean;
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function escapeSvgText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** 화자 슬롯과 샷 앵글을 바탕으로 캐릭터 입/얼굴 앵커 좌표를 계산한다. */
export function computeSpeakerMouthAnchor(
  speakerSlot: EasyComicSpeakerSlot,
  shotAngle: EasyComicPanel["shotAngle"],
  panelWidth: number,
  panelHeight: number,
): Point2D {
  const angleSpec = getEasyComicShotAngle(shotAngle);
  const ratioX = speakerSlot === "left" ? 0.3 : speakerSlot === "right" ? 0.7 : 0.5;
  const baseHeadY = panelHeight * 0.58 + angleSpec.verticalShift * 0.25 + angleSpec.mouthOffsetY;
  return {
    x: Math.round(panelWidth * ratioX),
    y: Math.round(clampNumber(baseHeadY, panelHeight * 0.38, panelHeight * 0.74)),
  };
}

/** 말풍선 그림에 들어가는 최대 줄 수. 넘는 줄은 그리지 않는다. */
const MAX_BUBBLE_LINES = 5;
/** 말풍선 위아래 여백을 더한 값. 말풍선 높이는 줄 수 × 줄 높이 + 이 값이다. */
const BUBBLE_PADDING_Y = 26;
/** 외침 말풍선 테두리에서 안쪽으로 가장 파고든 꼭짓점의 위치(말풍선 폭·높이 절반에 대한 비율). */
const BURST_INNER_X = 0.9;
const BURST_INNER_Y = 0.88;
const LATIN_DIALOGUE = /^(?=[\s\S]*\p{Script=Latin})[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]+$/u;

type GlyphWidth = (char: string) => number;

/** 한글 한 글자를 1로 본 로마자 글자 폭. 굵은 고딕 글꼴 몇 벌에서 잰 값보다 조금 넉넉하게 잡는다. */
function latinGlyphWidth(char: string): number {
  if (/\p{M}/u.test(char)) return 0;
  if (char.length > 1) return 1.4;
  if (/\s/u.test(char)) return 0.3;
  if (/[.,:;!¡'‘’"“”()|\-iljftrI]/u.test(char)) return 0.4;
  if (/[mwMW…—@%&]/u.test(char) || char >= "\u2E80") return 1;
  return /\p{Lu}/u.test(char) ? 0.75 : 0.62;
}

/**
 * 대사 한 편의 글자 폭을 재는 함수를 고른다. 로마자로만 쓴 대사는 글자마다 폭이 달라 따로 재고,
 * 한글·한자·가나가 하나라도 있으면 글자마다 한 칸으로 세어 저장한 작품의 줄 나눔을 그대로 둔다.
 */
function dialogueGlyphWidth(text: string): GlyphWidth {
  return LATIN_DIALOGUE.test(text) ? latinGlyphWidth : (char) => char.length;
}

function measureDialogue(text: string, glyphWidth: GlyphWidth): number {
  let width = 0;
  for (const char of text) width += glyphWidth(char);
  return width;
}

/** 어절 경계를 우선 보존해 대사 전체를 줄로 나눈다. 한 어절이 한 줄보다 길 때만 글자 사이에서 나눈다. */
function wrapAllDialogueLines(text: string, limitAt: (lineIndex: number) => number): string[] {
  const cleaned = text.replace(/\r\n?/gu, "\n").trim();
  if (!cleaned) return ["대사를 입력해 보세요"];
  const glyphWidth = dialogueGlyphWidth(cleaned);
  const lines: string[] = [];

  for (const paragraph of cleaned.split("\n")) {
    let current = "";
    let used = 0;
    for (const word of paragraph.trim().split(/\s+/u).filter(Boolean)) {
      const joined = used + glyphWidth(" ") + measureDialogue(word, glyphWidth);
      if (current && joined <= limitAt(lines.length)) {
        current = `${current} ${word}`;
        used = joined;
        continue;
      }
      if (current) lines.push(current);
      current = "";
      used = 0;
      for (const char of word) {
        const width = glyphWidth(char);
        if (current && used + width > limitAt(lines.length)) {
          lines.push(current);
          current = "";
          used = 0;
        }
        current += char;
        used += width;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

/** 말풍선 폭(한글 글자 수 기준)에 맞게 줄을 나누고, 그림에 들어가는 줄까지만 돌려준다. */
export function wrapKoreanDialogue(text: string, maxCharsPerLine: number): string[] {
  const limit = Math.max(6, Math.floor(maxCharsPerLine));
  return wrapAllDialogueLines(text, () => limit).slice(0, MAX_BUBBLE_LINES);
}

/**
 * 외침 말풍선에 로마자 대사를 앉힌다. 뾰족한 테두리가 위아래로 갈수록 좁아지므로 줄마다 그 높이의 안쪽 폭만큼만 채우고,
 * 단어를 끊지 않고 다 들어가는 가장 적은 줄 수를 고른다. 그런 배치가 없으면 덜 나쁜 쪽(단어 끊김 < 테두리 넘침 < 잘림)을 고른다.
 */
function fitLatinShout(text: string, fontSize: number, lineHeight: number, maxWidth: number): { lines: string[]; width: number } {
  const unit = fontSize * 0.98;
  const words = text.split(/\s+/u).join(" ");
  // `count`줄짜리 말풍선에서 그 줄 높이에 글자를 놓을 수 있는 폭(말풍선 폭에 대한 비율).
  const roomAt = (index: number, count: number) => {
    const innerHalfHeight = ((count * lineHeight + BUBBLE_PADDING_Y) / 2) * BURST_INNER_Y;
    const edge = Math.abs(index - (count - 1) / 2) * lineHeight + fontSize * 0.4;
    return BURST_INNER_X * Math.sqrt(Math.max(0.05, 1 - (edge / innerHalfHeight) ** 2));
  };
  let best = { lines: [text], width: maxWidth, cost: Number.POSITIVE_INFINITY };
  for (let count = 1; count <= MAX_BUBBLE_LINES; count += 1) {
    // 가정한 줄 수보다 적게 나뉘면 말풍선 모양이 달라져 테두리를 넘을 수 있다. 줄 폭을 조금씩 좁혀 줄 수를 맞춘다.
    for (const squeeze of [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7]) {
      const lines = wrapAllDialogueLines(text, (index) => (maxWidth * squeeze * roomAt(index, count)) / unit);
      const drawn = lines.slice(0, MAX_BUBBLE_LINES);
      const width = Math.max(...drawn.map((line, index) => (measureDialogue(line, latinGlyphWidth) * unit) / roomAt(index, drawn.length)));
      const cost = lines.length > MAX_BUBBLE_LINES ? 3e6 + lines.length
        : width > maxWidth + 0.5 ? 2e6 + width
          : lines.join(" ") === words ? 0 : 1e6;
      if (cost < best.cost) best = { lines, width, cost };
      if (cost === 0) return best;
      if (lines.length >= count) break;
    }
  }
  return best;
}

/**
 * 말풍선이 캐릭터 얼굴과 컷 경계를 가리지 않도록 안전 구역에 배치하고,
 * 화자 입 좌표를 향하는 자석 꼬리 기하를 계산한다.
 */
export function computeSmartBubbleLayout(
  bubble: EasyComicBubble,
  shotAngle: EasyComicPanel["shotAngle"],
  panelWidth: number,
  panelHeight: number,
): SmartBubbleLayout {
  const trimmed = bubble.text.trim();
  const glyphWidth = dialogueGlyphWidth(trimmed);
  const charCount = measureDialogue(trimmed, glyphWidth);
  const initialFontSize = bubble.style === "shout"
    ? (charCount > 24 ? 15 : 17)
    : bubble.style === "whisper"
      ? 13
      : charCount > 36
        ? 13
        : charCount > 22
          ? 14
          : 15;
  const baseWidthRatio = bubble.style === "narration" ? 0.78 : 0.64;
  let fontSize = initialFontSize;
  let maxBubbleWidth = Math.round(panelWidth * baseWidthRatio);
  const minBubbleWidth = Math.round(panelWidth * 0.36);
  const maxCharsAt = (targetFontSize: number, targetMaxWidth: number) =>
    Math.max(8, Math.floor((targetMaxWidth - 32) / (targetFontSize * 0.96)));
  const latinShout = bubble.style === "shout" && glyphWidth === latinGlyphWidth
    ? fitLatinShout(trimmed, initialFontSize, Math.round(initialFontSize * 1.38), maxBubbleWidth)
    : null;
  let allLines = latinShout?.lines ?? wrapAllDialogueLines(trimmed, () => maxCharsAt(fontSize, maxBubbleWidth));
  if (!latinShout && allLines.length > MAX_BUBBLE_LINES) {
    // 입력란 허용 길이(예: 90자)의 단일 문단 대사가 6줄 이상으로 넘치면 폭·글꼴을 단계적으로 맞춰 끝 글자를 보존한다.
    const candidates: readonly (readonly [number, number])[] = bubble.style === "narration"
      ? [[12, 0.78], [11, 0.78]]
      : [[13, 0.74], [12, 0.74], [11, 0.74], [11, 0.78]];
    for (const [candidateFont, candidateRatio] of candidates) {
      if (candidateFont > initialFontSize) continue;
      const candidateMaxWidth = Math.round(panelWidth * Math.max(baseWidthRatio, candidateRatio));
      const candidateLines = wrapAllDialogueLines(trimmed, () => maxCharsAt(candidateFont, candidateMaxWidth));
      if (candidateLines.length <= MAX_BUBBLE_LINES) {
        fontSize = candidateFont;
        maxBubbleWidth = candidateMaxWidth;
        allLines = candidateLines;
        break;
      }
    }
  }
  const lineHeight = Math.round(fontSize * 1.38);
  const lines = allLines.slice(0, MAX_BUBBLE_LINES);
  const longestLine = Math.max(...lines.map((line) => measureDialogue(line, glyphWidth)), 6);
  const width = Math.round(clampNumber(latinShout?.width ?? longestLine * fontSize * 0.98 + 38, minBubbleWidth, maxBubbleWidth));
  const height = Math.round(clampNumber(lines.length * lineHeight + BUBBLE_PADDING_Y, 52, panelHeight * 0.42));

  const mouthAnchor = computeSpeakerMouthAnchor(bubble.speakerSlot, shotAngle, panelWidth, panelHeight);
  const margin = 16;

  // 화자 반대·상단 안전 구역을 기본으로 두고 사용자 미세 조정(offsetX/Y)을 적용한다.
  const baseCenterX = bubble.style === "narration"
    ? panelWidth * 0.5
    : bubble.speakerSlot === "left"
      ? Math.max(panelWidth * 0.36, width / 2 + margin)
      : bubble.speakerSlot === "right"
        ? Math.min(panelWidth * 0.64, panelWidth - width / 2 - margin)
        : panelWidth * 0.5;
  const baseTopY = bubble.style === "narration" ? margin : 18;

  const clampedOffsetX = clampNumber(bubble.offsetX, -110, 110);
  const clampedOffsetY = clampNumber(bubble.offsetY, -24, 140);

  const x = Math.round(clampNumber(baseCenterX - width / 2 + clampedOffsetX, margin, panelWidth - width - margin));
  const safeMaxY = Math.max(margin, Math.min(panelHeight - height - margin, mouthAnchor.y - height - 24));
  const y = Math.round(clampNumber(baseTopY + clampedOffsetY, margin, Math.max(margin, safeMaxY + 36)));

  const centerX = x + width / 2;
  const centerY = y + height / 2;
  const hasTail = bubble.style !== "narration";

  // 자석 꼬리 끝점은 화자 입 바로 위(얼굴을 덮지 않는 거리)를 가리킨다.
  const dx = mouthAnchor.x - centerX;
  const dy = mouthAnchor.y - (y + height);
  const dist = Math.hypot(dx, dy) || 1;
  const pullback = Math.min(24, dist * 0.25);
  const tailTip: Point2D = {
    x: Math.round(clampNumber(mouthAnchor.x - (dx / dist) * pullback, margin + 8, panelWidth - margin - 8)),
    y: Math.round(clampNumber(mouthAnchor.y - (dy / dist) * pullback, y + height + 10, panelHeight - margin)),
  };

  const baseAnchorX = clampNumber(centerX + dx * 0.22, x + 22, x + width - 22);
  const tailBaseY = y + height - 2;
  const tailBaseLeft: Point2D = { x: Math.round(baseAnchorX - 10), y: tailBaseY };
  const tailBaseRight: Point2D = { x: Math.round(baseAnchorX + 10), y: tailBaseY };

  const thoughtDots = [0.28, 0.58, 0.86].map((t, index) => ({
    cx: Math.round(baseAnchorX + (tailTip.x - baseAnchorX) * t),
    cy: Math.round(tailBaseY + (tailTip.y - tailBaseY) * t),
    r: 6 - index * 1.5,
  }));

  return {
    x,
    y,
    width,
    height,
    centerX,
    centerY,
    fontSize,
    lineHeight,
    lines,
    fullLineCount: allLines.length,
    mouthAnchor,
    tailTip,
    tailBaseLeft,
    tailBaseRight,
    thoughtDots,
    hasTail,
  };
}

function renderBackgroundArt(bg: EasyComicBackgroundSpec, gradId: string, w: number, h: number): string {
  const horizonY = Math.round(h * 0.68);
  const base = [
    `<rect x="0" y="0" width="${w}" height="${h}" fill="url(#${gradId})"/>`,
    `<rect x="0" y="${horizonY}" width="${w}" height="${h - horizonY}" fill="${bg.floor}"/>`,
    `<line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="${bg.horizon}" stroke-width="2" opacity="0.65"/>`,
  ];

  switch (bg.id) {
    case "classroom":
      base.push(
        `<rect x="26" y="42" width="${Math.round(w * 0.44)}" height="${Math.round(h * 0.36)}" rx="4" fill="#2A5140" stroke="#7E5C3D" stroke-width="5"/>`,
        `<rect x="${Math.round(w * 0.62)}" y="34" width="${Math.round(w * 0.3)}" height="${Math.round(h * 0.42)}" rx="4" fill="#FFFDF6" stroke="#B7A88E" stroke-width="3"/>`,
        `<line x1="${Math.round(w * 0.77)}" y1="34" x2="${Math.round(w * 0.77)}" y2="${34 + Math.round(h * 0.42)}" stroke="#B7A88E" stroke-width="2"/>`,
        `<polygon points="${Math.round(w * 0.62)},34 ${Math.round(w * 0.92)},34 ${Math.round(w * 0.62)},${h} ${Math.round(w * 0.32)},${h}" fill="#FFF7D6" opacity="0.22"/>`,
      );
      break;
    case "warm-cafe":
      base.push(
        `<line x1="${Math.round(w * 0.24)}" y1="0" x2="${Math.round(w * 0.24)}" y2="56" stroke="#4D3727" stroke-width="2"/>`,
        `<path d="M ${Math.round(w * 0.18)} 56 Q ${Math.round(w * 0.24)} 42 ${Math.round(w * 0.3)} 56 Z" fill="#C4824E"/>`,
        `<circle cx="${Math.round(w * 0.24)}" cy="60" r="18" fill="#FCE5B6" opacity="0.35"/>`,
        `<line x1="${Math.round(w * 0.76)}" y1="0" x2="${Math.round(w * 0.76)}" y2="52" stroke="#4D3727" stroke-width="2"/>`,
        `<path d="M ${Math.round(w * 0.7)} 52 Q ${Math.round(w * 0.76)} 38 ${Math.round(w * 0.82)} 52 Z" fill="#C4824E"/>`,
        `<rect x="18" y="${horizonY - 24}" width="${w - 36}" height="28" rx="4" fill="#8C6242" opacity="0.55"/>`,
      );
      break;
    case "sunset-rooftop":
      base.push(
        `<circle cx="${Math.round(w * 0.76)}" cy="${Math.round(h * 0.34)}" r="34" fill="#FFE6B8" opacity="0.82"/>`,
        `<rect x="20" y="${horizonY - 64}" width="44" height="64" fill="#9A605E" opacity="0.55"/>`,
        `<rect x="74" y="${horizonY - 88}" width="52" height="88" fill="#8D5558" opacity="0.5"/>`,
        `<rect x="${w - 110}" y="${horizonY - 72}" width="58" height="72" fill="#8D5558" opacity="0.52"/>`,
        `<line x1="0" y1="${horizonY - 26}" x2="${w}" y2="${horizonY - 26}" stroke="#594647" stroke-width="3"/>`,
        `<line x1="0" y1="${horizonY - 12}" x2="${w}" y2="${horizonY - 12}" stroke="#594647" stroke-width="1.5" stroke-dasharray="10 8"/>`,
      );
      break;
    case "night-alley":
      base.push(
        `<circle cx="${Math.round(w * 0.82)}" cy="56" r="18" fill="#F9E9BE" opacity="0.9"/>`,
        `<rect x="14" y="24" width="68" height="${horizonY - 24}" fill="#17202D"/>`,
        `<rect x="${w - 86}" y="38" width="72" height="${horizonY - 38}" fill="#1B2534"/>`,
        `<line x1="${Math.round(w * 0.22)}" y1="42" x2="${Math.round(w * 0.22)}" y2="${horizonY}" stroke="#485970" stroke-width="4"/>`,
        `<circle cx="${Math.round(w * 0.22)}" cy="46" r="24" fill="#F2C679" opacity="0.28"/>`,
        `<circle cx="${Math.round(w * 0.22)}" cy="46" r="6" fill="#FCE5B0"/>`,
      );
      break;
    case "atelier-desk":
      base.push(
        `<rect x="${Math.round(w * 0.14)}" y="34" width="${Math.round(w * 0.72)}" height="${Math.round(h * 0.36)}" rx="6" fill="#FAF8F2" stroke="#ABA193" stroke-width="3"/>`,
        `<rect x="${Math.round(w * 0.24)}" y="${horizonY - 26}" width="${Math.round(w * 0.52)}" height="32" rx="6" fill="#3B4249" opacity="0.82"/>`,
        `<rect x="${Math.round(w * 0.28)}" y="${horizonY - 22}" width="${Math.round(w * 0.44)}" height="24" rx="3" fill="#EAE6DC"/>`,
      );
      break;
    case "palace-hall":
      base.push(
        `<rect x="0" y="0" width="${w}" height="28" fill="#2A5A4D"/>`,
        `<rect x="0" y="28" width="${w}" height="8" fill="#9E3F35"/>`,
        `<rect x="26" y="36" width="22" height="${horizonY - 36}" fill="#9C463B"/>`,
        `<rect x="${w - 48}" y="36" width="22" height="${horizonY - 36}" fill="#9C463B"/>`,
        `<circle cx="${Math.round(w * 0.5)}" cy="62" r="14" fill="#FBE1A8" opacity="0.72"/>`,
      );
      break;
    case "subway-car":
      base.push(
        `<rect x="24" y="48" width="${w - 48}" height="${Math.round(h * 0.34)}" rx="10" fill="#273647" opacity="0.82" stroke="#9AA9B8" stroke-width="3"/>`,
        `<line x1="0" y1="32" x2="${w}" y2="32" stroke="#7E8D9B" stroke-width="4"/>`,
        `<circle cx="${Math.round(w * 0.25)}" cy="52" r="9" fill="none" stroke="#E8EDF2" stroke-width="3"/>`,
        `<circle cx="${Math.round(w * 0.5)}" cy="52" r="9" fill="none" stroke="#E8EDF2" stroke-width="3"/>`,
        `<circle cx="${Math.round(w * 0.75)}" cy="52" r="9" fill="none" stroke="#E8EDF2" stroke-width="3"/>`,
      );
      break;
    case "rainy-bus-stop":
      base.push(
        `<rect x="18" y="34" width="${w - 36}" height="10" rx="3" fill="#324150"/>`,
        `<rect x="26" y="44" width="${w - 52}" height="${horizonY - 44}" fill="#9BB1C4" opacity="0.22" stroke="#C5D5E2" stroke-width="2"/>`,
        `<g stroke="#DCE7F0" stroke-width="1.3" opacity="0.55">`
          + Array.from({ length: 12 }, (_, idx) => {
            const rx = 18 + idx * Math.round(w / 12);
            const ry = 20 + (idx % 3) * 34;
            return `<line x1="${rx}" y1="${ry}" x2="${rx - 10}" y2="${ry + 44}"/>`;
          }).join("")
          + `</g>`,
      );
      break;
  }
  return base.join("");
}

function renderCharacterExpression(expression: EasyComicExpressionId): string {
  const parts: string[] = [];
  // 눈썹
  if (expression === "angry" || expression === "determined") {
    parts.push(`<path d="M -20 -15 L -6 -10 M 20 -15 L 6 -10" stroke="#241E1B" stroke-width="2.6" stroke-linecap="round"/>`);
  } else if (expression === "sad" || expression === "tears" || expression === "flustered") {
    parts.push(`<path d="M -20 -10 L -7 -15 M 20 -10 L 7 -15" stroke="#241E1B" stroke-width="2.2" stroke-linecap="round"/>`);
  } else {
    parts.push(`<path d="M -19 -14 Q -12 -18 -6 -14 M 6 -14 Q 12 -18 19 -14" fill="none" stroke="#241E1B" stroke-width="2" stroke-linecap="round"/>`);
  }

  // 눈
  if (expression === "playful") {
    parts.push(
      `<circle cx="-12" cy="-3" r="4.5" fill="#231F20"/><circle cx="-13.5" cy="-4.5" r="1.5" fill="#FFFFFF"/>`,
      `<path d="M 6 -3 Q 12 -8 18 -3" fill="none" stroke="#231F20" stroke-width="2.6" stroke-linecap="round"/>`,
    );
  } else if (expression === "shock") {
    parts.push(
      `<circle cx="-12" cy="-3" r="6" fill="#FFFFFF" stroke="#231F20" stroke-width="2"/><circle cx="-12" cy="-3" r="2.2" fill="#231F20"/>`,
      `<circle cx="12" cy="-3" r="6" fill="#FFFFFF" stroke="#231F20" stroke-width="2"/><circle cx="12" cy="-3" r="2.2" fill="#231F20"/>`,
    );
  } else if (expression === "bright") {
    parts.push(
      `<path d="M -18 -2 Q -12 -9 -6 -2 M 6 -2 Q 12 -9 18 -2" fill="none" stroke="#231F20" stroke-width="2.6" stroke-linecap="round"/>`,
    );
  } else {
    parts.push(
      `<circle cx="-12" cy="-3" r="4.6" fill="#231F20"/><circle cx="-13.5" cy="-4.6" r="1.5" fill="#FFFFFF"/>`,
      `<circle cx="12" cy="-3" r="4.6" fill="#231F20"/><circle cx="10.5" cy="-4.6" r="1.5" fill="#FFFFFF"/>`,
    );
  }

  // 홍조·눈물·식은땀
  if (expression === "flutter" || expression === "bright" || expression === "playful") {
    parts.push(
      `<ellipse cx="-20" cy="6" rx="6" ry="3.2" fill="#E9867B" opacity="${expression === "flutter" ? "0.62" : "0.32"}"/>`,
      `<ellipse cx="20" cy="6" rx="6" ry="3.2" fill="#E9867B" opacity="${expression === "flutter" ? "0.62" : "0.32"}"/>`,
    );
  }
  if (expression === "tears") {
    parts.push(
      `<path d="M -15 4 Q -17 12 -14 15 Q -11 12 -13 4 Z" fill="#82BCE0"/>`,
      `<path d="M 15 4 Q 13 12 16 15 Q 19 12 17 4 Z" fill="#82BCE0"/>`,
    );
  }
  if (expression === "flustered") {
    parts.push(`<path d="M 27 -18 Q 32 -8 27 -3 Q 22 -8 27 -18 Z" fill="#88C4E8" stroke="#36627D" stroke-width="1"/>`);
  }

  // 입
  switch (expression) {
    case "bright":
    case "playful":
      parts.push(`<path d="M -9 12 Q 0 22 9 12 Z" fill="#D46B65" stroke="#241E1B" stroke-width="1.8"/>`);
      break;
    case "flutter":
      parts.push(`<path d="M -6 13 Q 0 18 6 13" fill="none" stroke="#241E1B" stroke-width="2" stroke-linecap="round"/>`);
      break;
    case "angry":
      parts.push(`<path d="M -9 17 Q 0 10 9 17 Z" fill="#B54949" stroke="#241E1B" stroke-width="1.8"/>`);
      break;
    case "shock":
      parts.push(`<ellipse cx="0" cy="15" rx="6" ry="7.5" fill="#C96464" stroke="#241E1B" stroke-width="2"/>`);
      break;
    case "flustered":
      parts.push(`<path d="M -8 15 Q -4 12 0 15 Q 4 18 8 15" fill="none" stroke="#241E1B" stroke-width="2" stroke-linecap="round"/>`);
      break;
    case "sad":
    case "tears":
      parts.push(`<path d="M -7 17 Q 0 11 7 17" fill="none" stroke="#241E1B" stroke-width="2" stroke-linecap="round"/>`);
      break;
    case "determined":
      parts.push(`<line x1="-8" y1="15" x2="8" y2="14" stroke="#241E1B" stroke-width="2.4" stroke-linecap="round"/>`);
      break;
    case "calm":
    default:
      parts.push(`<path d="M -5 14 Q 0 16 5 14" fill="none" stroke="#241E1B" stroke-width="1.8" stroke-linecap="round"/>`);
      break;
  }
  return parts.join("");
}

function renderCharacterArms(pose: EasyComicPoseId, outfitColor: string, skinTone: string): string {
  switch (pose) {
    case "wave":
      return [
        `<path d="M -30 46 Q -44 64 -38 86" fill="none" stroke="${outfitColor}" stroke-width="14" stroke-linecap="round"/>`,
        `<path d="M 30 46 Q 52 34 54 12" fill="none" stroke="${outfitColor}" stroke-width="14" stroke-linecap="round"/>`,
        `<circle cx="54" cy="8" r="8" fill="${skinTone}" stroke="#2A2420" stroke-width="1.6"/>`,
      ].join("");
    case "point":
      return [
        `<path d="M -30 46 Q -42 66 -34 86" fill="none" stroke="${outfitColor}" stroke-width="14" stroke-linecap="round"/>`,
        `<path d="M 30 48 L 62 42" fill="none" stroke="${outfitColor}" stroke-width="14" stroke-linecap="round"/>`,
        `<circle cx="66" cy="41" r="7.5" fill="${skinTone}" stroke="#2A2420" stroke-width="1.6"/>`,
      ].join("");
    case "arms-crossed":
      return `<path d="M -30 50 Q 0 64 30 50" fill="none" stroke="${outfitColor}" stroke-width="15" stroke-linecap="round"/>`
        + `<path d="M -26 62 L 26 56" fill="none" stroke="#241E1B" stroke-width="2" opacity="0.4"/>`;
    case "startled":
      return [
        `<path d="M -28 48 Q -48 34 -46 14" fill="none" stroke="${outfitColor}" stroke-width="13" stroke-linecap="round"/>`,
        `<path d="M 28 48 Q 48 34 46 14" fill="none" stroke="${outfitColor}" stroke-width="13" stroke-linecap="round"/>`,
        `<circle cx="-46" cy="10" r="7.5" fill="${skinTone}" stroke="#2A2420" stroke-width="1.6"/>`,
        `<circle cx="46" cy="10" r="7.5" fill="${skinTone}" stroke="#2A2420" stroke-width="1.6"/>`,
      ].join("");
    case "think":
      return [
        `<path d="M -30 48 Q -40 70 -26 84" fill="none" stroke="${outfitColor}" stroke-width="13" stroke-linecap="round"/>`,
        `<path d="M 28 50 Q 34 38 14 26" fill="none" stroke="${outfitColor}" stroke-width="13" stroke-linecap="round"/>`,
        `<circle cx="11" cy="24" r="7" fill="${skinTone}" stroke="#2A2420" stroke-width="1.6"/>`,
      ].join("");
    case "heart":
      return [
        `<path d="M -28 48 Q -20 62 -6 56" fill="none" stroke="${outfitColor}" stroke-width="13" stroke-linecap="round"/>`,
        `<path d="M 28 48 Q 20 62 6 56" fill="none" stroke="${outfitColor}" stroke-width="13" stroke-linecap="round"/>`,
        `<path d="M 0 54 C -6 46 -14 54 0 64 C 14 54 6 46 0 54 Z" fill="#E06767"/>`,
      ].join("");
    case "run":
      return [
        `<path d="M -28 48 L -52 62" fill="none" stroke="${outfitColor}" stroke-width="13" stroke-linecap="round"/>`,
        `<path d="M 28 48 L 52 30" fill="none" stroke="${outfitColor}" stroke-width="13" stroke-linecap="round"/>`,
      ].join("");
    case "bow":
      return `<path d="M -26 52 L -20 84 M 26 52 L 20 84" fill="none" stroke="${outfitColor}" stroke-width="13" stroke-linecap="round"/>`;
    case "sit":
    case "stand":
    default:
      return [
        `<path d="M -30 48 Q -40 68 -34 90" fill="none" stroke="${outfitColor}" stroke-width="13" stroke-linecap="round"/>`,
        `<path d="M 30 48 Q 40 68 34 90" fill="none" stroke="${outfitColor}" stroke-width="13" stroke-linecap="round"/>`,
      ].join("");
  }
}

function renderCharacterSprite(
  slot: EasyComicCharacterSlot,
  character: EasyComicCharacter,
  shotAngle: EasyComicPanel["shotAngle"],
  w: number,
  h: number,
): string {
  const angleSpec = getEasyComicShotAngle(shotAngle);
  const ratioX = slot.slot === "left" ? 0.3 : slot.slot === "right" ? 0.7 : 0.5;
  const cx = Math.round(w * ratioX);
  const poseShiftY = slot.pose === "sit" ? 20 : slot.pose === "bow" ? 14 : 0;
  const poseRotate = slot.pose === "run" ? -8 : slot.pose === "bow" ? 10 : 0;
  const cy = Math.round(h * 0.62 + angleSpec.verticalShift + poseShiftY);
  const scale = angleSpec.characterScale;

  const backHair = character.hairStyle === "long"
    ? `<path d="M -38 -16 Q -44 34 -34 72 L 34 72 Q 44 34 38 -16 Z" fill="${character.hairColor}"/>`
    : character.hairStyle === "ponytail"
      ? `<path d="M 24 -28 Q 52 -16 44 36 Q 32 22 26 4 Z" fill="${character.hairColor}"/>`
      : character.hairStyle === "wavy"
        ? `<path d="M -40 -12 Q -48 24 -36 58 L 36 58 Q 48 24 40 -12 Z" fill="${character.hairColor}"/>`
        : "";

  const frontHair = character.hairStyle === "spiky"
    ? `<path d="M -36 -14 L -26 -42 L -10 -32 L 4 -46 L 18 -32 L 34 -40 L 36 -12 Q 20 -24 0 -22 Q -20 -24 -36 -14 Z" fill="${character.hairColor}"/>`
    : `<path d="M -36 -6 Q -38 -42 0 -42 Q 38 -42 36 -6 Q 22 -24 6 -16 Q -4 -24 -18 -14 Q -28 -20 -36 -6 Z" fill="${character.hairColor}"/>`;

  const accessorySvg = character.accessory === "glasses"
    ? `<g fill="none" stroke="#2C2724" stroke-width="2"><circle cx="-12" cy="-3" r="9"/><circle cx="12" cy="-3" r="9"/><line x1="-3" y1="-3" x2="3" y2="-3"/></g>`
    : character.accessory === "ribbon"
      ? `<path d="M 18 -34 L 34 -42 L 30 -26 Z M 18 -34 L 2 -40 L 8 -26 Z" fill="#D9655B"/><circle cx="18" cy="-33" r="4" fill="#B54940"/>`
      : character.accessory === "headphones"
        ? `<path d="M -36 -6 Q -36 -48 0 -48 Q 36 -48 36 -6" fill="none" stroke="#2D343E" stroke-width="5"/><rect x="-42" y="-12" width="10" height="20" rx="4" fill="#4E667A"/><rect x="32" y="-12" width="10" height="20" rx="4" fill="#4E667A"/>`
        : character.accessory === "scarf"
          ? `<rect x="-24" y="30" width="48" height="14" rx="6" fill="#C76A54"/><path d="M 6 42 L 18 72 L 4 74 L -4 44 Z" fill="#B35844"/>`
          : character.accessory === "beret"
            ? `<ellipse cx="-4" cy="-36" rx="34" ry="13" fill="#6F4C4B" transform="rotate(-8 -4 -36)"/><line x1="-4" y1="-48" x2="-6" y2="-54" stroke="#6F4C4B" stroke-width="3" stroke-linecap="round"/>`
            : "";

  return [
    `<g transform="translate(${cx} ${cy}) rotate(${poseRotate}) scale(${scale})" data-character-id="${escapeSvgText(character.id)}">`,
    backHair,
    // 몸통 + 의상
    `<path d="M -34 114 L -28 46 Q 0 34 28 46 L 34 114 Z" fill="${character.outfitColor}" stroke="#231F20" stroke-width="2"/>`,
    `<path d="M -10 38 L 0 54 L 10 38 Z" fill="#FAF6EE" opacity="0.9"/>`,
    renderCharacterArms(slot.pose, character.outfitColor, character.skinTone),
    // 목 + 얼굴
    `<rect x="-8" y="24" width="16" height="18" rx="6" fill="${character.skinTone}"/>`,
    `<ellipse cx="0" cy="-2" rx="32" ry="34" fill="${character.skinTone}" stroke="#231F20" stroke-width="2"/>`,
    renderCharacterExpression(slot.expression),
    frontHair,
    accessorySvg,
    `</g>`,
  ].join("");
}

function renderEffectOverlay(effect: EasyComicEffectId, w: number, h: number): string {
  switch (effect) {
    case "speedlines":
      return `<g stroke="#1D1B1A" stroke-width="1.6" opacity="0.34">`
        + Array.from({ length: 16 }, (_, idx) => {
          const angle = (idx / 16) * Math.PI * 2;
          const x1 = Math.round(w / 2 + Math.cos(angle) * (w * 0.34));
          const y1 = Math.round(h / 2 + Math.sin(angle) * (h * 0.34));
          const x2 = Math.round(w / 2 + Math.cos(angle) * (w * 0.72));
          const y2 = Math.round(h / 2 + Math.sin(angle) * (h * 0.72));
          return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
        }).join("")
        + `</g>`;
    case "sparkles":
      return `<g fill="#F8D87C" stroke="#D19A36" stroke-width="1">`
        + ([[0.16, 0.34, 10], [0.84, 0.38, 12], [0.78, 0.62, 8], [0.22, 0.66, 9]] as const).map(([fx, fy, s]) => {
          const x = Math.round(w * fx);
          const y = Math.round(h * fy);
          return `<path d="M ${x} ${y - s} L ${x + s * 0.28} ${y - s * 0.28} L ${x + s} ${y} L ${x + s * 0.28} ${y + s * 0.28} L ${x} ${y + s} L ${x - s * 0.28} ${y + s * 0.28} L ${x - s} ${y} L ${x - s * 0.28} ${y - s * 0.28} Z"/>`;
        }).join("") + `</g>`;
    case "bloom-hearts":
      return `<g fill="#E67A7A" opacity="0.72">`
        + ([[0.17, 0.38, 0.9], [0.84, 0.42, 1.05], [0.76, 0.28, 0.75]] as const)
          .map(([fx, fy, sc]) => `<path transform="translate(${Math.round(w * fx)} ${Math.round(h * fy)}) scale(${sc})" d="M 0 0 C -7 -9 -18 0 0 14 C 18 0 7 -9 0 0 Z"/>`)
          .join("") + `</g>`;
    case "sweat":
      return `<g fill="#8AC7EB" stroke="#2F5973" stroke-width="1.4">`
        + `<path d="M ${Math.round(w * 0.82)} ${Math.round(h * 0.36)} Q ${Math.round(w * 0.87)} ${Math.round(h * 0.44)} ${Math.round(w * 0.82)} ${Math.round(h * 0.48)} Q ${Math.round(w * 0.77)} ${Math.round(h * 0.44)} ${Math.round(w * 0.82)} ${Math.round(h * 0.36)} Z"/>`
        + `</g>`;
    case "anger-vein": {
      const vx = Math.round(w * 0.82);
      const vy = Math.round(h * 0.38);
      return `<g stroke="#C8463E" stroke-width="3" fill="none" stroke-linecap="round">`
        + `<path d="M ${vx - 12} ${vy - 4} Q ${vx - 4} ${vy - 4} ${vx - 4} ${vy - 12}"/>`
        + `<path d="M ${vx + 12} ${vy - 4} Q ${vx + 4} ${vy - 4} ${vx + 4} ${vy - 12}"/>`
        + `<path d="M ${vx - 12} ${vy + 4} Q ${vx - 4} ${vy + 4} ${vx - 4} ${vy + 12}"/>`
        + `<path d="M ${vx + 12} ${vy + 4} Q ${vx + 4} ${vy + 4} ${vx + 4} ${vy + 12}"/>`
        + `</g>`;
    }
    case "gloom-lines":
      return `<g stroke="#2B3646" stroke-width="2" opacity="0.32">`
        + Array.from({ length: 8 }, (_, idx) => {
          const lx = Math.round(w * (0.12 + idx * 0.11));
          return `<line x1="${lx}" y1="0" x2="${lx}" y2="${Math.round(h * 0.36)}"/>`;
        }).join("")
        + `</g>`;
    case "none":
    default:
      return "";
  }
}

function renderSpeechBubbleSvg(layout: SmartBubbleLayout, style: EasyComicBubbleStyleId): string {
  const { x, y, width, height, centerX, centerY, lines, fontSize, lineHeight, tailTip, tailBaseLeft, tailBaseRight, thoughtDots } = layout;
  const parts: string[] = [];

  if (style === "shout") {
    const spikes = 14;
    const points: string[] = [];
    for (let index = 0; index < spikes * 2; index += 1) {
      const angle = (index / (spikes * 2)) * Math.PI * 2;
      const outer = index % 2 === 0;
      const rx = (width / 2) * (outer ? 1.08 : BURST_INNER_X);
      const ry = (height / 2) * (outer ? 1.12 : BURST_INNER_Y);
      points.push(`${Math.round(centerX + Math.cos(angle) * rx)},${Math.round(centerY + Math.sin(angle) * ry)}`);
    }
    parts.push(
      `<polygon points="${tailBaseLeft.x},${tailBaseLeft.y} ${tailTip.x},${tailTip.y} ${tailBaseRight.x},${tailBaseRight.y}" fill="#FFFFFF" stroke="#1E1B18" stroke-width="2.4" stroke-linejoin="round"/>`,
      `<polygon points="${points.join(" ")}" fill="#FFFFFF" stroke="#1E1B18" stroke-width="2.4" stroke-linejoin="round"/>`,
    );
  } else if (style === "thought") {
    for (const dot of thoughtDots) {
      parts.push(`<circle cx="${dot.cx}" cy="${dot.cy}" r="${dot.r}" fill="#FFFFFF" stroke="#1E1B18" stroke-width="2"/>`);
    }
    parts.push(`<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="28" ry="28" fill="#FFFFFF" stroke="#1E1B18" stroke-width="2" stroke-dasharray="10 4"/>`);
  } else if (style === "whisper") {
    parts.push(
      `<polygon points="${tailBaseLeft.x},${tailBaseLeft.y} ${tailTip.x},${tailTip.y} ${tailBaseRight.x},${tailBaseRight.y}" fill="#FAF8F4" stroke="#4D4842" stroke-width="1.6" stroke-dasharray="4 3"/>`,
      `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="20" ry="20" fill="#FAF8F4" stroke="#4D4842" stroke-width="1.6" stroke-dasharray="5 4"/>`,
    );
  } else if (style === "narration") {
    parts.push(`<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="6" ry="6" fill="#FAF6EC" stroke="#2D2823" stroke-width="2"/>`);
  } else {
    parts.push(
      `<polygon points="${tailBaseLeft.x},${tailBaseLeft.y} ${tailTip.x},${tailTip.y} ${tailBaseRight.x},${tailBaseRight.y}" fill="#FFFFFF" stroke="#1E1B18" stroke-width="2.2" stroke-linejoin="round"/>`,
      `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="22" ry="22" fill="#FFFFFF" stroke="#1E1B18" stroke-width="2.2"/>`,
      `<line x1="${tailBaseLeft.x + 2}" y1="${tailBaseLeft.y}" x2="${tailBaseRight.x - 2}" y2="${tailBaseRight.y}" stroke="#FFFFFF" stroke-width="4"/>`,
    );
  }

  const totalTextHeight = lines.length * lineHeight;
  const startY = Math.round(y + (height - totalTextHeight) / 2 + fontSize * 0.88);
  const weight = style === "shout" ? "800" : style === "whisper" ? "500" : "700";

  parts.push(
    `<text x="${Math.round(centerX)}" text-anchor="middle" fill="#1C1917" font-family="Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif" font-size="${fontSize}" font-weight="${weight}">`
      + lines.map((line, index) => `<tspan x="${Math.round(centerX)}" y="${startY + index * lineHeight}">${escapeSvgText(line)}</tspan>`).join("")
      + `</text>`,
  );
  return `<g data-bubble-style="${style}">${parts.join("")}</g>`;
}

/** True when the current visual layout would omit part of the saved dialogue. */
export function hasEasyComicDialogueOverflow(project: EasyComicProject): boolean {
  const { panelWidth, panelHeight } = getEasyComicFormat(project.formatId);
  return project.panels.some((panel) => {
    const layout = computeSmartBubbleLayout(panel.bubble, panel.shotAngle, panelWidth, panelHeight);
    return layout.fullLineCount > layout.lines.length;
  });
}

/** Visual export boundaries refuse to discard saved dialogue; previews remain inspectable. */
export function assertEasyComicVisualDialogueFits(project: EasyComicProject): void {
  if (hasEasyComicDialogueOverflow(project)) {
    throw new Error("대사가 말풍선에 다 들어가지 않아요. 줄바꿈을 줄이거나 컷을 나눠 주세요.");
  }
}

/** 컷 한 장을 독립된 고해상도 벡터 SVG 문자열로 렌더링한다. */
export function renderComicPanelSvg(
  panel: EasyComicPanel,
  characters: readonly EasyComicCharacter[],
  formatId: EasyComicFormatId,
  panelNumber = 1,
  options: { readonly assetDataUrls?: Readonly<Record<string, string>>; readonly sceneOnly?: boolean } = {},
): string {
  const format = getEasyComicFormat(formatId);
  const w = format.panelWidth;
  const h = format.panelHeight;
  const bg = getEasyComicBackground(panel.backgroundId);
  const charMap = new Map(characters.map((character) => [character.id, character]));
  const layout = computeSmartBubbleLayout(panel.bubble, panel.shotAngle, w, h);

  const castSvg = panel.cast
    .map((slot) => {
      const character = charMap.get(slot.characterId) ?? characters[0];
      if (!character) return "";
      return renderCharacterSprite(slot, character, panel.shotAngle, w, h);
    })
    .join("");

  const sfxSvg = panel.sfxText.trim()
    ? `<g transform="translate(${Math.round(w * 0.16)} ${Math.round(h * 0.84)}) rotate(-9)">`
      + `<text font-family="Pretendard, 'Noto Sans KR', sans-serif" font-size="24" font-weight="800" fill="#D4503A" stroke="#FFFFFF" stroke-width="5" paint-order="stroke">${escapeSvgText(panel.sfxText.trim())}</text>`
      + `</g>`
    : "";

  const captionBadge = panel.caption.trim()
    ? `<g><rect x="10" y="${h - 28}" width="${Math.min(w - 20, Math.max(96, panel.caption.trim().length * 11 + 22))}" height="20" rx="5" fill="#1C1917" opacity="0.72"/>`
      + `<text x="18" y="${h - 14}" fill="#FAF8F3" font-family="Pretendard, 'Noto Sans KR', sans-serif" font-size="11" font-weight="600">${escapeSvgText(`${String(panelNumber).padStart(2, "0")} · ${panel.caption.trim()}`)}</text></g>`
    : "";

  const artworkUrl = panel.artwork ? options.assetDataUrls?.[panel.artwork.assetId] : undefined;
  if (panel.artwork && (!artworkUrl || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/u.test(artworkUrl))) {
    throw new Error("컷의 그림을 불러오지 못했어요. 저장된 그림을 확인한 뒤 다시 열어 주세요.");
  }
  const gradId = `bg-grad-${escapeSvgText(panel.id)}-${panelNumber}`;
  const clipId = `panel-clip-${escapeSvgText(panel.id)}-${panelNumber}`;
  const vfxSvg = buildPanelVfxSvgMarkup(
    panel.vfxId ?? "none",
    panel.vfxIntensity ?? 65,
    w,
    h,
    `vfx-${escapeSvgText(panel.id)}-${panelNumber}`,
  );
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${escapeSvgText(options.sceneOnly ? `${panelNumber}번 컷 장면 그림` : `${panelNumber}번 컷: ${panel.bubble.text}`)}">`,
    `<defs><linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${bg.skyTop}"/><stop offset="100%" stop-color="${bg.skyBottom}"/></linearGradient>`,
    `<clipPath id="${clipId}"><rect x="4" y="4" width="${w - 8}" height="${h - 8}" rx="8"/></clipPath></defs>`,
    `<g clip-path="url(#${clipId})">${artworkUrl ? `<image href="${escapeSvgText(artworkUrl)}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="xMidYMid meet"/>` : `${renderBackgroundArt(bg, gradId, w, h)}${renderEffectOverlay(panel.effect, w, h)}${castSvg}${vfxSvg}`}${options.sceneOnly ? "" : `${sfxSvg}${renderSpeechBubbleSvg(layout, panel.bubble.style)}${captionBadge}`}</g>`,
    `<rect x="4" y="4" width="${w - 8}" height="${h - 8}" rx="8" fill="none" stroke="#1E1B18" stroke-width="3"/></svg>`,
  ].join("");
}
