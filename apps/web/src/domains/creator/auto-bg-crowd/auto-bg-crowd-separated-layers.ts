/**
 * 한국 웹툰 배경·원경·중경·전경 4층 분리 SVG 레이어 생성기.
 * - 기존 배경/군중 모듈을 수정하지 않고 관절 실루엣 엑스트라(헤어·의상·자세·소품 변주)를 만든다.
 * - 소품 영역까지 포함한 AABB 충돌 회피로 주인공·말풍선 충돌 0건을 보장한다.
 * - 외부 API 없는 순수 로컬 생성이라 모든 레이어에 `aiProvenance: undefined`를 명시한다.
 */

import { svgToDataUrl } from "../contracts/character-model";
import type { StudioLayerRole } from "../layer/studio-layer-role-color";

import { generateMatchingWebtoonBackdropSvg } from "./auto-bg-crowd-backdrop-svg";
import {
  circleIntersectsEllipse, circleIntersectsRect, computeProtagonistSafeHalo,
  DEPTH_TIER_PROFILES, expandRect, rectsIntersect,
  type Circle2D, type CutRect, type SafeHaloRegion,
} from "./auto-bg-crowd-crowd-layer";
import {
  buildOklchScenePalette, clampNumber, createSeededRng, escapeSvgAttr,
  formatOklch, getThemeSpec, TIME_OF_DAY_LABELS_KO,
  type AutoBgThemeId, type CrowdDensity, type DepthTier, type OklchColor,
  type PerspectiveMode, type TimeOfDay,
} from "./auto-bg-crowd-palettes";

export type SeparatedLayerRole = "backdrop" | "backgroundCrowd" | "midgroundCrowd" | "foregroundCrowd";
export type ExtraHairStyleId = "short-part" | "bob" | "long-straight" | "ponytail" | "wavy-long" | "updo-bun";
export type ExtraOutfitId = "coat" | "blazer" | "hoodie" | "dress-gown" | "tailcoat" | "hanbok-robe" | "casual-jacket";
export type ExtraPoseId = "walk-left" | "walk-right" | "stand-relaxed" | "hold-phone" | "raise-hand" | "hold-prop";
export type ExtraPropId = "none" | "umbrella" | "bag" | "smartphone" | "fan" | "cup" | "lightstick" | "satgat";

export interface ArticulatedCrowdMember {
  readonly id: string; readonly tier: DepthTier;
  readonly hairStyle: ExtraHairStyleId; readonly outfit: ExtraOutfitId;
  readonly pose: ExtraPoseId; readonly prop: ExtraPropId;
  readonly centerX: number; readonly topY: number; readonly eyeY: number; readonly footY: number;
  readonly width: number; readonly height: number;
  readonly bounds: CutRect; readonly headCircle: Circle2D;
  readonly strokeMultiplier: number; readonly strokeWidth: number;
  readonly blurPx: number; readonly opacity: number;
  readonly fillOklch: string; readonly hairOklch: string;
  readonly strokeOklch: string; readonly accentOklch: string;
}

export interface SeparatedAutoBgCrowdLayer {
  readonly key: SeparatedLayerRole; readonly name: string;
  readonly layerRole: StudioLayerRole;
  readonly svg: string; readonly dataUrl: string;
  readonly width: number; readonly height: number;
  readonly memberCount: number; readonly strokeMultiplier: number;
  readonly blurPx: number; readonly opacity: number;
  readonly aiProvenance: undefined; readonly stackOrder: 0 | 1 | 2 | 3;
}

export interface SeparatedCrowdCollisionAudit {
  readonly protagonistCollisions: number;
  readonly protagonistSafeHaloCollisions: number;
  readonly speechBubbleCollisions: number;
  readonly sameTierOverlaps: number;
  readonly rejectedCandidates: number;
}

export interface SeparatedAutoBgCrowdOptions {
  readonly width: number; readonly height: number;
  readonly theme: AutoBgThemeId; readonly timeOfDay: TimeOfDay;
  readonly perspectiveMode: PerspectiveMode;
  readonly vanishingPointX: number; readonly vanishingPointY: number;
  readonly secondaryVanishingPointX?: number;
  readonly density: CrowdDensity; readonly protagonistBox: CutRect;
  readonly safeHaloPaddingPx?: number; readonly speechBubbles?: readonly CutRect[];
  readonly baseStrokeWidth?: number; readonly seed?: number;
}

export interface SeparatedAutoBgCrowdResult {
  readonly width: number; readonly height: number;
  readonly theme: AutoBgThemeId; readonly timeOfDay: TimeOfDay;
  readonly backdrop: SeparatedAutoBgCrowdLayer;
  readonly backgroundCrowd: SeparatedAutoBgCrowdLayer;
  readonly midgroundCrowd: SeparatedAutoBgCrowdLayer;
  readonly foregroundCrowd: SeparatedAutoBgCrowdLayer;
  readonly layers: readonly [
    SeparatedAutoBgCrowdLayer, SeparatedAutoBgCrowdLayer,
    SeparatedAutoBgCrowdLayer, SeparatedAutoBgCrowdLayer,
  ];
  readonly members: readonly ArticulatedCrowdMember[];
  readonly safeHalo: SafeHaloRegion;
  readonly speechBubbles: readonly CutRect[];
  readonly collisionAudit: SeparatedCrowdCollisionAudit;
  readonly aiProvenance: undefined;
}

interface ThemeAppearance {
  readonly outfits: readonly ExtraOutfitId[];
  readonly hairStyles: readonly ExtraHairStyleId[];
  readonly props: readonly ExtraPropId[];
  readonly outdoorRainUmbrella: boolean;
}

const THEME_APPEARANCES: Readonly<Record<AutoBgThemeId, ThemeAppearance>> = Object.freeze({
  "seoul-street": { outfits: ["coat", "casual-jacket", "hoodie"], hairStyles: ["short-part", "bob", "long-straight", "ponytail", "wavy-long"], props: ["bag", "smartphone", "cup", "none"], outdoorRainUmbrella: true },
  "cozy-cafe": { outfits: ["coat", "casual-jacket", "hoodie"], hairStyles: ["bob", "wavy-long", "short-part", "ponytail"], props: ["cup", "smartphone", "bag", "none"], outdoorRainUmbrella: false },
  "rofan-ballroom": { outfits: ["dress-gown", "tailcoat"], hairStyles: ["updo-bun", "wavy-long", "short-part", "long-straight"], props: ["fan", "none"], outdoorRainUmbrella: false },
  "school-hallway": { outfits: ["blazer", "hoodie"], hairStyles: ["bob", "ponytail", "short-part", "long-straight"], props: ["bag", "smartphone", "none"], outdoorRainUmbrella: false },
  "han-river-night": { outfits: ["coat", "hoodie", "casual-jacket"], hairStyles: ["short-part", "ponytail", "long-straight", "bob"], props: ["smartphone", "cup", "bag", "none"], outdoorRainUmbrella: true },
  "wuxia-inn": { outfits: ["hanbok-robe"], hairStyles: ["updo-bun", "long-straight", "ponytail"], props: ["fan", "satgat", "none"], outdoorRainUmbrella: false },
  "rainy-alley": { outfits: ["coat", "casual-jacket"], hairStyles: ["short-part", "bob", "long-straight"], props: ["umbrella", "bag", "smartphone"], outdoorRainUmbrella: true },
  "concert-plaza": { outfits: ["hoodie", "casual-jacket", "blazer"], hairStyles: ["ponytail", "bob", "short-part", "wavy-long"], props: ["lightstick", "smartphone", "bag"], outdoorRainUmbrella: true },
});

const WALK_POSES: readonly ExtraPoseId[] = ["walk-left", "walk-right", "stand-relaxed"];
const fmt = (n: number): string => (Number.isFinite(n) ? n.toFixed(1) : "0.0");
const pickFrom = <T,>(list: readonly T[], rng: () => number): T => list[Math.floor(rng() * list.length)] ?? list[0]!;

function limbPolyline(pts: string, fill: string, stroke: string, innerW: number, strokeW: number): string {
  const outerW = fmt(Math.max(2.6, innerW + strokeW * 1.35));
  return `<polyline points="${pts}" fill="none" stroke="${stroke}" stroke-width="${outerW}" stroke-linecap="round" stroke-linejoin="round"/><polyline points="${pts}" fill="none" stroke="${fill}" stroke-width="${fmt(Math.max(2, innerW))}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function tierCountsForDensity(density: CrowdDensity): Record<DepthTier, number> {
  if (density === "none") return { background: 0, midground: 0, foreground: 0 };
  const total = density === "sparse" ? 6 : density === "medium" ? 12 : 18;
  const fg = total >= 5 ? Math.min(3, Math.max(1, Math.round(total * 0.16))) : 0;
  const mid = Math.max(1, Math.round(total * 0.36));
  return { background: Math.max(0, total - fg - mid), midground: mid, foreground: fg };
}

function choosePoseForProp(prop: ExtraPropId, rng: () => number): ExtraPoseId {
  if (prop === "smartphone") return "hold-phone";
  if (prop === "lightstick") return "raise-hand";
  if (prop === "umbrella" || prop === "fan" || prop === "cup") return "hold-prop";
  return pickFrom(WALK_POSES, rng);
}

function computePropInclusiveBounds(
  cx: number, topY: number, footY: number, w: number, headR: number,
  prop: ExtraPropId, canvasW: number, canvasH: number,
): CutRect {
  let x0 = cx - w * 0.54;
  let x1 = cx + w * 0.54;
  let y0 = topY - headR * 0.28;
  if (prop === "umbrella") {
    x0 = Math.min(x0, cx - w * 0.64);
    x1 = Math.max(x1, cx + w * 0.64);
    y0 = Math.min(y0, topY - headR * 1.55);
  } else if (prop === "satgat") {
    x0 = Math.min(x0, cx - headR * 2.15);
    x1 = Math.max(x1, cx + headR * 2.15);
    y0 = Math.min(y0, topY - headR * 1.15);
  } else if (prop === "lightstick") {
    x1 = Math.max(x1, cx + w * 0.72);
    y0 = Math.min(y0, topY - headR * 1.85);
  } else if (prop === "fan") {
    x1 = Math.max(x1, cx + w * 0.76);
  } else if (prop === "bag") {
    x1 = Math.max(x1, cx + w * 0.66);
  }
  const cx0 = clampNumber(x0, 0, canvasW);
  const cy0 = clampNumber(y0, 0, canvasH);
  return {
    x: cx0, y: cy0,
    width: Math.max(1, clampNumber(x1, cx0, canvasW) - cx0),
    height: Math.max(1, clampNumber(footY, cy0, canvasH) - cy0),
  };
}

function buildHairMarkup(m: ArticulatedCrowdMember, tilt: number): { readonly back: string; readonly front: string } {
  const cx = m.centerX;
  const cy = m.headCircle.cy + tilt;
  const r = m.headCircle.r;
  const sw = fmt(m.strokeWidth);
  const f = m.hairOklch;
  const s = m.strokeOklch;
  const front = `<path d="M ${fmt(cx - r * 1.04)} ${fmt(cy - r * 0.05)} Q ${fmt(cx - r * 0.9)} ${fmt(cy - r * 1.18)} ${fmt(cx)} ${fmt(cy - r * 1.12)} Q ${fmt(cx + r * 0.94)} ${fmt(cy - r * 1.16)} ${fmt(cx + r * 1.04)} ${fmt(cy - r * 0.02)} Q ${fmt(cx + r * 0.45)} ${fmt(cy - r * 0.56)} ${fmt(cx + r * 0.05)} ${fmt(cy - r * 0.34)} Q ${fmt(cx - r * 0.45)} ${fmt(cy - r * 0.58)} ${fmt(cx - r * 1.04)} ${fmt(cy - r * 0.05)} Z" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>`;
  if (m.hairStyle === "bob") {
    return { back: `<path d="M ${fmt(cx - r * 1.15)} ${fmt(cy - r * 0.25)} Q ${fmt(cx)} ${fmt(cy - r * 1.25)} ${fmt(cx + r * 1.15)} ${fmt(cy - r * 0.25)} L ${fmt(cx + r * 1.22)} ${fmt(cy + r * 1.38)} L ${fmt(cx - r * 1.22)} ${fmt(cy + r * 1.38)} Z" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>`, front };
  }
  if (m.hairStyle === "long-straight" || m.hairStyle === "wavy-long") {
    const fl = m.hairStyle === "wavy-long" ? r * 1.48 : r * 1.26;
    return { back: `<path d="M ${fmt(cx - r * 1.14)} ${fmt(cy - r * 0.2)} Q ${fmt(cx)} ${fmt(cy - r * 1.28)} ${fmt(cx + r * 1.14)} ${fmt(cy - r * 0.2)} Q ${fmt(cx + fl)} ${fmt(cy + r * 1.9)} ${fmt(cx + r * 1.05)} ${fmt(cy + r * 3.15)} L ${fmt(cx - r * 1.05)} ${fmt(cy + r * 3.15)} Q ${fmt(cx - fl)} ${fmt(cy + r * 1.9)} ${fmt(cx - r * 1.14)} ${fmt(cy - r * 0.2)} Z" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>`, front };
  }
  if (m.hairStyle === "ponytail") {
    return { back: `<path d="M ${fmt(cx + r * 0.8)} ${fmt(cy - r * 0.45)} Q ${fmt(cx + r * 1.68)} ${fmt(cy + r * 0.2)} ${fmt(cx + r * 1.42)} ${fmt(cy + r * 2.35)} Q ${fmt(cx + r * 0.9)} ${fmt(cy + r * 1.45)} ${fmt(cx + r * 0.72)} ${fmt(cy + r * 0.1)} Z" fill="${f}" stroke="${s}" stroke-width="${sw}" stroke-linejoin="round"/>`, front };
  }
  if (m.hairStyle === "updo-bun") {
    return { back: `<circle cx="${fmt(cx)}" cy="${fmt(cy - r * 1.28)}" r="${fmt(r * 0.56)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>`, front };
  }
  return { back: "", front };
}

function buildPropMarkup(m: ArticulatedCrowdMember, cx: number, shY: number, hipY: number, shHalf: number, lShX: number, rHand: { x: number; y: number }): string {
  const r = m.headCircle.r;
  const sw = fmt(m.strokeWidth);
  if (m.prop === "umbrella") {
    const canopyY = m.topY - r * 0.35;
    const canopyR = m.width * 0.6;
    return `<line x1="${fmt(cx)}" y1="${fmt(canopyY + r * 0.1)}" x2="${fmt(rHand.x)}" y2="${fmt(rHand.y + r * 0.45)}" stroke="${m.strokeOklch}" stroke-width="${fmt(Math.max(1, m.strokeWidth))}" stroke-linecap="round"/><path d="M ${fmt(cx - canopyR)} ${fmt(canopyY + r * 0.85)} Q ${fmt(cx)} ${fmt(canopyY - r * 1.45)} ${fmt(cx + canopyR)} ${fmt(canopyY + r * 0.85)} Z" fill="${m.accentOklch}" stroke="${m.strokeOklch}" stroke-width="${sw}" stroke-linejoin="round"/>`;
  }
  if (m.prop === "bag") {
    return `<line x1="${fmt(lShX + r * 0.2)}" y1="${fmt(shY)}" x2="${fmt(rHand.x - r * 0.2)}" y2="${fmt(hipY - r * 0.3)}" stroke="${m.strokeOklch}" stroke-width="${fmt(Math.max(0.8, m.strokeWidth * 0.85))}"/><rect x="${fmt(cx + shHalf * 0.56)}" y="${fmt(hipY - r * 0.6)}" width="${fmt(m.width * 0.26)}" height="${fmt(m.height * 0.13)}" rx="2" fill="${m.accentOklch}" stroke="${m.strokeOklch}" stroke-width="${sw}"/>`;
  }
  if (m.prop === "smartphone") {
    return `<rect x="${fmt(rHand.x - r * 0.25)}" y="${fmt(rHand.y - r * 0.55)}" width="${fmt(Math.max(3, r * 0.55))}" height="${fmt(Math.max(5, r * 0.85))}" rx="1" fill="${m.accentOklch}" stroke="${m.strokeOklch}" stroke-width="${fmt(Math.max(0.7, m.strokeWidth * 0.7))}"/>`;
  }
  if (m.prop === "fan") {
    return `<path d="M ${fmt(rHand.x)} ${fmt(rHand.y)} L ${fmt(rHand.x - r * 0.45)} ${fmt(rHand.y - r * 1.15)} Q ${fmt(rHand.x + r * 0.85)} ${fmt(rHand.y - r * 1.35)} ${fmt(rHand.x + r * 1.28)} ${fmt(rHand.y - r * 0.2)} Z" fill="${m.accentOklch}" stroke="${m.strokeOklch}" stroke-width="${sw}" stroke-linejoin="round"/>`;
  }
  if (m.prop === "cup") {
    return `<polygon points="${fmt(rHand.x - r * 0.24)},${fmt(rHand.y - r * 0.5)} ${fmt(rHand.x + r * 0.24)},${fmt(rHand.y - r * 0.5)} ${fmt(rHand.x + r * 0.16)},${fmt(rHand.y + r * 0.16)} ${fmt(rHand.x - r * 0.16)},${fmt(rHand.y + r * 0.16)}" fill="${m.accentOklch}" stroke="${m.strokeOklch}" stroke-width="${fmt(Math.max(0.7, m.strokeWidth * 0.8))}"/>`;
  }
  if (m.prop === "lightstick") {
    return `<line x1="${fmt(rHand.x)}" y1="${fmt(rHand.y)}" x2="${fmt(rHand.x)}" y2="${fmt(rHand.y - r * 0.72)}" stroke="${m.strokeOklch}" stroke-width="${fmt(Math.max(1.1, m.strokeWidth))}"/><circle cx="${fmt(rHand.x)}" cy="${fmt(rHand.y - r * 0.88)}" r="${fmt(Math.max(2.6, r * 0.44))}" fill="${m.accentOklch}"/>`;
  }
  if (m.prop === "satgat") {
    return `<polygon points="${fmt(cx - r * 2.1)},${fmt(m.headCircle.cy - r * 0.25)} ${fmt(cx)},${fmt(m.headCircle.cy - r * 1.62)} ${fmt(cx + r * 2.1)},${fmt(m.headCircle.cy - r * 0.25)}" fill="${m.accentOklch}" stroke="${m.strokeOklch}" stroke-width="${sw}" stroke-linejoin="round"/>`;
  }
  return "";
}

function buildArticulatedMemberSvg(m: ArticulatedCrowdMember): string {
  const cx = m.centerX;
  const r = m.headCircle.r;
  const headCy = m.headCircle.cy;
  const shY = m.topY + r * 2.35;
  const hipY = m.topY + m.height * 0.53;
  const shHalf = m.width * (m.outfit === "tailcoat" ? 0.5 : m.outfit === "dress-gown" ? 0.4 : 0.45);
  const hipHalf = m.width * (m.outfit === "dress-gown" ? 0.62 : m.outfit === "hanbok-robe" ? 0.52 : 0.36);
  const stride = m.pose === "walk-left" ? -m.width * 0.18 : m.pose === "walk-right" ? m.width * 0.18 : m.width * 0.03;
  const kneeY = hipY + (m.footY - hipY) * 0.52;
  const legsMarkup = m.outfit === "dress-gown" ? "" :
    limbPolyline(`${fmt(cx - hipHalf * 0.4)},${fmt(hipY)} ${fmt(cx - hipHalf * 0.44 - stride * 0.55)},${fmt(kneeY)} ${fmt(cx - hipHalf * 0.48 - stride)},${fmt(m.footY)}`, m.fillOklch, m.strokeOklch, m.width * 0.175, m.strokeWidth) +
    limbPolyline(`${fmt(cx + hipHalf * 0.4)},${fmt(hipY)} ${fmt(cx + hipHalf * 0.44 + stride * 0.55)},${fmt(kneeY)} ${fmt(cx + hipHalf * 0.48 + stride)},${fmt(m.footY)}`, m.fillOklch, m.strokeOklch, m.width * 0.175, m.strokeWidth);

  const hemY = m.outfit === "dress-gown" ? m.footY : m.outfit === "coat" || m.outfit === "hanbok-robe" ? hipY + (m.footY - hipY) * 0.44 : hipY + m.height * 0.04;
  const hemSpread = m.outfit === "dress-gown" ? hipHalf * 1.18 : m.outfit === "coat" || m.outfit === "hanbok-robe" ? hipHalf * 1.06 : hipHalf * 0.88;
  const torsoPath = `M ${fmt(cx - shHalf)} ${fmt(shY)} Q ${fmt(cx)} ${fmt(shY - r * 0.45)} ${fmt(cx + shHalf)} ${fmt(shY)} L ${fmt(cx + hemSpread)} ${fmt(hemY)} L ${fmt(cx - hemSpread)} ${fmt(hemY)} Z`;

  const lSh = { x: cx - shHalf * 0.9, y: shY + r * 0.25 };
  const rSh = { x: cx + shHalf * 0.9, y: shY + r * 0.25 };
  const lEl = { x: lSh.x - m.width * 0.1, y: shY + m.height * 0.16 };
  const lHand = { x: lEl.x - stride * 0.35, y: hipY + r * 0.2 };
  const rEl = m.pose === "raise-hand" ? { x: rSh.x + m.width * 0.14, y: shY - r * 0.7 }
    : m.pose === "hold-phone" ? { x: rSh.x + m.width * 0.06, y: shY + m.height * 0.14 }
    : m.pose === "hold-prop" ? { x: rSh.x + m.width * 0.16, y: shY + m.height * 0.12 }
    : { x: rSh.x + m.width * 0.1, y: shY + m.height * 0.16 };
  const rHand = m.pose === "raise-hand" ? { x: rSh.x + m.width * 0.22, y: m.topY - r * 0.4 }
    : m.pose === "hold-phone" ? { x: cx + r * 0.52, y: shY + r * 1.25 }
    : m.pose === "hold-prop" ? { x: rSh.x + m.width * 0.14, y: shY + r * 1.15 }
    : { x: rEl.x + stride * 0.35, y: hipY + r * 0.2 };

  const armsMarkup =
    limbPolyline(`${fmt(lSh.x)},${fmt(lSh.y)} ${fmt(lEl.x)},${fmt(lEl.y)} ${fmt(lHand.x)},${fmt(lHand.y)}`, m.fillOklch, m.strokeOklch, m.width * 0.145, m.strokeWidth) +
    limbPolyline(`${fmt(rSh.x)},${fmt(rSh.y)} ${fmt(rEl.x)},${fmt(rEl.y)} ${fmt(rHand.x)},${fmt(rHand.y)}`, m.fillOklch, m.strokeOklch, m.width * 0.145, m.strokeWidth);

  const tilt = m.pose === "hold-phone" ? r * 0.14 : 0;
  const hair = buildHairMarkup(m, tilt);
  const propMarkup = buildPropMarkup(m, cx, shY, hipY, shHalf, lSh.x, rHand);
  const sw = fmt(m.strokeWidth);
  const neckMarkup = `<rect x="${fmt(cx - r * 0.32)}" y="${fmt(headCy + r * 0.65)}" width="${fmt(r * 0.64)}" height="${fmt(r * 0.85)}" fill="${m.fillOklch}" stroke="${m.strokeOklch}" stroke-width="${fmt(Math.max(0.6, m.strokeWidth * 0.7))}"/>`;
  const headMarkup = `<ellipse cx="${fmt(cx)}" cy="${fmt(headCy + tilt)}" rx="${fmt(r * 0.92)}" ry="${fmt(r * 1.02)}" fill="${m.fillOklch}" stroke="${m.strokeOklch}" stroke-width="${sw}"/>`;

  return `<g data-extra-id="${escapeSvgAttr(m.id)}" data-tier="${escapeSvgAttr(m.tier)}" data-hair="${escapeSvgAttr(m.hairStyle)}" data-outfit="${escapeSvgAttr(m.outfit)}" data-pose="${escapeSvgAttr(m.pose)}" data-prop="${escapeSvgAttr(m.prop)}" opacity="${m.opacity.toFixed(2)}">${hair.back}${legsMarkup}<path d="${torsoPath}" fill="${m.fillOklch}" stroke="${m.strokeOklch}" stroke-width="${sw}" stroke-linejoin="round"/>${neckMarkup}${armsMarkup}${headMarkup}${hair.front}${propMarkup}</g>`;
}

function isPlacementClear(
  bounds: CutRect, headCircle: Circle2D, tier: DepthTier,
  protagonistBox: CutRect, safeHalo: SafeHaloRegion,
  expandedBubbles: readonly CutRect[], placed: readonly ArticulatedCrowdMember[],
): boolean {
  if (rectsIntersect(bounds, protagonistBox) || rectsIntersect(bounds, safeHalo.rect)) return false;
  if (circleIntersectsRect(headCircle, protagonistBox) || circleIntersectsRect(headCircle, safeHalo.rect)) return false;
  if (circleIntersectsEllipse(headCircle, safeHalo.faceEllipse)) return false;
  for (const bubble of expandedBubbles) {
    if (rectsIntersect(bounds, bubble) || circleIntersectsRect(headCircle, bubble)) return false;
  }
  for (const existing of placed) {
    const hdx = headCircle.cx - existing.headCircle.cx;
    const hdy = headCircle.cy - existing.headCircle.cy;
    const minHead = (headCircle.r + existing.headCircle.r) * 1.15;
    if (hdx * hdx + hdy * hdy < minHead * minHead) return false;
    if (existing.tier === tier && rectsIntersect(bounds, existing.bounds)) return false;
  }
  return true;
}

function makeCrowdLayer(
  key: Exclude<SeparatedLayerRole, "backdrop">, name: string, layerRole: StudioLayerRole,
  stackOrder: 1 | 2 | 3, tier: DepthTier, members: readonly ArticulatedCrowdMember[],
  width: number, height: number, theme: AutoBgThemeId,
): SeparatedAutoBgCrowdLayer {
  const profile = DEPTH_TIER_PROFILES[tier];
  const blurDef = profile.blurPx > 0
    ? `<defs><filter id="sep-blur-${key}" x="-15%" y="-15%" width="130%" height="130%"><feGaussianBlur stdDeviation="${profile.blurPx.toFixed(1)}"/></filter></defs>`
    : "";
  const filterAttr = profile.blurPx > 0 ? ` filter="url(#sep-blur-${key})"` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice">${blurDef}<g data-layer-role="${escapeSvgAttr(key)}" data-theme="${escapeSvgAttr(theme)}" data-stroke-multiplier="${profile.strokeMultiplier.toFixed(2)}"${filterAttr}>${members.map(buildArticulatedMemberSvg).join("")}</g></svg>`;
  return {
    key, name, layerRole, svg, dataUrl: svgToDataUrl(svg), width, height,
    memberCount: members.length, strokeMultiplier: profile.strokeMultiplier,
    blurPx: profile.blurPx, opacity: profile.fillOpacity, aiProvenance: undefined, stackOrder,
  };
}

/** 배경·원경 군중·중경 군중·전경 군중 4개 독립 SVG/이미지 레이어를 생성한다. */
export function generateSeparatedAutoBgCrowdLayers(
  options: SeparatedAutoBgCrowdOptions,
): SeparatedAutoBgCrowdResult {
  const w = Math.round(clampNumber(options.width, 160, 4096));
  const h = Math.round(clampNumber(options.height, 160, 4096));
  const vpY = clampNumber(options.vanishingPointY, h * 0.14, h * 0.84);
  const baseStroke = clampNumber(options.baseStrokeWidth ?? 2.1, 0.6, 6);
  const rng = createSeededRng(options.seed ?? 51827);
  const palette = buildOklchScenePalette(options.theme, options.timeOfDay);
  const appearance = THEME_APPEARANCES[options.theme];
  const themeSpec = getThemeSpec(options.theme);
  const timeLabel = TIME_OF_DAY_LABELS_KO[options.timeOfDay];

  const backdropResult = generateMatchingWebtoonBackdropSvg({
    width: w, height: h, theme: options.theme, timeOfDay: options.timeOfDay,
    perspectiveMode: options.perspectiveMode, vanishingPointX: options.vanishingPointX,
    vanishingPointY: vpY, secondaryVanishingPointX: options.secondaryVanishingPointX,
    showPerspectiveGuides: false, seed: options.seed,
  });

  const safeHalo = computeProtagonistSafeHalo(options.protagonistBox, w, h, options.safeHaloPaddingPx);
  const speechBubbles = options.speechBubbles ?? [];
  const expandedBubbles = speechBubbles.map((box) => expandRect(box, 8, 8));
  const counts = tierCountsForDensity(options.density);
  const placed: ArticulatedCrowdMember[] = [];
  let rejectedCandidates = 0;

  for (const tier of ["background", "midground", "foreground"] as const) {
    const profile = DEPTH_TIER_PROFILES[tier];
    const desired = counts[tier];
    const strokeWidth = Number((baseStroke * profile.strokeMultiplier).toFixed(3));
    let placedInTier = 0;

    for (let slot = 0; slot < desired; slot += 1) {
      let accepted = false;
      for (let attempt = 0; attempt < 64; attempt += 1) {
        const shrink = attempt >= 40 ? 0.84 : 1;
        const memberHeight = h * (profile.minHeightRatio + rng() * (profile.maxHeightRatio - profile.minHeightRatio)) * shrink;
        const memberWidth = memberHeight * 0.36;
        const headR = memberHeight * 0.074;
        const centerX = tier === "foreground"
          ? ((attempt + slot) % 2 === 0 ? memberWidth * 0.36 + rng() * (w * 0.2) : w - memberWidth * 0.36 - rng() * (w * 0.2))
          : clampNumber((slot + 0.5 + (rng() - 0.5) * 0.9) / Math.max(1, desired) + (attempt > 12 ? (rng() - 0.5) * 0.5 : 0), 0.05, 0.95) * w;
        const eyeY = clampNumber(vpY + (rng() - 0.5) * 0.09 * memberHeight, headR * 1.6, h - headR * 2);
        const topY = eyeY - memberHeight * 0.105;
        const footY = topY + memberHeight;
        const prop: ExtraPropId = options.timeOfDay === "rain" && appearance.outdoorRainUmbrella && rng() < 0.65 ? "umbrella" : pickFrom(appearance.props, rng);
        const headCircle: Circle2D = { cx: centerX, cy: topY + headR, r: headR };
        const bounds = computePropInclusiveBounds(centerX, topY, footY, memberWidth, headR, prop, w, h);

        if (!isPlacementClear(bounds, headCircle, tier, options.protagonistBox, safeHalo, expandedBubbles, placed)) continue;

        const fillColor: OklchColor = { l: clampNumber(palette.crowdBase.l + profile.lightnessDelta + (rng() - 0.5) * 0.07, 0.14, 0.86), c: clampNumber(palette.crowdBase.c * profile.chromaScale, 0.01, 0.16), h: (palette.crowdBase.h + (rng() - 0.5) * 58 + 360) % 360 };
        const hairColor: OklchColor = { l: clampNumber(palette.crowdInk.l + (tier === "background" ? 0.24 : 0.08) + rng() * 0.08, 0.1, 0.68), c: clampNumber(palette.crowdInk.c * 1.3, 0.01, 0.09), h: (palette.crowdInk.h + (rng() - 0.5) * 40 + 360) % 360 };
        const strokeColor: OklchColor = { l: clampNumber(palette.crowdInk.l + (tier === "background" ? 0.22 : 0), 0.1, 0.7), c: palette.crowdInk.c, h: palette.crowdInk.h };
        const accentColor: OklchColor = { l: clampNumber(palette.crowdAccent.l + profile.lightnessDelta * 0.45, 0.22, 0.9), c: clampNumber(palette.crowdAccent.c * (tier === "background" ? 0.62 : 1), 0.02, 0.22), h: (palette.crowdAccent.h + (rng() - 0.5) * 44 + 360) % 360 };

        placed.push({
          id: `sep-${tier}-${placedInTier + 1}`, tier,
          hairStyle: pickFrom(appearance.hairStyles, rng), outfit: pickFrom(appearance.outfits, rng),
          pose: choosePoseForProp(prop, rng), prop,
          centerX, topY, eyeY, footY, width: memberWidth, height: memberHeight,
          bounds, headCircle, strokeMultiplier: profile.strokeMultiplier, strokeWidth,
          blurPx: profile.blurPx, opacity: profile.fillOpacity,
          fillOklch: formatOklch(fillColor), hairOklch: formatOklch(hairColor),
          strokeOklch: formatOklch(strokeColor), accentOklch: formatOklch(accentColor),
        });
        placedInTier += 1;
        accepted = true;
        break;
      }
      if (!accepted) rejectedCandidates += 1;
    }
  }

  let protagonistCollisions = 0;
  let protagonistSafeHaloCollisions = 0;
  let speechBubbleCollisions = 0;
  let sameTierOverlaps = 0;
  for (let i = 0; i < placed.length; i += 1) {
    const m = placed[i]!;
    if (rectsIntersect(m.bounds, options.protagonistBox) || circleIntersectsRect(m.headCircle, options.protagonistBox)) protagonistCollisions += 1;
    if (rectsIntersect(m.bounds, safeHalo.rect) || circleIntersectsRect(m.headCircle, safeHalo.rect) || circleIntersectsEllipse(m.headCircle, safeHalo.faceEllipse)) protagonistSafeHaloCollisions += 1;
    for (const bubble of expandedBubbles) {
      if (rectsIntersect(m.bounds, bubble) || circleIntersectsRect(m.headCircle, bubble)) speechBubbleCollisions += 1;
    }
    for (let j = i + 1; j < placed.length; j += 1) {
      if (m.tier === placed[j]!.tier && rectsIntersect(m.bounds, placed[j]!.bounds)) sameTierOverlaps += 1;
    }
  }

  const byTier = (tier: DepthTier) => placed.filter((m) => m.tier === tier).sort((a, b) => a.footY - b.footY);
  const bgMembers = byTier("background");
  const midMembers = byTier("midground");
  const fgMembers = byTier("foreground");

  const backdrop: SeparatedAutoBgCrowdLayer = {
    key: "backdrop", name: `배경 · ${themeSpec.labelKo} (${timeLabel})`, layerRole: "tone",
    svg: backdropResult.svg, dataUrl: svgToDataUrl(backdropResult.svg), width: w, height: h,
    memberCount: 0, strokeMultiplier: 1, blurPx: 0, opacity: 1, aiProvenance: undefined, stackOrder: 0,
  };
  const backgroundCrowd = makeCrowdLayer("backgroundCrowd", `원경 군중 · ${themeSpec.labelKo} (${bgMembers.length}명)`, "tone", 1, "background", bgMembers, w, h, options.theme);
  const midgroundCrowd = makeCrowdLayer("midgroundCrowd", `중경 군중 · ${themeSpec.labelKo} (${midMembers.length}명)`, "lineart", 2, "midground", midMembers, w, h, options.theme);
  const foregroundCrowd = makeCrowdLayer("foregroundCrowd", `전경 군중 · ${themeSpec.labelKo} (${fgMembers.length}명)`, "effect", 3, "foreground", fgMembers, w, h, options.theme);

  return {
    width: w, height: h, theme: options.theme, timeOfDay: options.timeOfDay,
    backdrop, backgroundCrowd, midgroundCrowd, foregroundCrowd,
    layers: [backdrop, backgroundCrowd, midgroundCrowd, foregroundCrowd],
    members: Object.freeze(placed), safeHalo, speechBubbles: Object.freeze([...speechBubbles]),
    collisionAudit: Object.freeze({ protagonistCollisions, protagonistSafeHaloCollisions, speechBubbleCollisions, sameTierOverlaps, rejectedCandidates }),
    aiProvenance: undefined,
  };
}
