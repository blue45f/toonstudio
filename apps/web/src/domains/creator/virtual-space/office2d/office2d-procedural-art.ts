/**
 * ToonOffice 2D 절차형 아트: 바닥 재질·벽·접지 그림자·이미지 없을 때의 폴백 가구와 캐릭터.
 *
 * 바닥은 방마다 고정 시드 난수로 그려 매번 같은 결과가 나오고, 렌더러가 청크 캐시에 한 번만 굽는다.
 * 브라우저 캔버스 전체가 아니라 실제로 쓰는 메서드만 모은 Office2dCanvas2D 인터페이스로 그려서 테스트 대역을 쉽게 만든다.
 */
import type { StudioSpaceThemeKey } from "../studio-virtual-space-theme";
import type { Office2dFloorRegion, Office2dWall } from "./office2d-scene";
import { office2dThemeSignPalette } from "./office2d-theme-tint";

export type Office2dCanvas2D = Pick<CanvasRenderingContext2D,
  | "save" | "restore" | "translate" | "scale" | "rotate" | "setTransform" | "fillRect" | "strokeRect" | "clearRect"
  | "beginPath" | "closePath" | "moveTo" | "lineTo" | "arc" | "ellipse" | "quadraticCurveTo" | "rect" | "fill" | "stroke"
  | "drawImage" | "fillText" | "measureText" | "createLinearGradient" | "createRadialGradient" | "clip" | "setLineDash"
  | "fillStyle" | "strokeStyle" | "lineWidth" | "globalAlpha" | "globalCompositeOperation" | "font" | "textAlign" | "textBaseline"
  | "imageSmoothingEnabled" | "lineJoin" | "lineCap">;

/** 결정적 난수(mulberry32). */
export function office2dRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function office2dRoundRect(ctx: Office2dCanvas2D, x: number, y: number, width: number, height: number, radius: number): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

interface PlankPalette { readonly base: string; readonly alt: string; readonly seam: string; readonly grain: string }

function planks(ctx: Office2dCanvas2D, region: Office2dFloorRegion, palette: PlankPalette, random: () => number): void {
  const plankHeight = 16;
  const plankLength = 112;
  ctx.fillStyle = palette.base;
  ctx.fillRect(region.x, region.y, region.width, region.height);
  for (let row = 0, y = region.y; y < region.y + region.height; row += 1, y += plankHeight) {
    const offset = (row * 37) % plankLength;
    for (let x = region.x - offset; x < region.x + region.width; x += plankLength) {
      ctx.fillStyle = random() > 0.5 ? palette.base : palette.alt;
      ctx.fillRect(x, y, plankLength, plankHeight);
      ctx.fillStyle = palette.grain;
      ctx.globalAlpha = 0.14;
      for (let index = 0; index < 3; index += 1) ctx.fillRect(x + 6 + random() * (plankLength - 24), y + 3 + random() * 9, 10 + random() * 26, 1);
      // 격자선 없이 미세한 톤 차이만 남기는 절제된 목재 겹침음영
      ctx.fillStyle = palette.seam;
      ctx.globalAlpha = 0.08;
      ctx.fillRect(x, y, 1, plankHeight);
      ctx.globalAlpha = 1;
    }
  }
}

function herringbone(ctx: Office2dCanvas2D, region: Office2dFloorRegion, palette: PlankPalette, random: () => number): void {
  const unit = 12;
  const length = 48;
  ctx.fillStyle = palette.base;
  ctx.fillRect(region.x, region.y, region.width, region.height);
  for (let y = region.y - length; y < region.y + region.height + length; y += unit * 2) {
    for (let x = region.x - length; x < region.x + region.width + length; x += length) {
      const shift = ((Math.round((y - region.y) / (unit * 2)) % 2) + 2) % 2 === 0 ? 0 : length / 2;
      // 가로 판 (격자 경계선 대신 부드러운 재질 대비)
      ctx.fillStyle = random() > 0.5 ? palette.base : palette.alt;
      ctx.fillRect(x + shift, y, length / 2, unit);
      ctx.fillStyle = palette.seam;
      ctx.globalAlpha = 0.07;
      ctx.fillRect(x + shift, y + unit - 1, length / 2, 1);
      // 세로 판
      ctx.globalAlpha = 1;
      ctx.fillStyle = random() > 0.5 ? palette.alt : palette.base;
      ctx.fillRect(x + shift + length / 2, y, unit, unit * 2);
      ctx.fillStyle = palette.seam;
      ctx.globalAlpha = 0.07;
      ctx.fillRect(x + shift + length / 2, y + unit * 2 - 1, unit, 1);
      ctx.globalAlpha = 1;
    }
  }
}

function speckle(ctx: Office2dCanvas2D, region: Office2dFloorRegion, base: string, flecks: readonly string[], density: number, random: () => number, size = 2): void {
  ctx.fillStyle = base;
  ctx.fillRect(region.x, region.y, region.width, region.height);
  const count = Math.round((region.width * region.height) / 1000 * density);
  for (let index = 0; index < count; index += 1) {
    ctx.fillStyle = flecks[Math.floor(random() * flecks.length)] ?? base;
    ctx.fillRect(region.x + random() * region.width, region.y + random() * region.height, size, size);
  }
}

function tiles(ctx: Office2dCanvas2D, region: Office2dFloorRegion, size: number, base: string, alt: string, grout: string, random: () => number): void {
  // 가로·세로 1px 격자선을 완전히 제거하고, 미세한 석재 명암과 질감 점묘만 얹는다.
  ctx.fillStyle = base;
  ctx.fillRect(region.x, region.y, region.width, region.height);
  for (let y = region.y; y < region.y + region.height; y += size) {
    for (let x = region.x; x < region.x + region.width; x += size) {
      if (random() > 0.68) {
        ctx.fillStyle = alt;
        ctx.globalAlpha = 0.35 + random() * 0.25;
        ctx.fillRect(x, y, size, size);
      }
      if (random() > 0.55) {
        ctx.fillStyle = grout;
        ctx.globalAlpha = 0.06;
        ctx.fillRect(x + 4, y + 4, Math.max(4, size - 8), Math.max(4, size - 8));
      }
    }
  }
  ctx.globalAlpha = 1;
}

/** 방 바닥 한 칸을 그린다. 렌더러가 청크 단위로 잘라(clip) 호출한다. */
export function paintOffice2dFloor(
  ctx: Office2dCanvas2D,
  region: Office2dFloorRegion,
  genericTone = "#e9e1d2",
  themeBase?: string | null,
  themeAccent?: string | null,
): void {
  const random = office2dRandom(region.seed);
  const themedPlanks = (fallback: PlankPalette): PlankPalette => {
    if (!themeBase) return fallback;
    const accent = themeAccent ?? shade(themeBase, -0.14);
    return {
      base: themeBase,
      alt: shade(themeBase, -0.055),
      seam: accent,
      grain: shade(accent, -0.12),
    };
  };
  ctx.save();
  ctx.beginPath();
  ctx.rect(region.x, region.y, region.width, region.height);
  ctx.clip();
  switch (region.floor) {
    case "oak": planks(ctx, region, themedPlanks({ base: "#dcbb92", alt: "#d4b086", seam: "#b38b63", grain: "#9c7650" }), random); break;
    case "walnut": planks(ctx, region, themedPlanks({ base: "#b48861", alt: "#aa7d57", seam: "#7c5638", grain: "#6b472c" }), random); break;
    case "herringbone": herringbone(ctx, region, themedPlanks({ base: "#d7af82", alt: "#cda477", seam: "#a57b54", grain: "#8d6744" }), random); break;
    case "carpet-sage": speckle(ctx, region, themeBase ?? "#a9bf9f", themeBase ? [shade(themeBase, -0.05), shade(themeBase, 0.05), themeAccent ?? shade(themeBase, -0.09)] : ["#a2b898", "#b1c6a7", "#a5bb9b"], 14, random); break;
    case "carpet-navy": speckle(ctx, region, themeBase ?? "#4d5d82", themeBase ? [shade(themeBase, -0.06), shade(themeBase, 0.06), themeAccent ?? shade(themeBase, 0.1)] : ["#48587c", "#55668b", "#506186"], 14, random); break;
    case "terrazzo": speckle(ctx, region, themeBase ?? "#ebe5da", themeBase ? [shade(themeBase, -0.08), shade(themeBase, 0.06), themeAccent ?? shade(themeBase, -0.12), shade(themeBase, -0.04)] : ["#ddd3c4", "#e4cfc6", "#d3dccf", "#d8d5e2", "#eadcbf"], 3.2, random, 3); break;
    case "concrete": tiles(ctx, region, 96, themeBase ?? "#cfccc6", themeBase ? shade(themeBase, -0.05) : "#c7c3bc", themeAccent ?? "#b7b2aa", random); speckleOverlay(ctx, region, random); break;
    case "tile-cream": tiles(ctx, region, 48, themeBase ?? "#f2e9d7", themeBase ? shade(themeBase, -0.05) : "#ebe0ca", themeAccent ?? "#d8cbb2", random); break;
    case "cork": speckle(ctx, region, themeBase ?? "#c99d6b", themeBase ? [shade(themeBase, -0.06), shade(themeBase, 0.06), themeAccent ?? shade(themeBase, -0.1)] : ["#c09363", "#d2a774", "#b98c5c"], 16, random); break;
    case "generic": ctx.fillStyle = themeBase ?? genericTone; ctx.fillRect(region.x, region.y, region.width, region.height); break;
  }
  ctx.restore();
}

function speckleOverlay(ctx: Office2dCanvas2D, region: Office2dFloorRegion, random: () => number): void {
  ctx.globalAlpha = 0.25;
  const count = Math.round((region.width * region.height) / 1800);
  for (let index = 0; index < count; index += 1) {
    ctx.fillStyle = random() > 0.5 ? "#b9b4ab" : "#dedad3";
    ctx.fillRect(region.x + random() * region.width, region.y + random() * region.height, 2, 2);
  }
  ctx.globalAlpha = 1;
}

/** 벽 바로 아래 바닥의 앰비언트 오클루전(부드러운 그늘). */
export function paintOffice2dWallShade(ctx: Office2dCanvas2D, wall: Office2dWall): void {
  if (wall.side === "north") {
    const gradient = ctx.createLinearGradient(0, wall.y + wall.height, 0, wall.y + wall.height + 26);
    gradient.addColorStop(0, "rgba(40, 28, 18, 0.28)");
    gradient.addColorStop(1, "rgba(40, 28, 18, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(wall.x, wall.y + wall.height, wall.width, 26);
  } else if (wall.side === "west" || wall.side === "east") {
    const inner = wall.side === "west" ? wall.x + wall.width : wall.x;
    const gradient = ctx.createLinearGradient(inner, 0, wall.side === "west" ? inner + 16 : inner - 16, 0);
    gradient.addColorStop(0, "rgba(40, 28, 18, 0.2)");
    gradient.addColorStop(1, "rgba(40, 28, 18, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(wall.side === "west" ? inner : inner - 16, wall.y, 16, wall.height);
  }
}

const WALL_CAP = "#5f4c3d";
const WALL_CAP_LIGHT = "#7a6352";

/** 옆벽·남쪽 낮은 벽(위에서 본 윗면). 바닥 패스에서 그린다. */
export function paintOffice2dLowWall(
  ctx: Office2dCanvas2D,
  wall: Office2dWall,
  capPalette?: { readonly cap: string; readonly capLight: string },
): void {
  ctx.fillStyle = capPalette?.cap ?? WALL_CAP;
  ctx.fillRect(wall.x, wall.y, wall.width, wall.height);
  ctx.fillStyle = capPalette?.capLight ?? WALL_CAP_LIGHT;
  if (wall.side === "south") {
    ctx.fillRect(wall.x, wall.y, wall.width, 3);
    ctx.fillStyle = "rgba(0, 0, 0, 0.18)";
    ctx.fillRect(wall.x, wall.y + wall.height - 4, wall.width, 4);
  } else {
    ctx.fillRect(wall.side === "west" ? wall.x + wall.width - 3 : wall.x, wall.y, 3, wall.height);
  }
}

function shade(hex: string, amount: number): string {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  if (!Number.isFinite(value) || hex.length !== 7) return hex;
  const channel = (shift: number) => Math.max(0, Math.min(255, Math.round(((value >> shift) & 0xff) * (1 + amount))));
  return `rgb(${channel(16)}, ${channel(8)}, ${channel(0)})`;
}

/**
 * 북쪽 정면 벽(3/4 시점 벽면). 윗면 캡 + 그라데이션 벽면 + 걸레받이 + 패널 줄눈.
 * 벽 장식 이미지는 렌더러가 이 위에 얹는다.
 */
export function paintOffice2dNorthWall(
  ctx: Office2dCanvas2D,
  wall: Office2dWall,
  capPalette?: { readonly cap: string; readonly capLight: string },
): void {
  const cap = 12;
  const baseboard = 8;
  ctx.fillStyle = capPalette?.cap ?? WALL_CAP;
  ctx.fillRect(wall.x, wall.y, wall.width, cap);
  ctx.fillStyle = capPalette?.capLight ?? WALL_CAP_LIGHT;
  ctx.fillRect(wall.x, wall.y + cap - 3, wall.width, 3);
  const face = ctx.createLinearGradient(0, wall.y + cap, 0, wall.y + wall.height);
  face.addColorStop(0, shade(wall.tone, 0.04));
  face.addColorStop(1, shade(wall.tone, -0.1));
  ctx.fillStyle = face;
  ctx.fillRect(wall.x, wall.y + cap, wall.width, wall.height - cap - baseboard);
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = shade(wall.tone, -0.35);
  for (let x = wall.x + 96; x < wall.x + wall.width - 8; x += 96) ctx.fillRect(x, wall.y + cap, 1, wall.height - cap - baseboard);
  ctx.globalAlpha = 1;
  ctx.fillStyle = shade(wall.tone, -0.38);
  ctx.fillRect(wall.x, wall.y + wall.height - baseboard, wall.width, baseboard);
  ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
  ctx.fillRect(wall.x, wall.y + wall.height - baseboard, wall.width, 1);
}

/** 북쪽 벽 명판(방 이름). */
export function paintOffice2dWallSign(
  ctx: Office2dCanvas2D,
  x: number,
  y: number,
  label: string,
  spaceTheme?: StudioSpaceThemeKey | null,
): void {
  const palette = office2dThemeSignPalette(spaceTheme);
  ctx.font = "700 13px Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', system-ui, sans-serif";
  const width = Math.min(220, ctx.measureText(label).width + 26);
  office2dRoundRect(ctx, x - width / 2, y, width, 24, 6);
  ctx.fillStyle = palette.bg;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = palette.text;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x, y + 12.5);
}

/** 접지 그림자(부드러운 타원). */
export function paintOffice2dShadow(ctx: Office2dCanvas2D, x: number, y: number, radiusX: number, radiusY: number, alpha = 0.24): void {
  if (radiusX <= 0 || radiusY <= 0) return;
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radiusX);
  gradient.addColorStop(0, `rgba(30, 20, 12, ${alpha})`);
  gradient.addColorStop(1, "rgba(30, 20, 12, 0)");
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, radiusY / radiusX);
  ctx.translate(-x, -y);
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(x, y, radiusX, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** 이미지가 없을 때의 가구 폴백: 윗면 + 앞면 상자. */
export function paintOffice2dFallbackObject(ctx: Office2dCanvas2D, x: number, y: number, width: number, height: number, tone: string): void {
  const top = Math.max(8, height * 0.32);
  ctx.fillStyle = shade(tone, -0.18);
  ctx.fillRect(x - width / 2, y - height + top, width, height - top);
  ctx.fillStyle = shade(tone, 0.12);
  ctx.fillRect(x - width / 2, y - height, width, top);
  ctx.strokeStyle = "rgba(60, 40, 28, 0.85)";
  ctx.lineWidth = 2;
  ctx.strokeRect(x - width / 2, y - height, width, height);
}

/** 이미지가 없을 때의 생동감 있는 캐릭터 폴백(반대쪽 팔 흔들기·보행 스텝·표정 연출). */
export function paintOffice2dFallbackActor(
  ctx: Office2dCanvas2D,
  x: number,
  y: number,
  height: number,
  accent: string,
  facing: string,
  phase: number,
  options?: {
    readonly moving?: boolean;
    readonly mood?: string | null;
    readonly gait?: {
      readonly leftLegPhase: number;
      readonly rightLegPhase: number;
      readonly leftArmSwingRad: number;
      readonly rightArmSwingRad: number;
      readonly bodyBounceY: number;
      readonly idleBreathOffsetY: number;
    };
  },
): void {
  const head = height * 0.36;
  const moving = options?.moving ?? Math.abs(Math.sin(phase)) > 0.01;
  const mood = options?.mood ?? "smile";
  const gait = options?.gait;
  const strideSin = moving ? Math.sin(phase) : 0;
  const bob = gait
    ? gait.bodyBounceY + gait.idleBreathOffsetY
    : moving
      ? -Math.abs(strideSin) * 1.9
      : Math.sin(phase * 0.5) * 0.85;
  const leftArmRad = gait ? gait.leftArmSwingRad : -strideSin * 0.42;
  const rightArmRad = gait ? gait.rightArmSwingRad : strideSin * 0.42;
  const leftLegPhase = gait ? gait.leftLegPhase : strideSin;
  const rightLegPhase = gait ? gait.rightLegPhase : -strideSin;

  ctx.save();
  // 좌·우 팔 (어깨 피벗 회전 기반 반대쪽 팔 흔들기 + wave 인사 손들기)
  const shoulderY = y - height * 0.5 + bob;
  ctx.fillStyle = shade(accent, -0.08);
  ctx.save();
  ctx.translate(x - height * 0.2, shoulderY + 2);
  ctx.rotate(leftArmRad);
  office2dRoundRect(ctx, -height * 0.04, -2, height * 0.08, height * 0.24, 3);
  ctx.fill();
  ctx.restore();

  ctx.save();
  if (mood === "wave") {
    ctx.translate(x + height * 0.2, shoulderY + 1);
    ctx.rotate(-2.45 + Math.sin(phase * 2.8) * 0.25);
  } else {
    ctx.translate(x + height * 0.2, shoulderY + 2);
    ctx.rotate(rightArmRad);
  }
  office2dRoundRect(ctx, -height * 0.04, -2, height * 0.08, height * 0.24, 3);
  ctx.fill();
  ctx.restore();

  // 다리 (좌우 교차 보행 스텝 + 착지 리프트)
  ctx.fillStyle = "#3b2f2a";
  const leftLegOffset = leftLegPhase * 4.2;
  const rightLegOffset = rightLegPhase * 4.2;
  office2dRoundRect(ctx, x - height * 0.12, y - height * 0.15 + leftLegOffset * 0.45, height * 0.09, height * 0.15 - Math.max(0, -leftLegPhase) * 1.6, 2);
  ctx.fill();
  office2dRoundRect(ctx, x + height * 0.03, y - height * 0.15 + rightLegOffset * 0.45, height * 0.09, height * 0.15 - Math.max(0, -rightLegPhase) * 1.6, 2);
  ctx.fill();

  // 몸통 & 칼라 포인트
  ctx.fillStyle = shade(accent, -0.12);
  office2dRoundRect(ctx, x - height * 0.17, y - height * 0.55 + bob, height * 0.34, height * 0.42, 6);
  ctx.fill();
  ctx.fillStyle = shade(accent, 0.24);
  office2dRoundRect(ctx, x - height * 0.08, y - height * 0.54 + bob, height * 0.16, height * 0.08, 3);
  ctx.fill();

  // 얼굴 + 볼 홍조 + 표정 디테일
  const headY = y - height * 0.72 + bob;
  ctx.fillStyle = "#f4d6c0";
  ctx.beginPath();
  ctx.arc(x, headY, head / 2, 0, Math.PI * 2);
  ctx.fill();

  if (facing !== "up") {
    const shiftX = facing === "left" ? -2.2 : facing === "right" ? 2.2 : 0;
    ctx.fillStyle = "rgba(235, 130, 120, 0.38)";
    ctx.beginPath();
    ctx.ellipse(x - 4.8 + shiftX, headY + 2.5, 2.2, 1.2, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 4.8 + shiftX, headY + 2.5, 2.2, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#2f221b";
    ctx.fillStyle = "#2f221b";
    ctx.lineWidth = 1.4;
    if (mood === "sleepy") {
      ctx.beginPath();
      ctx.moveTo(x - 5 + shiftX, headY - 0.5);
      ctx.lineTo(x - 2 + shiftX, headY - 0.5);
      ctx.moveTo(x + 2 + shiftX, headY - 0.5);
      ctx.lineTo(x + 5 + shiftX, headY - 0.5);
      ctx.stroke();
    } else if (mood === "wink") {
      ctx.beginPath();
      ctx.arc(x - 3.4 + shiftX, headY - 0.8, 1.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x + 2 + shiftX, headY - 0.5);
      ctx.quadraticCurveTo(x + 3.6 + shiftX, headY - 2.4, x + 5.2 + shiftX, headY - 0.5);
      ctx.stroke();
    } else {
      const r = mood === "sparkle" ? 1.7 : 1.3;
      ctx.beginPath();
      ctx.arc(x - 3.4 + shiftX, headY - 0.8, r, 0, Math.PI * 2);
      ctx.arc(x + 3.4 + shiftX, headY - 0.8, r, 0, Math.PI * 2);
      ctx.fill();
      if (mood === "sparkle") {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(x - 3.9 + shiftX, headY - 1.3, 0.65, 0, Math.PI * 2);
        ctx.arc(x + 2.9 + shiftX, headY - 1.3, 0.65, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.beginPath();
    if (mood === "focus") {
      ctx.moveTo(x - 2 + shiftX, headY + 3.4);
      ctx.lineTo(x + 2 + shiftX, headY + 3.4);
    } else {
      ctx.moveTo(x - 2.4 + shiftX, headY + 2.8);
      ctx.quadraticCurveTo(x + shiftX, headY + 4.8, x + 2.4 + shiftX, headY + 2.8);
    }
    ctx.stroke();
  }

  ctx.fillStyle = "#4a3426";
  ctx.beginPath();
  ctx.arc(x + (facing === "left" ? 2 : facing === "right" ? -2 : 0), y - height * 0.76 + bob, head / 2, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
