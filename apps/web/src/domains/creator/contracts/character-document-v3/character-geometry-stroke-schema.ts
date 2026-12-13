export const CHARACTER_GEOMETRY_STROKE_DOCUMENT_VERSION = 1 as const;

export type CharacterGeometryStrokeVector3 = readonly [number, number, number];

export type CharacterGeometryStrokeAnchor =
  | {
      readonly kind: "free";
      readonly position: CharacterGeometryStrokeVector3;
      readonly normal?: CharacterGeometryStrokeVector3;
    }
  | {
      readonly kind: "surface";
      readonly position: CharacterGeometryStrokeVector3;
      readonly normal: CharacterGeometryStrokeVector3;
      readonly meshAssetId: string;
      readonly topologyRevision: string;
      readonly primitiveIndex: number;
      readonly triangleIndex: number;
      readonly barycentric: CharacterGeometryStrokeVector3;
    };

export interface CharacterGeometryStrokePoint {
  readonly anchor: CharacterGeometryStrokeAnchor;
  readonly pressure: number;
  readonly width: number;
  readonly twist: number;
}

export interface CharacterGeometryStrokeStyle {
  readonly color: string;
  readonly baseWidth: number;
  readonly opacity: number;
  readonly taperStart: number;
  readonly taperEnd: number;
  readonly pressureWidth: number;
  readonly profile: "ribbon" | "round";
  readonly fill: boolean;
  readonly lineOnly: boolean;
}

export interface CharacterGeometryStroke {
  readonly strokeId: string;
  readonly name: string;
  readonly visible: boolean;
  readonly locked: boolean;
  readonly points: readonly CharacterGeometryStrokePoint[];
  readonly style: CharacterGeometryStrokeStyle;
  readonly status: "valid" | "needs-reprojection" | "orphaned";
}

export interface CharacterGeometryStrokeDocument {
  readonly version: typeof CHARACTER_GEOMETRY_STROKE_DOCUMENT_VERSION;
  readonly strokes: readonly CharacterGeometryStroke[];
}

export interface CharacterGeometryStrokeMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
}

export class CharacterGeometryStrokeError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "CharacterGeometryStrokeError";
  }
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,255}$/u;
const HEX = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu;

function vector(value: readonly number[]): value is CharacterGeometryStrokeVector3 {
  return value.length === 3 && value.every(Number.isFinite);
}

function validateAnchor(anchor: CharacterGeometryStrokeAnchor): CharacterGeometryStrokeAnchor {
  if (!vector(anchor.position)) {
    throw new CharacterGeometryStrokeError("GEOMETRY_STROKE_ANCHOR_INVALID", "Geometry stroke 위치가 올바르지 않아요.");
  }
  if (anchor.normal && !vector(anchor.normal)) {
    throw new CharacterGeometryStrokeError("GEOMETRY_STROKE_ANCHOR_INVALID", "Geometry stroke 노멀이 올바르지 않아요.");
  }
  if (anchor.kind === "free") {
    return Object.freeze({
      ...anchor,
      position: Object.freeze([...anchor.position] as [number, number, number]),
      ...(anchor.normal ? { normal: Object.freeze([...anchor.normal] as [number, number, number]) } : {}),
    });
  }
  if (!ID.test(anchor.meshAssetId) || !ID.test(anchor.topologyRevision)
    || !Number.isSafeInteger(anchor.primitiveIndex) || anchor.primitiveIndex < 0
    || !Number.isSafeInteger(anchor.triangleIndex) || anchor.triangleIndex < 0
    || !vector(anchor.barycentric)) {
    throw new CharacterGeometryStrokeError("GEOMETRY_STROKE_ANCHOR_INVALID", "Geometry stroke 표면 앵커가 올바르지 않아요.");
  }
  const sum = anchor.barycentric[0] + anchor.barycentric[1] + anchor.barycentric[2];
  if (anchor.barycentric.some((item) => item < -1e-6) || Math.abs(sum - 1) > 1e-4) {
    throw new CharacterGeometryStrokeError("GEOMETRY_STROKE_ANCHOR_INVALID", "표면 barycentric 좌표의 합은 1이어야 해요.");
  }
  return Object.freeze({
    ...anchor,
    position: Object.freeze([...anchor.position] as [number, number, number]),
    normal: Object.freeze([...anchor.normal] as [number, number, number]),
    barycentric: Object.freeze([...anchor.barycentric] as [number, number, number]),
  });
}

function validateStyle(style: CharacterGeometryStrokeStyle): CharacterGeometryStrokeStyle {
  if (!HEX.test(style.color)
    || !["ribbon", "round"].includes(style.profile)
    || typeof style.fill !== "boolean" || typeof style.lineOnly !== "boolean"
    || !Number.isFinite(style.baseWidth) || style.baseWidth <= 0 || style.baseWidth > 10
    || !Number.isFinite(style.opacity) || style.opacity < 0 || style.opacity > 1
    || !Number.isFinite(style.taperStart) || style.taperStart < 0 || style.taperStart > 1
    || !Number.isFinite(style.taperEnd) || style.taperEnd < 0 || style.taperEnd > 1
    || !Number.isFinite(style.pressureWidth) || style.pressureWidth < 0 || style.pressureWidth > 1) {
    throw new CharacterGeometryStrokeError("GEOMETRY_STROKE_STYLE_INVALID", "Geometry stroke 스타일 범위가 올바르지 않아요.");
  }
  return Object.freeze({ ...style });
}

export function createEmptyCharacterGeometryStrokeDocument(): CharacterGeometryStrokeDocument {
  return Object.freeze({ version: CHARACTER_GEOMETRY_STROKE_DOCUMENT_VERSION, strokes: Object.freeze([]) });
}

export function validateCharacterGeometryStrokeDocument(
  input: CharacterGeometryStrokeDocument,
): CharacterGeometryStrokeDocument {
  if (input.version !== CHARACTER_GEOMETRY_STROKE_DOCUMENT_VERSION) {
    throw new CharacterGeometryStrokeError("GEOMETRY_STROKE_VERSION_UNSUPPORTED", "지원하지 않는 Geometry stroke 버전이에요.");
  }
  if (!Array.isArray(input.strokes) || input.strokes.length > 100_000) {
    throw new CharacterGeometryStrokeError("GEOMETRY_STROKE_LIMIT", "Geometry stroke 수가 허용 범위를 벗어났어요.");
  }
  const ids = new Set<string>();
  const strokes = input.strokes.map((stroke) => {
    if (!ID.test(stroke.strokeId) || ids.has(stroke.strokeId)) {
      throw new CharacterGeometryStrokeError("GEOMETRY_STROKE_ID_INVALID", `Geometry stroke ID가 중복되거나 올바르지 않아요: ${stroke.strokeId}`);
    }
    ids.add(stroke.strokeId);
    if (!["valid", "needs-reprojection", "orphaned"].includes(stroke.status)
      || typeof stroke.visible !== "boolean" || typeof stroke.locked !== "boolean") {
      throw new CharacterGeometryStrokeError("GEOMETRY_STROKE_STATE_INVALID", "Geometry stroke 상태가 올바르지 않아요.");
    }
    if (!Array.isArray(stroke.points) || stroke.points.length < 2 || stroke.points.length > 8192) {
      throw new CharacterGeometryStrokeError("GEOMETRY_STROKE_POINT_LIMIT", `${stroke.strokeId}에는 2~8192개의 점이 필요해요.`);
    }
    const points = stroke.points.map((point: CharacterGeometryStrokePoint) => {
      if (!Number.isFinite(point.pressure) || point.pressure < 0 || point.pressure > 1
        || !Number.isFinite(point.width) || point.width <= 0 || point.width > 10
        || !Number.isFinite(point.twist) || Math.abs(point.twist) > Math.PI * 16) {
        throw new CharacterGeometryStrokeError("GEOMETRY_STROKE_POINT_INVALID", "Geometry stroke 점 속성이 올바르지 않아요.");
      }
      return Object.freeze({ ...point, anchor: validateAnchor(point.anchor) });
    });
    return Object.freeze({
      ...stroke,
      points: Object.freeze(points),
      style: validateStyle(stroke.style),
    });
  });
  return Object.freeze({ version: CHARACTER_GEOMETRY_STROKE_DOCUMENT_VERSION, strokes: Object.freeze(strokes) });
}
