/**
 * Studio 로컬 리소스(브러시·팔레트·필터)를 커뮤니티 마켓 게시용 manifest로 직렬화한다.
 * 코드포인트 안전 길이 제한, 사용자 태그/제목 정규화, 실제 브러시 런타임 기반 호환 엔진 유도와
 * 대용량 질감/스탬프 그림 리샘플링을 한곳에서 일관되게 처리한다.
 */
import { STUDIO_MARKETPLACE_COMPATIBILITY_VERSION } from "../assets/marketplace-runtime-compatibility";
import { averageStudioGray } from "../brush/studio-brush-grain-tile-fit";
import { decodeStudioBrushPicture } from "../brush/studio-brush-picture-codec";
import { encodeStudioBrushPicture } from "../brush/studio-brush-picture-encoder";
import { resolveStudioBrushRuntime } from "../brush/studio-brush-runtime-contract";
import { sha256HexPortable } from "../studio-sha256";

import type {
  StudioCommunityPublishOptions,
  StudioCommunityShareCandidate,
  StudioCommunityShareCandidateIdentity,
} from "./community-marketplace";
import type {
  CreatorMarketplaceResourceEngine,
  CreatorMarketplaceResourceManifest,
} from "@/shared/lib/creator-marketplace-resource-contract";

import { createCreatorMarketplacePortableDelivery } from "@/platform/creator-marketplace-client";
import { isCreatorMarketplaceSemver } from "@/shared/lib/creator-marketplace-semver";
import {
  sanitizeBrushSnapshotForMarketplacePortableWithReport,
  type MarketplacePortableBrushSanitizeReport,
} from "@/shared/lib/creator-marketplace-studio-draft-handoff";

const MAX_TITLE_CODEPOINTS = 80;
const MAX_DESCRIPTION_CODEPOINTS = 1_000;
const MAX_TAG_COUNT = 8;
const MAX_TAG_CODEPOINTS = 24;

export function sliceCodePoints(text: string, maxCodePoints: number): string {
  if (maxCodePoints <= 0) return "";
  return Array.from(text.trim()).slice(0, maxCodePoints).join("");
}

export function sanitizeStudioPublishTags(
  rawTags: readonly string[] | undefined,
  fallbackKind: StudioCommunityShareCandidate["kind"],
): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const raw of rawTags ?? []) {
    const cleaned = sliceCodePoints(
      raw.replace(/^#+/u, "").replace(/\s+/gu, "-").toLowerCase(),
      MAX_TAG_CODEPOINTS,
    );
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    normalized.push(cleaned);
    if (normalized.length >= MAX_TAG_COUNT) break;
  }
  return normalized.length > 0 ? normalized : [fallbackKind, "community"];
}

export function parseStudioPublishTagsInput(input: string): string[] {
  return input
    .split(/[\s,]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

/**
 * Product pack entries retain a `creator-pack:` id in every SQLite library. Their source
 * licence/provenance is intentionally not flattened into the editable brush/filter/palette
 * record, so treating them as an authored local resource would silently relabel marketplace
 * content as `provenance: original`. Keep the publish boundary fail-closed until an explicit,
 * verifiable derivative/redistribution contract is available.
 */
export function isStudioCommunityShareableLocalResourceId(id: string): boolean {
  const normalized = id.trim().toLowerCase();
  return normalized.length > 0 && !normalized.startsWith("creator-pack:");
}

function hashText(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** Stable logical package identity for every release published from one local candidate. */
export function studioCommunityShareCandidateLegacyPackageId(
  candidate: Pick<StudioCommunityShareCandidate, "id" | "kind">,
): string {
  return `community/${candidate.kind}/${hashText(`${candidate.kind}:${candidate.id}`)}`;
}

export function studioCommunityShareCandidateLegacyIdentity(
  candidate: Pick<StudioCommunityShareCandidate, "id" | "kind">,
): StudioCommunityShareCandidateIdentity {
  const suffix = hashText(`${candidate.kind}:${candidate.id}`);
  return {
    scheme: "legacy",
    packageId: `community/${candidate.kind}/${suffix}`,
    entryId: `${candidate.kind}/${suffix}`,
  };
}

/** Collision-resistant identity used for candidates that have never been published before. */
export function studioCommunityShareCandidateIdentity(
  candidate: Pick<StudioCommunityShareCandidate, "id" | "kind">,
): StudioCommunityShareCandidateIdentity {
  const digest = sha256HexPortable(
    new TextEncoder().encode(`${candidate.kind}\0${candidate.id}`),
  );
  const suffix = `v2-${digest}`;
  return {
    scheme: "v2",
    packageId: `community/${candidate.kind}/${suffix}`,
    entryId: `${candidate.kind}/${suffix}`,
  };
}

export function studioCommunityShareCandidatePackageId(
  candidate: Pick<StudioCommunityShareCandidate, "id" | "kind">,
): string {
  return studioCommunityShareCandidateIdentity(candidate).packageId;
}

function resolveStudioCommunityShareCandidateIdentity(
  candidate: Pick<StudioCommunityShareCandidate, "id" | "kind">,
  requested: StudioCommunityShareCandidateIdentity | undefined,
): StudioCommunityShareCandidateIdentity {
  const v2 = studioCommunityShareCandidateIdentity(candidate);
  const legacy = studioCommunityShareCandidateLegacyIdentity(candidate);
  const identity = requested ?? v2;
  const expected = identity.scheme === "legacy" ? legacy : v2;
  if (
    identity.packageId !== expected.packageId
    || identity.entryId !== expected.entryId
  ) {
    throw new Error("게시 후보와 맞지 않는 package identity예요.");
  }
  return expected;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** 브러시 스냅샷의 실제 런타임 엔진·프로그램 조합을 바탕으로 호환 엔진 목록을 유도한다. */
export function deriveStudioCommunityPublishEngines(
  candidate: StudioCommunityShareCandidate,
): CreatorMarketplaceResourceEngine[] {
  if (candidate.kind !== "brush") return ["canvas2d"];
  const rawSnapshot = candidate.definition.snapshot;
  if (!isPlainRecord(rawSnapshot)) return ["canvas2d"];
  const engines = new Set<CreatorMarketplaceResourceEngine>(["canvas2d"]);
  const runtime = resolveStudioBrushRuntime(rawSnapshot.brushId);
  const enginePrograms = isPlainRecord(rawSnapshot.enginePrograms) ? rawSnapshot.enginePrograms : null;
  const oilProgram = enginePrograms && isPlainRecord(enginePrograms.oil) ? enginePrograms.oil : null;
  const materialProgram = enginePrograms && isPlainRecord(enginePrograms.material) ? enginePrograms.material : null;
  const usesGpuAcceleratedBrush =
    runtime.contract.engine === "oil-ribbon"
    || runtime.contract.engine === "watercolor-dabs"
    || Boolean(oilProgram?.impastoRelief || oilProgram?.bristlePhysics)
    || Boolean(materialProgram);
  if (usesGpuAcceleratedBrush) {
    engines.add("webgl2");
  }
  if (materialProgram) {
    engines.add("webgpu");
  }
  return [...engines];
}

const STRICT_BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/u;

export function resampleCodecGrainPicture(
  picture: Readonly<{ width: number; height: number; data: string }>,
  maxChars: number,
): Readonly<{ width: number; height: number; data: string }> | null {
  if (
    !Number.isSafeInteger(picture.width)
    || !Number.isSafeInteger(picture.height)
    || picture.width < 1
    || picture.height < 1
    || picture.width > 1_024
    || picture.height > 1_024
    || picture.width * picture.height > 65_536
    || picture.data.length === 0
    || picture.data.length % 4 !== 0
    || picture.data.startsWith("iVBORw0KGgo")
    || !STRICT_BASE64_RE.test(picture.data)
  ) {
    return null;
  }
  try {
    const texels = decodeStudioBrushPicture(picture);
    const maxBytes = Math.max(16, Math.floor(maxChars / 4) * 3);
    for (const side of [24, 16] as const) {
      const targetWidth = Math.min(picture.width, side);
      const targetHeight = Math.min(picture.height, side);
      const gray = averageStudioGray(texels, picture.width, picture.height, targetWidth, targetHeight);
      const encoded = encodeStudioBrushPicture(targetWidth, targetHeight, gray, maxBytes);
      if (encoded.data.length <= maxChars) return encoded;
    }
    return null;
  } catch {
    return null;
  }
}

export function resampleCodecTipPicture(
  picture: Readonly<{ size: number; data: string }>,
  maxChars: number,
): Readonly<{ size: number; data: string }> | null {
  if (!Number.isSafeInteger(picture.size) || picture.size < 1 || picture.size > 256) {
    return null;
  }
  const resampled = resampleCodecGrainPicture(
    { width: picture.size, height: picture.size, data: picture.data },
    maxChars,
  );
  return resampled ? { size: resampled.width, data: resampled.data } : null;
}

export async function createStudioCommunityPublishManifest(
  candidate: StudioCommunityShareCandidate,
  options: StudioCommunityPublishOptions & {
    readonly onBrushSanitizeReport?: (report: MarketplacePortableBrushSanitizeReport) => void;
  },
): Promise<CreatorMarketplaceResourceManifest> {
  if (!isStudioCommunityShareableLocalResourceId(candidate.id)) {
    throw new Error(
      "마켓이나 Creator Pack에서 설치한 자료는 원본 출처와 재배포 권한을 지키며 게시할 경로가 없어서 다시 공유할 수 없어요.",
    );
  }
  if (!options.creatorOwnsRights) {
    throw new Error("직접 만들었거나 게시, 재배포 권리를 가진 리소스만 공유할 수 있어요.");
  }
  if (options.recognizableMarketplaceDerivative) {
    throw new Error("다른 마켓 상품을 복제했거나 알아볼 수 있게 변형한 자료는 공유할 수 없어요.");
  }
  const resolvedTitle = sliceCodePoints(options.title ?? candidate.name, MAX_TITLE_CODEPOINTS);
  if (resolvedTitle.length === 0) {
    throw new Error("게시할 리소스 이름을 입력해 주세요.");
  }
  const resourceVersion = options.resourceVersion.trim();
  if (!isCreatorMarketplaceSemver(resourceVersion)) {
    throw new Error(
      "릴리스 버전은 1.2.3 같은 정확한 SemVer 형식이어야 해요. 숫자 prerelease에는 앞자리에 0을 쓸 수 없어요.",
    );
  }
  let definition = candidate.definition;
  if (candidate.kind === "brush") {
    const rawSnapshot = definition.snapshot;
    if (isPlainRecord(rawSnapshot)) {
      const sanitized = sanitizeBrushSnapshotForMarketplacePortableWithReport(rawSnapshot, {
        mode: "publish",
        resamplePicture: resampleCodecGrainPicture,
        resampleTipPicture: resampleCodecTipPicture,
        onReport: options.onBrushSanitizeReport,
      });
      definition = {
        ...definition,
        snapshot: sanitized.snapshot,
      };
    }
  }
  const delivery = await createCreatorMarketplacePortableDelivery(
    candidate.kind,
    definition,
  );
  const identity = resolveStudioCommunityShareCandidateIdentity(
    candidate,
    options.resolvedIdentity,
  );
  const releaseNotes = options.releaseNotes?.trim();
  const attributionText = options.attributionText?.trim() ?? "";
  const description = sliceCodePoints(options.description ?? "", MAX_DESCRIPTION_CODEPOINTS);
  const tags = sanitizeStudioPublishTags(options.tags, candidate.kind);
  const engines = deriveStudioCommunityPublishEngines(candidate);

  return {
    schemaVersion: 1,
    packageId: identity.packageId,
    name: resolvedTitle,
    description,
    ...(releaseNotes ? { releaseNotes } : {}),
    kind: candidate.kind,
    resourceVersion,
    minimumStudioVersion: STUDIO_MARKETPLACE_COMPATIBILITY_VERSION,
    tags,
    license: options.license,
    attributionText,
    containsAi: options.containsAi,
    rightsConfirmed: true,
    provenance: { origin: "original", authoredByPublisher: true },
    compatibility: { engines },
    entries: [{
      id: identity.entryId,
      kind: candidate.kind,
      name: resolvedTitle,
      delivery,
    }],
  };
}
