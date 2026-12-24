import { isStudioCompositePath } from "@toonstudio/contracts/studio-composite-folder";
import { STUDIO_CRDT_OPTIONAL_PAGE_PROPERTIES, STUDIO_CRDT_REQUIRED_PAGE_PROPERTIES } from "@toonstudio/contracts/studio-crdt-authoring/page-properties";
import { isStudioPrintFrames } from "@toonstudio/contracts/studio-print-frame";
import { isBoundedStudioCrdtId } from "./studio-crdt-identifiers";
import {
  STUDIO_CRDT_LAYER_GROUP_ROOT_PREFIX,
  STUDIO_CRDT_MAX_COORDINATE,
  STUDIO_CRDT_PAGE_PAYLOAD_MAX_BYTES,
  boundedExactText,
  boundedString,
  encodedJsonByteLength,
  finiteNumberInRange,
  hasOnlyJsonKeys,
  isExactJsonObject,
} from "./studio-crdt-root-schema-primitives";

export const STUDIO_CRDT_PAGE_KEYS: ReadonlySet<string> = new Set([...STUDIO_CRDT_REQUIRED_PAGE_PROPERTIES, ...STUDIO_CRDT_OPTIONAL_PAGE_PROPERTIES]);

const STUDIO_CRDT_LAYER_GROUP_VALIDATORS = new Map<string, (value: unknown) => boolean>([
  ["name", (value) => boundedExactText(value, 512)],
  ["hidden", (value) => typeof value === "boolean"],
  ["locked", (value) => typeof value === "boolean"],
  ["compositePath", isStudioCompositePath],
]);
export const STUDIO_CRDT_LAYER_GROUP_KEYS: ReadonlySet<string> = new Set(STUDIO_CRDT_LAYER_GROUP_VALIDATORS.keys());

/** 그룹의 칸에 적을 수 있는 값인지. 모르는 칸은 `readReservedProperties`가 거절하므로 여기서는 가리지 않는다. */
export function isValidStudioCrdtLayerGroupProperty(property: string, value: unknown): boolean {
  return STUDIO_CRDT_LAYER_GROUP_VALIDATORS.get(property)?.(value) ?? true;
}

export interface StudioCrdtLayerGroupIdentity {
  key: string;
  pageId: string;
  groupId: string;
}

const STUDIO_CRDT_DRAWING_ASSIST_LEGACY_VERSION = 1;
const STUDIO_CRDT_DRAWING_ASSIST_VERSION = 2;
const STUDIO_CRDT_DRAWING_ASSIST_MAX_VANISHING_POINTS = 3;
const STUDIO_CRDT_DRAWING_ASSIST_ANGLE_MIN_DEG = 1;
const STUDIO_CRDT_DRAWING_ASSIST_ANGLE_MAX_DEG = 89;
const STUDIO_CRDT_DRAWING_ASSIST_CELL_SIZE_MIN = 8;
const STUDIO_CRDT_DRAWING_ASSIST_CELL_SIZE_MAX = 200;
const STUDIO_CRDT_ADVANCED_RULER_VERSION = 1;
const STUDIO_CRDT_ADVANCED_RULER_MAX_COUNT = 12;
const STUDIO_CRDT_ADVANCED_RULER_MAX_BYTES = 6 * 1_024;
const STUDIO_CRDT_ADVANCED_RULER_MAX_NAME_LENGTH = 80;
const STUDIO_CRDT_ADVANCED_RULER_MAX_OFFSET = 1_000_000;
const STUDIO_CRDT_ADVANCED_RULER_MIN_CONTROL_POLYGON_LENGTH = 1e-6;

const STUDIO_CRDT_PAPER_GRAIN_KINDS = new Set([
  "hot-press",
  "cold-press",
  "rough",
  "bristol",
  "washi",
  "kraft",
  "canvas",
  "charcoal",
  "newsprint",
  "pastel-board",
  "cotton-rag",
  "watercolor-block",
  "linen-canvas",
  "marker-pad",
  "manga-paper",
  "toned-tan",
  "toned-gray",
  "sanded-pastel",
  "rice-paper",
  "mulberry",
  "vellum",
]);
const STUDIO_CRDT_PAPER_SURFACE_KEYS = new Set(["kind", "seed"]);
const STUDIO_CRDT_PAPER_SURFACE_MAX_SEED = 0xffff_ffff;

function isValidStudioCrdtPaperSurface(value: unknown): boolean {
  if (!isExactJsonObject(value, STUDIO_CRDT_PAPER_SURFACE_KEYS)) return false;
  return typeof value.kind === "string" &&
    STUDIO_CRDT_PAPER_GRAIN_KINDS.has(value.kind) &&
    typeof value.seed === "number" &&
    Number.isInteger(value.seed) &&
    value.seed >= 0 &&
    value.seed <= STUDIO_CRDT_PAPER_SURFACE_MAX_SEED;
}

const STUDIO_CRDT_DRAWING_ASSIST_LEGACY_KEYS = new Set([
  "version",
  "perspective",
  "isometric",
]);
const STUDIO_CRDT_DRAWING_ASSIST_KEYS = new Set([
  "version",
  "perspective",
  "isometric",
  "advanced",
]);
const STUDIO_CRDT_PERSPECTIVE_ASSIST_KEYS_LEGACY = new Set(["active", "points"]);
/** Canonical: independent eye-level horizon + optional VP horizon lock (CSP-class). */
const STUDIO_CRDT_PERSPECTIVE_ASSIST_KEYS = new Set([
  "active",
  "points",
  "eyeLevelY",
  "lockHorizon",
]);
const STUDIO_CRDT_VANISHING_POINT_KEYS = new Set(["id", "x", "y"]);
const STUDIO_CRDT_ISOMETRIC_ASSIST_KEYS = new Set([
  "active",
  "angleDeg",
  "cellSize",
  "originX",
  "originY",
]);
const STUDIO_CRDT_ADVANCED_RULER_KEYS = new Set([
  "version",
  "rulers",
  "activeSnapRulerId",
  "selectedRulerId",
]);
const STUDIO_CRDT_ADVANCED_RULER_SCOPE_KEYS = new Set(["kind", "groupId"]);
const STUDIO_CRDT_ADVANCED_RULER_POINT_KEYS = new Set(["x", "y"]);
const STUDIO_CRDT_CONCENTRIC_ELLIPSE_KEYS = new Set(["ratio", "angleDeg"]);
const STUDIO_CRDT_ADVANCED_RULER_BASE_KEYS = ["id", "type", "name", "enabled", "visible", "scope"];

type StudioCrdtFieldValidators = Readonly<Record<string, (value: unknown) => boolean>>;

function isValidStudioCrdtAdvancedRulerScope(value: unknown): boolean {
  if (!isExactJsonObject(value, STUDIO_CRDT_ADVANCED_RULER_SCOPE_KEYS)) return false;
  return (value.kind === "page" && value.groupId === null) ||
    (value.kind === "group" && isBoundedStudioCrdtId(value.groupId));
}

const isStudioCrdtCoordinate = (value: unknown): boolean =>
  finiteNumberInRange(value, -STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_MAX_COORDINATE);
/** 선의 방향. 180도는 0도와 같으므로 적지 않는다. */
const isStudioCrdtLineAngle = (value: unknown): boolean => finiteNumberInRange(value, 0, 180) && value !== 180;
const isStudioCrdtGuideSpacing = (value: unknown): boolean => finiteNumberInRange(value, 16, 512);
const isOneOf = (...allowed: readonly string[]) => (value: unknown): boolean =>
  typeof value === "string" && allowed.includes(value);

function isStudioCrdtPoint(value: unknown): value is { x: number; y: number } {
  return isExactJsonObject(value, STUDIO_CRDT_ADVANCED_RULER_POINT_KEYS) &&
    isStudioCrdtCoordinate(value.x) && isStudioCrdtCoordinate(value.y);
}

/** 원은 이 값 없이 적으므로 비율 1은 받지 않는다. */
function isStudioCrdtConcentricEllipse(value: unknown): boolean {
  return isExactJsonObject(value, STUDIO_CRDT_CONCENTRIC_ELLIPSE_KEYS) &&
    finiteNumberInRange(value.ratio, 0.01, 1) && value.ratio !== 1 && isStudioCrdtLineAngle(value.angleDeg);
}

/** 자의 종류마다 공통 칸 말고 더 적는 칸. 웹의 `advanced-ruler-document.ts`가 받는 것과 같다. */
const STUDIO_CRDT_ADVANCED_RULER_FIELDS: ReadonlyMap<unknown, StudioCrdtFieldValidators> = new Map<unknown, StudioCrdtFieldValidators>([
  ["curve", {
    snapMode: isOneOf("through-start", "on-curve", "fixed", "arc"),
    fixedOffset: (value: unknown) =>
      finiteNumberInRange(value, -STUDIO_CRDT_ADVANCED_RULER_MAX_OFFSET, STUDIO_CRDT_ADVANCED_RULER_MAX_OFFSET),
    p0: isStudioCrdtPoint, p1: isStudioCrdtPoint, p2: isStudioCrdtPoint, p3: isStudioCrdtPoint,
  }],
  ["fisheye", {
    guideFamily: isOneOf("auto", "radial", "spherical"),
    centerX: isStudioCrdtCoordinate,
    centerY: isStudioCrdtCoordinate,
    radius: (value: unknown) => finiteNumberInRange(value, 8, STUDIO_CRDT_MAX_COORDINATE),
    rotationDeg: (value: unknown) => finiteNumberInRange(value, 0, 360) && value !== 360,
    fovDeg: (value: unknown) => finiteNumberInRange(value, 30, 220),
    strength: (value: unknown) => finiteNumberInRange(value, 0.25, 4),
    outsidePolicy: isOneOf("reject", "clamp", "passthrough"),
  }],
  ["parallel", {
    angleDeg: isStudioCrdtLineAngle,
    originX: isStudioCrdtCoordinate,
    originY: isStudioCrdtCoordinate,
    guideSpacing: isStudioCrdtGuideSpacing,
  }],
  ["concentric", { centerX: isStudioCrdtCoordinate, centerY: isStudioCrdtCoordinate, guideSpacing: isStudioCrdtGuideSpacing }],
  ["radial", { centerX: isStudioCrdtCoordinate, centerY: isStudioCrdtCoordinate }],
]);

/** 조종점이 모두 한자리에 모이면 방향이 없어 붙일 수 없다. */
function hasStudioCrdtCurveLength({ p0, p1, p2, p3 }: Record<string, unknown>): boolean {
  if (![p0, p1, p2, p3].every(isStudioCrdtPoint)) return false;
  const points = [p0, p1, p2, p3].filter(isStudioCrdtPoint);
  const length = points.slice(1).reduce((sum, point, index) => {
    const before = points[index];
    return before ? sum + Math.hypot(point.x - before.x, point.y - before.y) : sum;
  }, 0);
  return length >= STUDIO_CRDT_ADVANCED_RULER_MIN_CONTROL_POLYGON_LENGTH;
}

function isValidStudioCrdtAdvancedRuler(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const { type } = value as Record<string, unknown>;
  const fields = STUDIO_CRDT_ADVANCED_RULER_FIELDS.get(type);
  if (!fields) return false;
  const isEllipse = type === "concentric" && Object.hasOwn(value, "ellipse");
  const keys = new Set([...STUDIO_CRDT_ADVANCED_RULER_BASE_KEYS, ...Object.keys(fields), ...(isEllipse ? ["ellipse"] : [])]);
  return isExactJsonObject(value, keys) &&
    isBoundedStudioCrdtId(value.id) &&
    boundedExactText(value.name, STUDIO_CRDT_ADVANCED_RULER_MAX_NAME_LENGTH) &&
    typeof value.enabled === "boolean" &&
    typeof value.visible === "boolean" &&
    isValidStudioCrdtAdvancedRulerScope(value.scope) &&
    Object.entries(fields).every(([key, isValid]) => isValid(value[key])) &&
    (!isEllipse || isStudioCrdtConcentricEllipse(value.ellipse)) &&
    (type !== "curve" || hasStudioCrdtCurveLength(value));
}

function isValidStudioCrdtAdvancedRulerDocument(value: unknown): value is Record<string, unknown> {
  if (
    !isExactJsonObject(value, STUDIO_CRDT_ADVANCED_RULER_KEYS) ||
    value.version !== STUDIO_CRDT_ADVANCED_RULER_VERSION ||
    !Array.isArray(value.rulers) ||
    value.rulers.length > STUDIO_CRDT_ADVANCED_RULER_MAX_COUNT
  ) {
    return false;
  }
  const ids = new Set<string>();
  const enabledIds = new Set<string>();
  for (const ruler of value.rulers) {
    if (!isValidStudioCrdtAdvancedRuler(ruler) || ids.has(ruler.id as string)) return false;
    ids.add(ruler.id as string);
    if (ruler.enabled === true) enabledIds.add(ruler.id as string);
  }
  if (
    value.activeSnapRulerId !== null &&
    (!isBoundedStudioCrdtId(value.activeSnapRulerId) ||
      !enabledIds.has(value.activeSnapRulerId))
  ) {
    return false;
  }
  if (
    value.selectedRulerId !== null &&
    (!isBoundedStudioCrdtId(value.selectedRulerId) || !ids.has(value.selectedRulerId))
  ) {
    return false;
  }
  const byteLength = encodedJsonByteLength(value);
  return byteLength !== null && byteLength <= STUDIO_CRDT_ADVANCED_RULER_MAX_BYTES;
}

function isValidStudioCrdtDrawingAssist(value: unknown): boolean {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const version = (value as Record<string, unknown>).version;
  const expectedKeys = version === STUDIO_CRDT_DRAWING_ASSIST_LEGACY_VERSION
    ? STUDIO_CRDT_DRAWING_ASSIST_LEGACY_KEYS
    : version === STUDIO_CRDT_DRAWING_ASSIST_VERSION
      ? STUDIO_CRDT_DRAWING_ASSIST_KEYS
      : null;
  if (!expectedKeys || !isExactJsonObject(value, expectedKeys)) return false;
  const { perspective, isometric } = value;
  const perspectiveKeysOk = isExactJsonObject(perspective, STUDIO_CRDT_PERSPECTIVE_ASSIST_KEYS)
    || isExactJsonObject(perspective, STUDIO_CRDT_PERSPECTIVE_ASSIST_KEYS_LEGACY);
  if (
    !perspectiveKeysOk ||
    !isExactJsonObject(isometric, STUDIO_CRDT_ISOMETRIC_ASSIST_KEYS) ||
    typeof perspective.active !== "boolean" ||
    typeof isometric.active !== "boolean" ||
    (perspective.active && isometric.active) ||
    !Array.isArray(perspective.points) ||
    perspective.points.length > STUDIO_CRDT_DRAWING_ASSIST_MAX_VANISHING_POINTS ||
    !finiteNumberInRange(
      isometric.angleDeg,
      STUDIO_CRDT_DRAWING_ASSIST_ANGLE_MIN_DEG,
      STUDIO_CRDT_DRAWING_ASSIST_ANGLE_MAX_DEG
    ) ||
    !finiteNumberInRange(
      isometric.cellSize,
      STUDIO_CRDT_DRAWING_ASSIST_CELL_SIZE_MIN,
      STUDIO_CRDT_DRAWING_ASSIST_CELL_SIZE_MAX
    ) ||
    !finiteNumberInRange(
      isometric.originX,
      -STUDIO_CRDT_MAX_COORDINATE,
      STUDIO_CRDT_MAX_COORDINATE
    ) ||
    !finiteNumberInRange(
      isometric.originY,
      -STUDIO_CRDT_MAX_COORDINATE,
      STUDIO_CRDT_MAX_COORDINATE
    )
  ) {
    return false;
  }
  if (Object.prototype.hasOwnProperty.call(perspective, "eyeLevelY")) {
    const eyeLevelY = (perspective as { eyeLevelY: unknown }).eyeLevelY;
    if (
      eyeLevelY !== null
      && !finiteNumberInRange(eyeLevelY, -STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_MAX_COORDINATE)
    ) {
      return false;
    }
  }
  if (Object.prototype.hasOwnProperty.call(perspective, "lockHorizon")) {
    if (typeof (perspective as { lockHorizon: unknown }).lockHorizon !== "boolean") {
      return false;
    }
  }

  const pointIds = new Set<string>();
  for (const point of perspective.points) {
    if (
      !isExactJsonObject(point, STUDIO_CRDT_VANISHING_POINT_KEYS) ||
      !isBoundedStudioCrdtId(point.id) ||
      pointIds.has(point.id) ||
      !finiteNumberInRange(point.x, -STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_MAX_COORDINATE) ||
      !finiteNumberInRange(point.y, -STUDIO_CRDT_MAX_COORDINATE, STUDIO_CRDT_MAX_COORDINATE)
    ) {
      return false;
    }
    pointIds.add(point.id);
  }
  if (value.version === STUDIO_CRDT_DRAWING_ASSIST_VERSION) {
    if (!isValidStudioCrdtAdvancedRulerDocument(value.advanced)) return false;
    if (
      value.advanced.activeSnapRulerId !== null &&
      (perspective.active || isometric.active)
    ) {
      return false;
    }
  }
  const byteLength = encodedJsonByteLength(value);
  return byteLength !== null && byteLength <= STUDIO_CRDT_PAGE_PAYLOAD_MAX_BYTES;
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isStudioCrdtLayerCompText(value: unknown, maximum = 160): value is string {
  return boundedString(value, maximum) && value.length > 0;
}

function isValidStudioCrdtLayerCompStates(value: unknown, kind: "layer" | "group"): boolean {
  if (!isJsonRecord(value) || Object.keys(value).length > 10_000) return false;
  const allowed = new Set(kind === "layer"
    ? ["layerId", "visible", "opacity", "blendMode", "groupId"]
    : ["groupId", "visible"]);
  return Object.entries(value).every(([id, state]) => {
    if (!isStudioCrdtLayerCompText(id) || !isJsonRecord(state)
      || !hasOnlyJsonKeys(state, allowed) || state[`${kind}Id`] !== id
      || typeof state.visible !== "boolean") return false;
    return kind === "group" || (finiteNumberInRange(state.opacity, 0, 1)
      && (!("blendMode" in state) || boundedString(state.blendMode, 80))
      && (!("groupId" in state) || isStudioCrdtLayerCompText(state.groupId)));
  });
}

/** Validate every wire candidate, including baselines hidden by a newer property winner. */
function isValidStudioCrdtLayerComps(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > 64) return false;
  const ids = new Set<string>();
  const allowed = new Set(["id", "name", "createdAt", "notes", "layerStates", "groupStates"]);
  for (const comp of value) {
    if (!isJsonRecord(comp) || !hasOnlyJsonKeys(comp, allowed)
      || !isStudioCrdtLayerCompText(comp.id) || ids.has(comp.id)
      || !isStudioCrdtLayerCompText(comp.name) || !Number.isInteger(comp.createdAt)
      || !finiteNumberInRange(comp.createdAt, 0, Number.MAX_SAFE_INTEGER)
      || ("notes" in comp && !boundedString(comp.notes, 8_192))
      || !isValidStudioCrdtLayerCompStates(comp.layerStates, "layer")
      || ("groupStates" in comp && !isValidStudioCrdtLayerCompStates(comp.groupStates, "group"))) {
      return false;
    }
    ids.add(comp.id);
  }
  const byteLength = encodedJsonByteLength(value);
  return byteLength !== null && byteLength <= STUDIO_CRDT_PAGE_PAYLOAD_MAX_BYTES;
}

const STUDIO_CRDT_DRAWING_PRACTICE_MAX_BYTES = 4 * 1_024;
const STUDIO_CRDT_DRAWING_PRACTICE_KEYS = new Set([
  "version", "attemptId", "attemptIndex", "purpose", "status", "source", "view", "targetGroupId",
]);
const STUDIO_CRDT_DRAWING_PRACTICE_SOURCE_KEYS = new Set(["sha256", "assetId", "name", "mimeType", "width", "height"]);
const STUDIO_CRDT_DRAWING_PRACTICE_VIEW: StudioCrdtFieldValidators = {
  mode: isOneOf("overlay", "reference-window"),
  centerX: isStudioCrdtCoordinate,
  centerY: isStudioCrdtCoordinate,
  width: (value) => finiteNumberInRange(value, 1, STUDIO_CRDT_MAX_COORDINATE),
  height: (value) => finiteNumberInRange(value, 1, STUDIO_CRDT_MAX_COORDINATE),
  rotationDeg: (value) => finiteNumberInRange(value, -180, 180) && value !== 180 && !Object.is(value, -0),
  opacity: (value) => finiteNumberInRange(value, 0, 1),
  grayscale: (value) => typeof value === "boolean",
  flipX: (value) => typeof value === "boolean",
  flipY: (value) => typeof value === "boolean",
  visible: (value) => typeof value === "boolean",
  locked: (value) => typeof value === "boolean",
  placement: isOneOf("below-artwork", "above-artwork"),
};
const STUDIO_CRDT_DRAWING_PRACTICE_VIEW_KEYS = new Set(Object.keys(STUDIO_CRDT_DRAWING_PRACTICE_VIEW));

/** 앞뒤에 빈칸이 없는 글. */
const isTrimmedText = (value: unknown, maximum: number): value is string =>
  boundedExactText(value, maximum) && value.trim() === value;
const isStudioCrdtPracticeId = (value: unknown): boolean =>
  isTrimmedText(value, 160) && !["__proto__", "constructor", "prototype"].includes(value);
const isStudioCrdtPixelCount = (value: unknown): boolean =>
  Number.isInteger(value) && finiteNumberInRange(value, 1, STUDIO_CRDT_MAX_COORDINATE);

function isValidStudioCrdtDrawingPracticeSource(value: unknown): boolean {
  if (!isJsonRecord(value) || !hasOnlyJsonKeys(value, STUDIO_CRDT_DRAWING_PRACTICE_SOURCE_KEYS)) return false;
  return typeof value.sha256 === "string" && /^sha256:[0-9a-f]{64}$/u.test(value.sha256) &&
    (!("assetId" in value) || isStudioCrdtPracticeId(value.assetId)) &&
    (!("name" in value) || isTrimmedText(value.name, 512)) &&
    (!("mimeType" in value) ||
      (typeof value.mimeType === "string" && /^image\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/u.test(value.mimeType))) &&
    "width" in value === "height" in value &&
    (!("width" in value) || (isStudioCrdtPixelCount(value.width) && isStudioCrdtPixelCount(value.height)));
}

/** 따라 그리기의 원본과 놓인 자리. 웹의 `drawing-practice-document.ts`가 받는 것과 같다. */
function isValidStudioCrdtDrawingPractice(value: unknown): boolean {
  if (!isJsonRecord(value) || !hasOnlyJsonKeys(value, STUDIO_CRDT_DRAWING_PRACTICE_KEYS)) return false;
  const { view } = value;
  const byteLength = encodedJsonByteLength(value);
  return value.version === 1 && isStudioCrdtPracticeId(value.attemptId) &&
    Number.isInteger(value.attemptIndex) && finiteNumberInRange(value.attemptIndex, 1, 9_999) &&
    isOneOf("practice", "production-assist")(value.purpose) &&
    isOneOf("active", "completed")(value.status) &&
    isValidStudioCrdtDrawingPracticeSource(value.source) &&
    isExactJsonObject(view, STUDIO_CRDT_DRAWING_PRACTICE_VIEW_KEYS) &&
    Object.entries(STUDIO_CRDT_DRAWING_PRACTICE_VIEW).every(([key, isValid]) => isValid(view[key])) &&
    (!("targetGroupId" in value) || isStudioCrdtPracticeId(value.targetGroupId)) &&
    byteLength !== null && byteLength <= STUDIO_CRDT_DRAWING_PRACTICE_MAX_BYTES;
}

const STUDIO_CRDT_COLOR_PROOF_KEYS = new Set(["version", "sourceSpace", "intent", "profile"]);
const STUDIO_CRDT_COLOR_PROOF_PROFILE_KEYS = new Set(["name", "base64", "sha256", "embeddingAuthorized"]);

/** 색 교정 설정의 모양만 본다. 프로파일의 내용은 쓰는 쪽이 다시 확인한다. */
function isValidStudioCrdtColorProof(value: unknown): boolean {
  if (!isExactJsonObject(value, STUDIO_CRDT_COLOR_PROOF_KEYS)) return false;
  const { profile } = value;
  return value.version === 1 && value.sourceSpace === "srgb" && value.intent === "media-relative" &&
    isExactJsonObject(profile, STUDIO_CRDT_COLOR_PROOF_PROFILE_KEYS) &&
    boundedString(profile.name, 128) && profile.name.length > 0 &&
    typeof profile.base64 === "string" && profile.base64.length >= 176 && profile.base64.length <= 5_464 &&
    /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(profile.base64) &&
    typeof profile.sha256 === "string" && /^[a-f0-9]{64}$/u.test(profile.sha256) &&
    profile.embeddingAuthorized === true;
}

/** 페이지 색보정. 웹의 `project/page-grade.ts`가 맞추는 범위와 같다. */
const STUDIO_CRDT_PAGE_GRADE: StudioCrdtFieldValidators = {
  brightness: (value) => finiteNumberInRange(value, 0.2, 2),
  contrast: (value) => finiteNumberInRange(value, 0.2, 2),
  saturation: (value) => finiteNumberInRange(value, 0, 3),
  hue: (value) => finiteNumberInRange(value, -180, 180),
  sepia: (value) => finiteNumberInRange(value, 0, 1),
  grayscale: (value) => finiteNumberInRange(value, 0, 1),
  vignette: (value) => finiteNumberInRange(value, 0, 1),
};
const STUDIO_CRDT_PAGE_GRADE_KEYS = new Set(Object.keys(STUDIO_CRDT_PAGE_GRADE));

function isValidStudioCrdtPageGrade(value: unknown): boolean {
  return isExactJsonObject(value, STUDIO_CRDT_PAGE_GRADE_KEYS) &&
    Object.entries(STUDIO_CRDT_PAGE_GRADE).every(([key, isValid]) => isValid(value[key]));
}

const STUDIO_CRDT_PAGE_SETTING_VALIDATORS: ReadonlyMap<string, (value: unknown) => boolean> = new Map([
  ["drawingAssist", isValidStudioCrdtDrawingAssist],
  ["drawingPractice", isValidStudioCrdtDrawingPractice],
  ["paperSurface", isValidStudioCrdtPaperSurface],
  ["paperGrainVisible", (value: unknown) => typeof value === "boolean"],
  ["guideColor", (value: unknown) => typeof value === "string" && /^#[0-9a-f]{6}$/u.test(value)],
  ["guideLattice", isOneOf("isometric", "hex")],
  ["guideAxis", isOneOf("both", "horizontal", "vertical")],
  ["printFrames", isStudioPrintFrames],
  ["layerComps", isValidStudioCrdtLayerComps],
  ["colorProof", isValidStudioCrdtColorProof],
  ["grade", isValidStudioCrdtPageGrade],
]);

/** 페이지의 칸에 적을 수 있는 값인지. 여기 없는 칸은 부르는 쪽이 따로 검사한다. */
export function isValidStudioCrdtPageSetting(property: string, value: unknown): boolean {
  return STUDIO_CRDT_PAGE_SETTING_VALIDATORS.get(property)?.(value) ?? true;
}

export function parseStudioCrdtLayerGroupKey(key: string): StudioCrdtLayerGroupIdentity | null {
  if (key.length < 5 || key.length > 328) return null;
  const readPart = (offset: number): { value: string; nextOffset: number } | null => {
    const separator = key.indexOf(":", offset);
    if (separator < 0) return null;
    const lengthToken = key.slice(offset, separator);
    if (!/^(?:0|[1-9][0-9]*)$/u.test(lengthToken)) return null;
    const length = Number(lengthToken);
    if (!Number.isSafeInteger(length) || length <= 0 || length > 160) return null;
    const start = separator + 1;
    const end = start + length;
    if (end > key.length) return null;
    return { value: key.slice(start, end), nextOffset: end };
  };
  const page = readPart(0);
  if (!page) return null;
  const group = readPart(page.nextOffset);
  if (
    !group ||
    group.nextOffset !== key.length ||
    !isBoundedStudioCrdtId(page.value) ||
    !isBoundedStudioCrdtId(group.value) ||
    group.value === "page-root"
  ) {
    return null;
  }
  const canonical = `${page.value.length}:${page.value}${group.value.length}:${group.value}`;
  return canonical === key
    ? { key, pageId: page.value, groupId: group.value }
    : null;
}

export function canonicalReservedLayerGroupKey(
  rootName: string
): StudioCrdtLayerGroupIdentity | null {
  if (!rootName.startsWith(STUDIO_CRDT_LAYER_GROUP_ROOT_PREFIX)) return null;
  const encodedKey = rootName.slice(STUDIO_CRDT_LAYER_GROUP_ROOT_PREFIX.length);
  if (!encodedKey) return null;
  try {
    const key = decodeURIComponent(encodedKey);
    if (encodeURIComponent(key) !== encodedKey) return null;
    return parseStudioCrdtLayerGroupKey(key);
  } catch {
    return null;
  }
}
