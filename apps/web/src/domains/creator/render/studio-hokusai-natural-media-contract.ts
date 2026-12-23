import {
  resolveStudioOutlineStrokeContract,
  type StudioOutlineStrokeContractV1,
} from "../workspace/outline-stroke-contract";

import type { DrawEl } from "../studio-element-model";

export const STUDIO_HOKUSAI_NATURAL_MEDIA_CONTRACT_VERSION =
  "studio-hokusai-natural-media-v2" as const;
export const STUDIO_HOKUSAI_RUNTIME_VERSION = "0.3.0" as const;

export const STUDIO_HOKUSAI_NATURAL_MEDIA_LIMITS = Object.freeze({
  maxDimension: 4_096,
  maxPixels: 16_777_216,
  maxRgbaBytes: 64 * 1_024 * 1_024,
  maxPngBytes: 64 * 1_024 * 1_024,
  maxSamples: 131_072,
  maxSourceCoordinate: 1_000_000_000,
  minLogicalSize: 0.25,
  maxLogicalSize: 512,
  minScale: 0.125,
  maxScale: 4,
  maxIdentityCodeUnits: 512,
} as const);

export const STUDIO_HOKUSAI_NATURAL_MEDIA_PRESETS = Object.freeze([
  {
    id: "pencil",
    label: "연필",
    description: "필압에 따라 농도와 굵기가 함께 변하는 부드러운 연필선",
  },
  {
    id: "charcoal",
    label: "목탄",
    description: "입자 분산과 낮은 경도로 종이결이 살아나는 목탄선",
  },
  {
    id: "oil",
    label: "오일",
    description: "안료 혼색과 느린 추적을 사용하는 두터운 회화선",
  },
  {
    id: "calligraphy",
    label: "캘리그래피",
    description: "기울기와 방향에 반응하는 납작한 붓·펜 선",
  },
  {
    id: "marker",
    label: "마커",
    description: "기울기에 따라 각도와 폭이 바뀌는 단단한 마커선",
  },
] as const);

export type StudioHokusaiNaturalMediaPresetId =
  (typeof STUDIO_HOKUSAI_NATURAL_MEDIA_PRESETS)[number]["id"];

/**
 * Product material identity is intentionally independent from the libmypaint
 * carrier preset. Chalk, crayon, pastel and charcoal can therefore share the
 * quality-gated `charcoal` MYB dynamics without collapsing back to one visual
 * texture; the same rule applies to the painterly `oil` carrier family.
 */
export const STUDIO_HOKUSAI_MATERIAL_PROFILES = Object.freeze([
  { id: "pencil", carrierPresetId: "pencil" },
  { id: "charcoal", carrierPresetId: "charcoal" },
  { id: "chalk", carrierPresetId: "charcoal" },
  { id: "crayon", carrierPresetId: "charcoal" },
  { id: "pastel", carrierPresetId: "charcoal" },
  { id: "oil-pastel", carrierPresetId: "charcoal" },
  { id: "oil", carrierPresetId: "oil" },
  { id: "acrylic", carrierPresetId: "oil" },
  { id: "gouache", carrierPresetId: "oil" },
  { id: "painterly", carrierPresetId: "oil" },
  { id: "calligraphy", carrierPresetId: "calligraphy" },
  { id: "marker", carrierPresetId: "marker" },
] as const);

export type StudioHokusaiMaterialProfileId =
  (typeof STUDIO_HOKUSAI_MATERIAL_PROFILES)[number]["id"];

const HOKUSAI_MATERIAL_PROFILE_CARRIER = new Map<
  StudioHokusaiMaterialProfileId,
  StudioHokusaiNaturalMediaPresetId
>(STUDIO_HOKUSAI_MATERIAL_PROFILES.map((profile) => [
  profile.id,
  profile.carrierPresetId,
]));

export function studioHokusaiDefaultMaterialProfileId(
  presetId: StudioHokusaiNaturalMediaPresetId,
): StudioHokusaiMaterialProfileId {
  if (presetId === "charcoal") return "charcoal";
  if (presetId === "oil") return "oil";
  return presetId;
}

export function studioHokusaiMaterialProfileIsCompatible(
  presetId: StudioHokusaiNaturalMediaPresetId,
  materialProfileId: unknown,
): materialProfileId is StudioHokusaiMaterialProfileId {
  return typeof materialProfileId === "string"
    && HOKUSAI_MATERIAL_PROFILE_CARRIER.get(
      materialProfileId as StudioHokusaiMaterialProfileId,
    ) === presetId;
}

function fnv1a32(value: string, initial: number): number {
  let hash = initial >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x0100_0193) >>> 0;
  }
  return hash;
}

/**
 * Cheap synchronous optimistic-concurrency identity for the selected vector.
 * Cryptographic integrity is separately provided by the Worker receipt.
 */
export function studioHokusaiSourceRevision(
  source: DrawEl,
): `hokusai-source-v1:${string}` {
  const outlineResolution = resolveStudioOutlineStrokeContract(
    source.outlineStroke,
  );
  const outlineAuthority:
    | StudioOutlineStrokeContractV1
    | null
    | Readonly<{
        status: "unsupported";
        code: string;
        path: string;
      }> = outlineResolution.status === "ready"
      ? outlineResolution.contract
      : outlineResolution.status === "legacy"
        ? null
        : Object.freeze({
            status: "unsupported",
            code: outlineResolution.issue.code,
            path: outlineResolution.issue.path,
          });
  const canonical = JSON.stringify({
    id: source.id,
    kind: source.kind ?? "freehand",
    mode: source.mode ?? "pen",
    brush: source.brush ?? "pen",
    stroke: source.stroke,
    strokeWidth: source.strokeWidth,
    opacity: source.opacity ?? 1,
    outlineStroke: outlineAuthority,
    points: source.points,
    pressures: source.pressures ?? null,
    tiltXs: source.tiltXs ?? null,
    tiltYs: source.tiltYs ?? null,
    speeds: source.speeds ?? null,
  });
  const first = fnv1a32(canonical, 0x811c_9dc5)
    .toString(16)
    .padStart(8, "0");
  const second = fnv1a32(canonical, 0x9e37_79b9)
    .toString(16)
    .padStart(8, "0");
  return `hokusai-source-v1:${first}${second}`;
}
