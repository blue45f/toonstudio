/**
 * 단일 3D 무대 멀티컷 Depth · Normal · ID-Mask 패스 일괄 플래너 및
 * append-only 해시 이벤트 로그 기반 비파괴 수술적 부분 패치(Surgical Region Patch) 스택 엔진.
 *
 * - P1-7: 추가(append)와 롤백(rollback)을 모두 append-only 해시 체인 이벤트 로그로 연결하고,
 *   선택적 서버 HMAC 헤드 봉인(`headSealHmac`)으로 거부된 패치 부활·이력 삭제·상태 변조를 원천 차단한다.
 * - `cutId` 프로토타입 키 차단, `targetMaskId` 정수 범위, 마스크-영역 일치, `patchId` 유일성,
 *   `patches/<cutId>/` 출력 경로 봉쇄, BOM 출처 런타임 검증을 강제한다.
 */

import {
  canonicalSerialize,
  constantTimeEqualHex,
  hasUnsafePathOrTraversal,
  hmacSha256Hex,
  isAllowedStudioAssetUri,
  isStrictSafeIdentifier,
  sha256Hex,
  utf8ByteLength,
} from "./deterministic-crypto";

export type StageRenderPassKind = "depth" | "normal" | "id-mask";
export type SurgicalTargetRegion = "hand" | "expression" | "prop" | "lighting" | "silhouette";
export type ModularPartLicenseTag = "cc0" | "studio-owned" | "commercial-cleared";

export const SURGICAL_TARGET_REGIONS: readonly { readonly id: SurgicalTargetRegion; readonly labelKo: string; readonly labelEn: string }[] = [
  { id: "hand", labelKo: "손·손가락", labelEn: "Hand & Fingers" },
  { id: "expression", labelKo: "표정·눈매", labelEn: "Expression" },
  { id: "prop", labelKo: "소품·오브젝트", labelEn: "Prop" },
  { id: "lighting", labelKo: "국소 조명·그림자", labelEn: "Local Lighting" },
  { id: "silhouette", labelKo: "윤곽·실루엣", labelEn: "Silhouette" },
];

const VALID_REGION_SET: ReadonlySet<string> = new Set(SURGICAL_TARGET_REGIONS.map((r) => r.id));
const VALID_BOM_LICENSES: ReadonlySet<string> = new Set<ModularPartLicenseTag>(["cc0", "studio-owned", "commercial-cleared"]);
const SAFE_PATCH_FILE_RE = /^[A-Za-z0-9._-]+\.(?:png|webp|exr|tga)$/i;
const PATCH_HMAC_DOMAIN = "toonstudio:surgical-patch-log-seal:";
const MIN_PATCH_HMAC_SECRET_BYTES = 32;

export interface IdMaskEntityInput { readonly entityId: string; readonly label: string; readonly regionKind: SurgicalTargetRegion; readonly maskId: number; }
export interface StageCameraFrustumInput { readonly cutId: string; readonly cutLabel: string; readonly cameraPosition: readonly [number, number, number]; readonly cameraTarget: readonly [number, number, number]; readonly fovDeg: number; readonly nearClipMeters: number; readonly farClipMeters: number; readonly resolutionWidth: number; readonly resolutionHeight: number; readonly idMaskEntities: readonly IdMaskEntityInput[]; }
export interface ModularStagePartBomEntry { readonly partId: string; readonly label: string; readonly authorOrigin: "human-authored-clean"; readonly licenseTag: ModularPartLicenseTag; }
export interface StageScenePassPlanInput { readonly stageId: string; readonly stageName: string; readonly assetSourceUri: string; readonly noTrainRequired: boolean; readonly modularPartsBom?: readonly ModularStagePartBomEntry[]; readonly cameras: readonly StageCameraFrustumInput[]; }
export interface DepthPassMetadata { readonly kind: "depth"; readonly encoding: "linear-16bit-meters"; readonly nearClipMeters: number; readonly farClipMeters: number; readonly precisionMm: number; }
export interface NormalPassMetadata { readonly kind: "normal"; readonly space: "camera-tangent-rgb16f"; readonly fovDeg: number; readonly viewDirectionUnit: readonly [number, number, number]; }
export interface IdMaskPassMetadata { readonly kind: "id-mask"; readonly bitDepth: 16; readonly entities: readonly IdMaskEntityInput[]; readonly maskIdToEntityId: Readonly<Record<number, string>>; }
export interface CutRenderPassBundle { readonly cutId: string; readonly cutLabel: string; readonly resolutionWidth: number; readonly resolutionHeight: number; readonly aspectRatio: number; readonly cameraDistanceMeters: number; readonly depthPass: DepthPassMetadata; readonly normalPass: NormalPassMetadata; readonly idMaskPass: IdMaskPassMetadata; readonly cutPassHash: string; }
export interface MulticutPassPlan { readonly stageId: string; readonly stageName: string; readonly assetSourceUri: string; readonly noTrainRequired: true; readonly humanBomCount: number; readonly bomIntegrityHash: string; readonly cutBundles: readonly CutRenderPassBundle[]; readonly cutBundlesById: Readonly<Record<string, CutRenderPassBundle>>; readonly passBundleHash: string; }
export type PatchSecurityErrorCode =
  | "NO_TRAIN_POLICY_REQUIRED" | "PATH_TRAVERSAL_BLOCKED" | "INVALID_CAMERA_FRUSTUM" | "INVALID_ID_MASK"
  | "INVALID_BOM_PROVENANCE" | "INVALID_NORMALIZED_REGION" | "INVALID_PATCH_TARGET" | "DUPLICATE_PATCH_ID"
  | "INVALID_FEATHER_RADIUS" | "EMPTY_INSTRUCTION" | "WEAK_HMAC_SECRET" | "STACK_TAMPERED";
export interface PatchSecurityError { readonly code: PatchSecurityErrorCode; readonly message: string; }
export interface MulticutPassPlanResult { readonly ok: boolean; readonly plan: MulticutPassPlan | null; readonly errors: readonly PatchSecurityError[]; }
export interface NormalizedRegionBox { readonly x: number; readonly y: number; readonly width: number; readonly height: number; }
export interface SurgicalPatchRequest { readonly patchId?: string; readonly cutId: string; readonly regionKind: SurgicalTargetRegion; readonly targetMaskId: number; readonly normalizedBox: NormalizedRegionBox; readonly featherPx: number; readonly promptInstruction: string; readonly preserveDepthLock: boolean; readonly preserveNormalLock: boolean; readonly noTrainRequired: boolean; readonly outputAssetPath?: string; readonly createdBy?: string; }
export interface SurgicalPatchEntry { readonly patchId: string; readonly revisionIndex: number; readonly cutId: string; readonly regionKind: SurgicalTargetRegion; readonly targetMaskId: number; readonly targetEntityId: string; readonly normalizedBox: NormalizedRegionBox; readonly featherPx: number; readonly promptInstruction: string; readonly preserveDepthLock: boolean; readonly preserveNormalLock: boolean; readonly outputAssetPath: string; readonly affectedAreaRatio: number; readonly preservedAreaRatio: number; readonly baseCutHash: string; readonly patchContentHash: string; readonly chainedStackHash: string; readonly status: "active" | "rolled-back"; readonly createdBy: string; }
export interface SurgicalPatchEvent { readonly eventIndex: number; readonly type: "append" | "rollback"; readonly patchId: string; readonly targetPatchIds: readonly string[]; readonly payloadHash: string; readonly prevEventHash: string; readonly eventHash: string; }
export interface SurgicalPatchStack { readonly stageId: string; readonly baseBundleHash: string; readonly entries: readonly SurgicalPatchEntry[]; readonly eventLog: readonly SurgicalPatchEvent[]; readonly logHeadHash: string; readonly activeHeadHash: string; readonly headSealHmac: string | null; readonly activeCount: number; readonly rolledBackCount: number; }
export interface SurgicalPatchMutationResult { readonly ok: boolean; readonly stack: SurgicalPatchStack; readonly addedEntry: SurgicalPatchEntry | null; readonly errors: readonly PatchSecurityError[]; }
export interface SurgicalPatchRollbackResult { readonly ok: boolean; readonly stack: SurgicalPatchStack; readonly rolledBackPatchIds: readonly string[]; readonly errors: readonly PatchSecurityError[]; }
export interface SurgicalPatchVerificationResult { readonly ok: boolean; readonly verifiedEntryCount: number; readonly verifiedEventCount: number; readonly activeEntryCount: number; readonly recomputedLogHeadHash: string; readonly recomputedHeadHash: string; readonly errors: readonly PatchSecurityError[]; }

function isFiniteVec3(vec: readonly [number, number, number]): boolean {
  return Array.isArray(vec) && vec.length === 3 && Number.isFinite(vec[0]) && Number.isFinite(vec[1]) && Number.isFinite(vec[2]);
}

function isConfinedPatchOutputPath(cutId: string, outputPath: string): boolean {
  if (hasUnsafePathOrTraversal(outputPath)) return false;
  const prefix = `patches/${cutId}/`;
  if (!outputPath.startsWith(prefix)) return false;
  const filename = outputPath.slice(prefix.length);
  return filename.length > 0 && !filename.includes("/") && SAFE_PATCH_FILE_RE.test(filename);
}

function computeEventHash(event: Omit<SurgicalPatchEvent, "eventHash">): string {
  return sha256Hex(canonicalSerialize(event));
}

function computeHeadSealHmac(logHeadHash: string, activeHeadHash: string, hmacSecret: string): string {
  return hmacSha256Hex(hmacSecret, `${PATCH_HMAC_DOMAIN}${logHeadHash}:${activeHeadHash}`);
}

/** 정규화 [0, 1] 사각 영역의 유한수·경계·양의 면적을 엄격 검증한다. */
export function validateNormalizedRegionBox(box: NormalizedRegionBox): PatchSecurityError | null {
  const { x, y, width, height } = box;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) {
    return { code: "INVALID_NORMALIZED_REGION", message: "패치 영역 좌표에 유한하지 않은 값(NaN/Infinity)이 포함되어 차단되었습니다." };
  }
  if (x < 0 || y < 0 || width <= 0 || height <= 0) {
    return { code: "INVALID_NORMALIZED_REGION", message: "패치 영역 좌표는 음수일 수 없으며 너비·높이는 0보다 커야 합니다." };
  }
  if (x > 1 || y > 1 || x + width > 1 + 1e-9 || y + height > 1 + 1e-9) {
    return { code: "INVALID_NORMALIZED_REGION", message: "패치 영역이 정규화 캔버스 범위 [0, 1]을 벗어나 차단되었습니다." };
  }
  return null;
}

/** 단일 3D 무대에서 멀티컷 Depth·Normal·ID-Mask 패스 번들과 BOM 출처를 일괄 검증·계획한다. */
export function planMulticutStagePasses(input: StageScenePassPlanInput): MulticutPassPlanResult {
  const errors: PatchSecurityError[] = [];
  if (input.noTrainRequired !== true) {
    errors.push({ code: "NO_TRAIN_POLICY_REQUIRED", message: "AI 비학습(noTrainRequired: true) 정책이 필수입니다." });
  }
  if (!isStrictSafeIdentifier(input.stageId)) {
    errors.push({ code: "PATH_TRAVERSAL_BLOCKED", message: `안전하지 않은 무대 ID가 차단되었습니다: ${String(input.stageId)}` });
  }
  if (!isAllowedStudioAssetUri(input.assetSourceUri)) {
    errors.push({ code: "PATH_TRAVERSAL_BLOCKED", message: `허용되지 않은 무대 에셋 경로가 차단되었습니다: ${String(input.assetSourceUri)}` });
  }
  if (!Array.isArray(input.cameras) || input.cameras.length === 0) {
    errors.push({ code: "INVALID_CAMERA_FRUSTUM", message: "최소 1개 이상의 컷 카메라 프러스텀이 필요합니다." });
  }

  const bomEntries = input.modularPartsBom ?? [];
  const seenPartIds = new Set<string>();
  for (const part of bomEntries) {
    if (
      !isStrictSafeIdentifier(part.partId) ||
      seenPartIds.has(part.partId) ||
      typeof part.label !== "string" ||
      !part.label.trim() ||
      part.authorOrigin !== "human-authored-clean" ||
      !VALID_BOM_LICENSES.has(part.licenseTag)
    ) {
      errors.push({ code: "INVALID_BOM_PROVENANCE", message: `유효하지 않은 인간 제작 부품 BOM 항목이 차단되었습니다: ${String(part.partId)}` });
    } else {
      seenPartIds.add(part.partId);
    }
  }

  const seenCuts = new Set<string>();
  const cutBundles: CutRenderPassBundle[] = [];

  for (const cam of input.cameras ?? []) {
    if (!isStrictSafeIdentifier(cam.cutId)) {
      errors.push({ code: "PATH_TRAVERSAL_BLOCKED", message: `안전하지 않은 컷 ID가 차단되었습니다: ${String(cam.cutId)}` });
      continue;
    }
    if (seenCuts.has(cam.cutId)) {
      errors.push({ code: "INVALID_CAMERA_FRUSTUM", message: `중복된 컷 카메라 ID입니다: ${cam.cutId}` });
      continue;
    }
    seenCuts.add(cam.cutId);

    if (!isFiniteVec3(cam.cameraPosition) || !isFiniteVec3(cam.cameraTarget)) {
      errors.push({ code: "INVALID_CAMERA_FRUSTUM", message: `${cam.cutId}: 카메라 좌표는 모두 유한수여야 합니다.` });
      continue;
    }
    const dx = cam.cameraTarget[0] - cam.cameraPosition[0];
    const dy = cam.cameraTarget[1] - cam.cameraPosition[1];
    const dz = cam.cameraTarget[2] - cam.cameraPosition[2];
    const distance = Math.hypot(dx, dy, dz);
    if (
      !Number.isFinite(distance) || distance < 1e-4 ||
      !Number.isFinite(cam.fovDeg) || cam.fovDeg < 10 || cam.fovDeg > 140 ||
      !Number.isFinite(cam.nearClipMeters) || !Number.isFinite(cam.farClipMeters) ||
      cam.nearClipMeters <= 0 || cam.farClipMeters <= cam.nearClipMeters ||
      !Number.isInteger(cam.resolutionWidth) || !Number.isInteger(cam.resolutionHeight) ||
      cam.resolutionWidth < 64 || cam.resolutionWidth > 8192 || cam.resolutionHeight < 64 || cam.resolutionHeight > 8192
    ) {
      errors.push({ code: "INVALID_CAMERA_FRUSTUM", message: `${cam.cutId}: 카메라 프러스텀 파라미터가 유효하지 않습니다.` });
      continue;
    }
    if (!Array.isArray(cam.idMaskEntities) || cam.idMaskEntities.length === 0) {
      errors.push({ code: "INVALID_ID_MASK", message: `${cam.cutId}: ID-Mask 엔티티가 최소 1개 이상 필요합니다.` });
      continue;
    }

    const maskMap: Record<number, string> = Object.create(null) as Record<number, string>;
    let maskValid = true;
    for (const entity of cam.idMaskEntities) {
      if (
        !Number.isInteger(entity.maskId) || entity.maskId < 1 || entity.maskId > 65535 ||
        !VALID_REGION_SET.has(entity.regionKind) || !isStrictSafeIdentifier(entity.entityId) ||
        Object.hasOwn(maskMap, entity.maskId)
      ) {
        errors.push({ code: "INVALID_ID_MASK", message: `${cam.cutId}: 잘못되거나 중복된 ID-Mask 엔티티(${String(entity.entityId)})입니다.` });
        maskValid = false;
        break;
      }
      maskMap[entity.maskId] = entity.entityId;
    }
    if (!maskValid) continue;

    const depthPass: DepthPassMetadata = {
      kind: "depth", encoding: "linear-16bit-meters", nearClipMeters: cam.nearClipMeters, farClipMeters: cam.farClipMeters,
      precisionMm: Number((((cam.farClipMeters - cam.nearClipMeters) * 1000) / 65535).toFixed(4)),
    };
    const normalPass: NormalPassMetadata = {
      kind: "normal", space: "camera-tangent-rgb16f", fovDeg: cam.fovDeg,
      viewDirectionUnit: [Number((dx / distance).toFixed(6)), Number((dy / distance).toFixed(6)), Number((dz / distance).toFixed(6))],
    };
    const idMaskPass: IdMaskPassMetadata = { kind: "id-mask", bitDepth: 16, entities: cam.idMaskEntities, maskIdToEntityId: maskMap };
    const cutPassHash = sha256Hex(canonicalSerialize({ stageId: input.stageId, cutId: cam.cutId, resolutionWidth: cam.resolutionWidth, resolutionHeight: cam.resolutionHeight, depthPass, normalPass, idMaskPass }));

    cutBundles.push({
      cutId: cam.cutId, cutLabel: cam.cutLabel, resolutionWidth: cam.resolutionWidth, resolutionHeight: cam.resolutionHeight,
      aspectRatio: Number((cam.resolutionWidth / cam.resolutionHeight).toFixed(4)), cameraDistanceMeters: Number(distance.toFixed(4)),
      depthPass, normalPass, idMaskPass, cutPassHash,
    });
  }

  if (errors.length > 0) return { ok: false, plan: null, errors };

  const cutBundlesById: Record<string, CutRenderPassBundle> = Object.create(null) as Record<string, CutRenderPassBundle>;
  for (const bundle of cutBundles) cutBundlesById[bundle.cutId] = bundle;
  const bomIntegrityHash = sha256Hex(canonicalSerialize(bomEntries));
  const passBundleHash = sha256Hex(canonicalSerialize({
    stageId: input.stageId, assetSourceUri: input.assetSourceUri, noTrainRequired: true, bomIntegrityHash,
    cuts: cutBundles.map((b) => [b.cutId, b.cutPassHash]),
  }));

  return {
    ok: true,
    plan: {
      stageId: input.stageId, stageName: input.stageName, assetSourceUri: input.assetSourceUri, noTrainRequired: true,
      humanBomCount: bomEntries.length, bomIntegrityHash, cutBundles, cutBundlesById, passBundleHash,
    },
    errors: [],
  };
}

function hashPatchFields(entry: Omit<SurgicalPatchEntry, "affectedAreaRatio" | "preservedAreaRatio" | "patchContentHash" | "chainedStackHash" | "status">): string {
  return sha256Hex(canonicalSerialize(entry));
}

function deriveActiveHeadHash(baseBundleHash: string, entries: readonly SurgicalPatchEntry[]): string {
  let activeHash = baseBundleHash;
  for (const entry of entries) {
    if (entry.status === "active") {
      activeHash = sha256Hex(canonicalSerialize({ prevActiveHash: activeHash, patchContentHash: entry.patchContentHash }));
    }
  }
  return activeHash;
}

/** 비파괴 수술적 부분 패치 스택(append-only 해시 이벤트 로그 포함)을 초기화한다. */
export function createSurgicalPatchStack(plan: MulticutPassPlan, options?: { readonly hmacSecret?: string }): SurgicalPatchStack {
  const headSealHmac =
    options?.hmacSecret && utf8ByteLength(options.hmacSecret) >= MIN_PATCH_HMAC_SECRET_BYTES
      ? computeHeadSealHmac(plan.passBundleHash, plan.passBundleHash, options.hmacSecret)
      : null;
  return {
    stageId: plan.stageId, baseBundleHash: plan.passBundleHash, entries: [], eventLog: [],
    logHeadHash: plan.passBundleHash, activeHeadHash: plan.passBundleHash, headSealHmac,
    activeCount: 0, rolledBackCount: 0,
  };
}

/** 특정 컷·ID-Mask 국소 영역에 비파괴 수술적 부분 패치를 append-only 이벤트 로그와 함께 추가한다. */
export function appendSurgicalRegionPatch(
  stack: SurgicalPatchStack,
  plan: MulticutPassPlan,
  request: SurgicalPatchRequest,
  options?: { readonly hmacSecret?: string },
): SurgicalPatchMutationResult {
  const errors: PatchSecurityError[] = [];
  if (request.noTrainRequired !== true) errors.push({ code: "NO_TRAIN_POLICY_REQUIRED", message: "부분 패치 요청에 AI 비학습(noTrainRequired: true) 보증이 필수입니다." });
  if (!VALID_REGION_SET.has(request.regionKind)) errors.push({ code: "INVALID_PATCH_TARGET", message: `허용되지 않은 패치 영역 유형입니다: ${String(request.regionKind)}` });
  const boxErr = validateNormalizedRegionBox(request.normalizedBox);
  if (boxErr) errors.push(boxErr);
  if (!Number.isFinite(request.featherPx) || request.featherPx < 0 || request.featherPx > 64) {
    errors.push({ code: "INVALID_FEATHER_RADIUS", message: "경계 페더(featherPx)는 0~64 범위의 유한수여야 합니다." });
  }
  if (typeof request.promptInstruction !== "string" || !request.promptInstruction.trim()) {
    errors.push({ code: "EMPTY_INSTRUCTION", message: "부분 수정 지시 문구가 비어 있습니다." });
  }
  if (options?.hmacSecret !== undefined && utf8ByteLength(options.hmacSecret) < MIN_PATCH_HMAC_SECRET_BYTES) {
    errors.push({ code: "WEAK_HMAC_SECRET", message: `HMAC 봉인 키는 최소 ${MIN_PATCH_HMAC_SECRET_BYTES}바이트 이상이어야 합니다.` });
  }

  const cutBundle =
    isStrictSafeIdentifier(request.cutId) && Object.hasOwn(plan.cutBundlesById, request.cutId)
      ? plan.cutBundlesById[request.cutId]
      : undefined;
  if (!cutBundle) {
    errors.push({ code: "INVALID_PATCH_TARGET", message: `무대 플랜에 없거나 안전하지 않은 컷 ID입니다: ${String(request.cutId)}` });
  }

  const validMaskId = Number.isInteger(request.targetMaskId) && request.targetMaskId >= 1 && request.targetMaskId <= 65535;
  const targetEntity =
    cutBundle && validMaskId
      ? cutBundle.idMaskPass.entities.find((entity) => entity.maskId === request.targetMaskId)
      : undefined;
  if (cutBundle && !targetEntity) {
    errors.push({ code: "INVALID_PATCH_TARGET", message: `컷(${request.cutId}) ID-Mask 테이블에 없는 maskId(${String(request.targetMaskId)})입니다.` });
  } else if (targetEntity && targetEntity.regionKind !== request.regionKind) {
    errors.push({
      code: "INVALID_PATCH_TARGET",
      message: `마스크 영역 불일치: maskId ${request.targetMaskId}(${targetEntity.regionKind})에 ${request.regionKind} 패치를 적용할 수 없습니다.`,
    });
  }

  const revisionIndex = stack.entries.length + 1;
  const patchId = request.patchId?.trim() || `patch-${request.cutId}-${revisionIndex}`;
  if (!isStrictSafeIdentifier(patchId)) {
    errors.push({ code: "PATH_TRAVERSAL_BLOCKED", message: `안전하지 않은 patchId입니다: ${String(patchId)}` });
  } else if (stack.entries.some((e) => e.patchId === patchId)) {
    errors.push({ code: "DUPLICATE_PATCH_ID", message: `중복된 patchId는 허용되지 않습니다: ${patchId}` });
  }

  const outputAssetPath = request.outputAssetPath ?? `patches/${request.cutId}/${request.regionKind}-rev-${revisionIndex}.png`;
  if (!cutBundle || !isConfinedPatchOutputPath(cutBundle.cutId, outputAssetPath)) {
    errors.push({ code: "PATH_TRAVERSAL_BLOCKED", message: `출력 경로는 patches/${String(request.cutId)}/ 하위의 안전한 파일명이어야 합니다: ${outputAssetPath}` });
  }

  if (errors.length > 0 || !cutBundle || !targetEntity) {
    return { ok: false, stack, addedEntry: null, errors };
  }

  const coreFields = {
    patchId, revisionIndex, cutId: cutBundle.cutId, regionKind: request.regionKind, targetMaskId: request.targetMaskId,
    targetEntityId: targetEntity.entityId, normalizedBox: { ...request.normalizedBox }, featherPx: request.featherPx,
    promptInstruction: request.promptInstruction.trim(), preserveDepthLock: request.preserveDepthLock,
    preserveNormalLock: request.preserveNormalLock, outputAssetPath, baseCutHash: cutBundle.cutPassHash,
    createdBy: request.createdBy?.trim() || "studio-creator",
  };
  const patchContentHash = hashPatchFields(coreFields);
  const eventBase: Omit<SurgicalPatchEvent, "eventHash"> = {
    eventIndex: stack.eventLog.length,
    type: "append",
    patchId,
    targetPatchIds: [patchId],
    payloadHash: patchContentHash,
    prevEventHash: stack.logHeadHash,
  };
  const eventHash = computeEventHash(eventBase);
  const event: SurgicalPatchEvent = { ...eventBase, eventHash };

  const affectedAreaRatio = Number((request.normalizedBox.width * request.normalizedBox.height).toFixed(4));
  const entry: SurgicalPatchEntry = {
    ...coreFields,
    affectedAreaRatio,
    preservedAreaRatio: Number(Math.max(0, 1 - affectedAreaRatio).toFixed(4)),
    patchContentHash,
    chainedStackHash: eventHash,
    status: "active",
  };
  const nextEntries = [...stack.entries, entry];
  const nextActiveHeadHash = deriveActiveHeadHash(stack.baseBundleHash, nextEntries);
  const headSealHmac = options?.hmacSecret ? computeHeadSealHmac(eventHash, nextActiveHeadHash, options.hmacSecret) : null;

  return {
    ok: true,
    stack: {
      stageId: stack.stageId, baseBundleHash: stack.baseBundleHash, entries: nextEntries,
      eventLog: [...stack.eventLog, event], logHeadHash: eventHash, activeHeadHash: nextActiveHeadHash,
      headSealHmac, activeCount: stack.activeCount + 1, rolledBackCount: stack.rolledBackCount,
    },
    addedEntry: entry,
    errors: [],
  };
}

/** 최신 활성 패치 또는 지정 패치 이후 항목을 해시 체인 롤백 이벤트로 기록하며 비파괴 롤백한다. */
export function rollbackSurgicalPatch(
  stack: SurgicalPatchStack,
  targetPatchId?: string,
  options?: { readonly hmacSecret?: string },
): SurgicalPatchRollbackResult {
  if (options?.hmacSecret !== undefined && utf8ByteLength(options.hmacSecret) < MIN_PATCH_HMAC_SECRET_BYTES) {
    return { ok: false, stack, rolledBackPatchIds: [], errors: [{ code: "WEAK_HMAC_SECRET", message: `HMAC 봉인 키는 최소 ${MIN_PATCH_HMAC_SECRET_BYTES}바이트 이상이어야 합니다.` }] };
  }
  const activeIndices = stack.entries.map((e, i) => (e.status === "active" ? i : -1)).filter((i) => i >= 0);
  if (activeIndices.length === 0) {
    return { ok: false, stack, rolledBackPatchIds: [], errors: [{ code: "INVALID_PATCH_TARGET", message: "롤백할 활성 부분 패치가 없습니다." }] };
  }
  const fromIdx =
    targetPatchId === undefined
      ? activeIndices[activeIndices.length - 1]
      : stack.entries.findIndex((e) => e.patchId === targetPatchId && e.status === "active");
  if (fromIdx < 0) {
    return { ok: false, stack, rolledBackPatchIds: [], errors: [{ code: "INVALID_PATCH_TARGET", message: `활성 패치 ID를 찾을 수 없습니다: ${String(targetPatchId)}` }] };
  }

  const rolledBackPatchIds: string[] = [];
  const nextEntries = stack.entries.map((entry, idx) => {
    if (idx >= fromIdx && entry.status === "active") {
      rolledBackPatchIds.push(entry.patchId);
      return { ...entry, status: "rolled-back" as const };
    }
    return entry;
  });

  const anchorPatchId = rolledBackPatchIds[0];
  const eventBase: Omit<SurgicalPatchEvent, "eventHash"> = {
    eventIndex: stack.eventLog.length,
    type: "rollback",
    patchId: anchorPatchId,
    targetPatchIds: rolledBackPatchIds,
    payloadHash: sha256Hex(canonicalSerialize({ rollbackTargets: rolledBackPatchIds })),
    prevEventHash: stack.logHeadHash,
  };
  const eventHash = computeEventHash(eventBase);
  const nextEventLog = [...stack.eventLog, { ...eventBase, eventHash }];
  const nextActiveHeadHash = deriveActiveHeadHash(stack.baseBundleHash, nextEntries);
  const activeCount = nextEntries.filter((e) => e.status === "active").length;
  const headSealHmac = options?.hmacSecret ? computeHeadSealHmac(eventHash, nextActiveHeadHash, options.hmacSecret) : null;

  return {
    ok: true,
    stack: {
      stageId: stack.stageId, baseBundleHash: stack.baseBundleHash, entries: nextEntries,
      eventLog: nextEventLog, logHeadHash: eventHash, activeHeadHash: nextActiveHeadHash,
      headSealHmac, activeCount, rolledBackCount: nextEntries.length - activeCount,
    },
    rolledBackPatchIds,
    errors: [],
  };
}

/** append-only 이벤트 로그 전체를 처음부터 재생해 콘텐츠·상태·체인·선택적 HMAC 봉인 무결성을 검증한다. */
export function verifySurgicalPatchStackIntegrity(
  stack: SurgicalPatchStack,
  plan: MulticutPassPlan,
  options?: { readonly hmacSecret?: string },
): SurgicalPatchVerificationResult {
  const errors: PatchSecurityError[] = [];
  if (!constantTimeEqualHex(stack.baseBundleHash, plan.passBundleHash)) {
    errors.push({ code: "STACK_TAMPERED", message: "패치 스택의 기준 3D 패스 번들 해시가 현재 무대 플랜과 일치하지 않습니다." });
  }

  const entryById = new Map<string, SurgicalPatchEntry>();
  for (const entry of stack.entries) {
    if (!isStrictSafeIdentifier(entry.patchId) || entryById.has(entry.patchId)) {
      errors.push({ code: "STACK_TAMPERED", message: `유효하지 않거나 중복된 패치 ID가 감지되었습니다: ${String(entry.patchId)}` });
      continue;
    }
    entryById.set(entry.patchId, entry);
    const boxErr = validateNormalizedRegionBox(entry.normalizedBox);
    if (boxErr) { errors.push(boxErr); continue; }
    const cutBundle = isStrictSafeIdentifier(entry.cutId) && Object.hasOwn(plan.cutBundlesById, entry.cutId) ? plan.cutBundlesById[entry.cutId] : undefined;
    if (!cutBundle || !constantTimeEqualHex(entry.baseCutHash, cutBundle.cutPassHash)) {
      errors.push({ code: "STACK_TAMPERED", message: `패치 ${entry.patchId}의 기준 컷 해시가 변조되었습니다.` });
      continue;
    }
    if (!isConfinedPatchOutputPath(cutBundle.cutId, entry.outputAssetPath)) {
      errors.push({ code: "PATH_TRAVERSAL_BLOCKED", message: `패치 ${entry.patchId} 출력 경로가 허용 경계를 벗어났습니다.` });
      continue;
    }
    const recomputed = hashPatchFields({
      patchId: entry.patchId, revisionIndex: entry.revisionIndex, cutId: entry.cutId, regionKind: entry.regionKind,
      targetMaskId: entry.targetMaskId, targetEntityId: entry.targetEntityId, normalizedBox: entry.normalizedBox,
      featherPx: entry.featherPx, promptInstruction: entry.promptInstruction, preserveDepthLock: entry.preserveDepthLock,
      preserveNormalLock: entry.preserveNormalLock, outputAssetPath: entry.outputAssetPath, baseCutHash: entry.baseCutHash, createdBy: entry.createdBy,
    });
    if (!constantTimeEqualHex(entry.patchContentHash, recomputed)) {
      errors.push({ code: "STACK_TAMPERED", message: `패치 ${entry.patchId}의 콘텐츠 해시가 변조되었습니다.` });
    }
  }

  // P1-7: append-only 이벤트 로그 재생으로 모든 패치의 권위 상태(active/rolled-back) 재도출
  let rollingEventHash = plan.passBundleHash;
  const replayedStatus = new Map<string, "active" | "rolled-back">();
  let appendCount = 0;

  for (let i = 0; i < stack.eventLog.length; i += 1) {
    const ev = stack.eventLog[i];
    if (ev.eventIndex !== i || !constantTimeEqualHex(ev.prevEventHash, rollingEventHash)) {
      errors.push({ code: "STACK_TAMPERED", message: `이벤트 로그 #${i}의 해시 체인이 끊어졌습니다.` });
      break;
    }
    const expectedEvHash = computeEventHash({
      eventIndex: ev.eventIndex, type: ev.type, patchId: ev.patchId,
      targetPatchIds: ev.targetPatchIds, payloadHash: ev.payloadHash, prevEventHash: ev.prevEventHash,
    });
    if (!constantTimeEqualHex(ev.eventHash, expectedEvHash)) {
      errors.push({ code: "STACK_TAMPERED", message: `이벤트 로그 #${i}의 해시가 변조되었습니다.` });
      break;
    }
    if (ev.type === "append") {
      const entry = entryById.get(ev.patchId);
      if (!entry || !constantTimeEqualHex(ev.payloadHash, entry.patchContentHash) || !constantTimeEqualHex(entry.chainedStackHash, ev.eventHash)) {
        errors.push({ code: "STACK_TAMPERED", message: `추가 이벤트(${ev.patchId})와 패치 항목이 일치하지 않습니다.` });
      } else {
        replayedStatus.set(ev.patchId, "active");
        appendCount += 1;
      }
    } else if (ev.type === "rollback") {
      const expectedPayloadHash = sha256Hex(canonicalSerialize({ rollbackTargets: ev.targetPatchIds }));
      if (!constantTimeEqualHex(ev.payloadHash, expectedPayloadHash) || ev.targetPatchIds.length === 0) {
        errors.push({ code: "STACK_TAMPERED", message: `롤백 이벤트 #${i}의 대상 페이로드 해시가 변조되었습니다.` });
      } else {
        for (const targetId of ev.targetPatchIds) {
          if (replayedStatus.get(targetId) !== "active") {
            errors.push({ code: "STACK_TAMPERED", message: `롤백 이벤트 #${i}가 비활성 또는 미존재 패치(${targetId})를 참조합니다.` });
          } else {
            replayedStatus.set(targetId, "rolled-back");
          }
        }
      }
    } else {
      errors.push({ code: "STACK_TAMPERED", message: `알 수 없는 이벤트 유형입니다: ${String(ev.type)}` });
    }
    rollingEventHash = expectedEvHash;
  }

  if (appendCount !== stack.entries.length || replayedStatus.size !== stack.entries.length) {
    errors.push({ code: "STACK_TAMPERED", message: "이벤트 로그의 추가 기록 수와 패치 항목 수가 일치하지 않습니다(삭제/삽입 의심)." });
  }
  for (const entry of stack.entries) {
    const expectedStatus = replayedStatus.get(entry.patchId);
    if (expectedStatus !== entry.status) {
      errors.push({ code: "STACK_TAMPERED", message: `패치 ${entry.patchId}의 상태(${entry.status})가 이벤트 로그 재생 결과(${String(expectedStatus)})와 불일치합니다.` });
    }
  }

  const recomputedActiveHead = deriveActiveHeadHash(plan.passBundleHash, stack.entries);
  const activeEntryCount = stack.entries.filter((e) => e.status === "active").length;
  if (!constantTimeEqualHex(stack.logHeadHash, rollingEventHash)) {
    errors.push({ code: "STACK_TAMPERED", message: "로그 헤드 해시가 이벤트 체인 재계산값과 일치하지 않습니다." });
  }
  if (!constantTimeEqualHex(stack.activeHeadHash, recomputedActiveHead)) {
    errors.push({ code: "STACK_TAMPERED", message: "활성 헤드 해시가 재계산값과 일치하지 않습니다." });
  }
  if (stack.activeCount !== activeEntryCount || stack.rolledBackCount !== stack.entries.length - activeEntryCount) {
    errors.push({ code: "STACK_TAMPERED", message: "활성/롤백 패치 카운터가 실제 상태와 일치하지 않습니다." });
  }
  if (options?.hmacSecret !== undefined) {
    if (utf8ByteLength(options.hmacSecret) < MIN_PATCH_HMAC_SECRET_BYTES) {
      errors.push({ code: "WEAK_HMAC_SECRET", message: `HMAC 검증 키는 최소 ${MIN_PATCH_HMAC_SECRET_BYTES}바이트 이상이어야 합니다.` });
    } else {
      const expectedSeal = computeHeadSealHmac(rollingEventHash, recomputedActiveHead, options.hmacSecret);
      if (!stack.headSealHmac || !constantTimeEqualHex(stack.headSealHmac, expectedSeal)) {
        errors.push({ code: "STACK_TAMPERED", message: "스택 헤드 HMAC 봉인이 누락되었거나 일치하지 않습니다." });
      }
    }
  }

  return {
    ok: errors.length === 0,
    verifiedEntryCount: stack.entries.length,
    verifiedEventCount: stack.eventLog.length,
    activeEntryCount,
    recomputedLogHeadHash: rollingEventHash,
    recomputedHeadHash: recomputedActiveHead,
    errors,
  };
}

/** 스튜디오 패널 즉시 체험용 3컷 단일 3D 카페 무대 샘플을 생성한다. */
export function createSampleMulticutStageInput(): StageScenePassPlanInput {
  return {
    stageId: "stage-rainy-atelier-cafe",
    stageName: "비 오는 아틀리에 카페 1층 무대",
    assetSourceUri: "toonstudio://stages/rainy-atelier-cafe/scene.glb",
    noTrainRequired: true,
    modularPartsBom: [
      { partId: "kit-arch-window", label: "아치형 목재 창틀", authorOrigin: "human-authored-clean", licenseTag: "studio-owned" },
      { partId: "kit-oak-table", label: "오크 원목 테이블", authorOrigin: "human-authored-clean", licenseTag: "cc0" },
      { partId: "kit-ceramic-teacup", label: "도자기 찻잔 세트", authorOrigin: "human-authored-clean", licenseTag: "commercial-cleared" },
    ],
    cameras: [
      {
        cutId: "cut-01", cutLabel: "컷 1 · 창가 광각 설정", cameraPosition: [3.2, 1.55, 4.1], cameraTarget: [0.0, 1.15, 0.0],
        fovDeg: 38, nearClipMeters: 0.15, farClipMeters: 28, resolutionWidth: 1600, resolutionHeight: 2048,
        idMaskEntities: [
          { entityId: "char-seoyoon-silhouette", label: "서윤 전신 실루엣", regionKind: "silhouette", maskId: 101 },
          { entityId: "light-rain-window", label: "창가 빗방울 림라이트", regionKind: "lighting", maskId: 102 },
        ],
      },
      {
        cutId: "cut-02", cutLabel: "컷 2 · 오른손과 찻잔 클로즈업", cameraPosition: [0.85, 1.24, 1.15], cameraTarget: [0.12, 1.02, 0.05],
        fovDeg: 50, nearClipMeters: 0.1, farClipMeters: 12, resolutionWidth: 1600, resolutionHeight: 1600,
        idMaskEntities: [
          { entityId: "char-seoyoon-right-hand", label: "서윤 오른손", regionKind: "hand", maskId: 201 },
          { entityId: "prop-ceramic-teacup", label: "도자기 찻잔", regionKind: "prop", maskId: 202 },
          { entityId: "char-seoyoon-expression", label: "서윤 눈매·표정", regionKind: "expression", maskId: 203 },
        ],
      },
      {
        cutId: "cut-03", cutLabel: "컷 3 · 문 쪽 돌아보는 미디엄 컷", cameraPosition: [-1.4, 1.48, 2.3], cameraTarget: [0.4, 1.38, -0.6],
        fovDeg: 44, nearClipMeters: 0.12, farClipMeters: 18, resolutionWidth: 1600, resolutionHeight: 1920,
        idMaskEntities: [
          { entityId: "char-seoyoon-face-turn", label: "서윤 표정", regionKind: "expression", maskId: 301 },
          { entityId: "prop-brass-doorbell", label: "황동 문 종", regionKind: "prop", maskId: 302 },
          { entityId: "light-entry-backlight", label: "출입구 역광", regionKind: "lighting", maskId: 303 },
        ],
      },
    ],
  };
}
