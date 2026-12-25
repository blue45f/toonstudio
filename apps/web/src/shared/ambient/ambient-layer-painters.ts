import type {
  AmbientLayerSpec,
  AmbientParticleLayerSpec,
  AmbientRange,
  AmbientSunRaysLayerSpec,
} from "./ambient-layers";
import {
  ambientParticleOpacity,
  createAmbientParticle,
  stepAmbientParticle,
  type AmbientParticle,
  type AmbientRandom,
} from "./ambient-particles";

export interface AmbientSurfaceSize {
  readonly width: number;
  readonly height: number;
}

/** 크기를 받아 레이어 명세를 만드는 함수. 넓이에 따라 개수가 달라지므로 크기가 바뀌면 다시 부른다. */
export type AmbientLayerSource = (size: AmbientSurfaceSize) => readonly AmbientLayerSpec[];

export interface AmbientRendererOptions {
  /** 그릴 영역 크기(CSS px). */
  readonly measure: () => AmbientSurfaceSize;
  /** 크기 변경 구독. 기본은 window resize. */
  readonly observeResize?: (onResize: () => void) => () => void;
  /** DPR 상한. 기본 2. */
  readonly maxDpr?: number;
  readonly random?: AmbientRandom;
}

/** 장면 전환 페이드 시간(초). */
export const FADE_SECONDS = 0.6;
/** 한 프레임에서 진행할 최대 시간(초). 탭 복귀 직후 순간 이동을 막는다. */
export const MAX_STEP_SECONDS = 0.1;
/** 60fps 상한(수직 동기 흔들림 여유 2ms). */
export const MIN_FRAME_INTERVAL_MS = 1000 / 60 - 2;
/** 넓이가 이 비율 이상 바뀌면 파티클을 다시 배치한다(모바일 주소창 변화는 무시). */
export const REBUILD_AREA_RATIO = 0.15;
export const FLASH_RISE_SECONDS = 0.09;
export const FLASH_DECAY_SECONDS = 0.45;
const SHOOTING_STAR_SECONDS = 0.9;
/** 햇살 이미지는 흐린 그림이라 절반 해상도로 미리 그려 늘려 쓴다. */
const SUNRAY_IMAGE_SCALE = 0.5;
const SPRITE_SIZE = 64;

export type Context2D = CanvasRenderingContext2D;

export function pick(random: AmbientRandom, value: AmbientRange): number {
  return value.min + random() * (value.max - value.min);
}

export function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

export function context2d(canvas: HTMLCanvasElement): Context2D | null {
  try {
    return canvas.getContext("2d");
  } catch {
    return null;
  }
}

/** "#rrggbb" → "r, g, b" */
function hexToRgb(hex: string): string {
  const value = /^#([0-9a-f]{6})$/iu.exec(hex)?.[1];
  if (!value) return "255, 255, 255";
  const number = Number.parseInt(value, 16);
  return `${(number >> 16) & 255}, ${(number >> 8) & 255}, ${number & 255}`;
}

type SpriteKind = "flake" | "glow" | "star" | "sparkle";

/** 부드러운 점·빛 스프라이트. 가운데가 밝고 가장자리로 갈수록 투명해진다. */
function createSprite(kind: SpriteKind, color: string): HTMLCanvasElement | null {
  const canvas = createCanvas(SPRITE_SIZE, SPRITE_SIZE);
  const g = context2d(canvas);
  if (!g) return null;
  const c = SPRITE_SIZE / 2;
  const rgb = hexToRgb(color);
  const gradient = g.createRadialGradient(c, c, 0, c, c, c);
  if (kind === "glow") {
    // 반딧불·빛 알갱이: 밝은 심지 + 넓은 번짐.
    gradient.addColorStop(0, "rgba(255, 255, 240, 1)");
    gradient.addColorStop(0.1, `rgba(${rgb}, 1)`);
    gradient.addColorStop(0.32, `rgba(${rgb}, 0.32)`);
    gradient.addColorStop(1, `rgba(${rgb}, 0)`);
  } else if (kind === "flake") {
    gradient.addColorStop(0, `rgba(${rgb}, 1)`);
    gradient.addColorStop(0.45, `rgba(${rgb}, 0.8)`);
    gradient.addColorStop(1, `rgba(${rgb}, 0)`);
  } else {
    gradient.addColorStop(0, `rgba(${rgb}, 1)`);
    gradient.addColorStop(0.3, `rgba(${rgb}, 0.5)`);
    gradient.addColorStop(1, `rgba(${rgb}, 0)`);
  }
  g.fillStyle = gradient;
  g.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  if (kind === "sparkle") {
    // 밝은 별: 가는 십자 빛줄기.
    for (const horizontal of [true, false]) {
      const line = horizontal
        ? g.createLinearGradient(0, c, SPRITE_SIZE, c)
        : g.createLinearGradient(c, 0, c, SPRITE_SIZE);
      line.addColorStop(0, `rgba(${rgb}, 0)`);
      line.addColorStop(0.5, `rgba(${rgb}, 0.85)`);
      line.addColorStop(1, `rgba(${rgb}, 0)`);
      g.fillStyle = line;
      if (horizontal) g.fillRect(0, c - 0.75, SPRITE_SIZE, 1.5);
      else g.fillRect(c - 0.75, 0, 1.5, SPRITE_SIZE);
    }
  }
  return canvas;
}

/** 레이어 하나를 그리는 객체. */
export interface AmbientLayerPainter {
  /** 크기에 맞춰 내부 상태를 새로 만든다. */
  rebuild(size: AmbientSurfaceSize): void;
  advance(dt: number, elapsed: number, size: AmbientSurfaceSize): void;
  draw(ctx: Context2D, alpha: number, elapsed: number, size: AmbientSurfaceSize, dpr: number): void;
}

/* ------------------------------------------------------------------ */
/* 파티클(빗줄기·눈·꽃잎·낙엽·반딧불·별·빛 알갱이)                        */
/* ------------------------------------------------------------------ */

interface ShootingStar {
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
  readonly speed: number;
  readonly length: number;
  readonly startedAt: number;
}

export class ParticlePainter implements AmbientLayerPainter {
  private particles: AmbientParticle[] = [];
  private readonly sprites = new Map<string, HTMLCanvasElement | null>();
  private shape: Path2D | null = null;
  private shooting: ShootingStar | null = null;
  private nextShootingAt: number;

  constructor(
    private readonly spec: AmbientParticleLayerSpec,
    private readonly random: AmbientRandom,
  ) {
    this.nextShootingAt = spec.shootingStars ? pick(random, spec.shootingStars) : Number.POSITIVE_INFINITY;
  }

  rebuild(size: AmbientSurfaceSize): void {
    this.particles = Array.from({ length: this.spec.count }, () =>
      createAmbientParticle(this.spec, size.width, size.height, this.random, true),
    );
  }

  advance(dt: number, elapsed: number, size: AmbientSurfaceSize): void {
    for (const particle of this.particles) {
      stepAmbientParticle(particle, this.spec, dt, size.width, size.height, elapsed, this.random);
    }
    const range = this.spec.shootingStars;
    if (!range) return;
    if (this.shooting && elapsed - this.shooting.startedAt > SHOOTING_STAR_SECONDS) {
      this.shooting = null;
      this.nextShootingAt = elapsed + pick(this.random, range);
    } else if (!this.shooting && elapsed >= this.nextShootingAt) {
      const leftward = this.random() < 0.5;
      const angle = pick(this.random, { min: 0.16, max: 0.28 }) * Math.PI;
      this.shooting = {
        x: size.width * pick(this.random, { min: 0.2, max: 0.8 }),
        y: size.height * pick(this.random, { min: 0.04, max: 0.28 }),
        dx: Math.cos(angle) * (leftward ? -1 : 1),
        dy: Math.sin(angle),
        speed: pick(this.random, { min: 620, max: 900 }),
        length: pick(this.random, { min: 90, max: 170 }),
        startedAt: elapsed,
      };
    }
  }

  draw(ctx: Context2D, alpha: number, elapsed: number, size: AmbientSurfaceSize, dpr: number): void {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = this.spec.additive ? "lighter" : "source-over";
    switch (this.spec.style) {
      case "streak":
        this.drawStreaks(ctx, alpha, elapsed, size);
        break;
      case "petal":
      case "leaf":
        this.drawShapes(ctx, alpha, elapsed, size, dpr);
        break;
      default:
        this.drawSprites(ctx, alpha, elapsed, size);
    }
    this.drawShootingStar(ctx, alpha, elapsed);
    ctx.globalCompositeOperation = "source-over";
  }

  private drawStreaks(ctx: Context2D, alpha: number, elapsed: number, size: AmbientSurfaceSize): void {
    ctx.lineCap = "round";
    ctx.lineWidth = 1.15;
    for (const particle of this.particles) {
      const opacity = ambientParticleOpacity(particle, this.spec, elapsed, size.height) * alpha;
      if (opacity <= 0.01) continue;
      const speed = Math.hypot(particle.vx, particle.vy) || 1;
      ctx.globalAlpha = opacity;
      ctx.strokeStyle = particle.color;
      ctx.beginPath();
      ctx.moveTo(particle.x, particle.y);
      ctx.lineTo(
        particle.x - (particle.vx / speed) * particle.size,
        particle.y - (particle.vy / speed) * particle.size,
      );
      ctx.stroke();
    }
  }

  private sprite(kind: SpriteKind, color: string): HTMLCanvasElement | null {
    const key = `${kind}:${color}`;
    if (!this.sprites.has(key)) this.sprites.set(key, createSprite(kind, color));
    return this.sprites.get(key) ?? null;
  }

  private drawSprites(ctx: Context2D, alpha: number, elapsed: number, size: AmbientSurfaceSize): void {
    const style = this.spec.style;
    const baseKind: SpriteKind = style === "flake" ? "flake" : style === "star" ? "star" : "glow";
    // 스프라이트 지름 배율: 반딧불은 넓게 번지고, 눈·별은 점에 가깝다.
    const spread = style === "glow" ? 6 : style === "mote" ? 3.4 : style === "star" ? 2.4 : 1.7;
    for (const particle of this.particles) {
      const opacity = ambientParticleOpacity(particle, this.spec, elapsed, size.height) * alpha;
      if (opacity <= 0.01) continue;
      const kind: SpriteKind = style === "star" && particle.size > 2.9 ? "sparkle" : baseKind;
      const image = this.sprite(kind, particle.color);
      if (!image) continue;
      const diameter = particle.size * (kind === "sparkle" ? 4.2 : spread);
      ctx.globalAlpha = opacity;
      ctx.drawImage(image, particle.x - diameter / 2, particle.y - diameter / 2, diameter, diameter);
    }
  }

  private shapePath(): Path2D | null {
    if (this.shape || typeof Path2D === "undefined") return this.shape;
    const path = new Path2D();
    if (this.spec.style === "petal") {
      // 벚꽃잎: 둥근 잎 끝에 작은 홈.
      path.moveTo(0, -0.5);
      path.bezierCurveTo(0.44, -0.42, 0.4, 0.22, 0.07, 0.48);
      path.lineTo(0, 0.38);
      path.lineTo(-0.07, 0.48);
      path.bezierCurveTo(-0.4, 0.22, -0.44, -0.42, 0, -0.5);
    } else {
      // 낙엽: 끝이 뾰족한 잎.
      path.moveTo(0, -0.5);
      path.quadraticCurveTo(0.44, -0.08, 0, 0.5);
      path.quadraticCurveTo(-0.44, -0.08, 0, -0.5);
    }
    this.shape = path;
    return path;
  }

  private drawShapes(
    ctx: Context2D,
    alpha: number,
    elapsed: number,
    size: AmbientSurfaceSize,
    dpr: number,
  ): void {
    const path = this.shapePath();
    if (!path) return;
    const leaf = this.spec.style === "leaf";
    for (const particle of this.particles) {
      const opacity = ambientParticleOpacity(particle, this.spec, elapsed, size.height) * alpha;
      if (opacity <= 0.01) continue;
      // 뒤집힘: 가로 폭을 cos로 줄여 입체적으로 팔랑이게 한다.
      const flip = Math.cos(particle.flip);
      const scaleX = (flip < 0 ? -1 : 1) * Math.max(0.22, Math.abs(flip)) * particle.size;
      const scaleY = particle.size;
      const cos = Math.cos(particle.rotation);
      const sin = Math.sin(particle.rotation);
      ctx.setTransform(
        dpr * cos * scaleX,
        dpr * sin * scaleX,
        -dpr * sin * scaleY,
        dpr * cos * scaleY,
        dpr * particle.x,
        dpr * particle.y,
      );
      ctx.globalAlpha = opacity;
      ctx.fillStyle = particle.color;
      ctx.fill(path);
      if (leaf) {
        // 잎맥과 꼭지.
        ctx.globalAlpha = opacity * 0.45;
        ctx.strokeStyle = "rgba(255, 244, 220, 0.9)";
        ctx.lineWidth = 0.07;
        ctx.beginPath();
        ctx.moveTo(0, -0.42);
        ctx.lineTo(0, 0.62);
        ctx.stroke();
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private drawShootingStar(ctx: Context2D, alpha: number, elapsed: number): void {
    const star = this.shooting;
    if (!star) return;
    const t = (elapsed - star.startedAt) / SHOOTING_STAR_SECONDS;
    if (t < 0 || t > 1) return;
    const travelled = (elapsed - star.startedAt) * star.speed;
    const headX = star.x + star.dx * travelled;
    const headY = star.y + star.dy * travelled;
    const tailX = headX - star.dx * star.length;
    const tailY = headY - star.dy * star.length;
    const rgb = hexToRgb(this.spec.colors[0] ?? "#ffffff");
    const gradient = ctx.createLinearGradient(headX, headY, tailX, tailY);
    gradient.addColorStop(0, `rgba(${rgb}, 0.9)`);
    gradient.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.globalAlpha = alpha * Math.sin(Math.PI * t);
    ctx.strokeStyle = gradient;
    ctx.lineWidth = 1.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(headX, headY);
    ctx.lineTo(tailX, tailY);
    ctx.stroke();
  }
}

/* ------------------------------------------------------------------ */
/* 햇살 줄기                                                           */
/* ------------------------------------------------------------------ */

export class SunRaysPainter implements AmbientLayerPainter {
  private image: HTMLCanvasElement | null = null;
  private originX = 0;
  private originY = 0;

  constructor(
    private readonly spec: AmbientSunRaysLayerSpec,
    private readonly random: AmbientRandom,
  ) {}

  rebuild(size: AmbientSurfaceSize): void {
    const left = this.spec.corner === "top-left";
    this.originX = left ? -size.width * 0.05 : size.width * 1.05;
    this.originY = -size.height * 0.12;
    this.image = this.render(size);
  }

  advance(): void {
    // 햇살은 그릴 때 시간에 따라 숨쉬듯 밝기와 각도만 바꾼다.
  }

  draw(ctx: Context2D, alpha: number, elapsed: number, size: AmbientSurfaceSize, dpr: number): void {
    if (!this.image) return;
    // 아주 천천히 흔들리고(±0.7°) 밝기가 숨쉬듯 변한다.
    const angle = Math.sin(elapsed * 0.12) * 0.012;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const { originX: ox, originY: oy } = this;
    ctx.setTransform(
      dpr * cos,
      dpr * sin,
      -dpr * sin,
      dpr * cos,
      dpr * (ox - ox * cos + oy * sin),
      dpr * (oy - ox * sin - oy * cos),
    );
    ctx.globalCompositeOperation = this.spec.additive ? "lighter" : "source-over";
    ctx.globalAlpha = alpha * (0.8 + 0.2 * Math.sin(elapsed * 0.35));
    ctx.drawImage(this.image, 0, 0, size.width, size.height);
    ctx.globalCompositeOperation = "source-over";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private render(size: AmbientSurfaceSize): HTMLCanvasElement | null {
    const canvas = createCanvas(size.width * SUNRAY_IMAGE_SCALE, size.height * SUNRAY_IMAGE_SCALE);
    const g = context2d(canvas);
    if (!g) return null;
    g.scale(SUNRAY_IMAGE_SCALE, SUNRAY_IMAGE_SCALE);
    const { width, height } = size;
    const { rgb, opacity, beams } = this.spec;
    const ox = this.originX;
    const oy = this.originY;
    // 모서리 광원: 해가 있는 쪽 모서리만 은은하게 밝힌다.
    const glow = g.createRadialGradient(ox, oy, 0, ox, oy, Math.min(width, height) * 0.62);
    glow.addColorStop(0, `rgba(${rgb}, ${opacity * 1.15})`);
    glow.addColorStop(1, `rgba(${rgb}, 0)`);
    g.fillStyle = glow;
    g.fillRect(0, 0, width, height);
    // 줄기: 모서리에서 화면 안쪽 대각선으로 부채꼴처럼 퍼진다.
    const reach = Math.hypot(width, height) * 1.1;
    const center = this.spec.corner === "top-left" ? Math.PI * 0.3 : Math.PI * 0.7;
    const spread = Math.PI * 0.22;
    for (let index = 0; index < beams; index += 1) {
      const t = beams === 1 ? 0.5 : index / (beams - 1);
      const angle = center + (t - 0.5) * spread + (this.random() - 0.5) * 0.05;
      const half = 0.016 + this.random() * 0.03;
      const beamOpacity = opacity * (0.55 + this.random() * 0.45);
      const gradient = g.createLinearGradient(
        ox,
        oy,
        ox + Math.cos(angle) * reach,
        oy + Math.sin(angle) * reach,
      );
      gradient.addColorStop(0, `rgba(${rgb}, ${beamOpacity})`);
      gradient.addColorStop(0.45, `rgba(${rgb}, ${beamOpacity * 0.38})`);
      gradient.addColorStop(1, `rgba(${rgb}, 0)`);
      g.fillStyle = gradient;
      g.beginPath();
      g.moveTo(ox, oy);
      g.lineTo(ox + Math.cos(angle - half) * reach, oy + Math.sin(angle - half) * reach);
      g.lineTo(ox + Math.cos(angle + half) * reach, oy + Math.sin(angle + half) * reach);
      g.closePath();
      g.fill();
    }
    return canvas;
  }
}

/* ------------------------------------------------------------------ */
/* 구름                                                                */
/* ------------------------------------------------------------------ */

export interface CloudInstance {
  x: number;
  y: number;
  readonly width: number;
  readonly height: number;
  readonly speed: number;
  readonly opacity: number;
  readonly sprite: HTMLCanvasElement;
}

/** 구름 스프라이트 기준 크기(px). */
export const CLOUD_SPRITE_WIDTH = 360;
export const CLOUD_SPRITE_HEIGHT = 150;
export const CLOUD_VARIANTS = 3;
