import {
  STUDIO_SPECIALIST_PROVIDER_REGISTRY_REVISION,
  type StudioLoadedSpecialistProvider,
  type StudioSpecialistProviderDescriptor,
} from "../render/studio-wasm-provider-registry";

export const STUDIO_RESVG_PROVIDER_REVISION = 1 as const;

export const STUDIO_RESVG_BUDGETS = Object.freeze({
  maxSvgCodeUnits: 2 * 1024 * 1024,
  maxDimensionPx: 16_384,
  maxPixels: 16_777_216,
  maxRgbaBytes: 67_108_864,
  maxPngBytes: 67_108_864,
  maxFontCount: 16,
  maxFontBytes: 32 * 1024 * 1024,
  maxFontFamilyCodeUnits: 128,
  maxLanguages: 16,
  maxLanguageCodeUnits: 63,
  maxConcurrentRenders: 2,
} as const);

export const STUDIO_RESVG_PROVIDER_DESCRIPTOR = Object.freeze({
  registryRevision: STUDIO_SPECIALIST_PROVIDER_REGISTRY_REVISION,
  id: "resvg-wasm",
  label: "resvg SVG rasterization",
  version: STUDIO_RESVG_PROVIDER_REVISION,
  priority: 90,
  implementation: "wasm-library",
  locality: "main-or-worker",
  initialization: "lazy",
  lifecycle: "explicit-destroy",
  capabilities: Object.freeze([
    "vector:svg-raster-rgba",
    "vector:svg-raster-png",
  ]),
  runtimeDependencies: Object.freeze(["resvg-wasm"]),
  renderer: Object.freeze({
    affinity: "none",
    ownsSurface: false,
  }),
  canonicalBoundary: Object.freeze({
    structuredCloneInput: true,
    structuredCloneOutput: true,
    opaqueRuntimeHandles: "forbidden",
  }),
} as const satisfies StudioSpecialistProviderDescriptor);

export type StudioResvgFit =
  | Readonly<{ mode: "original" }>
  | Readonly<{ mode: "width"; value: number }>
  | Readonly<{ mode: "height"; value: number }>
  | Readonly<{ mode: "zoom"; value: number }>;

export type StudioResvgImagePolicy = "deny" | "embedded-raster-data";

export interface StudioResvgFontPolicy {
  readonly mode: "none" | "custom-only";
  readonly fontBuffers?: readonly (ArrayBuffer | ArrayBufferView)[];
  readonly defaultFontFamily?: string;
}

export interface StudioResvgRenderRequest {
  readonly svg: string;
  readonly fit?: StudioResvgFit;
  readonly fontPolicy: StudioResvgFontPolicy;
  readonly imagePolicy: StudioResvgImagePolicy;
  readonly languages?: readonly string[];
  readonly background?: string;
}

export interface StudioResvgRuntimeOptions {
  readonly fit: StudioResvgFit;
  readonly fontBuffers: readonly Uint8Array<ArrayBuffer>[];
  readonly defaultFontFamily: string | null;
  readonly languages: readonly string[];
  readonly background: string | null;
  readonly loadSystemFonts: false;
  readonly loadFontFiles: false;
  readonly resolveExternalImages: false;
  readonly shapeRendering: "geometric-precision";
  readonly textRendering: "optimize-legibility";
  readonly imageRendering: "optimize-quality";
}

export interface StudioResvgRuntime {
  readonly version: string;
  createRenderer(svg: string, options: StudioResvgRuntimeOptions): unknown;
  destroyRenderer(renderer: unknown): void;
  rendererDimensions(renderer: unknown): Readonly<{
    width: number;
    height: number;
  }>;
  unresolvedImages(renderer: unknown): readonly string[];
  render(renderer: unknown): unknown;
  destroyRenderedImage(image: unknown): void;
  renderedDimensions(image: unknown): Readonly<{
    width: number;
    height: number;
  }>;
  rgba(image: unknown): Uint8Array;
  png(image: unknown): Uint8Array;
  destroy(): Promise<void> | void;
}

export type StudioResvgRuntimeLoader =
  () => Promise<StudioResvgRuntime> | StudioResvgRuntime;

export interface StudioResvgRenderReceipt {
  readonly kind: "studio-resvg-render-receipt";
  readonly revision: typeof STUDIO_RESVG_PROVIDER_REVISION;
  readonly providerId: typeof STUDIO_RESVG_PROVIDER_DESCRIPTOR.id;
  readonly runtimeVersion: string;
  readonly requestHash: `sha256:${string}`;
  readonly sanitizedSvgHash: `sha256:${string}`;
  readonly width: number;
  readonly height: number;
  readonly pixelCount: number;
  readonly fit: StudioResvgFit;
  readonly policies: {
    readonly fonts: "none" | "custom-only";
    readonly images: StudioResvgImagePolicy;
    readonly systemFonts: false;
    readonly fontFiles: false;
    readonly externalImages: false;
  };
  readonly fonts: readonly Readonly<{
    byteLength: number;
    hash: `sha256:${string}`;
  }>[];
  readonly rgba: {
    readonly bytes: Uint8Array<ArrayBuffer>;
    readonly byteLength: number;
    readonly hash: `sha256:${string}`;
  };
  readonly png: {
    readonly bytes: Uint8Array<ArrayBuffer>;
    readonly byteLength: number;
    readonly hash: `sha256:${string}`;
  };
  readonly receiptHash: `sha256:${string}`;
}

export class StudioResvgProviderError extends Error {
  constructor(
    readonly code:
      | "invalid-request"
      | "unsafe-svg"
      | "budget-exceeded"
      | "backpressure"
      | "runtime-failed"
      | "invalid-runtime-output"
      | "disposed",
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "StudioResvgProviderError";
  }
}

export interface StudioResvgSvgProvider extends StudioLoadedSpecialistProvider {
  readonly descriptor: typeof STUDIO_RESVG_PROVIDER_DESCRIPTOR;
  render(request: StudioResvgRenderRequest): Promise<StudioResvgRenderReceipt>;
  snapshot(): Readonly<{
    state: "ready" | "destroying" | "destroyed";
    runtimeLoaded: boolean;
    activeRenders: number;
  }>;
}

export interface PreparedRenderRequest {
  readonly svg: string;
  readonly fit: StudioResvgFit;
  readonly fontMode: StudioResvgFontPolicy["mode"];
  readonly fontBuffers: readonly Uint8Array<ArrayBuffer>[];
  readonly defaultFontFamily: string | null;
  readonly imagePolicy: StudioResvgImagePolicy;
  readonly languages: readonly string[];
  readonly background: string | null;
}
