import {
  createExternalPigmentPalette, EXTERNAL_PIGMENT_PROVIDERS,
  isExternalPigmentProvider, prepareExternalPigmentPair,
  type ExternalPigmentProvider,
} from "./pigment/external-pigments";

import {
  latentPigmentToRgb,
  mixLatentPigments,
  mixRgbPigments,
  mixRgbPigmentsChromaPreserving,
  rgbToLatentPigment,
} from "./pigment/latent-pigment-mixer";
import { mixPaintPigments, mixRgbPaintPigments, paintPigmentToRgb, rgbToPaintPigment } from "./pigment/paint-pigment-mixer";

import { mixKm7SpectralSrgb } from "../../render/studio-webgpu-km7-spectral-core";
import { mixStudioSpectralWgm } from "../../workspace/spectral-wgm-mix";

import type { BrushStudioV6Rights } from "./brush-studio-license-profile";

export type BrushStudioV6PigmentProviderId =
  | ExternalPigmentProvider
  | "rgb-linear-v1"
  | "spectral-wgm-v1"
  | "toonstudio-latent-pigment-v1"
  | "toonstudio-paint-pigment-v1"
  | "toonstudio-km7-spectral-v1"
  | "ks-reference-wgm-v1"
  | "inkwash-density-wgm-v1";

export interface BrushStudioV6PigmentProviderDescriptor {
  readonly id: BrushStudioV6PigmentProviderId;
  readonly nodeId: string;
  readonly label: string;
  readonly version: string;
  readonly rights: BrushStudioV6Rights;
  readonly execution: "native" | "legacy-reference";
}

type Rgb = Readonly<{ r: number; g: number; b: number }>;

function descriptor(
  value: BrushStudioV6PigmentProviderDescriptor,
): BrushStudioV6PigmentProviderDescriptor {
  return Object.freeze(value);
}

export const BRUSH_STUDIO_V6_PIGMENT_PROVIDERS = Object.freeze([
  ...EXTERNAL_PIGMENT_PROVIDERS.map((entry) => descriptor({ ...entry, rights: "permissive", execution: "native" })),
  descriptor({ id: "rgb-linear-v1", nodeId: "pigment-rgb", label: "RGB Linear", version: "1", rights: "internal", execution: "native" }),
  descriptor({ id: "spectral-wgm-v1", nodeId: "pigment-spectral", label: "Spectral WGM", version: "1", rights: "permissive", execution: "native" }),
  descriptor({ id: "toonstudio-latent-pigment-v1", nodeId: "pigment-latent", label: "ToonStudio Latent Pigment", version: "1", rights: "internal", execution: "native" }),
  descriptor({ id: "toonstudio-paint-pigment-v1", nodeId: "pigment-paint", label: "ToonStudio Paint Pigment", version: "1", rights: "internal", execution: "native" }),
  descriptor({ id: "toonstudio-km7-spectral-v1", nodeId: "pigment-km7-spectral", label: "ToonStudio 7-Band Spectral KM", version: "1", rights: "internal", execution: "native" }),
  descriptor({ id: "ks-reference-wgm-v1", nodeId: "pigment-open-km", label: "K/S Reference WGM", version: "1", rights: "internal", execution: "legacy-reference" }),
  descriptor({ id: "inkwash-density-wgm-v1", nodeId: "pigment-inkwash-density", label: "Inkwash Density WGM", version: "1", rights: "private-grant", execution: "legacy-reference" }),
] as const);

const PROVIDER_BY_NODE = new Map(
  BRUSH_STUDIO_V6_PIGMENT_PROVIDERS.map((entry) => [entry.nodeId, entry]),
);
const PROVIDER_BY_ID = new Map(
  BRUSH_STUDIO_V6_PIGMENT_PROVIDERS.map((entry) => [entry.id, entry]),
);

export class BrushStudioV6PigmentProviderUnavailableError extends Error {
  constructor(readonly pigmentNodeId: string) {
    super(`안료 프로바이더 ${pigmentNodeId}는 이 재료 런타임에 연결되지 않았어요.`);
    this.name = "BrushStudioV6PigmentProviderUnavailableError";
  }
}

export function brushStudioV6PigmentProviderForNode(
  nodeId: string,
): BrushStudioV6PigmentProviderDescriptor | null {
  return PROVIDER_BY_NODE.get(nodeId === "pigment-mixbox" ? "pigment-latent" : nodeId) ?? null;
}

function unit(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

function parseColor(hex: string): Rgb {
  const value = /^#[0-9a-f]{6}$/iu.test(hex)
    ? Number.parseInt(hex.slice(1), 16)
    : 0x111827;
  return Object.freeze({
    r: (value >>> 16) / 255,
    g: ((value >>> 8) & 255) / 255,
    b: (value & 255) / 255,
  });
}

function hexColor(color: Rgb | readonly number[]): string {
  const channels: readonly number[] = Array.isArray(color)
    ? color
    : [(color as Rgb).r, (color as Rgb).g, (color as Rgb).b];
  return `#${channels.slice(0, 3).map((channel) =>
    Math.round(unit(channel ?? 0) * 255).toString(16).padStart(2, "0")
  ).join("")}`;
}

function exactEndpoint(first: Rgb, second: Rgb, ratio: number): string | null {
  if (ratio === 0) return hexColor(first);
  if (ratio === 1) return hexColor(second);
  return null;
}

function mixWgm(first: Rgb, second: Rgb, ratio: number, spectral: boolean): string {
  return hexColor(mixStudioSpectralWgm(first, second, 1 - ratio, spectral ? 1 : 0));
}

/** 자체 잠재 안료 혼합기: 두 색의 잠재 색을 한 번씩만 풀고 비율마다 선형 보간한다. */
function latentPalette(
  first: Rgb,
  second: Rgb,
  steps: number,
): readonly string[] {
  const firstLatent = rgbToLatentPigment([first.r, first.g, first.b]);
  const secondLatent = rgbToLatentPigment([second.r, second.g, second.b]);
  return Object.freeze(Array.from({ length: steps }, (_, index) => {
    const ratio = index / (steps - 1);
    const endpoint = exactEndpoint(first, second, ratio);
    if (endpoint) return endpoint;
    return hexColor(latentPigmentToRgb(mixLatentPigments([
      { latent: firstLatent, weight: 1 - ratio },
      { latent: secondLatent, weight: ratio },
    ])));
  }));
}

/** 맑은 물감: 혼색 브러시의 잠재 안료 방식과 같은 모델이다. 표를 굽지 않는 정밀 경로로 끝색을 한 번씩만 푼다. */
function paintPalette(first: Rgb, second: Rgb, steps: number): readonly string[] {
  const firstPaint = rgbToPaintPigment([first.r, first.g, first.b]);
  const secondPaint = rgbToPaintPigment([second.r, second.g, second.b]);
  return Object.freeze(Array.from({ length: steps }, (_, index) => {
    const ratio = index / (steps - 1);
    return exactEndpoint(first, second, ratio) ?? hexColor(paintPigmentToRgb(mixPaintPigments([
      { latent: firstPaint, weight: 1 - ratio },
      { latent: secondPaint, weight: ratio },
    ])));
  }));
}

export function createBrushStudioV6PigmentPalette(
  primary: string,
  secondary: string,
  providerId: BrushStudioV6PigmentProviderId,
  steps = 33,
): readonly string[] {
  if (!PROVIDER_BY_ID.has(providerId)) {
    throw new BrushStudioV6PigmentProviderUnavailableError(providerId);
  }
  if (!Number.isFinite(steps)) throw new RangeError("Palette steps must be finite");
  const count = Math.max(2, Math.min(257, Math.round(steps)));
  if (isExternalPigmentProvider(providerId)) return createExternalPigmentPalette(primary, secondary, providerId, count);
  const first = parseColor(primary);
  const second = parseColor(secondary);
  if (providerId === "toonstudio-latent-pigment-v1") return latentPalette(first, second, count);
  if (providerId === "toonstudio-paint-pigment-v1") return paintPalette(first, second, count);
  if (providerId === "toonstudio-km7-spectral-v1") {
    return Object.freeze(Array.from({ length: count }, (_, index) => {
      const ratio = index / (count - 1);
      const endpoint = exactEndpoint(first, second, ratio);
      return endpoint ?? hexColor(mixKm7SpectralSrgb(first, second, ratio));
    }));
  }
  const spectral = providerId !== "rgb-linear-v1";
  return Object.freeze(Array.from({ length: count }, (_, index) => {
    const ratio = index / (count - 1);
    const endpoint = exactEndpoint(first, second, ratio);
    return endpoint ?? mixWgm(first, second, ratio, spectral);
  }));
}

export function mixBrushStudioV6PigmentColors(
  first: string,
  second: string,
  weight: number,
  providerId: BrushStudioV6PigmentProviderId = "spectral-wgm-v1",
): string {
  if (!PROVIDER_BY_ID.has(providerId)) throw new BrushStudioV6PigmentProviderUnavailableError(providerId);
  if (!Number.isFinite(weight)) throw new RangeError("Pigment weight must be finite");
  const ratio = unit(weight);
  if (isExternalPigmentProvider(providerId)) return prepareExternalPigmentPair(first, second, providerId)(ratio);
  if (ratio === 0) return hexColor(parseColor(first));
  if (ratio === 1) return hexColor(parseColor(second));
  if (providerId === "toonstudio-latent-pigment-v1") {
    const primary = parseColor(first);
    const secondary = parseColor(second);
    return hexColor(mixRgbPigments([
      { rgb: [primary.r, primary.g, primary.b], weight: 1 - ratio },
      { rgb: [secondary.r, secondary.g, secondary.b], weight: ratio },
    ]));
  }
  if (providerId === "toonstudio-paint-pigment-v1") {
    const primary = parseColor(first);
    const secondary = parseColor(second);
    return hexColor(mixRgbPaintPigments([
      { rgb: [primary.r, primary.g, primary.b], weight: 1 - ratio },
      { rgb: [secondary.r, secondary.g, secondary.b], weight: ratio },
    ]));
  }
  if (providerId === "toonstudio-km7-spectral-v1") {
    return hexColor(mixKm7SpectralSrgb(parseColor(first), parseColor(second), ratio));
  }
  const provider = PROVIDER_BY_ID.get(providerId);
  if (!provider) throw new BrushStudioV6PigmentProviderUnavailableError(providerId);
  return mixWgm(parseColor(first), parseColor(second), ratio, providerId !== "rgb-linear-v1");
}

/**
 * permissive-only에서 internal로 분류하는 자체 잠재 안료 채도 보존 혼색기.
 * 노란색+파란색 등 보색 인접 안료 혼합 시 선형 RGB의 회색 탁색 현상을 방지한다.
 */
export function mixBrushStudioV6PigmentChromaPreserving(
  first: string,
  second: string,
  weight: number,
): string {
  if (!Number.isFinite(weight)) throw new RangeError("Pigment weight must be finite");
  const ratio = unit(weight);
  const primary = parseColor(first);
  const secondary = parseColor(second);
  if (ratio === 0) return hexColor(primary);
  if (ratio === 1) return hexColor(secondary);
  return hexColor(
    mixRgbPigmentsChromaPreserving([
      { rgb: [primary.r, primary.g, primary.b], weight: 1 - ratio },
      { rgb: [secondary.r, secondary.g, secondary.b], weight: ratio },
    ]),
  );
}

/**
 * 다중 코팅(Velatura / Glazing) 광학 적층 시뮬레이터.
 * 바탕색(baseHex) 위에 반투명 유약 안료(glazeHex)를 `coats`회 도포할 때의 단계별 발색을 반환한다.
 */
export function simulateLatentPigmentGlaze(
  baseHex: string,
  glazeHex: string,
  coats: number,
  coatOpacity = 0.28,
): readonly string[] {
  const safeCoats = Math.max(1, Math.min(16, Math.round(Number.isFinite(coats) ? coats : 1)));
  const alpha = Math.max(0.02, Math.min(0.95, unit(coatOpacity)));
  const steps: string[] = [hexColor(parseColor(baseHex))];
  let current = steps[0]!;
  for (let i = 1; i <= safeCoats; i += 1) {
    current = mixBrushStudioV6PigmentChromaPreserving(current, glazeHex, alpha);
    steps.push(current);
  }
  return Object.freeze(steps);
}
