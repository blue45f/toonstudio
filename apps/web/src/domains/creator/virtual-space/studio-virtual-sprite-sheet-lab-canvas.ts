import type { StudioSpriteDirection } from "./studio-virtual-space-sprite";
import type { StudioMotionCellSample, StudioMotionKind } from "./studio-virtual-space-character-motion";
import { spriteSheetStrideDistance, type StudioSpriteSheetConfig } from "./studio-virtual-space-sprite-sheet";

export const SPRITE_LAB_DIRECTIONS: readonly {
  readonly key: StudioSpriteDirection;
  readonly ko: string;
  readonly en: string;
}[] = [
  { key: "down", ko: "아래", en: "Down" },
  { key: "down-left", ko: "왼쪽 아래", en: "Bottom left" },
  { key: "left", ko: "왼쪽", en: "Left" },
  { key: "up-left", ko: "왼쪽 위", en: "Top left" },
  { key: "up", ko: "위", en: "Up" },
  { key: "up-right", ko: "오른쪽 위", en: "Top right" },
  { key: "right", ko: "오른쪽", en: "Right" },
  { key: "down-right", ko: "오른쪽 아래", en: "Bottom right" },
];

export const SPRITE_LAB_PLAYBACK_SPEEDS = [0.5, 1, 1.5, 2] as const;
export type SpriteLabPlaybackSpeed = (typeof SPRITE_LAB_PLAYBACK_SPEEDS)[number];

export const SPRITE_LAB_TREADMILL_SURFACES = [
  { key: "none", ko: "정지 배경", en: "Static" },
  { key: "atelier-wood", ko: "원목 트레드밀", en: "Atelier Wood" },
  { key: "plaza-tile", ko: "타일 트레드밀", en: "Plaza Tile" },
  { key: "checker", ko: "픽셀 체커", en: "Pixel Checker" },
] as const;

export type SpriteLabTreadmillSurface = (typeof SPRITE_LAB_TREADMILL_SURFACES)[number]["key"];

export const SPRITE_LAB_PREVIEW_SIZE = 264;
export const SPRITE_LAB_PREVIEW_BASELINE_Y = Math.round(SPRITE_LAB_PREVIEW_SIZE * 0.76);

export function spriteLabChipClass(selected: boolean): string {
  return `inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
    selected
      ? "border-accent bg-accent-soft text-accent shadow-xs"
      : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"
  }`;
}

export interface SpriteLabCanvasThemeColors {
  readonly accent: string;
  readonly line: string;
  readonly fg: string;
}

export function readSpriteLabCanvasThemeColors(element: HTMLElement | null): SpriteLabCanvasThemeColors {
  if (!element || typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
    return { accent: "#0d9488", line: "rgba(100, 116, 139, 0.45)", fg: "#0f172a" };
  }
  const style = window.getComputedStyle(element);
  return {
    accent: style.getPropertyValue("--color-accent").trim() || "#0d9488",
    line: style.getPropertyValue("--color-line-strong").trim() || "rgba(100, 116, 139, 0.45)",
    fg: style.getPropertyValue("--color-fg").trim() || "#0f172a",
  };
}

function directionHeadingVector(direction: StudioSpriteDirection): { readonly x: number; readonly y: number } {
  const diag = Math.SQRT1_2;
  switch (direction) {
    case "down":
      return { x: 0, y: 1 };
    case "down-left":
      return { x: -diag, y: diag };
    case "left":
      return { x: -1, y: 0 };
    case "up-left":
      return { x: -diag, y: -diag };
    case "up":
      return { x: 0, y: -1 };
    case "up-right":
      return { x: diag, y: -diag };
    case "right":
      return { x: 1, y: 0 };
    case "down-right":
      return { x: diag, y: diag };
  }
}

function wrapMod(value: number, period: number): number {
  return ((value % period) + period) % period;
}

function drawSpriteLabTreadmillBackdrop(params: {
  readonly ctx: CanvasRenderingContext2D;
  readonly surface: SpriteLabTreadmillSurface;
  readonly config: StudioSpriteSheetConfig;
  readonly direction: StudioSpriteDirection;
  readonly motionKind: StudioMotionKind;
  readonly column: number;
  readonly scaledNowMs: number;
  readonly paused: boolean;
  readonly scale: number;
}): void {
  const { ctx, surface, config, direction, motionKind, column, scaledNowMs, paused, scale } = params;
  if (surface === "none") return;

  const heading = directionHeadingVector(direction);
  const stridePx = spriteSheetStrideDistance(config) * Math.max(0.6, scale * 0.65);
  const walkFrames = Math.max(1, config.walkFrames ?? config.framesPerDirection);
  const movingMotion = motionKind === "walk" || motionKind === "run";
  const speedGain = motionKind === "run" ? 1.45 : 1;

  // 캐릭터가 진행하는 방향과 반대로 바닥이 흘러가야 발 미끄러짐(foot-sliding) 유무를 직관적으로 검수할 수 있다.
  const travelDistance = paused
    ? (column / walkFrames) * stridePx
    : movingMotion
      ? ((scaledNowMs / 1000) * (config.frameRate / walkFrames) * stridePx * speedGain)
      : 0;

  const scrollX = -heading.x * travelDistance;
  const scrollY = -heading.y * travelDistance;
  const floorTop = Math.round(SPRITE_LAB_PREVIEW_SIZE * 0.56);
  const floorHeight = SPRITE_LAB_PREVIEW_SIZE - floorTop;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, floorTop, SPRITE_LAB_PREVIEW_SIZE, floorHeight);
  ctx.clip();

  if (surface === "atelier-wood") {
    ctx.fillStyle = "rgba(180, 142, 98, 0.22)";
    ctx.fillRect(0, floorTop, SPRITE_LAB_PREVIEW_SIZE, floorHeight);
    const plankH = 18;
    const plankW = 64;
    const offY = wrapMod(scrollY, plankH * 2);
    ctx.strokeStyle = "rgba(120, 88, 54, 0.34)";
    ctx.lineWidth = 1;
    for (let rowIdx = -2; rowIdx <= Math.ceil(floorHeight / plankH) + 2; rowIdx += 1) {
      const y = floorTop + rowIdx * plankH + (offY % plankH);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(SPRITE_LAB_PREVIEW_SIZE, y);
      ctx.stroke();
      const stagger = Math.abs(Math.floor((rowIdx * plankH + scrollY) / plankH)) % 2 === 0 ? 0 : plankW * 0.5;
      const offX = wrapMod(scrollX + stagger, plankW);
      for (let x = -plankW + offX; x <= SPRITE_LAB_PREVIEW_SIZE + plankW; x += plankW) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + plankH);
        ctx.stroke();
      }
    }
  } else if (surface === "plaza-tile") {
    ctx.fillStyle = "rgba(148, 163, 184, 0.16)";
    ctx.fillRect(0, floorTop, SPRITE_LAB_PREVIEW_SIZE, floorHeight);
    const tile = 28;
    const offX = wrapMod(scrollX, tile);
    const offY = wrapMod(scrollY, tile);
    ctx.strokeStyle = "rgba(100, 116, 139, 0.34)";
    ctx.lineWidth = 1;
    for (let x = -tile + offX; x <= SPRITE_LAB_PREVIEW_SIZE + tile; x += tile) {
      ctx.beginPath();
      ctx.moveTo(x, floorTop);
      ctx.lineTo(x, SPRITE_LAB_PREVIEW_SIZE);
      ctx.stroke();
    }
    for (let y = floorTop - tile + offY; y <= SPRITE_LAB_PREVIEW_SIZE + tile; y += tile) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(SPRITE_LAB_PREVIEW_SIZE, y);
      ctx.stroke();
    }
  } else {
    const cell = 16;
    const period = cell * 2;
    const offX = wrapMod(scrollX, period);
    const offY = wrapMod(scrollY, period);
    for (let y = floorTop - period + offY; y <= SPRITE_LAB_PREVIEW_SIZE + period; y += cell) {
      const yi = Math.round((y - floorTop - offY) / cell);
      for (let x = -period + offX; x <= SPRITE_LAB_PREVIEW_SIZE + period; x += cell) {
        const xi = Math.round((x - offX) / cell);
        ctx.fillStyle = (xi + yi) % 2 === 0 ? "rgba(148, 163, 184, 0.24)" : "rgba(148, 163, 184, 0.08)";
        ctx.fillRect(x, y, cell, cell);
      }
    }
  }

  // 상단 경계선 소프트 페이드 디바이더
  ctx.strokeStyle = "rgba(100, 116, 139, 0.26)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, floorTop + 0.5);
  ctx.lineTo(SPRITE_LAB_PREVIEW_SIZE, floorTop + 0.5);
  ctx.stroke();
  ctx.restore();
}

export function drawSpriteLabFullSheetOverlay(
  target: HTMLCanvasElement,
  img: HTMLImageElement,
  config: StudioSpriteSheetConfig,
  highlightRow: number,
  highlightCol: number,
): void {
  if (!img.complete || img.naturalWidth <= 0) return;
  const maxW = 320;
  const scale = Math.min(1, maxW / img.naturalWidth);
  const nextW = Math.max(1, Math.round(img.naturalWidth * scale));
  const nextH = Math.max(1, Math.round(img.naturalHeight * scale));
  if (target.width !== nextW) target.width = nextW;
  if (target.height !== nextH) target.height = nextH;
  const ctx = target.getContext("2d");
  if (!ctx) return;
  const theme = readSpriteLabCanvasThemeColors(target);
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0, target.width, target.height);

  const cellW = (config.frameWidth * target.width) / img.naturalWidth;
  const cellH = (config.frameHeight * target.height) / img.naturalHeight;
  ctx.strokeStyle = theme.line;
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1;
  for (let row = 0; row <= config.directionCount; row += 1) {
    ctx.beginPath();
    ctx.moveTo(0, row * cellH);
    ctx.lineTo(target.width, row * cellH);
    ctx.stroke();
  }
  for (let column = 0; column <= config.framesPerDirection; column += 1) {
    ctx.beginPath();
    ctx.moveTo(column * cellW, 0);
    ctx.lineTo(column * cellW, target.height);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  if (
    highlightRow >= 0 &&
    highlightRow < config.directionCount &&
    highlightCol >= 0 &&
    highlightCol < config.framesPerDirection
  ) {
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(
      highlightCol * cellW + 1,
      highlightRow * cellH + 1,
      Math.max(2, cellW - 2),
      Math.max(2, cellH - 2),
    );
  }
}

export function drawSpriteLabPreviewFrame(params: {
  readonly ctx: CanvasRenderingContext2D;
  readonly canvas: HTMLCanvasElement;
  readonly img: HTMLImageElement | null;
  readonly config: StudioSpriteSheetConfig;
  readonly sample: StudioMotionCellSample;
  readonly row: number;
  readonly column: number;
  readonly paused: boolean;
  readonly onionSkin: boolean;
  readonly showPivotGuide: boolean;
  readonly treadmillSurface?: SpriteLabTreadmillSurface;
  readonly direction?: StudioSpriteDirection;
  readonly motionKind?: StudioMotionKind;
  readonly scaledNowMs?: number;
}): void {
  const {
    ctx,
    canvas,
    img,
    config,
    sample,
    row,
    column,
    paused,
    onionSkin,
    showPivotGuide,
    treadmillSurface = "none",
    direction = "down",
    motionKind = "idle",
    scaledNowMs = 0,
  } = params;
  const theme = readSpriteLabCanvasThemeColors(canvas);
  const scale = Math.min(196 / config.frameWidth, 196 / config.frameHeight);
  ctx.clearRect(0, 0, SPRITE_LAB_PREVIEW_SIZE, SPRITE_LAB_PREVIEW_SIZE);
  ctx.imageSmoothingEnabled = config.frameWidth >= 96;

  if (treadmillSurface !== "none") {
    drawSpriteLabTreadmillBackdrop({
      ctx,
      surface: treadmillSurface,
      config,
      direction,
      motionKind,
      column,
      scaledNowMs,
      paused,
      scale,
    });
  }

  if (showPivotGuide) {
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = theme.fg;
    ctx.beginPath();
    ctx.ellipse(SPRITE_LAB_PREVIEW_SIZE / 2, SPRITE_LAB_PREVIEW_BASELINE_Y + 2, 34, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = theme.line;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(24, SPRITE_LAB_PREVIEW_BASELINE_Y);
    ctx.lineTo(SPRITE_LAB_PREVIEW_SIZE - 24, SPRITE_LAB_PREVIEW_BASELINE_Y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  if (img && img.complete && img.naturalWidth > 0) {
    const dw = config.frameWidth * scale;
    const dh = config.frameHeight * scale;
    const originX = config.anchorX - config.offsetX / config.frameWidth;
    const originY = config.anchorY - config.offsetY / config.frameHeight;
    const bobY = paused ? 0 : sample.bobYPx * scale;

    if (onionSkin && config.framesPerDirection > 1) {
      const prevCol = (column - 1 + config.framesPerDirection) % config.framesPerDirection;
      const nextCol = (column + 1) % config.framesPerDirection;
      ctx.save();
      ctx.translate(SPRITE_LAB_PREVIEW_SIZE / 2 - 8, SPRITE_LAB_PREVIEW_BASELINE_Y + bobY);
      ctx.globalAlpha = 0.22;
      ctx.drawImage(
        img,
        prevCol * config.frameWidth,
        row * config.frameHeight,
        config.frameWidth,
        config.frameHeight,
        -dw * originX,
        -dh * originY,
        dw,
        dh,
      );
      ctx.restore();

      ctx.save();
      ctx.translate(SPRITE_LAB_PREVIEW_SIZE / 2 + 8, SPRITE_LAB_PREVIEW_BASELINE_Y + bobY);
      ctx.globalAlpha = 0.14;
      ctx.drawImage(
        img,
        nextCol * config.frameWidth,
        row * config.frameHeight,
        config.frameWidth,
        config.frameHeight,
        -dw * originX,
        -dh * originY,
        dw,
        dh,
      );
      ctx.restore();
    }

    ctx.save();
    ctx.translate(SPRITE_LAB_PREVIEW_SIZE / 2, SPRITE_LAB_PREVIEW_BASELINE_Y + bobY);
    if (!paused) {
      ctx.rotate(sample.tiltRad + (sample.rotationDeg * Math.PI) / 180);
      ctx.scale(1, sample.scaleY);
    }
    ctx.drawImage(
      img,
      column * config.frameWidth,
      row * config.frameHeight,
      config.frameWidth,
      config.frameHeight,
      -dw * originX,
      -dh * originY,
      dw,
      dh,
    );
    ctx.restore();
  }

  if (showPivotGuide) {
    ctx.save();
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(SPRITE_LAB_PREVIEW_SIZE / 2 - 10, SPRITE_LAB_PREVIEW_BASELINE_Y);
    ctx.lineTo(SPRITE_LAB_PREVIEW_SIZE / 2 + 10, SPRITE_LAB_PREVIEW_BASELINE_Y);
    ctx.moveTo(SPRITE_LAB_PREVIEW_SIZE / 2, SPRITE_LAB_PREVIEW_BASELINE_Y - 10);
    ctx.lineTo(SPRITE_LAB_PREVIEW_SIZE / 2, SPRITE_LAB_PREVIEW_BASELINE_Y + 10);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(SPRITE_LAB_PREVIEW_SIZE / 2, SPRITE_LAB_PREVIEW_BASELINE_Y, 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
