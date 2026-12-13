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

export interface CharacterSurfaceInkStyle {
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

const CHARACTER_SURFACE_INK_MAX_LAYERS = 32;
const CHARACTER_SURFACE_INK_MAX_STROKES = 2_000;
const CHARACTER_SURFACE_INK_MAX_ANCHORS = 100_000;

function finiteTuple(value: readonly number[], tupleLength: number): boolean {
  return value.length === tupleLength && value.every(Number.isFinite);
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

/** Pure validation entry point safe to import from browser module Workers. */
export function validateCharacterSurfaceInkDocument(
  document: CharacterSurfaceInkDocument,
): CharacterSurfaceInkDocument {
  if (document.version !== 1
    || !Array.isArray(document.layers)
    || document.layers.length > CHARACTER_SURFACE_INK_MAX_LAYERS) {
    throw new Error("3D 펜선 문서 버전을 읽을 수 없어요.");
  }
  let strokeCount = 0;
  let anchorCount = 0;
  const layers = document.layers.map((layer) => {
    if (typeof layer.layerId !== "string" || layer.layerId.trim().length === 0
      || typeof layer.name !== "string" || layer.name.trim().length === 0
      || typeof layer.visible !== "boolean" || typeof layer.locked !== "boolean"
      || !unitValue(layer.opacity)
      || (layer.blendMode !== "normal" && layer.blendMode !== "multiply")
      || !Array.isArray(layer.strokes)) {
      throw new Error("3D 펜선 레이어가 올바르지 않아요.");
    }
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
      // 파츠 범위는 보조 정보다. 형식이 틀리면 범위 없음으로 읽고 획은 그대로 둔다.
      const { partScope: rawScope, ...rest } = stroke;
      const partScope = sanitizeCharacterSurfaceInkPartScope(rawScope);
      return Object.freeze({
        ...rest,
        ...(partScope ? { partScope } : {}),
        style: Object.freeze({ ...stroke.style }),
        anchors: Object.freeze(anchors),
      });
    });
    return Object.freeze({ ...layer, strokes: Object.freeze(strokes) });
  });
  return Object.freeze({ version: 1, layers: Object.freeze(layers) });
}
