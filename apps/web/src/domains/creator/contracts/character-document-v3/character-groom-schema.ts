export const CHARACTER_GROOM_DOCUMENT_VERSION = 1 as const;

export type CharacterGroomVector2 = readonly [number, number];
export type CharacterGroomVector3 = readonly [number, number, number];

export interface CharacterGroomSurfaceAnchor {
  readonly meshAssetId: string;
  readonly topologyRevision: string;
  readonly primitiveIndex: number;
  readonly triangleIndex: number;
  readonly barycentric: CharacterGroomVector3;
  readonly localNormal: CharacterGroomVector3;
}

export interface CharacterGroomGuidePoint {
  readonly position: CharacterGroomVector3;
  readonly width: number;
  readonly twist: number;
  readonly surfaceAnchor?: CharacterGroomSurfaceAnchor;
}

export interface CharacterGroomGuideCurve {
  readonly guideId: string;
  /** 정규화한 머리의 위(+Y)·얼굴 앞(+Z) 기준. 생략된 기존 가이드는 원래 본 좌표를 쓴다. */
  readonly coordinateSpace?: "anatomical-head";
  readonly points: readonly CharacterGroomGuidePoint[];
  readonly status: "valid" | "needs-reprojection" | "orphaned";
}

export interface CharacterGroomProfile {
  readonly baseWidth: number;
  readonly taper: number;
  readonly lengthScale: number;
  readonly curl: number;
  readonly wave: number;
  readonly clump: number;
  readonly noise: number;
  readonly rootRotation: number;
  readonly lineOnly: boolean;
  readonly fill: boolean;
  readonly segmentsPerSpan: number;
}

export interface CharacterGroomGroup {
  readonly groupId: string;
  readonly name: string;
  readonly scalpRegionId: string;
  readonly materialId: string;
  readonly visible: boolean;
  readonly locked: boolean;
  readonly profile: CharacterGroomProfile;
  readonly guides: readonly CharacterGroomGuideCurve[];
}

export interface CharacterGroomDocument {
  readonly version: typeof CHARACTER_GROOM_DOCUMENT_VERSION;
  readonly topologyRevision: string;
  readonly groups: readonly CharacterGroomGroup[];
}

export interface CharacterGroomRibbon {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  readonly bounds: {
    readonly minimum: CharacterGroomVector3;
    readonly maximum: CharacterGroomVector3;
  };
}

export class CharacterGroomDocumentError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = "CharacterGroomDocumentError";
  }
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,255}$/u;

function finite(value: number): boolean {
  return Number.isFinite(value);
}

function finiteVector(value: readonly number[], length: number): boolean {
  return value.length === length && value.every(finite);
}

export function freezeCharacterGroomPoint(point: CharacterGroomGuidePoint): CharacterGroomGuidePoint {
  return Object.freeze({
    ...point,
    position: Object.freeze([...point.position] as [number, number, number]),
    ...(point.surfaceAnchor
      ? {
          surfaceAnchor: Object.freeze({
            ...point.surfaceAnchor,
            barycentric: Object.freeze([...point.surfaceAnchor.barycentric] as [number, number, number]),
            localNormal: Object.freeze([...point.surfaceAnchor.localNormal] as [number, number, number]),
          }),
        }
      : {}),
  });
}

function assertId(value: string, field: string): void {
  if (!ID.test(value)) {
    throw new CharacterGroomDocumentError("CHARACTER_GROOM_ID_INVALID", `${field} 형식이 올바르지 않아요.`);
  }
}

export function validateCharacterGroomPoint(point: CharacterGroomGuidePoint): void {
  if (!finiteVector(point.position, 3)) {
    throw new CharacterGroomDocumentError("CHARACTER_GROOM_POINT_INVALID", "헤어 가이드 위치가 올바르지 않아요.");
  }
  if (!finite(point.width) || point.width <= 0 || point.width > 1) {
    throw new CharacterGroomDocumentError("CHARACTER_GROOM_POINT_INVALID", "헤어 가이드 폭은 0보다 크고 1 이하여야 해요.");
  }
  if (!finite(point.twist) || Math.abs(point.twist) > Math.PI * 16) {
    throw new CharacterGroomDocumentError("CHARACTER_GROOM_POINT_INVALID", "헤어 가이드 회전값이 올바르지 않아요.");
  }
  const anchor = point.surfaceAnchor;
  if (!anchor) return;
  assertId(anchor.meshAssetId, "surfaceAnchor.meshAssetId");
  assertId(anchor.topologyRevision, "surfaceAnchor.topologyRevision");
  if (!Number.isSafeInteger(anchor.primitiveIndex) || anchor.primitiveIndex < 0
    || !Number.isSafeInteger(anchor.triangleIndex) || anchor.triangleIndex < 0
    || !finiteVector(anchor.barycentric, 3)
    || !finiteVector(anchor.localNormal, 3)) {
    throw new CharacterGroomDocumentError("CHARACTER_GROOM_ANCHOR_INVALID", "헤어 루트 표면 앵커가 올바르지 않아요.");
  }
}

export function validateCharacterGroomProfile(profile: CharacterGroomProfile): void {
  const zeroToOne = [profile.taper, profile.curl, profile.wave, profile.clump, profile.noise];
  if (!zeroToOne.every((value) => finite(value) && value >= 0 && value <= 1)) {
    throw new CharacterGroomDocumentError("CHARACTER_GROOM_PROFILE_INVALID", "헤어 프로필 가중치는 0~1이어야 해요.");
  }
  if (!finite(profile.baseWidth) || profile.baseWidth <= 0 || profile.baseWidth > 1
    || !finite(profile.lengthScale) || profile.lengthScale <= 0 || profile.lengthScale > 8
    || !finite(profile.rootRotation) || Math.abs(profile.rootRotation) > Math.PI * 16
    || !Number.isSafeInteger(profile.segmentsPerSpan)
    || profile.segmentsPerSpan < 1 || profile.segmentsPerSpan > 32) {
    throw new CharacterGroomDocumentError("CHARACTER_GROOM_PROFILE_INVALID", "헤어 프로필 범위가 올바르지 않아요.");
  }
}

export function createEmptyCharacterGroomDocument(
  topologyRevision = "unbound-topology",
): CharacterGroomDocument {
  return Object.freeze({
    version: CHARACTER_GROOM_DOCUMENT_VERSION,
    topologyRevision,
    groups: Object.freeze([]),
  });
}

export function validateCharacterGroomDocument(
  input: CharacterGroomDocument,
): CharacterGroomDocument {
  if (input.version !== CHARACTER_GROOM_DOCUMENT_VERSION) {
    throw new CharacterGroomDocumentError("CHARACTER_GROOM_VERSION_UNSUPPORTED", "지원하지 않는 Groom 문서 버전이에요.");
  }
  assertId(input.topologyRevision, "topologyRevision");
  if (!Array.isArray(input.groups) || input.groups.length > 256) {
    throw new CharacterGroomDocumentError("CHARACTER_GROOM_GROUP_LIMIT", "Groom 그룹 수가 허용 범위를 벗어났어요.");
  }
  const groupIds = new Set<string>();
  const guideIds = new Set<string>();
  const groups = input.groups.map((group) => {
    assertId(group.groupId, "groupId");
    assertId(group.scalpRegionId, "scalpRegionId");
    assertId(group.materialId, "materialId");
    if (groupIds.has(group.groupId)) {
      throw new CharacterGroomDocumentError("CHARACTER_GROOM_DUPLICATE_ID", `중복 Groom 그룹 ID가 있어요: ${group.groupId}`);
    }
    groupIds.add(group.groupId);
    validateCharacterGroomProfile(group.profile);
    if (!Array.isArray(group.guides) || group.guides.length > 20_000) {
      throw new CharacterGroomDocumentError("CHARACTER_GROOM_GUIDE_LIMIT", `${group.name} 가이드 수가 허용 범위를 벗어났어요.`);
    }
    const guides = group.guides.map((guide: CharacterGroomGuideCurve) => {
      assertId(guide.guideId, "guideId");
      if (guide.coordinateSpace !== undefined && guide.coordinateSpace !== "anatomical-head") {
        throw new CharacterGroomDocumentError("CHARACTER_GROOM_POINT_INVALID", "헤어 가이드 좌표계를 확인할 수 없어요.");
      }
      if (guideIds.has(guide.guideId)) {
        throw new CharacterGroomDocumentError("CHARACTER_GROOM_DUPLICATE_ID", `중복 Groom 가이드 ID가 있어요: ${guide.guideId}`);
      }
      guideIds.add(guide.guideId);
      if (!Array.isArray(guide.points) || guide.points.length < 2 || guide.points.length > 2048) {
        throw new CharacterGroomDocumentError("CHARACTER_GROOM_POINT_LIMIT", `${guide.guideId} 가이드는 2~2048개의 점이 필요해요.`);
      }
      guide.points.forEach(validateCharacterGroomPoint);
      return Object.freeze({
        ...guide,
        points: Object.freeze(guide.points.map(freezeCharacterGroomPoint)),
      });
    });
    return Object.freeze({
      ...group,
      profile: Object.freeze({ ...group.profile }),
      guides: Object.freeze(guides),
    });
  });
  return Object.freeze({
    version: CHARACTER_GROOM_DOCUMENT_VERSION,
    topologyRevision: input.topologyRevision,
    groups: Object.freeze(groups),
  });
}
