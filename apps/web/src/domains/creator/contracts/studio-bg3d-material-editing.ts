/** 엔진 객체 없이 저장하는 공유 재질 정의. 미사용 문서에는 새 키를 만들지 않는다. */
import { DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE } from "./studio-bg3d-scene-document-constants";
import { normalizeMaterialOverride } from "./studio-bg3d-scene-document-graph";
import { isRecord, jsonStructuresEqual } from "./studio-bg3d-scene-document-primitives";
import { isStudioBg3dMaterialId } from "./studio-bg3d-material-slots";
import type { StudioBg3dMaterialOverride, StudioBg3dModelAttachment, StudioBg3dSceneNode } from "../bg3d/studio-bg3d-scene-document-types";

export interface StudioBg3dMaterialSource {
  readonly attachmentHash: string;
  readonly materialKey: string;
}
export interface StudioBg3dMaterialUv {
  readonly scaleX: number;
  readonly scaleY: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly rotationDegrees: number;
}
export interface StudioBg3dMaterialImage {
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
}
export interface StudioBg3dMaterialDefinition {
  readonly id: string;
  readonly source: StudioBg3dMaterialSource;
  readonly settings: StudioBg3dMaterialOverride;
  readonly uv: StudioBg3dMaterialUv;
  readonly image?: StudioBg3dMaterialImage;
}
export interface StudioBg3dMaterialEditing {
  readonly version: 1;
  readonly definitions: readonly StudioBg3dMaterialDefinition[];
}
export const STUDIO_BG3D_MATERIAL_DEFINITION_LIMIT = 256;
export const STUDIO_BG3D_MATERIAL_IMAGE_MAX_BYTES = 128 * 1_024;
export const STUDIO_BG3D_MATERIAL_IMAGE_MAX_DIMENSION = 2_048;
export const DEFAULT_STUDIO_BG3D_MATERIAL_UV: StudioBg3dMaterialUv = Object.freeze({
  scaleX: 1, scaleY: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0,
});

export function studioBg3dSourceMaterialId(source: StudioBg3dMaterialSource): string {
  return `source:${source.attachmentHash.slice(7)}:${source.materialKey}`;
}
export interface StudioBg3dMaterialInstance {
  readonly id: string;
  readonly materialOverride?: StudioBg3dMaterialOverride;
}
export function studioBg3dImplicitMaterialId(source: StudioBg3dMaterialSource, instance?: StudioBg3dMaterialInstance): string {
  return instance?.materialOverride ? `instance:${source.attachmentHash.slice(7)}:${instance.id}:${source.materialKey}` : studioBg3dSourceMaterialId(source);
}
export function studioBg3dMaterialInstanceNodeId(id: string): string | null {
  return id.startsWith("instance:") && isStudioBg3dMaterialId(id) ? id.split(":")[2] ?? null : null;
}
export function createStudioBg3dImplicitMaterialDefinition(source: StudioBg3dMaterialSource, instance?: StudioBg3dMaterialInstance): StudioBg3dMaterialDefinition {
  return { id: studioBg3dImplicitMaterialId(source, instance), source: { ...source },
    settings: { ...(instance?.materialOverride ?? DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE) }, uv: { ...DEFAULT_STUDIO_BG3D_MATERIAL_UV } };
}

function finite(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
export function normalizeStudioBg3dMaterialUv(value: unknown): StudioBg3dMaterialUv | null {
  if (!isRecord(value) || !finite(value.scaleX, 0.01, 100) || !finite(value.scaleY, 0.01, 100)
    || !finite(value.offsetX, -100, 100) || !finite(value.offsetY, -100, 100)
    || !finite(value.rotationDegrees, -360, 360)) return null;
  return { scaleX: value.scaleX, scaleY: value.scaleY, offsetX: value.offsetX,
    offsetY: value.offsetY, rotationDegrees: value.rotationDegrees };
}

export function normalizeStudioBg3dMaterialImage(value: unknown): StudioBg3dMaterialImage | null {
  if (!isRecord(value) || typeof value.dataUrl !== "string"
    || value.dataUrl.length > Math.ceil(STUDIO_BG3D_MATERIAL_IMAGE_MAX_BYTES / 3) * 4 + 64
    || !finite(value.width, 1, STUDIO_BG3D_MATERIAL_IMAGE_MAX_DIMENSION) || !Number.isInteger(value.width)
    || !finite(value.height, 1, STUDIO_BG3D_MATERIAL_IMAGE_MAX_DIMENSION) || !Number.isInteger(value.height)) return null;
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/u.exec(value.dataUrl);
  if (!match?.[1] || !match[2] || match[2].length % 4 !== 0) return null;
  let bytes: string;
  try { bytes = atob(match[2]); } catch { return null; }
  if (bytes.length > STUDIO_BG3D_MATERIAL_IMAGE_MAX_BYTES) return null;
  const validHeader = match[1] === "png" ? bytes.startsWith("\x89PNG\r\n\x1a\n")
    : match[1] === "jpeg" ? bytes.startsWith("\xff\xd8\xff")
      : bytes.startsWith("RIFF") && bytes.slice(8, 12) === "WEBP";
  return validHeader ? { dataUrl: value.dataUrl, width: value.width, height: value.height } : null;
}

export function normalizeStudioBg3dMaterialEditing(
  value: unknown,
  nodes: readonly StudioBg3dSceneNode[],
  attachments: readonly StudioBg3dModelAttachment[],
): StudioBg3dMaterialEditing | undefined {
  if (value === undefined) {
    if (nodes.some((node) => node.materialSlots !== undefined)) throw new TypeError("표면 연결의 재질 정의가 없어요.");
    return undefined;
  }
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.definitions)
    || value.definitions.length === 0 || value.definitions.length > STUDIO_BG3D_MATERIAL_DEFINITION_LIMIT) {
    throw new TypeError("공유 재질 정의가 올바르지 않아요.");
  }
  const hashes = new Set(attachments.map((attachment) => attachment.hash));
  const ids = new Set<string>();
  const definitions = value.definitions.map((entry: unknown): StudioBg3dMaterialDefinition => {
    if (!isRecord(entry) || !isStudioBg3dMaterialId(entry.id) || ids.has(entry.id) || !isRecord(entry.source)
      || typeof entry.source.attachmentHash !== "string" || !hashes.has(entry.source.attachmentHash)
      || typeof entry.source.materialKey !== "string" || !/^(?:gltf|material):\d{1,6}$/u.test(entry.source.materialKey)) {
      throw new TypeError("재질 원본이나 공유 식별자가 올바르지 않아요.");
    }
    const source = { attachmentHash: entry.source.attachmentHash, materialKey: entry.source.materialKey };
    if (entry.id.startsWith("source:") && entry.id !== studioBg3dSourceMaterialId(source)) throw new TypeError("공유 재질의 원본 식별자가 달라요.");
    const instanceNodeId = studioBg3dMaterialInstanceNodeId(entry.id);
    if (entry.id.startsWith("instance:") && (!instanceNodeId || entry.id !== studioBg3dImplicitMaterialId(source,
      { id: instanceNodeId, materialOverride: DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE }))) throw new TypeError("인스턴스 재질의 원본 식별자가 달라요.");
    const settings = normalizeMaterialOverride(entry.settings), uv = normalizeStudioBg3dMaterialUv(entry.uv);
    const image = entry.image === undefined ? undefined : normalizeStudioBg3dMaterialImage(entry.image);
    if (!settings || settings.surfaceMaterialId !== undefined || !jsonStructuresEqual(entry.settings, settings) || !uv || image === null) {
      throw new TypeError("재질 값 또는 이미지가 저장 범위를 벗어났어요.");
    }
    ids.add(entry.id);
    return { id: entry.id, source, settings, uv, ...(image ? { image } : {}) };
  });
  for (const node of nodes) for (const binding of node.materialSlots ?? []) {
    if (node.kind !== "model" || !ids.has(binding.materialId)) throw new TypeError("표면 연결이 없는 재질을 가리키고 있어요.");
  }
  return { version: 1, definitions };
}
