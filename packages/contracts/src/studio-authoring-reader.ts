import { isStudioCanvasWidth, isStudioFramePolygonPoints, parseStudioEditableFrameSource, STUDIO_AUTHORING_GEOMETRY_CAPABILITY } from "./studio-authoring-geometry";
import { STUDIO_COMPOSITE_FOLDER_CAPABILITY } from "./studio-composite-folder";
import { STUDIO_CRDT_LETTERING_CAPABILITY, STUDIO_CRDT_LETTERING_KEYS, STUDIO_CRDT_TEXT_BOX_CAPABILITY, STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY, studioCrdtLetteringReader } from "./studio-crdt-lettering";
import { isStudioPrintFrames } from "./studio-print-frame";
import { parseStudioProceduralSvgSource, parseStudioProceduralSvgRenderUri, STUDIO_PROCEDURAL_SVG_CAPABILITY } from "./studio-procedural-svg";
import { STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY, hasStudioPublicDraftProjection } from "./studio-public-draft-reader";

export const STUDIO_PRINT_GUIDE_CAPABILITY = "print-guide.v1";
/** 공유 기록에 적힌 페이지 색보정을 읽는 편집기가 알리는 기능 이름. */
export const STUDIO_CRDT_PAGE_GRADE_CAPABILITY = "studio-crdt-page-grade-v1";
export const STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY = "studio-crdt-stroke-fill-rule-v1";

/** 편집기가 알리고 서버가 확인하는 읽기 기능. 서버가 이 순서로 방송할 방을 고르므로 새 기능은 끝에 적는다. */
export const STUDIO_AUTHORING_READER_CAPABILITIES = [
  STUDIO_PROCEDURAL_SVG_CAPABILITY, STUDIO_AUTHORING_GEOMETRY_CAPABILITY, STUDIO_CRDT_TEXT_LAYOUT_CAPABILITY, STUDIO_COMPOSITE_FOLDER_CAPABILITY,
  STUDIO_CRDT_LETTERING_CAPABILITY, STUDIO_CRDT_TEXT_BOX_CAPABILITY,
  STUDIO_PRINT_GUIDE_CAPABILITY, STUDIO_CRDT_PAGE_GRADE_CAPABILITY, STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY, STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY,
] as const;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function ellipseRulers(value: unknown): Record<string, unknown>[] {
  if (!record(value) || !record(value.advanced) || !Array.isArray(value.advanced.rulers)) return [];
  return value.advanced.rulers.filter((ruler): ruler is Record<string, unknown> =>
    record(ruler) && ruler.type === "concentric" && ruler.ellipse !== undefined);
}
export function studioDrawingAssistRequiresPrintGuide(value: unknown): boolean {
  return ellipseRulers(value).length > 0;
}
function hasPrintGuide(page: Record<string, unknown>): boolean {
  return page.printFrames !== undefined || studioDrawingAssistRequiresPrintGuide(page.drawingAssist);
}
function validEllipse(value: unknown): boolean {
  return record(value) && Object.keys(value).length === 2 && Object.hasOwn(value, "ratio") && Object.hasOwn(value, "angleDeg")
    && typeof value.ratio === "number" && value.ratio >= 0.01 && value.ratio < 1
    && typeof value.angleDeg === "number" && value.angleDeg >= 0 && value.angleDeg < 180;
}
/** 이어서 살필 값. 획 하나의 좌표가 수십만 개일 수 있어 한꺼번에 인수로 펼치지 않는다. */
function pushObjects(pending: unknown[], value: object): void {
  for (const entry of Object.values(value)) if (typeof entry === "object" && entry !== null) pending.push(entry);
}
/** 최소 reader 판정이며 유효성 검증은 저장 admission이 담당한다. 손상된 새 필드도 구 reader로 보내지 않는다. */
export function studioAuthoringDocumentReaders(value: unknown): string[] {
  const required = new Set<string>(), pending: unknown[] = [value], seen = new WeakSet<object>();
  if (hasStudioPublicDraftProjection(value)) required.add(STUDIO_PUBLIC_DRAFT_PROJECTION_CAPABILITY);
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
      // REST snapshots can precede CRDT hydration. Protect text-box fields before they enter a live document.
      if ((current.type === "text" || current.type === "bubble") && STUDIO_CRDT_LETTERING_KEYS[current.type].some(
        (key) => Object.hasOwn(current, key) && studioCrdtLetteringReader(`prop:${key}`) === STUDIO_CRDT_TEXT_BOX_CAPABILITY,
      )) required.add(STUDIO_CRDT_TEXT_BOX_CAPABILITY);
      if (Array.isArray(current.elements) && hasPrintGuide(current)) required.add(STUDIO_PRINT_GUIDE_CAPABILITY);
      // 구 편집기는 저장본을 그리지만 공유 획을 읽거나 보내는 중 evenodd가 사라진다.
      if (current.type === "draw" && current.fillRule === "evenodd") required.add(STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY);
    }
    pushObjects(pending, current);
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
    const lettering = studioCrdtLetteringReader(key);
    if (lettering !== null) required.add(lettering);
    if (key === "base:proceduralSvg" || key === "prop:proceduralSvg") required.add(STUDIO_PROCEDURAL_SVG_CAPABILITY);
    if (["base:canvasW", "prop:canvasW", "base:editableFrame", "prop:editableFrame"].includes(key ?? "")
      || ((key === "base:points" || key === "prop:points") && Array.isArray(value) && value.length !== 8)) required.add(STUDIO_AUTHORING_GEOMETRY_CAPABILITY);
    if (key === "base:compositePath" || key === "prop:compositePath" || key === "unset:compositePath") required.add(STUDIO_COMPOSITE_FOLDER_CAPABILITY);
    if (key === "base:printFrames" || key === "prop:printFrames" || key === "unset:printFrames"
      || ((key === "base:drawingAssist" || key === "prop:drawingAssist" || key === null) && studioDrawingAssistRequiresPrintGuide(value))
      || (key === null && isStudioPrintFrames(value))) required.add(STUDIO_PRINT_GUIDE_CAPABILITY);
    // 옛 편집기는 공유 기록에 모르는 칸이 있으면 그 페이지를 통째로 읽지 못한다. 저장본의 색보정은 원래 읽으므로 저장본에는 요구하지 않는다.
    if (key === "base:grade" || key === "prop:grade" || key === "unset:grade") required.add(STUDIO_CRDT_PAGE_GRADE_CAPABILITY);
    // 인과가 풀리지 않은 증분은 부모 key를 생략할 수 있다. 실제 획 검사에서 다시 판정한다.
    if (key === "fillRule" || (key === null && value === "evenodd")) required.add(STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY);
    if (key === null && record(value) && value.generatorVersion === 1
      && ["bubble", "merged-bubble", "character"].includes(String(value.kind))) required.add(STUDIO_PROCEDURAL_SVG_CAPABILITY);
  };
  for (const name of doc.share.keys()) {
    if (!name.startsWith("studio-page:") && !name.startsWith("scene-element:") && !name.startsWith("layer-group:")) continue;
    for (const [key, value] of doc.getMap(name)) inspect(key, value);
  }
  if (doc.share.has("strokes")) {
    for (const [, stroke] of doc.getMap("strokes")) {
      if (record(stroke) && typeof stroke.has === "function" && stroke.has("fillRule")) {
        required.add(STUDIO_CRDT_STROKE_FILL_RULE_CAPABILITY);
        break;
      }
    }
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
      if (Array.isArray(current.elements)) {
        if (current.printFrames !== undefined && !isStudioPrintFrames(current.printFrames)) throw new Error("페이지 재단선이 손상되었거나 허용 범위를 벗어났어요.");
        if (ellipseRulers(current.drawingAssist).some((ruler) => !validEllipse(ruler.ellipse))) throw new Error("타원 자가 올바르지 않아요.");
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
    pushObjects(pending, current);
  }
}
