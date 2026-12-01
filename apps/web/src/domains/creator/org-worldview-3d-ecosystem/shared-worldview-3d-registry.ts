/**
 * 공유 3D 에셋 시맨틱 버저닝(지오메트리 비복제 변형 브랜치) ·
 * 다작품 세계관 정본 계승 및 델타 병합 엔진.
 * 파급 범위(Blast-Radius), 듀오 핸드셰이크, 기업 포렌식/출고/배부 계약을 함께 재수출한다.
 */

import {
  computeOrgLedgerSha256,
  isSafePositiveInt,
  isSafePositiveTimestampMs,
  isValidSha256Digest,
  normalizeNonEmptyText,
  type Sha256Digest,
} from "../org-universe-and-asset-vault/org-ledger-crypto";
import {
  compareCodeUnits,
  isForbiddenObjectKey,
} from "../studio-ip-dealroom-story-and-fandom/hmac-sha256-primitives";
import {
  type AssetVariantKind,
  type BaseWorldview,
  type DestructionState,
  type GlobalLocalizationLocale,
  type MeshCompressionBudget,
  type OrganizationScaleTier,
  type RightsBomComplianceRecord,
  type SeasonKind,
  type Shared3dAssetBase,
  type Shared3dAssetVariantBranch,
  type TitleDeltaOverride,
} from "./org-ecosystem-types";
import { getOrganizationTierProfile } from "./org-tier-capability-matrix";

export {
  computeSharedAssetBlastRadius,
  type BlastRadiusImpactReport,
  type BlastRadiusSeverity,
  type BlastRadiusTitleImpact,
  type SharedChangeKind,
} from "./worldview-blast-radius";

export {
  settleDuoRevenueAndCreditLedger,
  validateDuoSplitRoleHandshake,
  type DuoCanonDriftAlert,
  type DuoCreditAllocationLine,
  type DuoPartnerAssignment,
  type DuoRevenueAndCreditLedgerResult,
  type DuoScopeActiveLock,
  type DuoStageHandshakeInput,
  type DuoStageHandshakeResult,
} from "./duo-split-role-handshake";

export {
  bindForensicOutsourceWatermark,
  computeCostCenterChargebackLedger,
  evaluateMultiMediaExportGate,
  verifyForensicOutsourceWatermark,
  type CostCenterChargebackLedgerResult,
  type CostCenterChargebackSummary,
  type CostCenterUsageEntry,
  type MultiMediaExportGateDecision,
  type MultiMediaExportGateRequest,
} from "./enterprise-forensic-export-ledger";

const SEMVER_PATTERN = /^v?(\d+)\.(\d+)(?:\.(\d+))?$/u;

/** 시맨틱 버전 문자열("1.0.0" 또는 "v1.1")을 3-튜플로 파싱한다. */
export function parseSemanticVersion(version: string): readonly [number, number, number] {
  const match = SEMVER_PATTERN.exec(version.trim());
  if (!match) {
    throw new RangeError(`시맨틱 버전 형식이 올바르지 않습니다: ${version}`);
  }
  return [
    Number.parseInt(match[1], 10),
    Number.parseInt(match[2], 10),
    match[3] ? Number.parseInt(match[3], 10) : 0,
  ] as const;
}

export function compareSemanticVersions(left: string, right: string): number {
  const a = parseSemanticVersion(left);
  const b = parseSemanticVersion(right);
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

export interface CreateShared3dAssetBaseInput {
  readonly assetId: string;
  readonly orgId: string;
  readonly nameKo: string;
  readonly semanticVersion: string;
  readonly geometryChecksum: Sha256Digest;
  readonly defaultSkinId: string;
  readonly compression: MeshCompressionBudget;
  readonly rightsBom: RightsBomComplianceRecord;
  readonly supportedLodLevels?: readonly number[];
  readonly watertightWallThicknessMm?: number | null;
  readonly createdAtMs: number;
}

/** KTX2/Meshopt 예산·매니폴드 무결성·SHA-256을 검증하고 공유 3D 원본 에셋을 등록한다. */
export function createShared3dAssetBase(input: CreateShared3dAssetBaseInput): Shared3dAssetBase {
  const assetId = normalizeNonEmptyText(input.assetId);
  const orgId = normalizeNonEmptyText(input.orgId);
  const nameKo = normalizeNonEmptyText(input.nameKo);
  const defaultSkinId = normalizeNonEmptyText(input.defaultSkinId);
  if (!assetId || !orgId || !nameKo || !defaultSkinId || isForbiddenObjectKey(assetId)) {
    throw new RangeError("공유 3D 에셋 기본 식별자와 이름은 비어 있거나 금지 키일 수 없습니다.");
  }
  parseSemanticVersion(input.semanticVersion);
  if (!isValidSha256Digest(input.geometryChecksum) || !isSafePositiveTimestampMs(input.createdAtMs)) {
    throw new RangeError("3D 지오메트리 SHA-256 체크섬과 생성 시각이 유효해야 합니다.");
  }

  const c = input.compression;
  if (
    !isSafePositiveInt(c.triangleCount) ||
    !isSafePositiveInt(c.maxTrianglesAllowed) ||
    c.triangleCount > c.maxTrianglesAllowed
  ) {
    throw new RangeError(
      `삼각형 예산 초과 또는 비정상 값입니다(${c.triangleCount}/${c.maxTrianglesAllowed}).`,
    );
  }
  if (
    !Number.isFinite(c.textureMemoryMb) ||
    !Number.isFinite(c.maxTextureMemoryMb) ||
    c.textureMemoryMb <= 0 ||
    c.textureMemoryMb > c.maxTextureMemoryMb
  ) {
    throw new RangeError(
      `텍스처 메모리 예산 초과입니다(${c.textureMemoryMb}MB/${c.maxTextureMemoryMb}MB).`,
    );
  }
  if (!c.meshoptCompressed || !c.ktx2TexturesEncoded) {
    throw new RangeError("공유 3D 에셋은 Meshopt 및 KTX2 압축을 모두 완료해야 등록할 수 있습니다.");
  }
  if (
    c.nonManifoldEdgeCount !== 0 ||
    c.looseVertexCount !== 0 ||
    !isSafePositiveInt(c.geometryBytes)
  ) {
    throw new RangeError(
      "비매니폴드 엣지·고립 정점이 0개이고 유효한 지오메트리 바이트 크기가 필요합니다.",
    );
  }

  const supportedLodLevels = [...new Set(input.supportedLodLevels ?? [0])].sort((a, b) => a - b);
  const watertightWallThicknessMm = input.watertightWallThicknessMm ?? null;
  const recordCore = {
    assetId,
    orgId,
    nameKo,
    semanticVersion: input.semanticVersion.trim(),
    geometryChecksum: input.geometryChecksum,
    defaultSkinId,
    compression: c,
    rightsBom: input.rightsBom,
    supportedLodLevels,
    watertightWallThicknessMm,
    createdAtMs: input.createdAtMs,
  };
  return {
    ...recordCore,
    assetDigest: computeOrgLedgerSha256("toonstudio.shared3d.base.v1", recordCore),
  };
}

export interface BranchShared3dAssetVariantInput {
  readonly tier: OrganizationScaleTier;
  readonly variantId: string;
  readonly variantVersion: string;
  readonly kind: AssetVariantKind;
  readonly labelKo: string;
  readonly skinId?: string;
  readonly season?: SeasonKind;
  readonly destructionState?: DestructionState;
  readonly locale?: GlobalLocalizationLocale;
  readonly materialOverrideChecksum: Sha256Digest;
  readonly createdAtMs: number;
}

/** 원본 지오메트리를 복제하지 않고 계절·파손·De-lit 스킨·현지 간판 시맨틱 변형 브랜치를 분기한다. */
export function branchShared3dAssetVariant(
  base: Shared3dAssetBase,
  existingVariants: readonly Shared3dAssetVariantBranch[],
  input: BranchShared3dAssetVariantInput,
): Shared3dAssetVariantBranch {
  const profile = getOrganizationTierProfile(input.tier);
  if (!profile.sharedAssetPoolSemanticBranching && input.kind !== "delit_skin") {
    throw new Error(
      `${profile.labelKo} 등급에서는 스튜디오 시맨틱 변형 브랜칭을 지원하지 않습니다.`,
    );
  }
  const variantId = normalizeNonEmptyText(input.variantId);
  const labelKo = normalizeNonEmptyText(input.labelKo);
  if (!variantId || !labelKo || isForbiddenObjectKey(variantId)) {
    throw new RangeError("변형 브랜치 ID와 한글 라벨이 유효해야 합니다.");
  }
  if (
    !isValidSha256Digest(input.materialOverrideChecksum) ||
    !isSafePositiveTimestampMs(input.createdAtMs)
  ) {
    throw new RangeError("머티리얼 오버라이드 SHA-256 체크섬과 생성 시각이 유효해야 합니다.");
  }
  if (compareSemanticVersions(input.variantVersion, base.semanticVersion) <= 0) {
    throw new RangeError(
      `변형 버전(${input.variantVersion})은 원본 버전(${base.semanticVersion})보다 높아야 합니다.`,
    );
  }

  const sameParent = existingVariants.filter((item) => item.parentAssetId === base.assetId);
  if (
    sameParent.some(
      (item) => item.variantId === variantId || item.variantVersion === input.variantVersion.trim(),
    )
  ) {
    throw new Error(`이미 등록된 변형 ID 또는 버전입니다(${variantId} / ${input.variantVersion}).`);
  }
  if (input.kind === "delit_skin") {
    const existingDelitSkins = sameParent.filter((item) => item.kind === "delit_skin").length;
    if (existingDelitSkins >= profile.maxDelitSkinsPerGeometry) {
      throw new Error(
        `동일 지오메트리당 De-lit 스킨 상한(${profile.maxDelitSkinsPerGeometry}종)을 초과했습니다.`,
      );
    }
  }

  const core = {
    variantId,
    parentAssetId: base.assetId,
    parentVersion: base.semanticVersion,
    variantVersion: input.variantVersion.trim(),
    kind: input.kind,
    labelKo,
    inheritedGeometryChecksum: base.geometryChecksum,
    geometryDuplicated: false as const,
    sharedGeometryBytesSaved: base.compression.geometryBytes,
    ...(input.skinId ? { skinId: input.skinId } : {}),
    ...(input.season ? { season: input.season } : {}),
    ...(input.destructionState ? { destructionState: input.destructionState } : {}),
    ...(input.locale ? { locale: input.locale } : {}),
    materialOverrideChecksum: input.materialOverrideChecksum,
    createdAtMs: input.createdAtMs,
  };
  return {
    ...core,
    branchDigest: computeOrgLedgerSha256("toonstudio.shared3d.variant.v1", core),
  };
}

export interface ResolvedSceneAssetBinding {
  readonly assetId: string;
  readonly nameKo: string;
  readonly activeVersion: string;
  readonly activeVariantId: string | null;
  readonly activeSkinId: string;
  readonly geometryChecksum: Sha256Digest;
  readonly geometryDuplicated: false;
  readonly sharedGeometryBytesSaved: number;
  readonly activeSeason: SeasonKind;
  readonly activeDestructionState: DestructionState;
  readonly activeLocale: GlobalLocalizationLocale;
}

export interface ResolvedTitleSceneGraphResult {
  readonly ok: boolean;
  readonly titleId: string;
  readonly parentWorldviewId: string;
  readonly effectiveEraYear: number;
  readonly effectiveSeason: SeasonKind;
  readonly effectiveDestructionState: DestructionState;
  readonly effectiveLocale: GlobalLocalizationLocale;
  readonly effectiveAssets: readonly ResolvedSceneAssetBinding[];
  readonly effectiveCostumes: Readonly<Record<string, string>>;
  readonly totalSharedGeometryBytesSaved: number;
  readonly blockedImmutableRuleIds: readonly string[];
  readonly blockReasonsKo: readonly string[];
  readonly resolvedSceneHash: Sha256Digest | null;
}

/** 상위 세계관 정본과 자식 타이틀 델타 오버라이드를 병합해 실효 3D 씬 그래프를 결정론적으로 산출한다. */
export function resolveTitleWorldviewSceneGraph(params: {
  readonly baseWorldview: BaseWorldview;
  readonly titleDelta: TitleDeltaOverride;
  readonly baseAssets: readonly Shared3dAssetBase[];
  readonly variantBranches: readonly Shared3dAssetVariantBranch[];
}): ResolvedTitleSceneGraphResult {
  const { baseWorldview, titleDelta, baseAssets, variantBranches } = params;
  const blockReasonsKo: string[] = [];
  const blockedImmutableRuleIds: string[] = [];

  if (
    titleDelta.orgId !== baseWorldview.orgId ||
    titleDelta.parentWorldviewId !== baseWorldview.worldviewId
  ) {
    blockReasonsKo.push("자식 타이틀의 조직 ID 또는 상위 세계관 ID가 일치하지 않습니다.");
  }
  if (
    !Number.isSafeInteger(baseWorldview.baseEraYear) ||
    !Number.isSafeInteger(titleDelta.eraOffsetYears) ||
    !isSafePositiveInt(baseWorldview.baseRevision)
  ) {
    blockReasonsKo.push("연대 오프셋 또는 세계관 기준 리비전이 유효한 정수가 아닙니다.");
  }

  for (const rule of baseWorldview.canonRules) {
    if (
      Object.prototype.hasOwnProperty.call(titleDelta.canonRuleOverrides, rule.ruleId) &&
      rule.immutable &&
      !titleDelta.enterpriseStewardOverrideApproved
    ) {
      blockedImmutableRuleIds.push(rule.ruleId);
      blockReasonsKo.push(
        `변경 불가 세계관 규칙(${rule.ruleId}: ${rule.statementKo})을 승인 없이 덮어쓸 수 없습니다.`,
      );
    }
  }

  const baseAssetMap = new Map<string, Shared3dAssetBase>(
    baseAssets.map((asset) => [asset.assetId, asset]),
  );
  const variantMap = new Map<string, Shared3dAssetVariantBranch>(
    variantBranches.map((variant) => [variant.variantId, variant]),
  );

  const effectiveSeason = titleDelta.seasonOverride ?? baseWorldview.defaultSeason;
  const effectiveDestructionState =
    titleDelta.destructionStateOverride ?? baseWorldview.defaultDestructionState;
  const effectiveLocale = titleDelta.localeSignageOverride ?? baseWorldview.defaultLocale;
  const effectiveAssets: ResolvedSceneAssetBinding[] = [];
  let totalSharedGeometryBytesSaved = 0;

  for (const assetId of [...new Set(baseWorldview.sharedAssetIds)].sort(compareCodeUnits)) {
    const baseAsset = baseAssetMap.get(assetId);
    if (!baseAsset) {
      blockReasonsKo.push(`상위 세계관 공유 에셋(${assetId})이 레지스트리에 존재하지 않습니다.`);
      continue;
    }
    const boundVariantId = Object.prototype.hasOwnProperty.call(
      titleDelta.assetVariantBindings,
      assetId,
    )
      ? titleDelta.assetVariantBindings[assetId]
      : undefined;

    if (boundVariantId) {
      const variant = variantMap.get(boundVariantId);
      if (!variant || variant.parentAssetId !== baseAsset.assetId) {
        blockReasonsKo.push(
          `타이틀 델타가 지정한 변형(${boundVariantId})이 에셋(${assetId})에 속하지 않습니다.`,
        );
        continue;
      }
      totalSharedGeometryBytesSaved += variant.sharedGeometryBytesSaved;
      effectiveAssets.push({
        assetId: baseAsset.assetId,
        nameKo: baseAsset.nameKo,
        activeVersion: variant.variantVersion,
        activeVariantId: variant.variantId,
        activeSkinId: variant.skinId ?? baseAsset.defaultSkinId,
        geometryChecksum: baseAsset.geometryChecksum,
        geometryDuplicated: false,
        sharedGeometryBytesSaved: variant.sharedGeometryBytesSaved,
        activeSeason: variant.season ?? effectiveSeason,
        activeDestructionState: variant.destructionState ?? effectiveDestructionState,
        activeLocale: variant.locale ?? effectiveLocale,
      });
    } else {
      effectiveAssets.push({
        assetId: baseAsset.assetId,
        nameKo: baseAsset.nameKo,
        activeVersion: baseAsset.semanticVersion,
        activeVariantId: null,
        activeSkinId: baseAsset.defaultSkinId,
        geometryChecksum: baseAsset.geometryChecksum,
        geometryDuplicated: false,
        sharedGeometryBytesSaved: 0,
        activeSeason: effectiveSeason,
        activeDestructionState: effectiveDestructionState,
        activeLocale: effectiveLocale,
      });
    }
  }

  const effectiveCostumes = Object.create(null) as Record<string, string>;
  for (const key of Object.keys(baseWorldview.baselineCostumes).sort(compareCodeUnits)) {
    if (!isForbiddenObjectKey(key)) effectiveCostumes[key] = baseWorldview.baselineCostumes[key];
  }
  for (const key of Object.keys(titleDelta.costumeOverrides).sort(compareCodeUnits)) {
    if (!isForbiddenObjectKey(key)) effectiveCostumes[key] = titleDelta.costumeOverrides[key];
  }

  const effectiveEraYear = baseWorldview.baseEraYear + titleDelta.eraOffsetYears;
  if (blockReasonsKo.length > 0) {
    return {
      ok: false,
      titleId: titleDelta.titleId,
      parentWorldviewId: baseWorldview.worldviewId,
      effectiveEraYear,
      effectiveSeason,
      effectiveDestructionState,
      effectiveLocale,
      effectiveAssets: [],
      effectiveCostumes,
      totalSharedGeometryBytesSaved: 0,
      blockedImmutableRuleIds,
      blockReasonsKo,
      resolvedSceneHash: null,
    };
  }

  const resolvedSceneHash = computeOrgLedgerSha256("toonstudio.worldview.scene.resolved.v1", {
    titleId: titleDelta.titleId,
    parentWorldviewId: baseWorldview.worldviewId,
    effectiveEraYear,
    effectiveSeason,
    effectiveDestructionState,
    effectiveLocale,
    effectiveAssets,
    effectiveCostumes,
  });

  return {
    ok: true,
    titleId: titleDelta.titleId,
    parentWorldviewId: baseWorldview.worldviewId,
    effectiveEraYear,
    effectiveSeason,
    effectiveDestructionState,
    effectiveLocale,
    effectiveAssets,
    effectiveCostumes,
    totalSharedGeometryBytesSaved,
    blockedImmutableRuleIds: [],
    blockReasonsKo: [],
    resolvedSceneHash,
  };
}
