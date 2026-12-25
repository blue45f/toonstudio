import type * as Phaser from "phaser";

import type { StudioVirtualArtStyleKey } from "./studio-virtual-space-art-style";
import { campusSoftGroundShadow } from "./studio-virtual-space-campus-shadow";

/** 월드 안 자산 팔레트(간판 남색·크림 글자·금속·목재 등). */
export const CAMPUS_ART = Object.freeze({
  navy: 0x1b2146,
  navyDeep: 0x10142e,
  cream: 0xf7f3ea,
  paper: 0xfbf8f1,
  ink: 0x272336,
  gold: 0xf2c75c,
  goldDeep: 0xb98a2e,
  metal: 0x8d93a6,
  metalDark: 0x4a4f63,
  wood: 0x9a6a45,
  woodDark: 0x6b4630,
  woodLight: 0xc89a6a,
  green: 0x3fbf62,
  greenDeep: 0x2a8a44,
  glass: 0x8fe3ff,
  pink: 0xff7aa8,
  violet: 0x9b7bff,
  cyan: 0x55e0ff,
  orange: 0xffa24d,
  red: 0xe4575f,
  shadow: 0x0b0d1a,
  rock: 0x6c5a4c,
  rockDark: 0x46382f,
  rockLight: 0x8f7a64,
} as const);

export const CAMPUS_TEXTURE_SCALE = 2;

export type CampusTextureScene = Pick<Phaser.Scene, "textures">;

/** 24비트 RGB 비트 마스크(색 값이 아니다). */
const RGB_MASK = 0xff_ff_ff;

export function campusHex(color: number): string {
  return `#${(color & RGB_MASK).toString(16).padStart(6, "0")}`;
}

export function campusRgba(color: number, alpha: number): string {
  return `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},${Math.max(0, Math.min(1, alpha))})`;
}

/** amount > 0이면 밝게, < 0이면 어둡게. */
export function campusShade(color: number, amount: number): number {
  const channel = (shift: number) => {
    const value = (color >> shift) & 255;
    const next = amount >= 0 ? value + (255 - value) * amount : value * (1 + amount);
    return Math.max(0, Math.min(255, Math.round(next)));
  };
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

/** 아트 스타일에 맞춘 색 변환(흑백 원고는 무채색, 네온은 어둡게, 파스텔은 밝게). */
export function campusStyleColor(color: number, style: StudioVirtualArtStyleKey): number {
  if (style === "ink") {
    const r = (color >> 16) & 255, g = (color >> 8) & 255, b = color & 255;
    const gray = Math.round(r * 0.3 + g * 0.59 + b * 0.11);
    return (gray << 16) | (gray << 8) | gray;
  }
  if (style === "neon") return campusShade(color, -0.45);
  if (style === "pastel") return campusShade(color, 0.28);
  return color;
}

export function createCanvasTexture(
  scene: CampusTextureScene,
  key: string,
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D) => void,
): string {
  if (scene.textures.exists(key)) return key;
  const texture = scene.textures.createCanvas(key, Math.ceil(width * CAMPUS_TEXTURE_SCALE), Math.ceil(height * CAMPUS_TEXTURE_SCALE));
  const context = texture?.getContext();
  if (!texture || !context) return key;
  context.save();
  context.scale(CAMPUS_TEXTURE_SCALE, CAMPUS_TEXTURE_SCALE);
  context.imageSmoothingEnabled = true;
  draw(context);
  context.restore();
  texture.refresh();
  return key;
}

export function rect(context: CanvasRenderingContext2D, color: number, x: number, y: number, width: number, height: number, alpha = 1): void {
  context.globalAlpha = alpha;
  context.fillStyle = campusHex(color);
  context.fillRect(x, y, width, height);
  context.globalAlpha = 1;
}

export function roundRect(context: CanvasRenderingContext2D, color: number, x: number, y: number, width: number, height: number, radius: number, alpha = 1): void {
  context.globalAlpha = alpha;
  context.fillStyle = campusHex(color);
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
  context.fill();
  context.globalAlpha = 1;
}

export function strokeRoundRect(context: CanvasRenderingContext2D, color: number, x: number, y: number, width: number, height: number, radius: number, lineWidth = 1, alpha = 1): void {
  context.globalAlpha = alpha;
  context.strokeStyle = campusHex(color);
  context.lineWidth = lineWidth;
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
  context.stroke();
  context.globalAlpha = 1;
}

export function ellipse(context: CanvasRenderingContext2D, color: number, x: number, y: number, rx: number, ry: number, alpha = 1): void {
  context.globalAlpha = alpha;
  context.fillStyle = campusHex(color);
  context.beginPath();
  context.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  context.fill();
  context.globalAlpha = 1;
}

export function line(context: CanvasRenderingContext2D, color: number, x1: number, y1: number, x2: number, y2: number, width = 1, alpha = 1): void {
  context.globalAlpha = alpha;
  context.strokeStyle = campusHex(color);
  context.lineWidth = width;
  context.beginPath();
  context.moveTo(x1, y1);
  context.lineTo(x2, y2);
  context.stroke();
  context.globalAlpha = 1;
}

const DISPLAY_FONT = "Pretendard, 'Noto Sans KR', Inter, system-ui, sans-serif";

export function text(context: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, color: number, weight = 800, align: CanvasTextAlign = "center"): void {
  context.font = `${weight} ${size}px ${DISPLAY_FONT}`;
  context.textAlign = align;
  context.textBaseline = "middle";
  context.fillStyle = campusHex(color);
  context.fillText(value, x, y);
}

/** 좁은 판에 긴 글자가 들어가면 글자 크기를 줄여 맞춘다(최소 크기 보장). */
function fittedText(context: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, minSize: number, maxWidth: number, color: number, weight = 800): void {
  let current = size;
  context.font = `${weight} ${current}px ${DISPLAY_FONT}`;
  while (current > minSize && context.measureText(value).width > maxWidth) {
    current -= 1;
    context.font = `${weight} ${current}px ${DISPLAY_FONT}`;
  }
  text(context, value, x, y, current, color, weight);
}

/* ---------------------------------------------------------------------------------------------- */
/* 벽                                                                                              */
/* ---------------------------------------------------------------------------------------------- */

export const CAMPUS_WALL_TILE = 64;

/** 북쪽 벽(3/4 시점): 윗면 16px 밝은 띠 + 앞면 40px 벽돌선. 가로로 반복되는 64px 타일. */
export function campusNorthWallTexture(scene: CampusTextureScene, tint: number, style: StudioVirtualArtStyleKey): string {
  const base = campusStyleColor(tint, style);
  return createCanvasTexture(scene, `campus-wall-north-${base.toString(16)}-${style}`, CAMPUS_WALL_TILE, 56, (context) => {
    rect(context, campusShade(base, 0.38), 0, 0, 64, 16);
    rect(context, campusShade(base, 0.55), 0, 0, 64, 3);
    rect(context, campusShade(base, -0.18), 0, 14, 64, 2);
    const face = context.createLinearGradient(0, 16, 0, 56);
    face.addColorStop(0, campusHex(base));
    face.addColorStop(1, campusHex(campusShade(base, -0.22)));
    context.fillStyle = face;
    context.fillRect(0, 16, 64, 40);
    const mortar = campusShade(base, -0.34);
    for (let row = 0; row < 4; row += 1) {
      const y = 16 + row * 10;
      line(context, mortar, 0, y + 10, 64, y + 10, 1, 0.55);
      const offset = row % 2 === 0 ? 0 : 16;
      for (let x = offset; x <= 64; x += 32) line(context, mortar, x, y, x, y + 10, 1, 0.5);
      rect(context, campusShade(base, 0.12), offset + 2, y + 2, 12, 2, 0.35);
    }
    rect(context, campusShade(base, -0.42), 0, 52, 64, 4);
  });
}

/** 옆벽 윗면(세로 반복). */
export function campusSideWallTexture(scene: CampusTextureScene, tint: number, style: StudioVirtualArtStyleKey): string {
  const base = campusStyleColor(tint, style);
  return createCanvasTexture(scene, `campus-wall-side-${base.toString(16)}-${style}`, 16, CAMPUS_WALL_TILE, (context) => {
    rect(context, campusShade(base, 0.34), 0, 0, 16, 64);
    rect(context, campusShade(base, 0.52), 2, 0, 3, 64);
    rect(context, campusShade(base, -0.28), 14, 0, 2, 64);
    rect(context, campusShade(base, -0.12), 0, 0, 1, 64);
    for (let y = 0; y < 64; y += 16) line(context, campusShade(base, 0.08), 0, y, 16, y, 1, 0.5);
  });
}

/** 남쪽 낮은 벽: 윗면 10px + 앞면 14px. */
export function campusSouthWallTexture(scene: CampusTextureScene, tint: number, style: StudioVirtualArtStyleKey): string {
  const base = campusStyleColor(tint, style);
  return createCanvasTexture(scene, `campus-wall-south-${base.toString(16)}-${style}`, CAMPUS_WALL_TILE, 24, (context) => {
    rect(context, campusShade(base, 0.36), 0, 0, 64, 10);
    rect(context, campusShade(base, 0.54), 0, 0, 64, 2);
    rect(context, campusShade(base, -0.06), 0, 10, 64, 14);
    rect(context, campusShade(base, -0.3), 0, 21, 64, 3);
    for (let x = 0; x <= 64; x += 32) line(context, campusShade(base, -0.3), x, 10, x, 22, 1, 0.5);
  });
}

/** 문턱 매트(바닥 장식). accent는 테마 장식색 — 없으면 기본 가죽 갈색. */
export function campusDoorMatTexture(scene: CampusTextureScene, style: StudioVirtualArtStyleKey, accent?: number): string {
  const mat = campusStyleColor(accent ?? 0x7a5646, style);
  return createCanvasTexture(scene, `campus-door-mat-${mat.toString(16)}-${style}`, 112, 34, (context) => {
    roundRect(context, CAMPUS_ART.shadow, 2, 4, 108, 28, 7, 0.22);
    roundRect(context, mat, 2, 2, 108, 28, 7);
    strokeRoundRect(context, campusShade(mat, 0.4), 6, 6, 100, 20, 5, 1.5, 0.9);
    for (let x = 14; x < 100; x += 10) line(context, campusShade(mat, -0.25), x, 9, x, 23, 1, 0.5);
  });
}

/** 난간(카페 데크) 가로 반복. tint는 테마 장식색 — 없으면 기본 원목. */
export function campusRailingTexture(scene: CampusTextureScene, style: StudioVirtualArtStyleKey, tint?: number): string {
  const wood = campusStyleColor(tint ?? CAMPUS_ART.wood, style);
  return createCanvasTexture(scene, `campus-railing-${wood.toString(16)}-${style}`, 64, 30, (context) => {
    rect(context, CAMPUS_ART.shadow, 0, 26, 64, 4, 0.18);
    rect(context, campusShade(wood, 0.2), 0, 4, 64, 5);
    rect(context, campusShade(wood, -0.2), 0, 9, 64, 2);
    for (const x of [4, 36]) {
      rect(context, wood, x, 4, 6, 24);
      rect(context, campusShade(wood, 0.3), x, 4, 2, 24);
    }
    rect(context, campusShade(wood, 0.1), 0, 17, 64, 3);
  });
}

/* ---------------------------------------------------------------------------------------------- */
/* 표지판·광고판                                                                                   */
/* ---------------------------------------------------------------------------------------------- */

export interface StudioCampusSignArt {
  readonly title: string;
  readonly subtitle: string;
  readonly width: number;
  readonly height: number;
  readonly accent: number;
}

/** 짙은 남색 판 + 얇은 밝은 테두리 + 굵은 영문 대문자 + 한국어 부제. */
export function campusSignTexture(scene: CampusTextureScene, sign: StudioCampusSignArt, style: StudioVirtualArtStyleKey): string {
  const plate = style === "ink" ? 0x2a2a30 : style === "neon" ? CAMPUS_ART.navyDeep : CAMPUS_ART.navy;
  const border = style === "neon" ? CAMPUS_ART.cyan : campusStyleColor(sign.accent, style);
  const key = `campus-sign-${sign.title}-${sign.subtitle}-${sign.width}-${style}`;
  return createCanvasTexture(scene, key, sign.width, sign.height, (context) => {
    const { width, height } = sign;
    roundRect(context, CAMPUS_ART.shadow, 2, 4, width - 4, height - 4, 9, 0.35);
    roundRect(context, plate, 1, 1, width - 4, height - 6, 9);
    const sheen = context.createLinearGradient(0, 0, 0, height);
    sheen.addColorStop(0, campusRgba(CAMPUS_ART.paper, 0.14));
    sheen.addColorStop(0.5, campusRgba(CAMPUS_ART.paper, 0));
    context.fillStyle = sheen;
    context.beginPath();
    context.roundRect(1, 1, width - 4, height - 6, 9);
    context.fill();
    strokeRoundRect(context, border, 3, 3, width - 8, height - 10, 7, 1.5, 0.95);
    for (const x of [8, width - 12]) ellipse(context, CAMPUS_ART.gold, x + 1, height / 2 - 2, 2, 2, 0.9);
    fittedText(context, sign.title, width / 2 - 1, height * 0.36, 24, 18, width - 34, CAMPUS_ART.cream, 900);
    fittedText(context, sign.subtitle, width / 2 - 1, height * 0.72, 12, 11, width - 30, campusShade(CAMPUS_ART.cream, -0.1), 700);
  });
}

/** 입구 광고판 'TOON SPECTRUM · CREATE MEET PLAY TOGETHER'. */
export function campusBillboardTexture(scene: CampusTextureScene, style: StudioVirtualArtStyleKey): string {
  return createCanvasTexture(scene, `campus-billboard-${style}`, 236, 132, (context) => {
    const wood = campusStyleColor(CAMPUS_ART.woodDark, style);
    for (const x of [44, 186]) {
      rect(context, wood, x, 84, 8, 46);
      rect(context, campusShade(wood, 0.3), x, 84, 2, 46);
    }
    campusSoftGroundShadow(context, CAMPUS_ART.shadow, 118, 128, 100, 5, 0.25);
    roundRect(context, CAMPUS_ART.shadow, 6, 6, 226, 84, 10, 0.35);
    roundRect(context, CAMPUS_ART.navy, 4, 2, 226, 84, 10);
    const glow = context.createLinearGradient(4, 2, 230, 86);
    glow.addColorStop(0, campusRgba(CAMPUS_ART.violet, 0.35));
    glow.addColorStop(1, campusRgba(CAMPUS_ART.cyan, 0.22));
    context.fillStyle = glow;
    context.beginPath();
    context.roundRect(4, 2, 226, 84, 10);
    context.fill();
    strokeRoundRect(context, CAMPUS_ART.cyan, 7, 5, 220, 78, 8, 1.5, 0.9);
    text(context, "TOON SPECTRUM", 117, 25, 22, CAMPUS_ART.cream, 900);
    line(context, CAMPUS_ART.gold, 50, 40, 184, 40, 1.5, 0.8);
    text(context, "CREATE · MEET · PLAY", 117, 53, 13, CAMPUS_ART.cyan, 800);
    text(context, "TOGETHER", 117, 70, 13, CAMPUS_ART.pink, 800);
  });
}

/** 하위 맵 게이트 이름판(한국어 + 영문). */
export function campusGatePlateTexture(scene: CampusTextureScene, labelKo: string, labelEn: string, style: StudioVirtualArtStyleKey): string {
  return createCanvasTexture(scene, `campus-gate-plate-${labelEn}-${style}`, 124, 58, (context) => {
    const wood = campusStyleColor(CAMPUS_ART.woodDark, style);
    rect(context, wood, 58, 34, 8, 24);
    roundRect(context, CAMPUS_ART.shadow, 3, 4, 120, 34, 7, 0.3);
    roundRect(context, CAMPUS_ART.navy, 2, 2, 120, 34, 7);
    strokeRoundRect(context, CAMPUS_ART.violet, 4, 4, 116, 30, 5, 1.2, 0.95);
    fittedText(context, labelKo, 62, 14, 12, 11, 108, CAMPUS_ART.cream, 800);
    fittedText(context, labelEn, 62, 27, 9, 8, 108, CAMPUS_ART.cyan, 800);
  });
}

/** 구역 표지판(트랙 G): 기둥 + 남색 판에 실제 구역명(영문 대문자 + 한국어). */
export function campusAreaSignTexture(scene: CampusTextureScene, labelKo: string, labelEn: string, width: number, height: number, style: StudioVirtualArtStyleKey): string {
  return createCanvasTexture(scene, `campus-area-sign-${labelEn}-${width}x${height}-${style}`, width, height, (context) => {
    const wood = campusStyleColor(CAMPUS_ART.woodDark, style);
    const plateHeight = Math.round(height * 0.64);
    campusSoftGroundShadow(context, CAMPUS_ART.shadow, width / 2, height - 3, width / 2 - 16, 4, 0.22);
    rect(context, wood, width / 2 - 3, plateHeight - 2, 6, height - plateHeight - 2);
    rect(context, campusShade(wood, 0.3), width / 2 - 3, plateHeight - 2, 2, height - plateHeight - 2);
    roundRect(context, CAMPUS_ART.shadow, 5, 4, width - 8, plateHeight - 2, 8, 0.26);
    roundRect(context, CAMPUS_ART.navy, 3, 2, width - 8, plateHeight - 2, 8);
    strokeRoundRect(context, CAMPUS_ART.gold, 5, 4, width - 12, plateHeight - 6, 6, 1.4, 0.92);
    fittedText(context, labelEn, width / 2 - 1, plateHeight * 0.39, 13, 10, width - 22, CAMPUS_ART.gold, 900);
    fittedText(context, labelKo, width / 2 - 1, plateHeight * 0.74, 11, 10, width - 22, CAMPUS_ART.cream, 800);
  });
}

const NEON_COLORS: Readonly<Record<string, number>> = Object.freeze({ CAFE: 0xff7aa8, ARCADE: 0x55e0ff });

/** 네온 사인(트랙 G): 어두운 판 + 빛나는 테두리와 글자. 빛의 맥동은 런타임이 알파로 얹는다. */
export function campusNeonSignTexture(scene: CampusTextureScene, labelKo: string, labelEn: string, width: number, height: number, style: StudioVirtualArtStyleKey): string {
  const neon = NEON_COLORS[labelEn] ?? CAMPUS_ART.cyan;
  return createCanvasTexture(scene, `campus-neon-sign-${labelEn}-${width}x${height}-${style}`, width, height, (context) => {
    const glow = campusStyleColor(neon, style);
    roundRect(context, CAMPUS_ART.shadow, 3, 5, width - 4, height - 6, 12, 0.3);
    roundRect(context, CAMPUS_ART.navyDeep, 1, 1, width - 4, height - 6, 12);
    strokeRoundRect(context, glow, 5, 5, width - 12, height - 14, 9, 3, 0.35);
    strokeRoundRect(context, glow, 5, 5, width - 12, height - 14, 9, 1.6, 0.95);
    fittedText(context, labelEn, width / 2, height * 0.4, 26, 17, width - 30, glow, 900);
    fittedText(context, labelKo, width / 2, height * 0.74, 12, 11, width - 30, CAMPUS_ART.cream, 700);
  });
}
