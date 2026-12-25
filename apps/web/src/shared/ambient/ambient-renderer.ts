/**
 * 배경 효과 캔버스 렌더러.
 *
 * - 렌더러마다 캔버스 하나. 화면의 모든 렌더러(배경 + 설정 미리보기)가 requestAnimationFrame 루프 하나를
 *   함께 쓴다. 고주사율 화면에서도 60fps를 넘기지 않는다.
 * - DPR 대응(상한 지정), 탭이 숨겨지면 멈추고 다시 보이면 이어서 그린다.
 * - 장면이 바뀌면 이전 레이어는 서서히 사라지고 새 레이어가 서서히 나타난다.
 * - 부드러운 점·빛·구름·햇살은 미리 그려 둔 스프라이트를 drawImage로 찍어 매 프레임 비용을 줄인다.
 * - 2D 컨텍스트를 만들 수 없는 환경(jsdom 등)에서는 create()가 null을 돌려준다.
 */

import {
  AMBIENT_FLASH_MAX_OPACITY,
  type AmbientCloudLayerSpec,
  type AmbientFlashLayerSpec,
  type AmbientLayerSpec,
} from "./ambient-layers";
import type { AmbientRandom } from "./ambient-particles";
import {
  type AmbientSurfaceSize,
  type AmbientLayerSource,
  type AmbientRendererOptions,
  FADE_SECONDS,
  MAX_STEP_SECONDS,
  MIN_FRAME_INTERVAL_MS,
  REBUILD_AREA_RATIO,
  FLASH_RISE_SECONDS,
  FLASH_DECAY_SECONDS,
  type Context2D,
  pick,
  createCanvas,
  context2d,
  type AmbientLayerPainter,
  ParticlePainter,
  SunRaysPainter,
  type CloudInstance,
  CLOUD_SPRITE_WIDTH,
  CLOUD_SPRITE_HEIGHT,
  CLOUD_VARIANTS,
} from "./ambient-layer-painters";

export type {
  AmbientSurfaceSize,
  AmbientLayerSource,
  AmbientRendererOptions,
} from "./ambient-layer-painters";

class CloudPainter implements AmbientLayerPainter {
  private clouds: CloudInstance[] = [];
  private sprites: HTMLCanvasElement[] | null = null;

  constructor(
    private readonly spec: AmbientCloudLayerSpec,
    private readonly random: AmbientRandom,
  ) {}

  rebuild(size: AmbientSurfaceSize): void {
    this.sprites ??= Array.from({ length: CLOUD_VARIANTS }, () => this.renderSprite()).filter(
      (sprite): sprite is HTMLCanvasElement => sprite !== null,
    );
    const sprites = this.sprites;
    if (sprites.length === 0) {
      this.clouds = [];
      return;
    }
    // 좁은 화면에서는 구름도 작게: 기준 폭 1440px 대비.
    const widthScale = Math.min(1.1, Math.max(0.5, size.width / 1440));
    this.clouds = Array.from({ length: this.spec.count }, (_, index) => {
      const scale = pick(this.random, this.spec.scale) * widthScale;
      const width = CLOUD_SPRITE_WIDTH * scale;
      const height = CLOUD_SPRITE_HEIGHT * scale;
      // 처음에는 화면 폭에 고르게 나눠 배치해 한쪽에 몰리지 않게 한다.
      const slot = (size.width + width) / this.spec.count;
      return {
        x: -width + slot * index + this.random() * slot * 0.6,
        y: this.cloudY(size, height),
        width,
        height,
        speed: pick(this.random, this.spec.speed) * (0.75 + scale * 0.3),
        opacity: pick(this.random, this.spec.opacity),
        sprite: sprites[index % sprites.length] ?? sprites[0],
      };
    });
  }

  advance(dt: number, _elapsed: number, size: AmbientSurfaceSize): void {
    for (const cloud of this.clouds) {
      cloud.x += cloud.speed * dt;
      if (cloud.x > size.width + 24) {
        cloud.x = -cloud.width - this.random() * size.width * 0.25;
        cloud.y = this.cloudY(size, cloud.height);
      }
    }
  }

  draw(ctx: Context2D, alpha: number, _elapsed: number, _size: AmbientSurfaceSize, dpr: number): void {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    for (const cloud of this.clouds) {
      ctx.globalAlpha = cloud.opacity * alpha;
      ctx.drawImage(cloud.sprite, cloud.x, cloud.y, cloud.width, cloud.height);
    }
  }

  private cloudY(size: AmbientSurfaceSize, height: number): number {
    return this.random() * size.height * this.spec.band - height * 0.35;
  }

  /** 겹친 둥근 덩어리로 구름 실루엣을 만든다(가장자리만 부드럽고 몸통은 또렷하게). */
  private renderSprite(): HTMLCanvasElement | null {
    const canvas = createCanvas(CLOUD_SPRITE_WIDTH, CLOUD_SPRITE_HEIGHT);
    const g = context2d(canvas);
    if (!g) return null;
    const { rgb } = this.spec;
    const puffs = 5 + Math.floor(this.random() * 3);
    for (let index = 0; index < puffs; index += 1) {
      const t = index / (puffs - 1);
      const arch = Math.sin(Math.PI * t);
      const cx = CLOUD_SPRITE_WIDTH * (0.17 + 0.66 * t) + (this.random() - 0.5) * 18;
      const cy = CLOUD_SPRITE_HEIGHT * (0.64 - arch * 0.2) + (this.random() - 0.5) * 8;
      const radius = CLOUD_SPRITE_HEIGHT * (0.24 + arch * 0.2) + this.random() * 8;
      const gradient = g.createRadialGradient(cx, cy, 0, cx, cy, radius);
      gradient.addColorStop(0, `rgba(${rgb}, 0.95)`);
      gradient.addColorStop(0.62, `rgba(${rgb}, 0.8)`);
      gradient.addColorStop(1, `rgba(${rgb}, 0)`);
      g.fillStyle = gradient;
      g.beginPath();
      g.arc(cx, cy, radius, 0, Math.PI * 2);
      g.fill();
    }
    return canvas;
  }
}

/* ------------------------------------------------------------------ */
/* 번개 번쩍임(광과민 안전: 드물게·낮은 알파·단일 펄스)                    */
/* ------------------------------------------------------------------ */

class FlashPainter implements AmbientLayerPainter {
  private nextAt: number;
  private startedAt: number | null = null;
  private centerX = 0.5;

  constructor(
    private readonly spec: AmbientFlashLayerSpec,
    private readonly random: AmbientRandom,
  ) {
    // 첫 번쩍임도 최소 간격 뒤에만 온다.
    this.nextAt = this.nextInterval();
  }

  rebuild(): void {
    // 크기와 무관한 상태만 가진다.
  }

  advance(_dt: number, elapsed: number): void {
    if (this.startedAt === null) {
      if (elapsed >= this.nextAt) {
        this.startedAt = elapsed;
        this.centerX = 0.2 + this.random() * 0.6;
      }
      return;
    }
    if (elapsed - this.startedAt > FLASH_RISE_SECONDS + FLASH_DECAY_SECONDS) {
      this.startedAt = null;
      this.nextAt = elapsed + this.nextInterval();
    }
  }

  draw(ctx: Context2D, alpha: number, elapsed: number, size: AmbientSurfaceSize, dpr: number): void {
    if (this.startedAt === null) return;
    const t = elapsed - this.startedAt;
    const envelope = t < FLASH_RISE_SECONDS
      ? t / FLASH_RISE_SECONDS
      : Math.max(0, 1 - (t - FLASH_RISE_SECONDS) / FLASH_DECAY_SECONDS);
    const peak = Math.min(this.spec.peakOpacity, AMBIENT_FLASH_MAX_OPACITY);
    const opacity = peak * envelope * alpha;
    if (opacity <= 0.002) return;
    const cx = size.width * this.centerX;
    const cy = -size.height * 0.15;
    const radius = Math.max(size.width, size.height) * 0.95;
    const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    gradient.addColorStop(0, `rgba(${this.spec.rgb}, ${opacity})`);
    gradient.addColorStop(0.55, `rgba(${this.spec.rgb}, ${opacity * 0.35})`);
    gradient.addColorStop(1, `rgba(${this.spec.rgb}, 0)`);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size.width, size.height);
  }

  private nextInterval(): number {
    return pick(this.random, { min: this.spec.minIntervalSeconds, max: this.spec.maxIntervalSeconds });
  }
}

function createPainter(spec: AmbientLayerSpec, random: AmbientRandom): AmbientLayerPainter {
  switch (spec.type) {
    case "particles":
      return new ParticlePainter(spec, random);
    case "sunrays":
      return new SunRaysPainter(spec, random);
    case "clouds":
      return new CloudPainter(spec, random);
    case "flash":
      return new FlashPainter(spec, random);
  }
}

/* ------------------------------------------------------------------ */
/* 공유 프레임 루프                                                     */
/* ------------------------------------------------------------------ */

type FrameCallback = (now: number) => void;

/**
 * 여러 렌더러가 requestAnimationFrame 하나를 함께 쓰게 한다.
 * request는 rAF처럼 한 번만 불리는 예약이다(다음 프레임이 필요하면 콜백 안에서 다시 예약한다).
 * 예약이 하나도 없으면 rAF를 걸지 않는다.
 */
class SharedFrameLoop {
  private readonly pending = new Set<FrameCallback>();
  private rafId: number | null = null;

  request(callback: FrameCallback): void {
    this.pending.add(callback);
    this.rafId ??= requestAnimationFrame(this.run);
  }

  cancel(callback: FrameCallback): void {
    this.pending.delete(callback);
    if (this.pending.size === 0 && this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private readonly run = (now: number): void => {
    this.rafId = null;
    const callbacks = [...this.pending];
    this.pending.clear();
    for (const callback of callbacks) callback(now);
  };
}

const frameLoop = new SharedFrameLoop();

/* ------------------------------------------------------------------ */
/* 렌더러                                                              */
/* ------------------------------------------------------------------ */

interface LayerEntry {
  readonly painter: AmbientLayerPainter;
  fade: number;
  target: 0 | 1;
}

function observeWindowResize(onResize: () => void): () => void {
  window.addEventListener("resize", onResize);
  return () => window.removeEventListener("resize", onResize);
}

/** 서서히 나타나고 사라질 때 끝이 부드럽도록. */
function easeFade(value: number): number {
  return value * value * (3 - 2 * value);
}

export class AmbientRenderer {
  private entries: LayerEntry[] = [];
  private source: AmbientLayerSource | null = null;
  private size: AmbientSurfaceSize = { width: 0, height: 0 };
  private dpr = 1;
  /** 공유 루프에 다음 프레임을 예약해 두었는지. */
  private frameRequested = false;
  private running = false;
  private clockReset = true;
  private lastFrameAt = 0;
  private elapsed = 0;
  private disposed = false;
  private readonly random: AmbientRandom;
  private readonly maxDpr: number;
  private readonly unobserveResize: () => void;

  /** 2D 컨텍스트를 만들 수 없으면 null. */
  static create(canvas: HTMLCanvasElement, options: AmbientRendererOptions): AmbientRenderer | null {
    const ctx = context2d(canvas);
    return ctx ? new AmbientRenderer(canvas, ctx, options) : null;
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly ctx: Context2D,
    private readonly options: AmbientRendererOptions,
  ) {
    this.random = options.random ?? Math.random;
    this.maxDpr = options.maxDpr ?? 2;
    this.resize();
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    this.unobserveResize = (options.observeResize ?? observeWindowResize)(() => this.resize());
  }

  /** 현재 그리기 영역 크기(CSS px). */
  get surfaceSize(): AmbientSurfaceSize {
    return this.size;
  }

  /** 현재 레이어 수(사라지는 중인 레이어 포함). */
  get layerCount(): number {
    return this.entries.length;
  }

  /** 다음 프레임이 예약되어 있는지(그리는 중인지). */
  get animating(): boolean {
    return this.frameRequested;
  }

  /**
   * 새 장면으로 바꾼다. 이전 레이어는 서서히 사라지고 새 레이어가 서서히 나타난다.
   * immediate면 페이드 없이 바로 바꾼다(정지 미리보기 등).
   */
  setLayerSource(source: AmbientLayerSource, options: { readonly immediate?: boolean } = {}): void {
    if (this.disposed) return;
    this.source = source;
    for (const entry of this.entries) entry.target = 0;
    if (options.immediate) this.entries = [];
    for (const spec of source(this.size)) {
      const painter = createPainter(spec, this.random);
      painter.rebuild(this.size);
      this.entries.push({ painter, fade: options.immediate ? 1 : 0, target: 1 });
    }
    if (this.running) this.scheduleFrame();
  }

  /** 모든 레이어를 서서히 없앤다. 다 사라지면 루프가 멈춘다. */
  clear(): void {
    this.source = null;
    for (const entry of this.entries) entry.target = 0;
    if (this.running) this.scheduleFrame();
  }

  start(): void {
    if (this.disposed || this.running) return;
    this.running = true;
    this.clockReset = true;
    this.scheduleFrame();
  }

  stop(): void {
    this.running = false;
    this.cancelFrame();
  }

  /** 움직이지 않는 한 장면을 그린다(움직임 줄이기 사용자의 미리보기). */
  renderStill(elapsedSeconds = 1.5): void {
    if (this.disposed) return;
    this.entries = this.entries.filter((entry) => entry.target === 1);
    for (const entry of this.entries) entry.fade = 1;
    this.elapsed = elapsedSeconds;
    this.draw();
  }

  resize(): void {
    if (this.disposed) return;
    const measured = this.options.measure();
    const width = Math.max(1, Math.round(measured.width));
    const height = Math.max(1, Math.round(measured.height));
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), this.maxDpr);
    const previous = this.size;
    if (width === previous.width && height === previous.height && dpr === this.dpr) return;
    this.size = { width, height };
    this.dpr = dpr;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    const previousArea = previous.width * previous.height;
    const areaChange = previousArea > 0 ? Math.abs(width * height - previousArea) / previousArea : 1;
    if ((width !== previous.width || areaChange > REBUILD_AREA_RATIO) && this.source) {
      // 넓이에 따라 개수가 달라지므로 새 명세로 즉시 다시 만든다.
      this.entries = this.entries.filter((entry) => entry.target === 1);
      const fades = this.entries.map((entry) => entry.fade);
      this.entries = this.source(this.size).map((spec, index) => {
        const painter = createPainter(spec, this.random);
        painter.rebuild(this.size);
        return { painter, fade: fades[index] ?? 1, target: 1 };
      });
    }
    // 캔버스 크기를 바꾸면 내용이 지워지므로 멈춰 있으면 한 번 다시 그린다.
    if (!this.running) this.draw();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.unobserveResize();
    this.entries = [];
    this.source = null;
  }

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) {
      this.cancelFrame();
    } else if (this.running) {
      this.clockReset = true;
      this.scheduleFrame();
    }
  };

  private scheduleFrame(): void {
    if (this.disposed || !this.running || this.frameRequested) return;
    if (typeof document !== "undefined" && document.hidden) return;
    if (this.entries.length === 0) return;
    this.frameRequested = true;
    frameLoop.request(this.tick);
  }

  private cancelFrame(): void {
    if (!this.frameRequested) return;
    this.frameRequested = false;
    frameLoop.cancel(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.frameRequested = false;
    if (this.disposed || !this.running) return;
    if (this.clockReset) {
      this.clockReset = false;
      this.lastFrameAt = now - 1000 / 60;
    }
    const sinceLast = now - this.lastFrameAt;
    if (sinceLast < MIN_FRAME_INTERVAL_MS) {
      this.scheduleFrame();
      return;
    }
    const dt = Math.min(sinceLast / 1000, MAX_STEP_SECONDS);
    this.lastFrameAt = now;
    this.elapsed += dt;
    this.advance(dt);
    this.draw();
    this.scheduleFrame();
  };

  private advance(dt: number): void {
    for (let index = this.entries.length - 1; index >= 0; index -= 1) {
      const entry = this.entries[index];
      if (!entry) continue;
      entry.fade = entry.target === 1
        ? Math.min(1, entry.fade + dt / FADE_SECONDS)
        : Math.max(0, entry.fade - dt / FADE_SECONDS);
      if (entry.target === 0 && entry.fade <= 0) {
        this.entries.splice(index, 1);
        continue;
      }
      entry.painter.advance(dt, this.elapsed, this.size);
    }
  }

  private draw(): void {
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    for (const entry of this.entries) {
      if (entry.fade <= 0) continue;
      entry.painter.draw(ctx, easeFade(entry.fade), this.elapsed, this.size, this.dpr);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
}
