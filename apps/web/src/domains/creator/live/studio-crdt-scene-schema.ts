import { isStudioProceduralSvgReference } from "@toonstudio/contracts/studio-procedural-svg";
import { isStudioFramePolygonPoints, parseStudioEditableFrameSource } from "@toonstudio/contracts/studio-authoring-geometry";
import { isValidStudioCrdtTextLayoutProperty, STUDIO_CRDT_TEXT_LAYOUT_KEYS } from "@toonstudio/contracts/studio-authoring-reader";
import { STUDIO_CRDT_BG3D_IMAGE_KEYS, validateStudioCrdtBg3dImageReference } from "./studio-crdt-bg3d-image-reference";
import { parseStudioPsdSource } from "../export/studio-psd-source";
import { parseStudioBundleSourceCredit } from "@toonstudio/contracts/studio-bundle-source-credit";
import { isStudioCompositePath } from "@toonstudio/contracts/studio-composite-folder";
import {
  boundedString,
  cloneJsonObject,
  finiteRange,
  MAX_JSON_STRING_LENGTH,
  type StudioCrdtJsonObject,
  type StudioCrdtJsonValue,
} from "./studio-crdt-json-value";

import {
  STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS,
  isStudioFilterMaskReferenceProps,
} from "@/shared/lib/studio-filter-mask-surface-contract";
import {
  STUDIO_WORK_ASSET_BOOLEAN_EDIT_KEYS,
  STUDIO_WORK_ASSET_REFERENCE_EDIT_KEYS,
  STUDIO_WORK_ASSET_SCALAR_FILTER_RANGES,
  STUDIO_WORK_ASSET_STRUCTURED_EDIT_KEYS,
  STUDIO_WORK_ASSET_TYPES,
  parseStudioWorkAssetStructuredEditValue,
} from "@/shared/lib/studio-work-asset-contract";

export type { StudioCrdtJsonObject, StudioCrdtJsonValue } from "./studio-crdt-json-value";
export {
  STUDIO_CRDT_PAGE_MAX_BYTES,
  STUDIO_CRDT_PAGE_PAYLOAD_VERSION,
  STUDIO_CRDT_PAGE_PROPERTY_KEYS,
  validateStudioCrdtPagePayload,
  type StudioCrdtPagePayload,
} from "./studio-crdt-page-payload";

export const STUDIO_CRDT_SCENE_ELEMENT_PAYLOAD_VERSION = 1 as const;
export const STUDIO_CRDT_SCENE_ELEMENT_MAX_BYTES = 16 * 1024;
export const STUDIO_CRDT_LAYER_GROUP_PAYLOAD_VERSION = 1 as const;
export const STUDIO_CRDT_LAYER_GROUP_MAX_BYTES = 2 * 1024;

export const STUDIO_CRDT_PAYLOAD_SCENE_ELEMENT_TYPES = [
  "text",
  "bubble",
  "sticker",
  "frame",
  "focusLines",
  "speedLines",
] as const;

/**
 * `reference` keeps the deployed v1 topology envelope (`elementType` only) readable forever.
 * Server-admitted assets extend the same bounded envelope with placement/filter properties, but
 * legacy documents are never forced through that opt-in storage contract during hydration.
 */
export const STUDIO_CRDT_SCENE_ELEMENT_TYPES = [
  ...STUDIO_CRDT_PAYLOAD_SCENE_ELEMENT_TYPES,
  "reference",
] as const;

export type StudioCrdtPayloadSceneElementType =
  (typeof STUDIO_CRDT_PAYLOAD_SCENE_ELEMENT_TYPES)[number];
export type StudioCrdtSceneElementType = (typeof STUDIO_CRDT_SCENE_ELEMENT_TYPES)[number];

export interface StudioCrdtSceneElementPayload {
  version: typeof STUDIO_CRDT_SCENE_ELEMENT_PAYLOAD_VERSION;
  type: StudioCrdtSceneElementType;
  props: StudioCrdtJsonObject;
}

/**
 * Shared layer-folder metadata. `collapsed` deliberately does not belong to this envelope: it is
 * a per-artist navigator preference and must never make another collaborator's panel jump.
 */
export interface StudioCrdtLayerGroupPayload {
  version: typeof STUDIO_CRDT_LAYER_GROUP_PAYLOAD_VERSION;
  props: StudioCrdtJsonObject;
}

const MAX_COORDINATE = 10_000_000;
const MAX_ID_LENGTH = 160;
const TEXT_ENCODER = new TextEncoder();
const STUDIO_WORK_ASSET_TYPE_SET = new Set<string>(STUDIO_WORK_ASSET_TYPES);

function hasControlCharacter(value: string): boolean {
  return [...value].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 31 || (codePoint >= 127 && codePoint <= 159);
  });
}

function exactIdentifier(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_ID_LENGTH) return false;
  return !hasControlCharacter(value);
}

/** Collision-free page-scoped identity shared by the client document and server validator. */
export function studioCrdtLayerGroupKey(pageId: string, groupId: string): string {
  if (!exactIdentifier(pageId)) throw new Error("페이지 식별자가 올바르지 않아요.");
  if (groupId === "page-root") {
    throw new Error("page-root는 레이어 그룹 식별자로 사용할 수 없어요.");
  }
  if (!exactIdentifier(groupId)) {
    throw new Error("레이어 그룹 식별자가 올바르지 않아요.");
  }
  return `${pageId.length}:${pageId}${groupId.length}:${groupId}`;
}

const COMMON_SCENE_ELEMENT_KEYS = [
  "name", "hidden", "locked", "noClip", "frameClipId", "opacity", "blendMode", "lockAspect", "groupId",
  "clipBelow", "alphaLocked", "maskSrc", "maskEnabled", "layerRole", "layerColor",
  "emeresSourceId", "psdSource", "psdGroupId", "psdFolderPath", "psdRasterSourceId",
] as const;

export const STUDIO_CRDT_SCENE_ELEMENT_KEYS_BY_TYPE: Record<
  StudioCrdtSceneElementType,
  ReadonlySet<string>
> = {
  text: new Set([
    ...COMMON_SCENE_ELEMENT_KEYS,
    "text", "x", "y", "width", "fontSize", "fill", "rotation", "font", "stroke",
    "strokeWidth", "letterSpacing", "lineHeight", "vertical", "align", "fontStyle",
    "shadowColor", "shadowBlur", "shadowOffsetX", "shadowOffsetY", "shadowOpacity",
    "fillType", "gradientColorStart", "gradientColorEnd", "gradientDirection", "gradient",
    "textPath", "skewX", "skewY", "stickyNotePresetId", "stickyNoteFill",
    ...STUDIO_CRDT_TEXT_LAYOUT_KEYS,
    // 의도적 변경(2026-08-08): 루비(후리가나) 구간은 대사 요소(text·bubble)의 렌더·내보내기가
    // 이미 읽는 저작 상태다. 값 검증은 parseStudioCrdtRubySpans가 담당한다.
    "rubySpans",
  ]),
  bubble: new Set([
    ...COMMON_SCENE_ELEMENT_KEYS,
    "variant", "text", "x", "y", "width", "height", "fill", "textFill", "rotation",
    "tail", "tailDirection", "extraTails", "font", "fontSize", "lineHeight", "vertical",
    "align", "fontStyle", "tailXRatio", "tailHeight", "tailBase", "tailBend",
    "tailAnchorId", "tailAnchorPoint", "stroke", "strokeWidth", "strokeStyle", "gradient",
    "autoShrinkText", "autoShrinkMinFontSize", "starAmplitude", "starPoints", "shadowColor",
    "shadowBlur", "shadowOffsetX", "shadowOffsetY", "shadowOpacity", "customShapePoints",
    // 의도적 변경(2026-07-24): 말풍선 burst 스파이크 수(starPoints)·손그림 외곽선(outlineStyle) 동기화.
    "outlineStyle",
    // 의도적 변경(2026-08-08): 말풍선 루비(후리가나) — text 요소와 같은 검증 모양을 공유한다.
    "rubySpans",
  ]),
  sticker: new Set([
    ...COMMON_SCENE_ELEMENT_KEYS,
    "text", "x", "y", "fontSize", "rotation", "skewX", "skewY",
  ]),
  frame: new Set([
    ...COMMON_SCENE_ELEMENT_KEYS,
    "x", "y", "width", "height", "bg", "bgColor", "stroke", "strokeWidth", "dashStyle",
    "storyBeat", "aiProvenance", "points", "editableFrame", "bundleSourceCredit",
  ]),
  focusLines: new Set([
    ...COMMON_SCENE_ELEMENT_KEYS,
    "x", "y", "width", "height", "lineCount", "innerRadius", "outerRadius", "stroke",
    "strokeWidth", "noise", "rotation", "centerXRatio", "centerYRatio",
  ]),
  speedLines: new Set([
    ...COMMON_SCENE_ELEMENT_KEYS,
    "x", "y", "width", "height", "lineCount", "direction", "stroke", "strokeWidth",
    "noise", "rotation",
  ]),
  reference: new Set([
    "elementType",
    ...STUDIO_CRDT_BG3D_IMAGE_KEYS, "proceduralSvg",
    ...STUDIO_WORK_ASSET_REFERENCE_EDIT_KEYS,
    ...STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS,
  ]),
};

export const STUDIO_CRDT_REQUIRED_SCENE_ELEMENT_KEYS: Record<
  StudioCrdtSceneElementType,
  readonly string[]
> = {
  text: ["text", "x", "y", "width", "fontSize", "fill", "rotation"],
  bubble: ["variant", "text", "x", "y", "width", "height", "fill", "textFill", "rotation"],
  sticker: ["text", "x", "y", "fontSize", "rotation"],
  frame: ["x", "y", "width", "height"],
  focusLines: [
    "x", "y", "width", "height", "lineCount", "innerRadius", "outerRadius", "stroke",
    "strokeWidth", "noise", "rotation",
  ],
  speedLines: [
    "x", "y", "width", "height", "lineCount", "direction", "stroke", "strokeWidth",
    "rotation",
  ],
  reference: ["elementType"],
};

export const STUDIO_CRDT_LAYER_GROUP_PROPERTY_KEYS: ReadonlySet<string> = new Set([
  "name", "hidden", "locked", "compositePath",
]);

export function isStudioCrdtSceneElementType(
  value: unknown
): value is StudioCrdtSceneElementType {
  return typeof value === "string" &&
    (STUDIO_CRDT_SCENE_ELEMENT_TYPES as readonly string[]).includes(value);
}

export function isStudioCrdtPayloadSceneElementType(
  value: unknown
): value is StudioCrdtPayloadSceneElementType {
  return typeof value === "string" &&
    (STUDIO_CRDT_PAYLOAD_SCENE_ELEMENT_TYPES as readonly string[]).includes(value);
}

function isLegacyStudioCrdtReferenceType(value: unknown): value is string {
  return exactIdentifier(value) && value !== "draw" && !isStudioCrdtSceneElementType(value);
}

export function isStudioCrdtLegacyReferencePayload(
  payload: Pick<StudioCrdtSceneElementPayload, "type" | "props">
): boolean {
  return payload.type === "reference" &&
    Object.keys(payload.props).length === 1 &&
    isLegacyStudioCrdtReferenceType(payload.props.elementType);
}

function studioFilterMaskReferenceProps(
  props: StudioCrdtJsonObject
): StudioCrdtJsonObject {
  const candidate: StudioCrdtJsonObject = {};
  for (const key of STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS) {
    if (Object.hasOwn(props, key)) candidate[key] = props[key]!;
  }
  return candidate;
}

/**
 * Topology-preserving image reference carrying only local-body-safe auxiliary state. Visibility is
 * included because Shared Stage ownership is a derived overlay over this scalar; syncing `false`
 * never requires uploading or replacing the locally hydrated image/VRM body.
 */
export function isStudioCrdtImageAuxiliaryReferencePayload(
  payload: Pick<StudioCrdtSceneElementPayload, "type" | "props">
): boolean {
  if (payload.type !== "reference" || payload.props.elementType !== "image") return false;
  const keys = Object.keys(payload.props);
  if (
    keys.length <= 1 ||
    keys.some((key) => (
      key !== "elementType" &&
      key !== "hidden" &&
      key !== "frameClipId" &&
      !(STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS as readonly string[]).includes(key)
    ))
  ) {
    return false;
  }
  if (Object.hasOwn(payload.props, "hidden") && typeof payload.props.hidden !== "boolean") {
    return false;
  }
  if (Object.hasOwn(payload.props, "frameClipId") && !exactIdentifier(payload.props.frameClipId)) return false;
  const filterProps = studioFilterMaskReferenceProps(payload.props);
  return Object.keys(filterProps).length === 0 || isStudioFilterMaskReferenceProps(filterProps);
}

/**
 * References in this class must preserve their locally/project-hydrated source body. Admitted work
 * assets are deliberately excluded because their source is replaced by the stable work-asset URI.
 */
export function isStudioCrdtTopologyReferencePayload(
  payload: Pick<StudioCrdtSceneElementPayload, "type" | "props">
): boolean {
  return isStudioCrdtLegacyReferencePayload(payload) ||
    isStudioCrdtImageAuxiliaryReferencePayload(payload);
}

/**
 * 루비(후리가나) 구간의 실시간 동기화 봉투. 저작 경로(`studio-dialogue-ruby.ts`)는 요소당 64구간·
 * 읽기 80자로 스스로를 좁히지만, 이 스키마는 그보다 넉넉한 바깥 울타리만 친다 — 스키마가 저작보다
 * 엄격해지는 순간 그것이 곧 동기화 차단 배너가 되기 때문이다(이 상수들이 고치는 결함이 정확히 그것).
 */
export const STUDIO_CRDT_MAX_RUBY_SPANS = 256;
export const STUDIO_CRDT_MAX_RUBY_READING_LENGTH = 256;

const RUBY_SPAN_KEYS: ReadonlySet<string> = new Set(["start", "end", "ruby"]);

/**
 * 허용 목록 통과만으로는 안전하지 않다 — 렌더·내보내기 계층은 `rubySpans`를 그대로 신뢰하므로
 * 구조/개수/오프셋/읽기를 모두 좁힌 정규 사본만 되돌린다.
 *
 * 오프셋을 현재 `text` 길이로 검사하지 않는 것은 의도적이다: 루비를 단 뒤 본문을 줄이는 흔한 편집이
 * 곧바로 동기화 거절이 되면 안 되고, 레이아웃(`planDialogueRubyRuns`)이 이미 범위 밖 구간을 버린다.
 */
function rejectRubySpans(): never {
  throw new Error("장면 요소의 루비 구간이 올바르지 않아요.");
}

function parseStudioCrdtRubySpans(value: StudioCrdtJsonValue): StudioCrdtJsonValue {
  if (!Array.isArray(value) || value.length > STUDIO_CRDT_MAX_RUBY_SPANS) rejectRubySpans();
  return value.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) rejectRubySpans();
    const keys = Object.keys(entry);
    if (keys.length !== RUBY_SPAN_KEYS.size || keys.some((key) => !RUBY_SPAN_KEYS.has(key))) {
      rejectRubySpans();
    }
    const { start, end, ruby } = entry as Record<string, StudioCrdtJsonValue>;
    if (
      !Number.isInteger(start) || !Number.isInteger(end) ||
      (start as number) < 0 || (end as number) <= (start as number) ||
      (end as number) > MAX_JSON_STRING_LENGTH
    ) {
      rejectRubySpans();
    }
    if (
      !boundedString(ruby, STUDIO_CRDT_MAX_RUBY_READING_LENGTH) ||
      ruby.length === 0 || hasControlCharacter(ruby)
    ) {
      rejectRubySpans();
    }
    return { start, end, ruby } satisfies StudioCrdtJsonObject;
  });
}

export function validateStudioCrdtSceneElementPayload(
  payload: StudioCrdtSceneElementPayload
): StudioCrdtSceneElementPayload {
  if (
    payload.version !== STUDIO_CRDT_SCENE_ELEMENT_PAYLOAD_VERSION ||
    !isStudioCrdtSceneElementType(payload.type)
  ) {
    throw new Error("지원하지 않는 장면 요소 페이로드 버전이에요.");
  }
  const props = cloneJsonObject(payload.props);
  if ("bundleSourceCredit" in props && (payload.type !== "frame" && payload.type !== "reference" || !parseStudioBundleSourceCredit(props.bundleSourceCredit))) throw new Error("번들 배경 출처 기록이 올바르지 않아요.");
  const allowedKeys = STUDIO_CRDT_SCENE_ELEMENT_KEYS_BY_TYPE[payload.type];
  for (const key of Object.keys(props)) {
    if (!allowedKeys.has(key)) throw new Error(`${payload.type} 요소의 ${key} 속성은 동기화할 수 없어요.`);
    if (payload.type === "text" && !isValidStudioCrdtTextLayoutProperty(key, props[key])) {
      throw new Error(`글자 조판의 ${key} 값이 올바르지 않아요.`);
    }
  }
  for (const key of STUDIO_CRDT_REQUIRED_SCENE_ELEMENT_KEYS[payload.type]) {
    if (!(key in props)) throw new Error(`${payload.type} 요소의 ${key} 속성이 필요해요.`);
  }
  const topologyReference = isStudioCrdtTopologyReferencePayload({
    type: payload.type,
    props,
  });
  if (payload.type === "reference") {
    if (Object.hasOwn(props, "proceduralSvg")) {
      if (!isStudioProceduralSvgReference(props)) throw new Error("벡터 편집 원본 참조가 올바르지 않아요.");
    } else validateStudioCrdtBg3dImageReference(props);
    if (!isLegacyStudioCrdtReferenceType(props.elementType)) {
      throw new Error("참조 요소의 원본 타입이 올바르지 않아요.");
    }
    const hasFilterMaskReferenceState = STUDIO_FILTER_MASK_REFERENCE_EDIT_KEYS.some(
      (key) => Object.hasOwn(props, key)
    );
    if (
      hasFilterMaskReferenceState &&
      (
        props.elementType !== "image" ||
        !isStudioFilterMaskReferenceProps(studioFilterMaskReferenceProps(props))
      )
    ) {
      throw new Error("참조 요소의 필터 마스크 surface 상태가 올바르지 않아요.");
    }
    if (!topologyReference) {
      if (!STUDIO_WORK_ASSET_TYPE_SET.has(props.elementType as string)) {
        throw new Error("승인된 참조 요소 타입이 올바르지 않아요.");
      }
      for (const key of ["x", "y", "width", "height", "rotation"] as const) {
        if (!(key in props)) throw new Error(`reference 요소의 ${key} 속성이 필요해요.`);
      }
    }
  }
  for (const key of ["x", "y"] as const) {
    if (key in props) finiteRange(props[key], -MAX_COORDINATE, MAX_COORDINATE, key);
  }
  for (const key of ["width", "height", "fontSize", "strokeWidth"] as const) {
    if (key in props) finiteRange(props[key], 0, MAX_COORDINATE, key);
  }
  if (payload.type === "reference" && !topologyReference) {
    finiteRange(props.width, Number.MIN_VALUE, MAX_COORDINATE, "width");
    finiteRange(props.height, Number.MIN_VALUE, MAX_COORDINATE, "height");
  }
  for (const key of [
    "letterSpacing", "lineHeight", "shadowBlur", "shadowOffsetX", "shadowOffsetY",
    "shadowOpacity", "skewX", "skewY", "tailXRatio", "tailHeight", "tailBase", "tailBend",
    "autoShrinkMinFontSize", "starAmplitude", "starPoints", "lineCount", "innerRadius",
    "outerRadius", "noise", "centerXRatio", "centerYRatio",
  ] as const) {
    if (key in props) finiteRange(props[key], -MAX_COORDINATE, MAX_COORDINATE, key);
  }
  if ("rotation" in props) finiteRange(props.rotation, -1_000_000, 1_000_000, "rotation");
  if (payload.type === "reference" && !topologyReference) {
    finiteRange(props.rotation, -360_000, 360_000, "rotation");
  }
  if ("opacity" in props) finiteRange(props.opacity, 0, 1, "opacity");
  for (const key of [
    "hidden", "locked", "noClip", "lockAspect", "clipBelow", "alphaLocked", "maskEnabled",
    "vertical", "autoShrinkText", "filterMaskEnabled", ...STUDIO_WORK_ASSET_BOOLEAN_EDIT_KEYS,
  ] as const) {
    if (key in props && typeof props[key] !== "boolean") {
      throw new Error(`장면 요소의 ${key} 값이 올바르지 않아요.`);
    }
  }
  if (payload.type === "reference") {
    for (const [key, range] of Object.entries(STUDIO_WORK_ASSET_SCALAR_FILTER_RANGES)) {
      if (key in props) finiteRange(props[key], range.minimum, range.maximum, key);
    }
    for (const key of STUDIO_WORK_ASSET_STRUCTURED_EDIT_KEYS) {
      if (!(key in props)) continue;
      if (props.elementType !== "image") {
        throw new Error(`reference 요소의 ${key} 구조화 필터는 이미지에만 사용할 수 있어요.`);
      }
      try {
        props[key] = parseStudioWorkAssetStructuredEditValue(
          key,
          props[key]
        ) as StudioCrdtJsonValue;
      } catch {
        throw new Error(`reference 요소의 ${key} 구조화 필터가 올바르지 않아요.`);
      }
    }
  }
  if ("psdSource" in props && !parseStudioPsdSource(props.psdSource)) {
    throw new Error("장면 요소의 PSD 원본 참조가 올바르지 않아요.");
  }
  for (const key of ["psdGroupId", "psdRasterSourceId", "frameClipId"] as const) {
    if (key in props && !exactIdentifier(props[key])) throw new Error("PSD 레이어 연결 ID가 올바르지 않아요.");
  }
  if ("psdFolderPath" in props && (!Array.isArray(props.psdFolderPath) || props.psdFolderPath.length > 64
    || props.psdFolderPath.some((entry) => !entry || typeof entry !== "object" || Array.isArray(entry)
      || !exactIdentifier(entry.id) || !boundedString(entry.name, 512)
      || Object.keys(entry).some((key) => key !== "id" && key !== "name")))) {
    throw new Error("PSD 폴더 경로가 올바르지 않아요.");
  }
  if ("text" in props && !boundedString(props.text)) {
    throw new Error("장면 요소의 텍스트가 올바르지 않아요.");
  }
  if ("stickyNotePresetId" in props && !exactIdentifier(props.stickyNotePresetId)) {
    throw new Error("장면 요소의 스티키 노트 프리셋 ID가 올바르지 않아요.");
  }
  if ("rubySpans" in props) props.rubySpans = parseStudioCrdtRubySpans(props.rubySpans);
  for (const key of [
    "fill", "textFill", "stroke", "variant", "direction", "stickyNoteFill",
  ] as const) {
    if (key in props && !boundedString(props[key], 512)) {
      throw new Error(`장면 요소의 ${key} 값이 올바르지 않아요.`);
    }
  }
  const enumValues: Readonly<Record<string, readonly string[]>> = {
    align: ["left", "center", "right"],
    fontStyle: ["normal", "bold", "italic", "bold italic"],
    fillType: ["solid", "gradient"],
    gradientDirection: ["vertical", "horizontal"],
    tail: ["left", "right", "none"],
    tailDirection: ["bottom", "top", "left", "right"],
    dashStyle: ["solid", "dashed"],
    direction: ["horizontal", "vertical"],
  };
  for (const [key, values] of Object.entries(enumValues)) {
    if (key in props && !values.includes(props[key] as string)) {
      throw new Error(`장면 요소의 ${key} 값이 올바르지 않아요.`);
    }
  }
  if ("lineCount" in props && (!Number.isInteger(props.lineCount) || (props.lineCount as number) < 1)) {
    throw new Error("장면 효과선 개수가 올바르지 않아요.");
  }
  if ("editableFrame" in props && (payload.type !== "frame" || !parseStudioEditableFrameSource(props.editableFrame) || !isStudioFramePolygonPoints(props.points))) throw new Error("가변 컷 원본이 올바르지 않아요.");
  for (const key of ["points", "customShapePoints"] as const) {
    if (!(key in props)) continue;
    const values = props[key];
    if (!Array.isArray(values) || values.length % 2 !== 0 ||
      (key === "points" ? !isStudioFramePolygonPoints(values) : values.length < 6) ||
      values.some((value) => typeof value !== "number" || !Number.isFinite(value) ||
        Math.abs(value) > MAX_COORDINATE)) {
      throw new Error(`장면 요소의 ${key} 좌표가 올바르지 않아요.`);
    }
  }
  if (
    TEXT_ENCODER.encode(JSON.stringify({ version: payload.version, type: payload.type, props }))
      .byteLength > STUDIO_CRDT_SCENE_ELEMENT_MAX_BYTES
  ) {
    throw new Error("장면 요소가 실시간 동기화 16KiB 한도를 초과했어요.");
  }
  return { version: payload.version, type: payload.type, props };
}

export function validateStudioCrdtLayerGroupPayload(
  payload: StudioCrdtLayerGroupPayload
): StudioCrdtLayerGroupPayload {
  if (payload.version !== STUDIO_CRDT_LAYER_GROUP_PAYLOAD_VERSION) {
    throw new Error("지원하지 않는 레이어 그룹 페이로드 버전이에요.");
  }
  const props = cloneJsonObject(payload.props);
  for (const key of Object.keys(props)) {
    if (!STUDIO_CRDT_LAYER_GROUP_PROPERTY_KEYS.has(key)) {
      throw new Error(`레이어 그룹의 ${key} 속성은 동기화할 수 없어요.`);
    }
  }
  if (
    !boundedString(props.name, 512) || props.name.length === 0 ||
    hasControlCharacter(props.name)
  ) {
    throw new Error("레이어 그룹 이름이 올바르지 않아요.");
  }
  for (const key of ["hidden", "locked"] as const) {
    if (key in props && typeof props[key] !== "boolean") {
      throw new Error(`레이어 그룹의 ${key} 값이 올바르지 않아요.`);
    }
  }
  if ("compositePath" in props && !isStudioCompositePath(props.compositePath)) {
    throw new Error("레이어 그룹의 합성 폴더가 올바르지 않아요.");
  }
  if (
    TEXT_ENCODER.encode(JSON.stringify({ version: payload.version, props })).byteLength >
    STUDIO_CRDT_LAYER_GROUP_MAX_BYTES
  ) {
    throw new Error("레이어 그룹 정보가 실시간 동기화 2KiB 한도를 초과했어요.");
  }
  return { version: payload.version, props };
}
