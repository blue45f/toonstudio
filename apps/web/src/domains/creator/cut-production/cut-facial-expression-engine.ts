import type { BubbleEl, El, FrameEl, TextEl } from "../studio-element-model";
import {
  assertCutDimensions, clamp01, createCutRgbaBuffer, CUT_PSD_FOLDERS, DEFAULT_CUT_INK_HEX, parseHexRgb,
  type CutProductionLayer, type CutRgb, type CutRgbaBuffer,
} from "./cut-production-types";

export type CutExpressionId = "joy" | "anger" | "shock" | "tears" | "smirk" | "flustered" | "blank" | "flutter";
export const CUT_EXPRESSION_IDS: readonly CutExpressionId[] = Object.freeze([
  "joy", "anger", "shock", "tears", "smirk", "flustered", "blank", "flutter",
]);

export interface VrmExpressionWeights {
  readonly happy: number; readonly angry: number; readonly surprised: number; readonly sad: number;
  readonly relaxed: number; readonly blink: number; readonly aa: number; readonly ih: number; readonly ou: number;
}
export interface CutExpressionPreset {
  readonly id: CutExpressionId; readonly labelKo: string; readonly browTiltDeg: number;
  readonly eyeOpenRatio: number; readonly highlightRatio: number; readonly mouthCurve: number;
  readonly mouthOpenRatio: number; readonly blush: boolean; readonly sweatDrop: boolean; readonly tears: boolean;
  readonly keywords: readonly string[]; readonly vrmWeights: VrmExpressionWeights;
}
export interface ExpressionProposal {
  readonly expressionId: CutExpressionId; readonly labelKo: string; readonly confidence: number; readonly reasonKo: string;
}
export interface FaceBoxRatio { readonly x: number; readonly y: number; readonly w: number; readonly h: number; }
interface Pt { readonly x: number; readonly y: number; }

export const CUT_EXPRESSION_PRESETS: Readonly<Record<CutExpressionId, CutExpressionPreset>> = Object.freeze({
  joy: {
    id: "joy", labelKo: "기쁨", browTiltDeg: -4, eyeOpenRatio: 0.72, highlightRatio: 0.42,
    mouthCurve: 0.9, mouthOpenRatio: 0.25, blush: true, sweatDrop: false, tears: false,
    keywords: ["좋아", "기뻐", "고마워", "다행", "웃음", "행복", "신나", "최고", "하하", "히히"],
    vrmWeights: { happy: 0.92, angry: 0, surprised: 0, sad: 0, relaxed: 0.28, blink: 0, aa: 0.22, ih: 0.16, ou: 0 },
  },
  anger: {
    id: "anger", labelKo: "분노", browTiltDeg: 22, eyeOpenRatio: 0.76, highlightRatio: 0.14,
    mouthCurve: -0.78, mouthOpenRatio: 0.36, blush: false, sweatDrop: false, tears: false,
    keywords: ["화나", "짜증", "그만", "용서", "닥쳐", "분노", "배신", "열받", "감히", "꺼져"],
    vrmWeights: { happy: 0, angry: 0.95, surprised: 0.1, sad: 0, relaxed: 0, blink: 0, aa: 0.34, ih: 0.2, ou: 0 },
  },
  shock: {
    id: "shock", labelKo: "충격", browTiltDeg: -14, eyeOpenRatio: 1.26, highlightRatio: 0.1,
    mouthCurve: -0.15, mouthOpenRatio: 0.84, blush: false, sweatDrop: true, tears: false,
    keywords: ["뭐라고", "설마", "진짜", "말도", "세상에", "헉", "깜짝", "충격", "어째서", "거짓말"],
    vrmWeights: { happy: 0, angry: 0, surprised: 0.96, sad: 0, relaxed: 0, blink: 0, aa: 0.68, ih: 0, ou: 0.26 },
  },
  tears: {
    id: "tears", labelKo: "눈물", browTiltDeg: -18, eyeOpenRatio: 0.68, highlightRatio: 0.45,
    mouthCurve: -0.82, mouthOpenRatio: 0.38, blush: true, sweatDrop: false, tears: true,
    keywords: ["미안", "슬퍼", "울", "눈물", "아파", "가지마", "싫어", "흑", "훌쩍", "외로"],
    vrmWeights: { happy: 0, angry: 0, surprised: 0, sad: 0.94, relaxed: 0, blink: 0.12, aa: 0.18, ih: 0.24, ou: 0.12 },
  },
  smirk: {
    id: "smirk", labelKo: "비웃음", browTiltDeg: 11, eyeOpenRatio: 0.62, highlightRatio: 0.2,
    mouthCurve: 0.56, mouthOpenRatio: 0.08, blush: false, sweatDrop: false, tears: false,
    keywords: ["흥", "하찮", "어림없", "재밌군", "멍청", "뻔하", "피식", "겨우", "그래봐", "착각"],
    vrmWeights: { happy: 0.32, angry: 0.14, surprised: 0, sad: 0, relaxed: 0.48, blink: 0, aa: 0, ih: 0.22, ou: 0 },
  },
  flustered: {
    id: "flustered", labelKo: "당황", browTiltDeg: -12, eyeOpenRatio: 1.06, highlightRatio: 0.18,
    mouthCurve: -0.34, mouthOpenRatio: 0.44, blush: true, sweatDrop: true, tears: false,
    keywords: ["잠깐", "어떡해", "그게", "아닌데", "당황", "어라", "큰일", "들켰", "무리", "잠시만"],
    vrmWeights: { happy: 0, angry: 0, surprised: 0.52, sad: 0.28, relaxed: 0, blink: 0, aa: 0.32, ih: 0.14, ou: 0.16 },
  },
  blank: {
    id: "blank", labelKo: "멍함", browTiltDeg: 0, eyeOpenRatio: 0.56, highlightRatio: 0.06,
    mouthCurve: 0, mouthOpenRatio: 0.04, blush: false, sweatDrop: false, tears: false,
    keywords: ["...", "어", "응", "글쎄", "몰라", "멍", "아무것도", "그냥", "무슨", "잠"],
    vrmWeights: { happy: 0, angry: 0, surprised: 0, sad: 0, relaxed: 0.64, blink: 0.32, aa: 0, ih: 0, ou: 0.08 },
  },
  flutter: {
    id: "flutter", labelKo: "설렘", browTiltDeg: -7, eyeOpenRatio: 1.04, highlightRatio: 0.5,
    mouthCurve: 0.68, mouthOpenRatio: 0.14, blush: true, sweatDrop: false, tears: false,
    keywords: ["두근", "설레", "사랑", "보고싶", "심장", "예쁘", "잘생", "손잡", "고백", "떨려"],
    vrmWeights: { happy: 0.72, angry: 0, surprised: 0.14, sad: 0, relaxed: 0.36, blink: 0, aa: 0.08, ih: 0.1, ou: 0 },
  },
});

const DEFAULT_FACE_BOX: FaceBoxRatio = Object.freeze({ x: 0.14, y: 0.1, w: 0.72, h: 0.8 });
const DEFAULT_SHEET_EXPRESSION_IDS: readonly CutExpressionId[] = Object.freeze([
  "joy", "anger", "shock", "tears", "smirk", "flustered",
]);
const VARIANT_BOOSTS: Readonly<Record<string, readonly [CutExpressionId, number, string][]>> = Object.freeze({
  angry: [["anger", 0.52, "격앙 말풍선"], ["shock", 0.18, "격앙 말풍선"]],
  shout: [["shock", 0.44, "외침 말풍선"], ["anger", 0.28, "외침 말풍선"]],
  explosive: [["shock", 0.46, "폭발 말풍선"], ["anger", 0.26, "폭발 말풍선"]],
  scared: [["flustered", 0.42, "불안 말풍선"], ["shock", 0.26, "불안 말풍선"]],
  heart: [["flutter", 0.58, "설렘 말풍선"], ["joy", 0.24, "설렘 말풍선"]],
  "cloud-soft": [["flutter", 0.28, "몽환 말풍선"], ["blank", 0.2, "몽환 말풍선"]],
  whisper: [["flustered", 0.22, "속삭임 말풍선"], ["tears", 0.16, "속삭임 말풍선"]],
  thought: [["blank", 0.22, "속마음 말풍선"], ["smirk", 0.14, "속마음 말풍선"]],
  system: [["blank", 0.3, "상태창 말풍선"], ["shock", 0.2, "상태창 말풍선"]],
  "digital-code": [["blank", 0.28, "통신 말풍선"], ["shock", 0.18, "통신 말풍선"]],
});

function elementCenter(el: BubbleEl | TextEl): Pt {
  const height = el.type === "bubble" ? el.height : el.fontSize * (el.lineHeight ?? 1.2);
  return { x: el.x + el.width * 0.5, y: el.y + height * 0.5 };
}

function insideFrame(pt: Pt, frame: FrameEl): boolean {
  return pt.x >= frame.x && pt.x <= frame.x + frame.width && pt.y >= frame.y && pt.y <= frame.y + frame.height;
}

function pushUnique(target: string[], note: string): void {
  if (!target.includes(note)) target.push(note);
}

/** 활성 프레임 좌표 안의 대사 키워드와 말풍선 종류를 읽어 상위 3개 표정을 제안한다. */
export function proposeExpressionsFromDialogue(
  elements: readonly El[],
  activeFrameId: string | null,
): readonly [ExpressionProposal, ExpressionProposal, ExpressionProposal] {
  const targetFrame = activeFrameId
    ? elements.find((el): el is FrameEl => el.type === "frame" && el.id === activeFrameId)
    : undefined;
  const dialogueItems = elements.filter((el): el is BubbleEl | TextEl =>
    !el.hidden && (el.type === "bubble" || el.type === "text") && (!targetFrame || insideFrame(elementCenter(el), targetFrame)),
  );
  const scores: Record<CutExpressionId, number> = {
    joy: 0.08, anger: 0.07, shock: 0.06, tears: 0.05, smirk: 0.04, flustered: 0.04, blank: 0.05, flutter: 0.05,
  };
  const reasons: Record<CutExpressionId, string[]> = {
    joy: [], anger: [], shock: [], tears: [], smirk: [], flustered: [], blank: [], flutter: [],
  };

  for (const item of dialogueItems) {
    if (item.type === "bubble") {
      for (const [exprId, weight, note] of VARIANT_BOOSTS[item.variant] ?? []) {
        scores[exprId] += weight;
        pushUnique(reasons[exprId], note);
      }
    }
    const text = item.text.trim();
    if (!text) continue;
    for (const id of CUT_EXPRESSION_IDS) {
      for (const kw of CUT_EXPRESSION_PRESETS[id].keywords) {
        if (text.includes(kw)) {
          scores[id] += 0.36;
          pushUnique(reasons[id], `'${kw}' 키워드`);
        }
      }
    }
    if (text.includes("?!") || text.includes("!?")) {
      scores.shock += 0.28; scores.flustered += 0.2; pushUnique(reasons.shock, "충격 문장부호");
    } else if (text.includes("!") || text.includes("！")) {
      scores.shock += 0.14; scores.anger += 0.12; scores.joy += 0.08;
    }
    if (text.includes("...") || text.includes("…")) {
      scores.blank += 0.18; scores.tears += 0.1; pushUnique(reasons.blank, "말줄임표 호흡");
    }
    if (text.includes("ㅠ") || text.includes("ㅜ")) {
      scores.tears += 0.34; pushUnique(reasons.tears, "울음 표현");
    }
    if (text.includes("♥") || text.includes("♡") || text.includes("~")) {
      scores.flutter += 0.24; scores.joy += 0.12; pushUnique(reasons.flutter, "부드러운 어조");
    }
  }

  const ordered = [...CUT_EXPRESSION_IDS].sort((a, b) => scores[b] - scores[a]);
  const maxScore = Math.max(1, scores[ordered[0]!]);
  const pick = (id: CutExpressionId): ExpressionProposal => {
    const raw = (scores[id] / maxScore) * (dialogueItems.length === 0 ? 0.32 : 0.96);
    const note = reasons[id].slice(0, 2).join(", ");
    return {
      expressionId: id,
      labelKo: CUT_EXPRESSION_PRESETS[id].labelKo,
      confidence: Math.round(Math.max(0.05, Math.min(0.99, raw)) * 100) / 100,
      reasonKo: note ? `${note} 기준 추천` : "장면 맥락 기본 후보",
    };
  };
  return [pick(ordered[0]!), pick(ordered[1]!), pick(ordered[2]!)];
}

function blendPx(buf: CutRgbaBuffer, x: number, y: number, color: CutRgb, alpha: number): void {
  if (x < 0 || y < 0 || x >= buf.width || y >= buf.height) return;
  const srcA = clamp01(alpha);
  if (srcA <= 0) return;
  const i = (y * buf.width + x) * 4;
  const dstA = buf.data[i + 3]! / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  const keep = dstA * (1 - srcA);
  buf.data[i] = Math.round((color.r * srcA + buf.data[i]! * keep) / outA);
  buf.data[i + 1] = Math.round((color.g * srcA + buf.data[i + 1]! * keep) / outA);
  buf.data[i + 2] = Math.round((color.b * srcA + buf.data[i + 2]! * keep) / outA);
  buf.data[i + 3] = Math.round(outA * 255);
}

function drawSeg(buf: CutRgbaBuffer, a: Pt, b: Pt, thick: number, color: CutRgb, alpha = 1): void {
  const half = Math.max(0.55, thick * 0.5);
  const pad = Math.ceil(half + 1);
  const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - pad));
  const x1 = Math.min(buf.width - 1, Math.ceil(Math.max(a.x, b.x) + pad));
  const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - pad));
  const y1 = Math.min(buf.height - 1, Math.ceil(Math.max(a.y, b.y) + pad));
  const dx = b.x - a.x; const dy = b.y - a.y; const lenSq = dx * dx + dy * dy;
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const t = lenSq > 0 ? clamp01(((x - a.x) * dx + (y - a.y) * dy) / lenSq) : 0;
      const dist = Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t));
      if (dist <= half + 0.8) blendPx(buf, x, y, color, alpha * clamp01((half + 0.8 - dist) / 1.05));
    }
  }
}

function drawPoly(buf: CutRgbaBuffer, pts: readonly Pt[], thick: number, color: CutRgb, alpha = 1): void {
  for (let i = 1; i < pts.length; i += 1) drawSeg(buf, pts[i - 1]!, pts[i]!, thick, color, alpha);
}

function drawEllipseFill(buf: CutRgbaBuffer, c: Pt, rx: number, ry: number, color: CutRgb, alpha: number): void {
  const rxs = Math.max(0.5, rx); const rys = Math.max(0.5, ry);
  const x0 = Math.max(0, Math.floor(c.x - rx - 1)); const x1 = Math.min(buf.width - 1, Math.ceil(c.x + rx + 1));
  const y0 = Math.max(0, Math.floor(c.y - ry - 1)); const y1 = Math.min(buf.height - 1, Math.ceil(c.y + ry + 1));
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const d = Math.hypot((x - c.x) / rxs, (y - c.y) / rys);
      if (d <= 1.05) blendPx(buf, x, y, color, alpha * clamp01((1.05 - d) / 0.25));
    }
  }
}

function drawEllipseRing(buf: CutRgbaBuffer, c: Pt, rx: number, ry: number, thick: number, color: CutRgb, alpha = 1): void {
  const steps = Math.max(20, Math.ceil(Math.max(rx, ry) * 2.2));
  const pts = Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return { x: c.x + Math.cos(a) * rx, y: c.y + Math.sin(a) * ry };
  });
  drawPoly(buf, pts, thick, color, alpha);
}

function drawQuad(buf: CutRgbaBuffer, p0: Pt, p1: Pt, p2: Pt, thick: number, color: CutRgb, alpha = 1): void {
  const pts = Array.from({ length: 13 }, (_, i) => {
    const t = i / 12; const mt = 1 - t;
    return { x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x, y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y };
  });
  drawPoly(buf, pts, thick, color, alpha);
}

function paintFaceExpression(
  buf: CutRgbaBuffer, preset: CutExpressionPreset, box: FaceBoxRatio, ink: CutRgb, blush: CutRgb, eyeColor: CutRgb,
): void {
  const bx = clamp01(box.x) * buf.width; const by = clamp01(box.y) * buf.height;
  const bw = Math.max(0.1, Math.min(1 - clamp01(box.x), box.w)) * buf.width;
  const bh = Math.max(0.1, Math.min(1 - clamp01(box.y), box.h)) * buf.height;
  const cx = bx + bw * 0.5;
  const stroke = Math.max(1.2, Math.min(3.4, Math.min(bw, bh) * 0.026));
  const fine = Math.max(1, stroke * 0.72);
  const eyeY = by + bh * 0.44; const eyeOffset = bw * 0.21;
  const eyeRx = bw * 0.11; const eyeRy = Math.max(2, bh * 0.082 * preset.eyeOpenRatio);
  const browY = by + bh * (preset.id === "shock" ? 0.25 : 0.3);
  const tiltDy = Math.sin((preset.browTiltDeg * Math.PI) / 180) * bw * 0.14;
  const white: CutRgb = { r: 255, g: 255, b: 255 };
  const tearColor: CutRgb = { r: 108, g: 180, b: 238 };

  drawEllipseRing(buf, { x: cx, y: by + bh * 0.48 }, bw * 0.43, bh * 0.44, fine, ink, 0.22);
  for (const side of [-1, 1] as const) {
    const ex = cx + side * eyeOffset;
    const asym = preset.id === "smirk" && side === 1 ? -bh * 0.045 : 0;
    drawQuad(
      buf, { x: ex - side * eyeRx * 0.9, y: browY + tiltDy * 0.65 + asym },
      { x: ex, y: browY - Math.abs(tiltDy) * 0.18 - bh * 0.025 + asym },
      { x: ex + side * eyeRx * 1.05, y: browY - tiltDy * 0.45 + asym }, stroke * 1.15, ink, 0.96,
    );
    if (preset.id === "joy") {
      drawQuad(buf, { x: ex - eyeRx, y: eyeY + eyeRy * 0.25 }, { x: ex, y: eyeY - eyeRy * 1.05 }, { x: ex + eyeRx, y: eyeY + eyeRy * 0.25 }, stroke * 1.25, ink, 0.98);
    } else {
      const pScale = preset.id === "shock" ? 0.34 : preset.id === "blank" ? 0.56 : 0.66;
      drawEllipseFill(buf, { x: ex, y: eyeY }, eyeRx * 0.96, eyeRy * 0.92, white, 0.92);
      drawEllipseFill(buf, { x: ex, y: eyeY + eyeRy * 0.04 }, eyeRx * pScale, Math.min(eyeRy * 0.85, eyeRx * pScale * 1.08), eyeColor, 0.96);
      drawEllipseFill(buf, { x: ex, y: eyeY + eyeRy * 0.04 }, eyeRx * pScale * 0.48, Math.min(eyeRy * 0.44, eyeRx * pScale * 0.54), ink, 0.98);
      if (preset.highlightRatio > 0.05) {
        const hr = Math.max(1, eyeRx * 0.42 * preset.highlightRatio);
        drawEllipseFill(buf, { x: ex - side * eyeRx * 0.22, y: eyeY - eyeRy * 0.26 }, hr, hr, white, 0.96);
      }
      drawQuad(buf, { x: ex - eyeRx * 1.05, y: eyeY - eyeRy * 0.15 }, { x: ex, y: eyeY - eyeRy * (preset.id === "blank" ? 0.5 : 1.05) }, { x: ex + eyeRx * 1.05, y: eyeY - eyeRy * 0.12 }, stroke * 1.2, ink, 0.98);
      drawSeg(buf, { x: ex - eyeRx * 0.5, y: eyeY + eyeRy * 0.92 }, { x: ex + eyeRx * 0.5, y: eyeY + eyeRy * 0.92 }, fine, ink, 0.68);
    }
    if (preset.blush) {
      const bc = { x: ex + side * eyeRx * 0.15, y: eyeY + bh * 0.13 };
      drawEllipseFill(buf, bc, eyeRx * 0.92, bh * 0.045, blush, 0.42);
      for (const dash of [-0.4, 0, 0.4]) {
        const sx = bc.x + dash * eyeRx * 0.95;
        drawSeg(buf, { x: sx - 1.5, y: bc.y + 3 }, { x: sx + 1.5, y: bc.y - 3 }, Math.max(0.8, fine * 0.72), blush, 0.78);
      }
    }
    if (preset.tears) {
      drawEllipseFill(buf, { x: ex + side * eyeRx * 0.35, y: eyeY + eyeRy * 1.15 }, Math.max(1.8, eyeRx * 0.28), Math.max(2.6, bh * 0.055), tearColor, 0.88);
      drawSeg(buf, { x: ex + side * eyeRx * 0.35, y: eyeY + eyeRy * 1.1 }, { x: ex + side * eyeRx * 0.35, y: eyeY + bh * 0.2 }, fine, tearColor, 0.62);
    }
  }

  drawSeg(buf, { x: cx - bw * 0.01, y: by + bh * 0.59 }, { x: cx + bw * 0.015, y: by + bh * 0.63 }, fine, ink, 0.75);
  const mouthY = by + bh * 0.74;
  const mouthW = bw * (preset.id === "smirk" ? 0.15 : 0.14);
  const lift = preset.mouthCurve * bh * 0.075;
  if (preset.id === "flustered") {
    drawPoly(buf, [{ x: cx - mouthW, y: mouthY + 2 }, { x: cx - mouthW * 0.35, y: mouthY - 3 }, { x: cx + mouthW * 0.35, y: mouthY + 3 }, { x: cx + mouthW, y: mouthY - 2 }], stroke, ink, 0.96);
  } else if (preset.mouthOpenRatio >= 0.32) {
    const openRy = Math.max(3, bh * 0.095 * preset.mouthOpenRatio);
    drawEllipseFill(buf, { x: cx, y: mouthY + openRy * 0.2 }, mouthW * 0.78, openRy, { r: 214, g: 112, b: 120 }, 0.84);
    drawEllipseRing(buf, { x: cx, y: mouthY + openRy * 0.2 }, mouthW * 0.78, openRy, stroke * 0.95, ink, 0.96);
  } else if (preset.id === "smirk") {
    drawQuad(buf, { x: cx - mouthW * 0.75, y: mouthY + 2 }, { x: cx + mouthW * 0.2, y: mouthY + 3 }, { x: cx + mouthW, y: mouthY - lift }, stroke, ink, 0.96);
  } else {
    drawQuad(buf, { x: cx - mouthW, y: mouthY - lift * 0.35 }, { x: cx, y: mouthY + lift }, { x: cx + mouthW, y: mouthY - lift * 0.35 }, stroke * 1.05, ink, 0.96);
  }
  if (preset.sweatDrop) {
    const dc = { x: bx + bw * 0.84, y: by + bh * 0.26 };
    const sweat: CutRgb = { r: 120, g: 194, b: 242 };
    drawEllipseFill(buf, dc, Math.max(2.2, bw * 0.036), Math.max(3.5, bh * 0.056), sweat, 0.88);
    drawSeg(buf, { x: dc.x, y: dc.y - bh * 0.065 }, { x: dc.x, y: dc.y - bh * 0.02 }, fine * 1.1, sweat, 0.88);
  }
}

/** 투명 RGBA 버퍼에 선택 표정 파츠를 결정적으로 합성해 오버레이 레이어로 반환한다. */
export function generateFacialExpressionOverlayLayer(input: {
  readonly width: number; readonly height: number; readonly expressionId: CutExpressionId;
  readonly faceBox?: FaceBoxRatio; readonly inkColor?: string; readonly blushColor?: string; readonly eyeColor?: string;
}): CutProductionLayer & { readonly aiProvenance: undefined; readonly expressionId: CutExpressionId } {
  const rgba = createCutRgbaBuffer(input.width, input.height);
  const preset = CUT_EXPRESSION_PRESETS[input.expressionId];
  paintFaceExpression(
    rgba, preset, input.faceBox ?? DEFAULT_FACE_BOX, parseHexRgb(input.inkColor ?? DEFAULT_CUT_INK_HEX),
    parseHexRgb(input.blushColor, { r: 232, g: 122, b: 130 }), parseHexRgb(input.eyeColor, { r: 64, g: 82, b: 124 }),
  );
  return {
    id: `cut-expr-${preset.id}-${input.width}x${input.height}`,
    name: `${preset.labelKo} 표정 오버레이`, role: "lineart", folder: CUT_PSD_FOLDERS.characterColor,
    rgba, blendMode: "normal", opacity: 1, clipBelow: false, visible: true,
    source: { isServerAi: false }, aiProvenance: undefined, expressionId: preset.id,
  };
}

/** 3×2 격자 6컷 표정 시트 RGBA 버퍼와 셀 메타·표정 가중치 맵을 생성한다. */
export function generateSixCutExpressionSheet(input: {
  readonly cellWidth?: number; readonly cellHeight?: number; readonly expressionIds?: readonly CutExpressionId[];
  readonly inkColor?: string; readonly blushColor?: string; readonly eyeColor?: string;
}): {
  readonly width: number; readonly height: number; readonly rgba: CutRgbaBuffer;
  readonly cells: readonly { readonly col: number; readonly row: number; readonly expressionId: CutExpressionId; readonly labelKo: string; readonly vrmWeights: VrmExpressionWeights }[];
  readonly vrmExpressionMap: Readonly<Record<string, VrmExpressionWeights>>;
} {
  const cellW = input.cellWidth ?? 160; const cellH = input.cellHeight ?? 180;
  const width = cellW * 3; const height = cellH * 2;
  assertCutDimensions(width, height);
  const sheet = createCutRgbaBuffer(width, height);
  const picked: CutExpressionId[] = [];
  for (const id of [...(input.expressionIds ?? DEFAULT_SHEET_EXPRESSION_IDS), ...CUT_EXPRESSION_IDS]) {
    if (picked.length < 6 && !picked.includes(id)) picked.push(id);
  }
  const ink = parseHexRgb(input.inkColor ?? DEFAULT_CUT_INK_HEX);
  const cells: { readonly col: number; readonly row: number; readonly expressionId: CutExpressionId; readonly labelKo: string; readonly vrmWeights: VrmExpressionWeights }[] = [];
  const vrmExpressionMap: Record<string, VrmExpressionWeights> = {};
  picked.forEach((exprId, idx) => {
    const col = idx % 3; const row = Math.floor(idx / 3);
    const ox = col * cellW; const oy = row * cellH;
    const overlay = generateFacialExpressionOverlayLayer({
      width: cellW, height: cellH, expressionId: exprId,
      inkColor: input.inkColor, blushColor: input.blushColor, eyeColor: input.eyeColor,
    });
    for (let y = 0; y < cellH; y += 1) {
      const srcRow = y * cellW * 4;
      const dstRow = (oy + y) * width * 4 + ox * 4;
      sheet.data.set(overlay.rgba.data.subarray(srcRow, srcRow + cellW * 4), dstRow);
    }
    drawSeg(sheet, { x: ox, y: oy }, { x: ox + cellW - 1, y: oy }, 1, ink, 0.28);
    drawSeg(sheet, { x: ox, y: oy }, { x: ox, y: oy + cellH - 1 }, 1, ink, 0.28);
    const preset = CUT_EXPRESSION_PRESETS[exprId];
    cells.push({ col, row, expressionId: exprId, labelKo: preset.labelKo, vrmWeights: preset.vrmWeights });
    vrmExpressionMap[exprId] = preset.vrmWeights;
  });
  return { width, height, rgba: sheet, cells, vrmExpressionMap };
}
