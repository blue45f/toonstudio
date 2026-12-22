import { isStudioCanvasWidth, isStudioFramePolygonPoints, parseStudioEditableFrameSource, STUDIO_AUTHORING_GEOMETRY_CAPABILITY } from "./studio-authoring-geometry";
import { STUDIO_COMPOSITE_FOLDER_CAPABILITY } from "./studio-composite-folder";
import { parseStudioProceduralSvgSource, parseStudioProceduralSvgRenderUri, STUDIO_PROCEDURAL_SVG_CAPABILITY } from "./studio-procedural-svg";

export const STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY = "studio-crdt-text-layout-v1";
export const STUDIO_AUTHORING_READER_CAPABILITIES = [
  STUDIO_PROCEDURAL_SVG_CAPABILITY, STUDIO_AUTHORING_GEOMETRY_CAPABILITY, STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY, STUDIO_COMPOSITE_FOLDER_CAPABILITY,
] as const;

const isBoolean = (value: unknown) => typeof value === "boolean";
const isLayoutNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 10_000_000;
const textLayoutValidators = {
  wrapInBox: isBoolean,
  flowInsideCircle: isBoolean,
  flowInsideTriangle: isBoolean,
  flowEllipseHeight: isLayoutNumber,
  flowShapeId: (value: unknown) => typeof value === "string" && value.length <= 160 && !value.includes("\0"),
  baselineShift: isLayoutNumber,
  dominantBaseline: (value: unknown) => value === "alphabetic" || value === "central" || value === "hanging" || value === "ideographic",
  alignmentBaseline: (value: unknown) => value === "alphabetic" || value === "central" || value === "hanging",
};
export const STUDIO_CRDT_TEXT_LAYOUT_KEYS = Object.keys(textLayoutValidators);

/** 조판 필드만 검사한다. 다른 속성의 허용 여부와 검증은 호출자가 담당한다. */
export function isValidStudioCrdtTextLayoutProperty(key: string, value: unknown): boolean {
  return !Object.hasOwn(textLayoutValidators, key) || textLayoutValidators[key as keyof typeof textLayoutValidators](value);
}

export function isStudioCrdtTextLayoutRecordKey(key: string | null): boolean {
  const property = key?.match(/^(?:base|prop|unset):(.+)$/u)?.[1];
  return property !== undefined && Object.hasOwn(textLayoutValidators, property);
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
/** 최소 reader 판정이며 유효성 검증은 저장 admission이 담당한다. 손상된 새 필드도 구 reader로 보내지 않는다. */
export function studioAuthoringDocumentReaders(value: unknown): string[] {
  const required = new Set<string>(), pending: unknown[] = [value], seen = new WeakSet<object>();
  while (pending.length) {
    const current = pending.pop();
    if (current === null || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    if (record(current)) {
      if (current.type === "image" && Object.hasOwn(current, "proceduralSvg")) required.add(STUDIO_PROCEDURAL_SVG_CAPABILITY);
      if ((Array.isArray(current.elements) && Object.hasOwn(current, "canvasW"))
        || (current.type === "frame" && (Object.hasOwn(current, "editableFrame")
          || (Array.isArray(current.points) && current.points.length !== 8)))) required.add(STUDIO_AUTHORING_GEOMETRY_CAPABILITY);
      if (Object.hasOwn(current, "compositePath")) required.add(STUDIO_COMPOSITE_FOLDER_CAPABILITY);
    }
    pending.push(...Object.values(current));
  }
  return STUDIO_AUTHORING_READER_CAPABILITIES.filter((capability) => required.has(capability));
}
interface AuthoringCrdtDocument {
  readonly share: ReadonlyMap<string, unknown>;
  getMap(name: string): Iterable<[string, unknown]>;
  readonly store: { readonly pendingStructs: { readonly update: Uint8Array } | null };
}
export type StudioAuthoringPendingDecoder = (update: Uint8Array) => readonly { readonly key: string | null; readonly values: readonly unknown[] }[];
/** tombstone와 losing 후보도 이력이 참조하므로 reader 요구를 유지한다. */
export function studioAuthoringCrdtReaders(doc: AuthoringCrdtDocument, decodePending?: StudioAuthoringPendingDecoder): string[] {
  const required = new Set<string>();
  const inspect = (key: string | null, value: unknown) => {
    if (isStudioCrdtTextLayoutRecordKey(key)) required.add(STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY);
    if (key === "base:proceduralSvg" || key === "prop:proceduralSvg") required.add(STUDIO_PROCEDURAL_SVG_CAPABILITY);
    if (["base:canvasW", "prop:canvasW", "base:editableFrame", "prop:editableFrame"].includes(key ?? "")
      || ((key === "base:points" || key === "prop:points") && Array.isArray(value) && value.length !== 8)) required.add(STUDIO_AUTHORING_GEOMETRY_CAPABILITY);
    if (key === "base:compositePath" || key === "prop:compositePath") required.add(STUDIO_COMPOSITE_FOLDER_CAPABILITY);
    if (key === null && record(value) && value.generatorVersion === 1
      && ["bubble", "merged-bubble", "character"].includes(String(value.kind))) required.add(STUDIO_PROCEDURAL_SVG_CAPABILITY);
  };
  for (const name of doc.share.keys()) {
    if (!name.startsWith("studio-page:") && !name.startsWith("scene-element:") && !name.startsWith("layer-group:")) continue;
    for (const [key, value] of doc.getMap(name)) inspect(key, value);
  }
  if (doc.store.pendingStructs && decodePending) {
    for (const item of decodePending(doc.store.pendingStructs.update)) for (const value of item.values) inspect(item.key, value);
  }
  return STUDIO_AUTHORING_READER_CAPABILITIES.filter((capability) => required.has(capability));
}

function equivalentJson(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) return Array.isArray(left) && Array.isArray(right)
    && left.length === right.length && left.every((value, index) => equivalentJson(value, right[index]));
  if (!record(left) || !record(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((key) => Object.hasOwn(right, key) && equivalentJson(left[key], right[key]));
}
/** 새 편집 필드만 검사해 이전 원고의 저장 계약과 좌표는 그대로 유지한다. */
export function assertStudioAuthoringDocument(value: unknown): void {
  const pending: unknown[] = [value], seen = new WeakSet<object>();
  while (pending.length) {
    const current = pending.pop();
    if (current === null || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    if (record(current)) {
      if (Array.isArray(current.elements) && Object.hasOwn(current, "canvasW") && !isStudioCanvasWidth(current.canvasW)) {
        throw new Error("대지 너비가 저장 범위를 벗어났어요.");
      }
      if (current.type === "image") {
        const hasSource = Object.hasOwn(current, "proceduralSvg");
        const usesSource = typeof current.src === "string" && current.src.startsWith("procedural-svg:");
        if (hasSource || usesSource) {
          const source = parseStudioProceduralSvgSource(current.proceduralSvg);
          const rendered = parseStudioProceduralSvgRenderUri(current.src);
          if (!source || !rendered || !equivalentJson(source, rendered)) throw new Error("벡터 표시 주소와 편집 원본이 일치하지 않아요.");
          if (Object.hasOwn(current, "bg3dLtBundleReference") || Object.hasOwn(current, "workAsset")) {
            throw new Error("벡터 편집 원본과 다른 소재 정본을 함께 기록할 수 없어요.");
          }
        }
      }
      if (current.type === "frame" && Object.hasOwn(current, "editableFrame")
        && (!parseStudioEditableFrameSource(current.editableFrame) || !isStudioFramePolygonPoints(current.points))) {
        throw new Error("다각형 컷의 편집 원본 또는 경로가 손상됐어요.");
      }
      if (current.type === "frame" && Array.isArray(current.points) && current.points.length !== 8
        && !isStudioFramePolygonPoints(current.points)) throw new Error("다각형 컷의 좌표가 저장 범위를 벗어났어요.");
    }
    pending.push(...Object.values(current));
  }
}
