/**
 * 한 컷의 툰 재질, 헤어 가이드, 눈 하이라이트와 3D 펜선. 로컬 캐릭터 보관함이나 외부 리소스를 참조하지 않는다.
 * 개별 숫자·허용 키와 메시 예산을 확인한 뒤 바이트 수를 잰다. 개인 원고와 팀 컷에 같은 경계를 적용한다.
 */
export const STUDIO_VRM_DRAWING_MAX_BYTES = 192 * 1024;
export const STUDIO_VRM_DRAWING_LIMITS = Object.freeze({
  guides: 512, segments: 32_768, strokes: 512, anchors: 4_096, pointsPerCurve: 1_024,
});

/** 작업실의 편집 범위와 원고·팀 컷에서 허용하는 범위를 하나로 유지한다. */
export const STUDIO_VRM_EYE_HIGHLIGHT = Object.freeze({
  modes: ["eye", "screen", "light", "world"] as const,
  shapes: ["classic-round", "romance-double-sparkle", "starlight-ring", "heart-glint", "sharp-slit"] as const,
  limits: Object.freeze({
    size: { min: 0.25, max: 3, step: 0.05 },
    opacity: { min: 0, max: 1, step: 0.05 },
    offset: { min: -1, max: 1, step: 0.01 },
    rotation: { min: -180, max: 180, step: 1 },
  }),
});

type Fields = Record<string, unknown>;
function fields(value: unknown, required: readonly string[], optional: readonly string[] = []): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && required.every(key => Object.hasOwn(value, key))
    && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}
function text(value: unknown, max = 256): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max
    && !/^(?:(?:data|blob|https?|file|javascript|vbscript):|\/\/|__proto__$|prototype$|constructor$)/iu.test(value.trim())
    && !/\p{Cc}/u.test(value);
}
function id(value: unknown): value is string {
  return text(value) && /^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/u.test(value);
}
function num(value: unknown, min = 0, max = 1): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
function index(value: unknown): value is number {
  return num(value, 0, 0x7fffffff) && Number.isInteger(value);
}
function color(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu.test(value);
}

/** 작업실에서 선택한 MToon 조절값. 빈 객체는 작업실의 기본 톤, 필드가 없으면 모델 자체의 재질이다. */
export interface StudioVrmCharacterTone {
  readonly shadePos: number;
  readonly shadeWidth: number;
  readonly rLightPos: number;
  readonly rLightWidth: number;
  readonly outlinePressure: boolean;
  readonly disableHairInline: boolean;
  readonly shaderMode?: "toon" | "modeling";
  readonly shadeColorHex?: string | null;
  readonly rimColorHex?: string | null;
  readonly outlineScale?: number;
  readonly outlineColorHex?: string | null;
}

function validTone(value: unknown): value is Partial<StudioVrmCharacterTone> {
  const sliders = ["shadePos", "shadeWidth", "rLightPos", "rLightWidth"];
  const switches = ["outlinePressure", "disableHairInline"];
  const colors = ["shadeColorHex", "rimColorHex", "outlineColorHex"];
  return fields(value, [], [...sliders, ...switches, ...colors, "shaderMode", "outlineScale"])
    && sliders.every(key => !Object.hasOwn(value, key) || num(value[key]))
    && switches.every(key => !Object.hasOwn(value, key) || typeof value[key] === "boolean")
    && colors.every(key => !Object.hasOwn(value, key) || (typeof value[key] === "string" && /^#[0-9a-f]{6}$/iu.test(value[key])))
    && (!Object.hasOwn(value, "shaderMode") || value.shaderMode === "toon" || value.shaderMode === "modeling")
    && (!Object.hasOwn(value, "outlineScale") || num(value.outlineScale, 0, 2.2));
}

function validEyeSpot(value: unknown): boolean {
  const { shapes, limits: { size, opacity, offset, rotation } } = STUDIO_VRM_EYE_HIGHLIGHT;
  return fields(value, ["shape", "size", "opacity", "offsetX", "offsetY", "rotation", "flip"])
    && shapes.some(shape => shape === value.shape) && typeof value.flip === "boolean"
    && num(value.size, size.min, size.max) && num(value.opacity, opacity.min, opacity.max)
    && num(value.offsetX, offset.min, offset.max) && num(value.offsetY, offset.min, offset.max)
    && num(value.rotation, rotation.min, rotation.max);
}
function validEyeHighlight(value: unknown): boolean {
  return fields(value, ["enabled", "mode", "linked", "mirror", "hideModelHighlight", "left", "right"])
    && STUDIO_VRM_EYE_HIGHLIGHT.modes.some(mode => mode === value.mode)
    && typeof value.enabled === "boolean" && typeof value.linked === "boolean"
    && typeof value.mirror === "boolean" && typeof value.hideModelHighlight === "boolean"
    && validEyeSpot(value.left) && validEyeSpot(value.right);
}
function vector(value: unknown, bound = 10): boolean {
  return Array.isArray(value) && value.length === 3 && value.every(n => num(n, -bound, bound));
}
function unique(keys: Set<string>, key: unknown): boolean {
  if (!id(key) || keys.has(key)) return false;
  keys.add(key);
  return true;
}
function validAnchor(value: unknown): boolean {
  return fields(value, ["meshAssetId", "topologyRevision", "primitiveIndex", "triangleIndex", "barycentric", "localNormal"])
    && id(value.meshAssetId) && id(value.topologyRevision) && index(value.primitiveIndex) && index(value.triangleIndex)
    && vector(value.barycentric, 1) && vector(value.localNormal, 2);
}
function validPoint(value: unknown): boolean {
  return fields(value, ["position", "width", "twist"], ["surfaceAnchor"])
    && vector(value.position) && num(value.width) && value.width > 0 && num(value.twist, -16 * Math.PI, 16 * Math.PI)
    && (value.surfaceAnchor === undefined || validAnchor(value.surfaceAnchor));
}
function validProfile(value: unknown): value is Fields & { segmentsPerSpan: number } {
  const factors = ["taper", "curl", "wave", "clump", "noise"];
  return fields(value, [...factors, "baseWidth", "lengthScale", "rootRotation", "lineOnly", "fill", "segmentsPerSpan"])
    && factors.every(key => num(value[key])) && num(value.baseWidth) && value.baseWidth > 0
    && num(value.lengthScale, 0, 8) && value.lengthScale > 0 && num(value.rootRotation, -16 * Math.PI, 16 * Math.PI)
    && typeof value.lineOnly === "boolean" && typeof value.fill === "boolean"
    && num(value.segmentsPerSpan, 1, 32) && Number.isInteger(value.segmentsPerSpan);
}
function status(value: unknown): boolean {
  return value === "valid" || value === "needs-reprojection" || value === "orphaned";
}
function validScope(value: unknown): boolean {
  if (!fields(value, ["kind"], ["slot", "region", "side", "instanceId"])) return false;
  if (value.kind === "accessory") return fields(value, ["kind", "instanceId"]) && text(value.instanceId, 160);
  if (value.kind === "garment") return fields(value, ["kind", "slot"])
    && (value.slot === "top" || value.slot === "bottom" || value.slot === "shoes");
  if (value.kind === "face") return fields(value, ["kind", "region"], ["side"]) && typeof value.region === "string"
    && ["eyes", "eye-creases", "brows", "nose", "mouth", "cheeks", "forehead", "ears", "face"].includes(value.region)
    && (value.side === undefined || ((value.side === "left" || value.side === "right")
      && ["eyes", "eye-creases", "brows", "cheeks", "ears"].includes(value.region)));
  return fields(value, ["kind"]) && (value.kind === "hair" || value.kind === "body");
}
function validStyle(value: unknown): boolean {
  const factors = ["opacity", "taperStart", "taperEnd", "pressureWidth", "pressureOpacity", "smoothing"];
  return fields(value, [...factors, "color", "widthMode", "baseWidth", "surfaceOffset", "cap", "join", "frontFacesOnly"], ["colorSource"])
    && factors.every(key => num(value[key])) && color(value.color)
    && (value.colorSource === undefined || value.colorSource === "fixed" || value.colorSource === "outline")
    && (value.widthMode === "surface" || value.widthMode === "screen") && num(value.baseWidth, 0, 10) && value.baseWidth > 0
    && num(value.surfaceOffset, -1, 1) && (value.cap === "round" || value.cap === "square")
    && (value.join === "round" || value.join === "bevel") && typeof value.frontFacesOnly === "boolean";
}
/** 기본 접선·스킨 값은 생략한다. 개별적으로 바뀐 값은 뒤에 11개를 모두 저장한다. */
function validInkPoint(value: unknown): boolean {
  if (!Array.isArray(value) || (value.length !== 10 && value.length !== 21)
    || !index(value[0]) || !index(value[1]) || !num(value[8]) || !num(value[9], 0, 64) || value[9] <= 0) return false;
  if (!value.slice(2, 8).every(n => num(n, -2, 2))) return false;
  return value.length === 10 || (value.slice(10, 13).every(n => num(n, -2, 2))
    && value.slice(13, 17).every(n => index(n) && n <= 65_535) && value.slice(17).every(n => num(n)));
}

function validMaterial(value: unknown, allowed: Set<string>, ids: Set<string>): boolean {
  const colors = ["baseColor", "shadowColor", "outlineColor"];
  return fields(value, ["materialId"], [...colors, "outlineWidth", "opacity"])
    && value.materialId === "material:hair" && allowed.has(value.materialId) && unique(ids, value.materialId)
    && colors.every(key => value[key] === undefined || color(value[key]))
    && (value.outlineWidth === undefined || num(value.outlineWidth, 0, 64))
    && (value.opacity === undefined || num(value.opacity));
}

export function isStudioVrmCharacterDrawing(value: unknown, model: unknown): boolean {
  const limits = STUDIO_VRM_DRAWING_LIMITS;
  if (!fields(value, ["version", "modelKey", "groom", "ink", "hairBase", "originalHair", "materials", "outline"], ["eyeHighlight", "tone", "irisColor"])
    || (Object.hasOwn(value, "tone") && !validTone(value.tone))
    || (Object.hasOwn(value, "irisColor") && value.irisColor !== null
      && (!color(value.irisColor) || value.irisColor.length !== 7))
    || (Object.hasOwn(value, "eyeHighlight") && !validEyeHighlight(value.eyeHighlight))
    || value.version !== 1 || !id(value.modelKey)
    || !(fields(model, ["source", "id", "name"]) && model.source === "bundled" && model.id === value.modelKey
      || fields(model, ["source", "hash", "name", "byteSize", "mime"]) && model.source === "attachment" && model.hash === value.modelKey)
    || !fields(value.groom, ["version", "topologyRevision", "groups"]) || value.groom.version !== 1
    || !id(value.groom.topologyRevision) || !Array.isArray(value.groom.groups) || value.groom.groups.length > 256
    || !Array.isArray(value.ink) || value.ink.length > 32
    || (value.hairBase !== null && !color(value.hairBase)) || (value.outline !== null && !color(value.outline))
    || (value.originalHair !== null && (!fields(value.originalHair, ["baseColor", "rimColor"])
      || !color(value.originalHair.baseColor) || !color(value.originalHair.rimColor)))) return false;
  const groups = new Set<string>();
  const guides = new Set<string>();
  const materials = new Set<string>();
  let segments = 0;
  for (const group of value.groom.groups) {
    if (!fields(group, ["groupId", "name", "scalpRegionId", "materialId", "visible", "locked", "profile", "guides"])
      || !unique(groups, group.groupId) || !text(group.name) || !id(group.scalpRegionId) || !id(group.materialId)
      || typeof group.visible !== "boolean" || typeof group.locked !== "boolean" || !validProfile(group.profile)
      || !Array.isArray(group.guides) || group.guides.length > limits.guides) return false;
    materials.add(group.materialId);
    for (const guide of group.guides) {
      if (!fields(guide, ["guideId", "status", "points"], ["coordinateSpace"]) || !unique(guides, guide.guideId)
        || guides.size > limits.guides || !status(guide.status)
        || (guide.coordinateSpace !== undefined && guide.coordinateSpace !== "anatomical-head")
        || !Array.isArray(guide.points) || guide.points.length < 2 || guide.points.length > limits.pointsPerCurve) return false;
      segments += (guide.points.length - 1) * group.profile.segmentsPerSpan;
      if (segments > limits.segments || !guide.points.every(validPoint)) return false;
    }
  }
  const overrides = new Set<string>();
  if (!Array.isArray(value.materials) || value.materials.length > materials.size
    || !value.materials.every(item => validMaterial(item, materials, overrides))) return false;
  const layers = new Set<string>();
  const strokes = new Set<string>();
  const pairs = new Map<string, number>();
  let points = 0;
  for (const layer of value.ink) {
    if (!fields(layer, ["layerId", "name", "visible", "locked", "opacity", "blendMode", "strokes"])
      || !unique(layers, layer.layerId) || !text(layer.name) || typeof layer.visible !== "boolean" || typeof layer.locked !== "boolean"
      || !num(layer.opacity) || (layer.blendMode !== "normal" && layer.blendMode !== "multiply")
      || !Array.isArray(layer.strokes) || layer.strokes.length > limits.strokes) return false;
    for (const stroke of layer.strokes) {
      if (!fields(stroke, ["strokeId", "meshAssetId", "topologyRevision", "anchors", "style", "status"], ["partScope", "pairId"])
        || !unique(strokes, stroke.strokeId) || strokes.size > limits.strokes || !text(stroke.meshAssetId, 1024)
        || !text(stroke.topologyRevision, 1400) || !status(stroke.status) || !validStyle(stroke.style)
        || (stroke.partScope !== undefined && !validScope(stroke.partScope))
        || !Array.isArray(stroke.anchors) || stroke.anchors.length < 2 || stroke.anchors.length > limits.pointsPerCurve) return false;
      if (stroke.pairId !== undefined) {
        if (!id(stroke.pairId) || !/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,127}$/u.test(stroke.pairId)) return false;
        const count = 1 + (pairs.get(stroke.pairId) ?? 0);
        if (count > 2) return false;
        pairs.set(stroke.pairId, count);
      }
      points += stroke.anchors.length;
      if (points > limits.anchors || !stroke.anchors.every(validInkPoint)) return false;
    }
  }
  // 빈 스냅샷은 가닥·획을 모두 지웠다는 명시적 기록이다. 보이지 않는 재질 설정은 받지 않는다.
  if (!guides.size && (value.hairBase !== null || value.originalHair !== null || overrides.size)) return false;
  if (!strokes.size && value.outline !== null) return false;
  try {
    const json = JSON.stringify(value);
    return json.length <= STUDIO_VRM_DRAWING_MAX_BYTES && new TextEncoder().encode(json).byteLength <= STUDIO_VRM_DRAWING_MAX_BYTES;
  } catch {
    return false;
  }
}
