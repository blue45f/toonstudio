import { sanitizeCharacterSurfaceInkPartScope, type CharacterSurfaceInkPartScope } from "./character-surface-ink-part-scope";

export type { CharacterSurfaceInkPartScope } from "./character-surface-ink-part-scope";

export type CharacterInkVector2 = readonly [number, number];
export type CharacterInkVector3 = readonly [number, number, number];
export type CharacterInkVector4 = readonly [number, number, number, number];

export interface CharacterSurfaceInkAnchor {
  readonly meshAssetId: string;
  readonly topologyRevision: string;
  readonly primitiveIndex: number;
  readonly triangleIndex: number;
  readonly barycentric: CharacterInkVector3;
  readonly localNormal: CharacterInkVector3;
  readonly localTangent: CharacterInkVector3;
  readonly skinIndices: CharacterInkVector4;
  readonly skinWeights: CharacterInkVector4;
  readonly pressure: number;
  readonly width: number;
}

/** 펜선 색을 어디서 가져올지. 'fixed'는 저장된 color, 'outline'은 렌더할 때 외곽선 색을 따른다. */
export type CharacterSurfaceInkColorSource = "fixed" | "outline";

export interface CharacterSurfaceInkStyle {
  /** 직접 고른 색. 'outline'을 따를 때도 외곽선 색을 못 구하면 이 색으로 그린다. */
  readonly color: string;
  readonly widthMode: "surface" | "screen";
  readonly baseWidth: number;
  readonly opacity: number;
  readonly taperStart: number;
  readonly taperEnd: number;
  readonly pressureWidth: number;
  readonly pressureOpacity: number;
  readonly smoothing: number;
  readonly surfaceOffset: number;
  readonly cap: "round" | "square";
  readonly join: "round" | "bevel";
  readonly frontFacesOnly: boolean;
  /** 없으면 'fixed'. 예전 획은 이 필드가 없다. */
  readonly colorSource?: CharacterSurfaceInkColorSource;
}

export interface CharacterSurfaceInkStroke {
  readonly strokeId: string;
  readonly meshAssetId: string;
  readonly topologyRevision: string;
  readonly anchors: readonly CharacterSurfaceInkAnchor[];
  readonly style: CharacterSurfaceInkStyle;
  readonly status: "valid" | "needs-reprojection" | "orphaned";
  /** 그릴 때 맞은 파츠(G12). 없으면 범위 없음 — 예전 획은 이 필드가 없다. */
  readonly partScope?: CharacterSurfaceInkPartScope;
  /** 좌우 대칭으로 함께 그린 획끼리 나누는 짝 식별자. 짝 하나에는 획이 두 개까지만 묶인다. */
  readonly pairId?: string;
}

export interface CharacterSurfaceInkLayer {
  readonly layerId: string;
  readonly name: string;
  readonly visible: boolean;
  readonly locked: boolean;
  readonly opacity: number;
  readonly blendMode: "normal" | "multiply";
  readonly strokes: readonly CharacterSurfaceInkStroke[];
}

export interface CharacterSurfaceInkDocument {
  readonly version: 1;
  readonly layers: readonly CharacterSurfaceInkLayer[];
}

export interface CharacterTriangleSurface {
  readonly positions: readonly [CharacterInkVector3, CharacterInkVector3, CharacterInkVector3];
  readonly normals: readonly [CharacterInkVector3, CharacterInkVector3, CharacterInkVector3];
  readonly skinIndices: readonly [CharacterInkVector4, CharacterInkVector4, CharacterInkVector4];
  readonly skinWeights: readonly [CharacterInkVector4, CharacterInkVector4, CharacterInkVector4];
}

export interface CharacterSurfaceInkRibbon {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly skinIndices: Uint16Array;
  readonly skinWeights: Float32Array;
  readonly indices: Uint32Array;
  readonly bounds: {
    readonly minimum: CharacterInkVector3;
    readonly maximum: CharacterInkVector3;
  };
}

export function createEmptyCharacterSurfaceInkDocument(): CharacterSurfaceInkDocument {
  return Object.freeze({ version: 1, layers: Object.freeze([]) });
}

/** 문서 하나에 담을 수 있는 레이어 수. 레이어 패널의 「레이어 더하기」도 이 수에서 멈춘다. */
export const CHARACTER_SURFACE_INK_MAX_LAYERS = 32;
/** 문서 하나에 담을 수 있는 획 수 안전 한도. 획을 더하거나 나누는 편집은 이 한도를 넘기기 전에 멈춘다. */
export const CHARACTER_SURFACE_INK_MAX_STROKES = 2_000;
/** 문서 하나에 담을 수 있는 표면점 수 안전 한도(모든 획의 합). */
export const CHARACTER_SURFACE_INK_MAX_ANCHORS = 100_000;
const CHARACTER_SURFACE_INK_MAX_PAIR_SIZE = 2;

/** 대칭 짝 식별자 형식. 영문·숫자로 시작하고 128자를 넘지 않는다. */
export const CHARACTER_SURFACE_INK_PAIR_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:_.-]{0,127}$/u;

export function isCharacterSurfaceInkPairId(value: unknown): value is string {
  return typeof value === "string" && CHARACTER_SURFACE_INK_PAIR_ID_PATTERN.test(value);
}

function isCharacterSurfaceInkColorSource(value: unknown): value is CharacterSurfaceInkColorSource {
  return value === "fixed" || value === "outline";
}

/**
 * 색 출처는 보조 정보다. 형식이 틀리면 버리고(= 'fixed'), 나머지 필드는 예전처럼 그대로 복사한다.
 * 저장소 읽기·프리셋 읽기·문서 검증이 모두 이 함수 하나를 거쳐 같은 결과를 낸다.
 */
export function sanitizeCharacterSurfaceInkStyle(style: CharacterSurfaceInkStyle): CharacterSurfaceInkStyle {
  const { colorSource, ...rest } = style;
  return Object.freeze(isCharacterSurfaceInkColorSource(colorSource) ? { ...rest, colorSource } : rest);
}

/** 획이 셋 이상 묶인 대칭 짝 식별자들. 형식이 맞는 짝만 센다. */
function overusedCharacterSurfaceInkPairs(document: CharacterSurfaceInkDocument): ReadonlySet<string> {
  const counts = new Map<string, number>();
  for (const layer of document.layers) {
    for (const stroke of layer.strokes) {
      if (isCharacterSurfaceInkPairId(stroke.pairId)) counts.set(stroke.pairId, (counts.get(stroke.pairId) ?? 0) + 1);
    }
  }
  return new Set([...counts].filter(([, count]) => count > CHARACTER_SURFACE_INK_MAX_PAIR_SIZE).map(([pairId]) => pairId));
}

/** 대칭 짝 하나에 획이 셋 이상 묶여 있으면 그 사실을 알리는 문구, 아니면 null. */
export function characterSurfaceInkPairIssue(document: CharacterSurfaceInkDocument): string | null {
  return overusedCharacterSurfaceInkPairs(document).size > 0
    ? "3D 펜선 대칭 짝 하나에 획이 셋 이상 묶여 있어요."
    : null;
}

function finiteTuple(value: readonly number[], tupleLength: number): boolean {
  if (value.length !== tupleLength) return false;
  for (let i = 0; i < tupleLength; i++) if (!Number.isFinite(value[i])) return false;
  return true;
}

function unitValue(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

function validSurfaceInkStyle(style: CharacterSurfaceInkStyle): boolean {
  return typeof style.color === "string"
    && style.color.trim().length > 0
    && (style.widthMode === "surface" || style.widthMode === "screen")
    && Number.isFinite(style.baseWidth)
    && style.baseWidth > 0
    && [
      style.opacity,
      style.taperStart,
      style.taperEnd,
      style.pressureWidth,
      style.pressureOpacity,
      style.smoothing,
    ].every(unitValue)
    && Number.isFinite(style.surfaceOffset)
    && (style.cap === "round" || style.cap === "square")
    && (style.join === "round" || style.join === "bevel")
    && typeof style.frontFacesOnly === "boolean";
}

// 이 검증기가 직접 복사·동결한 레이어만 재사용한다. 사용자가 건넨 원본이나 겉만 동결한 배열은 등록하지 않는다.
const validatedInkLayers = new WeakSet<CharacterSurfaceInkDocument["layers"]>();
const anchorVectors = ["barycentric", "localNormal", "localTangent", "skinIndices", "skinWeights"];

// 펼침 복사에서 알 수 없는 부가 객체가 남았다면 원본과 공유됐을 수 있다. 이런 문서는 계속 검증한다.
function onlyCopiedBranches<T extends object>(record: T, copied: readonly string[]): boolean {
  for (const key in record) {
    const child = record[key];
    if (child !== null && (typeof child === "object" || typeof child === "function") && !copied.includes(key)) return false;
  }
  return true;
}

function canReuseInkStroke(stroke: CharacterSurfaceInkStroke): boolean {
  return onlyCopiedBranches(stroke, ["anchors", "style", "partScope"]) && onlyCopiedBranches(stroke.style, [])
    && stroke.anchors.every(anchor => onlyCopiedBranches(anchor, anchorVectors));
}

/** Pure validation entry point safe to import from browser module Workers. */
export function validateCharacterSurfaceInkDocument(
  document: CharacterSurfaceInkDocument,
): CharacterSurfaceInkDocument {
  const source = document.layers;
  if (document.version !== 1 || !Array.isArray(source) || source.length > CHARACTER_SURFACE_INK_MAX_LAYERS) {
    throw new Error("3D 펜선 문서 버전을 읽을 수 없어요.");
  }
  // 표정·체형을 바꾸면 같은 펜선도 다시 투영한다. 최상위 객체는 새로 만들어 그 신호를 보존한다.
  if (validatedInkLayers.has(source)) return Object.freeze({ version: 1, layers: source });
  let strokeCount = 0;
  let anchorCount = 0;
  // 식별자는 safeId 로 만들어 실제 문서에서는 겹치지 않는다. 겹치면 손상된 데이터로 보고 읽지 않는다.
  const layerIds = new Set<string>();
  const strokeIds = new Set<string>();
  const layers = source.map((layer: CharacterSurfaceInkLayer) => {
    if (typeof layer.layerId !== "string" || layer.layerId.trim().length === 0
      || typeof layer.name !== "string" || layer.name.trim().length === 0
      || typeof layer.visible !== "boolean" || typeof layer.locked !== "boolean"
      || !unitValue(layer.opacity)
      || (layer.blendMode !== "normal" && layer.blendMode !== "multiply")
      || !Array.isArray(layer.strokes)) {
      throw new Error("3D 펜선 레이어가 올바르지 않아요.");
    }
    if (layerIds.has(layer.layerId)) throw new Error("3D 펜선 레이어 식별자가 겹쳐요.");
    layerIds.add(layer.layerId);
    strokeCount += layer.strokes.length;
    if (strokeCount > CHARACTER_SURFACE_INK_MAX_STROKES) {
      throw new Error("3D 펜선 데이터가 안전 한도를 넘었어요.");
    }
    const strokes = layer.strokes.map((stroke: CharacterSurfaceInkStroke) => {
      if (typeof stroke.strokeId !== "string" || stroke.strokeId.trim().length === 0
        || typeof stroke.meshAssetId !== "string" || stroke.meshAssetId.trim().length === 0
        || typeof stroke.topologyRevision !== "string" || stroke.topologyRevision.trim().length === 0
        || !validSurfaceInkStyle(stroke.style)
        || !["valid", "needs-reprojection", "orphaned"].includes(stroke.status)
        || !Array.isArray(stroke.anchors)
        || stroke.anchors.length < 2) {
        throw new Error("3D 펜선 획이 올바르지 않아요.");
      }
      if (strokeIds.has(stroke.strokeId)) throw new Error("3D 펜선 획 식별자가 겹쳐요.");
      strokeIds.add(stroke.strokeId);
      anchorCount += stroke.anchors.length;
      if (anchorCount > CHARACTER_SURFACE_INK_MAX_ANCHORS) {
        throw new Error("3D 펜선 데이터가 안전 한도를 넘었어요.");
      }
      const anchors = stroke.anchors.map((anchor: CharacterSurfaceInkAnchor) => {
        if (anchor.meshAssetId !== stroke.meshAssetId
          || anchor.topologyRevision !== stroke.topologyRevision
          || !Number.isSafeInteger(anchor.primitiveIndex) || anchor.primitiveIndex < 0
          || !Number.isSafeInteger(anchor.triangleIndex) || anchor.triangleIndex < 0
          || !unitValue(anchor.pressure)
          || !Number.isFinite(anchor.width) || anchor.width <= 0
          || !finiteTuple(anchor.barycentric, 3)
          || !finiteTuple(anchor.localNormal, 3)
          || !finiteTuple(anchor.localTangent, 3)
          || !finiteTuple(anchor.skinIndices, 4)
          || !anchor.skinIndices.every((index: number) => Number.isSafeInteger(index) && index >= 0 && index <= 65_535)
          || !finiteTuple(anchor.skinWeights, 4)
          || !anchor.skinWeights.every(unitValue)) {
          throw new Error("3D 펜선 표면점이 올바르지 않아요.");
        }
        return Object.freeze({
          ...anchor,
          barycentric: Object.freeze([...anchor.barycentric] as [number, number, number]),
          localNormal: Object.freeze([...anchor.localNormal] as [number, number, number]),
          localTangent: Object.freeze([...anchor.localTangent] as [number, number, number]),
          skinIndices: Object.freeze([...anchor.skinIndices] as [number, number, number, number]),
          skinWeights: Object.freeze([...anchor.skinWeights] as [number, number, number, number]),
        });
      });
      // 파츠 범위·대칭 짝·색 출처는 보조 정보다. 형식이 틀리면 그 값만 버리고 획은 그대로 둔다.
      const { partScope: rawScope, pairId: rawPairId, ...rest } = stroke;
      const partScope = sanitizeCharacterSurfaceInkPartScope(rawScope);
      return Object.freeze({
        ...rest,
        ...(partScope ? { partScope } : {}),
        ...(isCharacterSurfaceInkPairId(rawPairId) ? { pairId: rawPairId } : {}),
        style: sanitizeCharacterSurfaceInkStyle(stroke.style),
        anchors: Object.freeze(anchors),
      });
    });
    return Object.freeze({ ...layer, strokes: Object.freeze(strokes) });
  });
  const validated: CharacterSurfaceInkDocument = Object.freeze({ version: 1, layers: Object.freeze(layers) });
  const result = withoutOverusedCharacterSurfaceInkPairs(validated);
  if (result.layers.every(layer => onlyCopiedBranches(layer, ["strokes"]) && layer.strokes.every(canReuseInkStroke))) {
    validatedInkLayers.add(result.layers);
  }
  return result;
}

/** 획이 셋 이상 묶인 짝은 어느 획이 진짜 짝인지 알 수 없으니, 그 짝의 모든 획에서 짝만 버린다. */
function withoutOverusedCharacterSurfaceInkPairs(document: CharacterSurfaceInkDocument): CharacterSurfaceInkDocument {
  const overused = overusedCharacterSurfaceInkPairs(document);
  if (overused.size === 0) return document;
  return Object.freeze({
    version: 1,
    layers: Object.freeze(document.layers.map((layer) => Object.freeze({
      ...layer,
      strokes: Object.freeze(layer.strokes.map((stroke) => {
        if (stroke.pairId === undefined || !overused.has(stroke.pairId)) return stroke;
        const { pairId: _overused, ...unpaired } = stroke;
        return Object.freeze(unpaired);
      })),
    }))),
  });
}
