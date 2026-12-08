/** 3D 바닥의 독립 재질 입력. 2D 테마 키·팔레트·painter를 참조하지 않는다. */
export type StudioThreeFloorPattern = "planks" | "marble" | "carpet" | "deck" | "lawn" | "slate" | "stone" | "sand" | "checker";
export interface StudioThreeFloorSpec {
  readonly pattern: StudioThreeFloorPattern;
  readonly base: number;
  readonly accent: number;
  readonly roughness: number;
  readonly metalness: number;
}

export const STUDIO_THREE_FLOOR_TILE = 128;
const hex = (color: number) => `#${(color & 0xff_ff_ff).toString(16).padStart(6, "0")}`;
function shade(color: number, amount: number): number {
  const channel = (shift: number) => {
    const value = (color >> shift) & 255;
    return Math.max(0, Math.min(255, Math.round(amount >= 0 ? value + (255 - value) * amount : value * (1 + amount))));
  };
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}
function hash(x: number, y: number): number {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43_758.5453;
  return value - Math.floor(value);
}
function rect(ctx: CanvasRenderingContext2D, color: number, x: number, y: number, w: number, h: number, alpha = 1): void {
  ctx.globalAlpha = alpha; ctx.fillStyle = hex(color); ctx.fillRect(x, y, w, h); ctx.globalAlpha = 1;
}
function line(ctx: CanvasRenderingContext2D, color: number, x: number, y: number, endX: number, endY: number, width = 1, alpha = 1): void {
  ctx.globalAlpha = alpha; ctx.strokeStyle = hex(color); ctx.lineWidth = width;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(endX, endY); ctx.stroke(); ctx.globalAlpha = 1;
}
function planks(ctx: CanvasRenderingContext2D, spec: StudioThreeFloorSpec, vertical: boolean): void {
  rect(ctx, spec.base, 0, 0, 128, 128);
  for (let index = 0; index < 8; index += 1) {
    const offset = index * 16;
    const tone = (hash(index, vertical ? 1 : 0) - 0.5) * 0.04;
    if (vertical) {
      rect(ctx, shade(spec.base, tone), offset, 0, 16, 128, 0.45);
      for (let g = 0; g < 4; g += 1) {
        const x = offset + 4 + hash(index, g + 4) * 8;
        line(ctx, spec.accent, x, 4 + g * 30, x + 2, 28 + g * 30, 0.9, 0.16);
      }
    } else {
      rect(ctx, shade(spec.base, tone), 0, offset, 128, 16, 0.45);
      for (let g = 0; g < 4; g += 1) {
        const y = offset + 4 + hash(index, g + 4) * 8;
        line(ctx, spec.accent, 4 + g * 30, y, 28 + g * 30, y + 2, 0.9, 0.16);
      }
    }
  }
}
function marble(ctx: CanvasRenderingContext2D, spec: StudioThreeFloorSpec): void {
  rect(ctx, spec.base, 0, 0, 128, 128);
  for (let i = 0; i < 6; i += 1) {
    const y0 = hash(i, 2) * 128;
    const y1 = hash(i, 7) * 128;
    ctx.strokeStyle = hex(spec.accent);
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    ctx.bezierCurveTo(42, (y0 + y1) * 0.5 + (hash(i, 3) - 0.5) * 28, 86, y1 + (hash(i, 5) - 0.5) * 22, 128, y0);
    ctx.stroke();
    ctx.globalAlpha = 0.14;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(24 + hash(i, 9) * 32, y0);
    ctx.lineTo(54 + hash(i, 11) * 40, (y0 + y1) * 0.5);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}
function speckle(ctx: CanvasRenderingContext2D, spec: StudioThreeFloorSpec, blades: boolean): void {
  rect(ctx, spec.base, 0, 0, 128, 128);
  for (let i = 0; i < 260; i += 1) {
    const x = hash(i, 1) * 128, y = hash(i, 2) * 128;
    const color = i % 3 === 0 ? shade(spec.base, 0.14) : i % 3 === 1 ? shade(spec.base, -0.1) : spec.accent;
    if (blades) line(ctx, color, x, y, x + (hash(i, 3) - 0.5) * 3, y - 3 - hash(i, 4) * 3, 1.1, 0.55);
    else rect(ctx, color, x, y, 1.8, 1.8, 0.42);
  }
}
function slate(ctx: CanvasRenderingContext2D, spec: StudioThreeFloorSpec): void {
  rect(ctx, spec.base, 0, 0, 128, 128);
  for (let i = 0; i < 140; i += 1) {
    const x = hash(i, 4) * 128, y = hash(i, 8) * 128;
    const tone = (hash(i, 12) - 0.5) * 0.08;
    const w = 8 + hash(i, 16) * 18;
    const h = 6 + hash(i, 20) * 14;
    rect(ctx, shade(spec.base, tone), x, y, w, h, 0.24);
  }
}
function stone(ctx: CanvasRenderingContext2D, spec: StudioThreeFloorSpec): void {
  rect(ctx, spec.base, 0, 0, 128, 128);
  for (let i = 0; i < 180; i += 1) {
    const x = hash(i, 3) * 128, y = hash(i, 6) * 128;
    const tone = i % 2 === 0 ? shade(spec.base, 0.1) : shade(spec.base, -0.07);
    rect(ctx, tone, x, y, 3.2, 2.4, 0.22);
  }
}
function checker(ctx: CanvasRenderingContext2D, spec: StudioThreeFloorSpec): void {
  rect(ctx, spec.base, 0, 0, 128, 128);
  for (let i = 0; i < 200; i += 1) {
    const x = hash(i, 5) * 128, y = hash(i, 9) * 128;
    const color = i % 3 === 0 ? spec.accent : shade(spec.base, 0.08);
    rect(ctx, color, x, y, 2.5, 2.5, 0.28);
  }
}

/** 기존 3D baseline 타일의 결정적 무늬를 보존하되 3D가 별도 소유한다. */
export function paintStudioThreeFloor(context: CanvasRenderingContext2D, spec: StudioThreeFloorSpec): void {
  switch (spec.pattern) {
    case "planks": planks(context, spec, false); break;
    case "deck": planks(context, spec, true); break;
    case "marble": marble(context, spec); break;
    case "carpet": case "sand": speckle(context, spec, false); break;
    case "lawn": speckle(context, spec, true); break;
    case "slate": slate(context, spec); break;
    case "stone": stone(context, spec); break;
    case "checker": checker(context, spec); break;
  }
}
