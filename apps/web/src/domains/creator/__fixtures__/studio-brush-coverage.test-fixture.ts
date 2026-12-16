

import {
  type StudioCoverageSurface,
  type StudioCoverageSurfaceContext,
  type StudioDynamicBrushCoverageMark,
} from "../studio-dynamic-brush-coverage-renderer";
import { sha256HexPortable } from "../studio-sha256";

import type { StudioDynamicBrushDab } from "../brush/studio-brush-dynamics";

interface RecordedGradient {
  readonly args: readonly number[];
  readonly stops: Array<Readonly<{ offset: number; color: string }>>;
}

function recordingGradient(
  args: readonly number[],
  gradients: RecordedGradient[],
): CanvasGradient {
  const record: RecordedGradient = { args, stops: [] };
  gradients.push(record);
  return {
    addColorStop(offset: number, color: string) {
      record.stops.push({ offset, color });
    },
  } as CanvasGradient;
}

class RecordingSurfaceContext {
  globalAlpha = 1;
  globalCompositeOperation: GlobalCompositeOperation = "source-over";
  fillStyle: string | CanvasGradient | CanvasPattern = "";
  imageSmoothingEnabled = false;
  imageSmoothingQuality: ImageSmoothingQuality = "low";
  readonly gradients: RecordedGradient[] = [];
  readonly imageDraws: Array<readonly unknown[]> = [];
  imagePixels = new Uint8ClampedArray();
  rectFills = 0;
  readonly fills: Array<{
    alpha: number;
    color: string;
    ellipse: readonly number[];
  }> = [];
  private ellipseValue: readonly number[] = [];

  setTransform(): void {}
  clearRect(): void {}
  createImageData(width: number, height: number): ImageData {
    return {
      width,
      height,
      colorSpace: "srgb",
      data: new Uint8ClampedArray(width * height * 4),
    } as ImageData;
  }
  putImageData(imageData: ImageData): void {
    this.imagePixels = new Uint8ClampedArray(imageData.data);
  }
  drawImage(...args: readonly unknown[]): void {
    this.imageDraws.push(args);
  }
  fillRect(): void {
    this.rectFills += 1;
  }
  save(): void {}
  restore(): void {}
  translate(): void {}
  rotate(): void {}
  scale(): void {}
  beginPath(): void {
    this.ellipseValue = [];
  }
  createRadialGradient(...args: readonly number[]): CanvasGradient {
    return recordingGradient(args, this.gradients);
  }
  arc(
    x: number,
    y: number,
    radius: number,
  ): void {
    this.ellipseValue = [x, y, radius, radius, 0];
  }
  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
  ): void {
    this.ellipseValue = [x, y, radiusX, radiusY, rotation];
  }
  fill(): void {
    this.fills.push({
      alpha: this.globalAlpha,
      color: String(this.fillStyle),
      ellipse: this.ellipseValue,
    });
  }
}

export class RecordingSurface {
  readonly context = new RecordingSurfaceContext();

  constructor(
    public width: number,
    public height: number,
  ) {}

  getContext(): StudioCoverageSurfaceContext {
    return this.context as unknown as StudioCoverageSurfaceContext;
  }
}

class CountingCoverageSurfaceContext {
  globalAlpha = 1;
  globalCompositeOperation: GlobalCompositeOperation = "source-over";
  fillStyle: string | CanvasGradient | CanvasPattern = "";
  fillCount = 0;

  setTransform(): void {}
  clearRect(): void {}
  save(): void {}
  restore(): void {}
  translate(): void {}
  rotate(): void {}
  scale(): void {}
  beginPath(): void {}
  arc(): void {}
  ellipse(): void {}
  fill(): void {
    this.fillCount += 1;
  }
}

export class CountingCoverageSurface {
  readonly context = new CountingCoverageSurfaceContext();

  constructor(
    public width: number,
    public height: number,
  ) {}

  getContext(): StudioCoverageSurfaceContext {
    return this.context as unknown as StudioCoverageSurfaceContext;
  }
}

export class RecordingDestination {
  globalAlpha = 0.8;
  fillStyle: string | CanvasGradient | CanvasPattern = "";
  readonly draws: Array<{ alpha: number; args: readonly number[] }> = [];
  readonly legacyFills: Array<{ alpha: number; color: string }> = [];
  readonly polygonPaths: Array<readonly { x: number; y: number }[]> = [];
  readonly gradients: RecordedGradient[] = [];
  private alphaStack: number[] = [];
  private activePolygon: Array<{ x: number; y: number }> | null = null;
  _context = {
    getTransform: () => ({
      a: 2,
      b: 0,
      c: 0,
      d: 2,
      e: 0,
      f: 0,
    }) as DOMMatrix,
  };

  save(): void {
    this.alphaStack.push(this.globalAlpha);
  }
  restore(): void {
    this.globalAlpha = this.alphaStack.pop() ?? this.globalAlpha;
  }
  drawImage(
    _surface: CanvasImageSource,
    ...args: [number, number, number, number, number, number, number, number]
  ): void {
    this.draws.push({ alpha: this.globalAlpha, args });
  }
  beginPath(): void {
    this.activePolygon = null;
  }
  moveTo(x: number, y: number): void {
    if (this.activePolygon?.length) {
      this.polygonPaths.push(this.activePolygon);
    }
    this.activePolygon = [{ x, y }];
  }
  lineTo(x: number, y: number): void {
    this.activePolygon?.push({ x, y });
  }
  closePath(): void {
    if (this.activePolygon?.length) {
      this.polygonPaths.push(this.activePolygon);
      this.activePolygon = null;
    }
  }
  arc(): void {}
  ellipse(): void {}
  createRadialGradient(...args: readonly number[]): CanvasGradient {
    return recordingGradient(args, this.gradients);
  }
  fill(): void {
    this.legacyFills.push({ alpha: this.globalAlpha, color: String(this.fillStyle) });
  }
  translate(): void {}
  rotate(): void {}
  scale(): void {}
}

function sourceOverAlpha(destination: number, source: number): number {
  return source + destination * (1 - source);
}

class AlphaOracleSurfaceContext {
  globalAlpha = 1;
  globalCompositeOperation: GlobalCompositeOperation = "source-over";
  fillStyle: string | CanvasGradient | CanvasPattern = "";
  alpha = 0;

  setTransform(): void {}
  clearRect(): void {
    this.alpha = 0;
  }
  save(): void {}
  restore(): void {}
  beginPath(): void {}
  arc(): void {}
  ellipse(): void {}
  translate(): void {}
  rotate(): void {}
  scale(): void {}
  createRadialGradient(): CanvasGradient {
    return { addColorStop: () => undefined } as CanvasGradient;
  }
  fill(): void {
    this.alpha = sourceOverAlpha(this.alpha, this.globalAlpha);
  }
}

export class AlphaOracleSurface {
  readonly context = new AlphaOracleSurfaceContext();

  constructor(
    public width: number,
    public height: number,
  ) {}

  getContext(): StudioCoverageSurfaceContext {
    return this.context as unknown as StudioCoverageSurfaceContext;
  }
}

export class AlphaOracleDestination {
  globalAlpha = 1;
  fillStyle: string | CanvasGradient | CanvasPattern = "";
  alpha = 0;
  private readonly alphaStack: number[] = [];
  _context = {
    getTransform: () => ({
      a: 1,
      b: 0,
      c: 0,
      d: 1,
      e: 0,
      f: 0,
    }) as DOMMatrix,
  };

  save(): void {
    this.alphaStack.push(this.globalAlpha);
  }
  restore(): void {
    this.globalAlpha = this.alphaStack.pop() ?? this.globalAlpha;
  }
  drawImage(
    surface: CanvasImageSource,
    ..._args: [number, number, number, number, number, number, number, number]
  ): void {
    const sourceAlpha = (
      surface as unknown as AlphaOracleSurface
    ).context.alpha * this.globalAlpha;
    this.alpha = sourceOverAlpha(this.alpha, sourceAlpha);
  }
  beginPath(): void {}
  moveTo(): void {}
  lineTo(): void {}
  closePath(): void {}
  arc(): void {}
  ellipse(): void {}
  translate(): void {}
  rotate(): void {}
  scale(): void {}
  createRadialGradient(): CanvasGradient {
    return { addColorStop: () => undefined } as CanvasGradient;
  }
  fill(): void {
    this.alpha = sourceOverAlpha(this.alpha, this.globalAlpha);
  }
}

export function surfaceFactory(surfaces: RecordingSurface[]) {
  return (width: number, height: number): StudioCoverageSurface => {
    const surface = new RecordingSurface(width, height);
    surfaces.push(surface);
    return surface as unknown as StudioCoverageSurface;
  };
}

export function mark(overrides: Partial<StudioDynamicBrushCoverageMark> = {}) {
  return {
    x: 10,
    y: 20,
    radiusX: 8,
    radiusY: 4,
    angleRadians: 0.25,
    alpha: 0.5,
    color: "#336699",
    ...overrides,
  } satisfies StudioDynamicBrushCoverageMark;
}

export function dab(overrides: Partial<StudioDynamicBrushDab> = {}): StudioDynamicBrushDab {
  return {
    index: 0,
    progress: 0,
    sourceX: 10,
    sourceY: 20,
    x: 10,
    y: 20,
    size: 16,
    opacity: 0.5,
    flow: 0.4,
    spacing: 4,
    scatter: 0,
    angle: 0,
    roundness: 1,
    ...overrides,
  };
}

export function r8GrainSource(
  bytes: Uint8Array,
  width: number,
  height: number,
) {
  return {
    kind: "r8-texture-v1",
    asset: {
      assetId: "paper.coverage-checker.v1",
      encodedSha256: `sha256:${"e".repeat(64)}`,
      decodedSha256: `sha256:${sha256HexPortable(bytes)}`,
      byteLength: 137,
      mediaType: "image/png",
      width,
      height,
      channel: "luminance",
      encoding: "r8-unorm",
    },
  };
}
