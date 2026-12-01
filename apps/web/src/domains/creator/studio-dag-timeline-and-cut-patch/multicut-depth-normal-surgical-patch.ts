/**
 * 단일 3D 무대 멀티컷 Depth · Normal · ID-Mask 패스 일괄 플래너 및
 * 비파괴 수술적 부분 패치(Surgical Region Patch) 스택 엔진.
 *
 * - 비정상 좌표(NaN/Infinity/음수/[0,1] 이탈)·경로 순회(../)·미승인 AI 학습 플래그(noTrainRequired !== true)는
 *   모두 Fail-Closed 차단한다.
 */

import {
  canonicalSerialize,
  constantTimeEqualHex,
  hasUnsafePathOrTraversal,
  sha256Hex,
} from "./deterministic-crypto";

export type StageRenderPassKind = "depth" | "normal" | "id-mask";
export type SurgicalTargetRegion = "hand" | "expression" | "prop" | "lighting" | "silhouette";

export const SURGICAL_TARGET_REGIONS: readonly { readonly id: SurgicalTargetRegion; readonly labelKo: string; readonly labelEn: string }[] = [
  { id: "hand", labelKo: "손·손가락", labelEn: "Hand & Fingers" },
  { id: "expression", labelKo: "표정·눈매", labelEn: "Expression" },
  { id: "prop", labelKo: "소품·오브젝트", labelEn: "Prop" },
  { id: "lighting", labelKo: "국소 조명·그림자", labelEn: "Local Lighting" },
  { id: "silhouette", labelKo: "윤곽·실루엣", labelEn: "Silhouette" },
];

const VALID_REGION_SET: ReadonlySet<string> = new Set(SURGICAL_TARGET_REGIONS.map((r) => r.id));

export interface IdMaskEntityInput { readonly entityId: string; readonly label: string; readonly regionKind: SurgicalTargetRegion; readonly maskId: number; }
export interface StageCameraFrustumInput {
  readonly cutId: string;
  readonly cutLabel: string;
  readonly cameraPosition: readonly [number, number, number];
  readonly cameraTarget: readonly [number, number, number];
  readonly fovDeg: number;
  readonly nearClipMeters: number;
  readonly farClipMeters: number;
  readonly resolutionWidth: number;
  readonly resolutionHeight: number;
  readonly idMaskEntities: readonly IdMaskEntityInput[];
}
export interface ModularStagePartBomEntry { readonly partId: string; readonly label: string; readonly authorOrigin: "human-authored-clean"; readonly licenseTag: "cc0" | "studio-owned" | "commercial-cleared"; }
export interface StageScenePassPlanInput {
  readonly stageId: string;
  readonly stageName: string;
  readonly assetSourceUri: string;
  readonly noTrainRequired: boolean;
  readonly modularPartsBom?: readonly ModularStagePartBomEntry[];
  readonly cameras: readonly StageCameraFrustumInput[];
}
export interface DepthPassMetadata { readonly kind: "depth"; readonly encoding: "linear-16bit-meters"; readonly nearClipMeters: number; readonly farClipMeters: number; readonly precisionMm: number; }
export interface NormalPassMetadata { readonly kind: "normal"; readonly space: "camera-tangent-rgb16f"; readonly fovDeg: number; readonly viewDirectionUnit: readonly [number, number, number]; }
export interface IdMaskPassMetadata { readonly kind: "id-mask"; readonly bitDepth: 16; readonly entities: readonly IdMaskEntityInput[]; readonly maskIdToEntityId: Readonly<Record<number, string>>; }
export interface CutRenderPassBundle {
  readonly cutId: string;
  readonly cutLabel: string;
  readonly resolutionWidth: number;
  readonly resolutionHeight: number;
  readonly aspectRatio: number;
  readonly cameraDistanceMeters: number;
  readonly depthPass: DepthPassMetadata;
  readonly normalPass: NormalPassMetadata;
  readonly idMaskPass: IdMaskPassMetadata;
  readonly cutPassHash: string;
}
export interface MulticutPassPlan {
  readonly stageId: string;
  readonly stageName: string;
  readonly assetSourceUri: string;
  readonly noTrainRequired: true;
  readonly humanBomCount: number;
  readonly bomIntegrityHash: string;
  readonly cutBundles: readonly CutRenderPassBundle[];
  readonly cutBundlesById: Readonly<Record<string, CutRenderPassBundle>>;
  readonly passBundleHash: string;
}
export type PatchSecurityErrorCode =
  | "NO_TRAIN_POLICY_REQUIRED"
  | "PATH_TRAVERSAL_BLOCKED"
  | "INVALID_CAMERA_FRUSTUM"
  | "INVALID_ID_MASK"
  | "INVALID_NORMALIZED_REGION"
  | "INVALID_PATCH_TARGET"
  | "INVALID_FEATHER_RADIUS"
  | "EMPTY_INSTRUCTION"
  | "STACK_TAMPERED";
export interface PatchSecurityError { readonly code: PatchSecurityErrorCode; readonly message: string; }
export interface MulticutPassPlanResult { readonly ok: boolean; readonly plan: MulticutPassPlan | null; readonly errors: readonly PatchSecurityError[]; }
export interface NormalizedRegionBox { readonly x: number; readonly y: number; readonly width: number; readonly height: number; }
export interface SurgicalPatchRequest {
  readonly patchId?: string;
  readonly cutId: string;
  readonly regionKind: SurgicalTargetRegion;
  readonly targetMaskId: number;
  readonly normalizedBox: NormalizedRegionBox;
  readonly featherPx: number;
  readonly promptInstruction: string;
  readonly preserveDepthLock: boolean;
  readonly preserveNormalLock: boolean;
  readonly noTrainRequired: boolean;
  readonly outputAssetPath?: string;
  readonly createdBy?: string;
}
export interface SurgicalPatchEntry {
  readonly patchId: string;
  readonly revisionIndex: number;
  readonly cutId: string;
  readonly regionKind: SurgicalTargetRegion;
  readonly targetMaskId: number;
  readonly targetEntityId: string;
  readonly normalizedBox: NormalizedRegionBox;
  readonly featherPx: number;
  readonly promptInstruction: string;
  readonly preserveDepthLock: boolean;
  readonly preserveNormalLock: boolean;
  readonly outputAssetPath: string;
  readonly affectedAreaRatio: number;
  readonly preservedAreaRatio: number;
  readonly baseCutHash: string;
  readonly patchContentHash: string;
  readonly chainedStackHash: string;
  readonly status: "active" | "rolled-back";
  readonly createdBy: string;
}
export interface SurgicalPatchStack {
  readonly stageId: string;
  readonly baseBundleHash: string;
  readonly entries: readonly SurgicalPatchEntry[];
  readonly activeHeadHash: string;
  readonly activeCount: number;
  readonly rolledBackCount: number;
}
export interface SurgicalPatchMutationResult { readonly ok: boolean; readonly stack: SurgicalPatchStack; readonly addedEntry: SurgicalPatchEntry | null; readonly errors: readonly PatchSecurityError[]; }
export interface SurgicalPatchRollbackResult { readonly ok: boolean; readonly stack: SurgicalPatchStack; readonly rolledBackPatchIds: readonly string[]; readonly errors: readonly PatchSecurityError[]; }
export interface SurgicalPatchVerificationResult { readonly ok: boolean; readonly verifiedEntryCount: number; readonly activeEntryCount: number; readonly recomputedHeadHash: string; readonly errors: readonly PatchSecurityError[]; }

function isFiniteVec3(vec: readonly [number, number, number]): boolean {
  return vec.length === 3 && Number.isFinite(vec[0]) && Number.isFinite(vec[1]) && Number.isFinite(vec[2]);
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

/** 단일 3D 무대에서 멀티컷 Depth·Normal·ID-Mask 패스 번들을 일괄 계획한다. */
export function planMulticutStagePasses(input: StageScenePassPlanInput): MulticutPassPlanResult {
  const errors: PatchSecurityError[] = [];
  if (input.noTrainRequired !== true) {
    errors.push({ code: "NO_TRAIN_POLICY_REQUIRED", message: "AI 비학습(noTrainRequired: true) 정책이 필수입니다." });
  }
  if (hasUnsafePathOrTraversal(input.stageId)) {
    errors.push({ code: "PATH_TRAVERSAL_BLOCKED", message: `안전하지 않은 무대 ID 경로가 차단되었습니다: ${input.stageId}` });
  }
  if (hasUnsafePathOrTraversal(input.assetSourceUri)) {
    errors.push({ code: "PATH_TRAVERSAL_BLOCKED", message: `경로 순회가 포함된 무대 에셋 경로가 차단되었습니다: ${input.assetSourceUri}` });
  }
  if (input.cameras.length === 0) {
    errors.push({ code: "INVALID_CAMERA_FRUSTUM", message: "최소 1개 이상의 컷 카메라 프러스텀이 필요합니다." });
  }

  const seenCuts = new Set<string>();
  const cutBundles: CutRenderPassBundle[] = [];

  for (const cam of input.cameras) {
    if (hasUnsafePathOrTraversal(cam.cutId)) {
      errors.push({ code: "PATH_TRAVERSAL_BLOCKED", message: `안전하지 않은 컷 ID 경로가 차단되었습니다: ${cam.cutId}` });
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
      errors.push({ code: "INVALID_CAMERA_FRUSTUM", message: `${cam.cutId}: 카메라 프러스텀 파라미터(거리·FOV·클립·해상도)가 유효하지 않습니다.` });
      continue;
    }
    if (cam.idMaskEntities.length === 0) {
      errors.push({ code: "INVALID_ID_MASK", message: `${cam.cutId}: ID-Mask 엔티티가 최소 1개 이상 필요합니다.` });
      continue;
    }

    const maskMap: Record<number, string> = {};
    let maskValid = true;
    for (const entity of cam.idMaskEntities) {
      if (
        !Number.isInteger(entity.maskId) || entity.maskId < 1 || entity.maskId > 65535 ||
        !VALID_REGION_SET.has(entity.regionKind) || hasUnsafePathOrTraversal(entity.entityId) ||
        maskMap[entity.maskId] !== undefined
      ) {
        errors.push({ code: "INVALID_ID_MASK", message: `${cam.cutId}: 잘못되거나 중복된 ID-Mask 엔티티(${entity.entityId})입니다.` });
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

  const cutBundlesById: Record<string, CutRenderPassBundle> = {};
  for (const bundle of cutBundles) cutBundlesById[bundle.cutId] = bundle;
  const bomEntries = input.modularPartsBom ?? [];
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

function resolveActiveHeadHash(baseBundleHash: string, entries: readonly SurgicalPatchEntry[]): string {
  const active = entries.filter((e) => e.status === "active");
  return active.length === 0 ? baseBundleHash : active[active.length - 1].chainedStackHash;
}

/** 비파괴 수술적 부분 패치 스택을 초기화한다. */
export function createSurgicalPatchStack(plan: MulticutPassPlan): SurgicalPatchStack {
  return { stageId: plan.stageId, baseBundleHash: plan.passBundleHash, entries: [], activeHeadHash: plan.passBundleHash, activeCount: 0, rolledBackCount: 0 };
}

/** 특정 컷·ID-Mask 국소 영역에 비파괴 수술적 부분 패치를 추가한다. */
export function appendSurgicalRegionPatch(
  stack: SurgicalPatchStack,
  plan: MulticutPassPlan,
  request: SurgicalPatchRequest,
): SurgicalPatchMutationResult {
  const errors: PatchSecurityError[] = [];
  if (request.noTrainRequired !== true) errors.push({ code: "NO_TRAIN_POLICY_REQUIRED", message: "부분 패치 요청에 AI 비학습(noTrainRequired: true) 보증이 필수입니다." });
  if (!VALID_REGION_SET.has(request.regionKind)) errors.push({ code: "INVALID_PATCH_TARGET", message: `허용되지 않은 패치 영역 유형입니다: ${String(request.regionKind)}` });
  const boxErr = validateNormalizedRegionBox(request.normalizedBox);
  if (boxErr) errors.push(boxErr);
  if (!Number.isFinite(request.featherPx) || request.featherPx < 0 || request.featherPx > 64) {
    errors.push({ code: "INVALID_FEATHER_RADIUS", message: "경계 페더(featherPx)는 0~64 범위의 유한수여야 합니다." });
  }
  if (!request.promptInstruction.trim()) errors.push({ code: "EMPTY_INSTRUCTION", message: "부분 수정 지시 문구가 비어 있습니다." });

  const outputAssetPath = request.outputAssetPath ?? `patches/${request.cutId}/${request.regionKind}-rev-${stack.entries.length + 1}.png`;
  if (hasUnsafePathOrTraversal(outputAssetPath)) errors.push({ code: "PATH_TRAVERSAL_BLOCKED", message: `경로 순회가 포함된 출력 경로가 차단되었습니다: ${outputAssetPath}` });

  const cutBundle = plan.cutBundlesById[request.cutId];
  const targetEntityId = cutBundle?.idMaskPass.maskIdToEntityId[request.targetMaskId];
  if (!cutBundle || !targetEntityId) {
    errors.push({ code: "INVALID_PATCH_TARGET", message: `컷(${request.cutId}) 또는 ID-Mask(${request.targetMaskId})가 무대 플랜과 일치하지 않습니다.` });
  }
  const revisionIndex = stack.entries.length + 1;
  const patchId = request.patchId?.trim() || `patch-${request.cutId}-${revisionIndex}`;
  if (hasUnsafePathOrTraversal(patchId)) errors.push({ code: "PATH_TRAVERSAL_BLOCKED", message: `안전하지 않은 patchId입니다: ${patchId}` });

  if (errors.length > 0 || !cutBundle || !targetEntityId) {
    return { ok: false, stack, addedEntry: null, errors };
  }

  const coreFields = {
    patchId, revisionIndex, cutId: request.cutId, regionKind: request.regionKind, targetMaskId: request.targetMaskId,
    targetEntityId, normalizedBox: { ...request.normalizedBox }, featherPx: request.featherPx,
    promptInstruction: request.promptInstruction.trim(), preserveDepthLock: request.preserveDepthLock,
    preserveNormalLock: request.preserveNormalLock, outputAssetPath, baseCutHash: cutBundle.cutPassHash,
    createdBy: request.createdBy?.trim() || "studio-creator",
  };
  const patchContentHash = hashPatchFields(coreFields);
  const prevHeadHash = resolveActiveHeadHash(stack.baseBundleHash, stack.entries);
  const chainedStackHash = sha256Hex(canonicalSerialize({ prevHeadHash, patchContentHash }));
  const affectedAreaRatio = Number((request.normalizedBox.width * request.normalizedBox.height).toFixed(4));
  const entry: SurgicalPatchEntry = {
    ...coreFields,
    affectedAreaRatio,
    preservedAreaRatio: Number(Math.max(0, 1 - affectedAreaRatio).toFixed(4)),
    patchContentHash,
    chainedStackHash,
    status: "active",
  };

  return {
    ok: true,
    stack: {
      stageId: stack.stageId, baseBundleHash: stack.baseBundleHash, entries: [...stack.entries, entry],
      activeHeadHash: chainedStackHash, activeCount: stack.activeCount + 1, rolledBackCount: stack.rolledBackCount,
    },
    addedEntry: entry,
    errors: [],
  };
}

/** 최신 활성 패치 또는 지정한 패치 이후 항목을 비파괴 롤백한다(감사 이력 보존). */
export function rollbackSurgicalPatch(stack: SurgicalPatchStack, targetPatchId?: string): SurgicalPatchRollbackResult {
  const activeIndices = stack.entries.map((e, i) => (e.status === "active" ? i : -1)).filter((i) => i >= 0);
  if (activeIndices.length === 0) {
    return { ok: false, stack, rolledBackPatchIds: [], errors: [{ code: "INVALID_PATCH_TARGET", message: "롤백할 활성 부분 패치가 없습니다." }] };
  }
  const fromIdx =
    targetPatchId === undefined
      ? activeIndices[activeIndices.length - 1]
      : stack.entries.findIndex((e) => e.patchId === targetPatchId && e.status === "active");
  if (fromIdx < 0) {
    return { ok: false, stack, rolledBackPatchIds: [], errors: [{ code: "INVALID_PATCH_TARGET", message: `활성 패치 ID를 찾을 수 없습니다: ${targetPatchId}` }] };
  }

  const rolledBackPatchIds: string[] = [];
  const nextEntries = stack.entries.map((entry, idx) => {
    if (idx >= fromIdx && entry.status === "active") {
      rolledBackPatchIds.push(entry.patchId);
      return { ...entry, status: "rolled-back" as const };
    }
    return entry;
  });
  const activeCount = nextEntries.filter((e) => e.status === "active").length;
  return {
    ok: true,
    stack: {
      stageId: stack.stageId, baseBundleHash: stack.baseBundleHash, entries: nextEntries,
      activeHeadHash: resolveActiveHeadHash(stack.baseBundleHash, nextEntries),
      activeCount, rolledBackCount: nextEntries.length - activeCount,
    },
    rolledBackPatchIds,
    errors: [],
  };
}

/** 패치 스택 전체의 콘텐츠 해시·체인 해시·좌표 경계 무결성을 재계산해 변조를 탐지한다. */
export function verifySurgicalPatchStackIntegrity(stack: SurgicalPatchStack, plan: MulticutPassPlan): SurgicalPatchVerificationResult {
  const errors: PatchSecurityError[] = [];
  if (!constantTimeEqualHex(stack.baseBundleHash, plan.passBundleHash)) {
    errors.push({ code: "STACK_TAMPERED", message: "패치 스택의 기준 3D 패스 번들 해시가 현재 무대 플랜과 일치하지 않습니다." });
  }

  let rollingHash = plan.passBundleHash;
  let activeCount = 0;

  for (const entry of stack.entries) {
    const boxErr = validateNormalizedRegionBox(entry.normalizedBox);
    if (boxErr) { errors.push(boxErr); continue; }
    if (hasUnsafePathOrTraversal(entry.outputAssetPath)) {
      errors.push({ code: "PATH_TRAVERSAL_BLOCKED", message: `패치 ${entry.patchId} 출력 경로에 경로 순회가 감지되었습니다.` });
      continue;
    }
    const cutBundle = plan.cutBundlesById[entry.cutId];
    if (!cutBundle || !constantTimeEqualHex(entry.baseCutHash, cutBundle.cutPassHash)) {
      errors.push({ code: "STACK_TAMPERED", message: `패치 ${entry.patchId}의 기준 컷 해시가 변조되었습니다.` });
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
      continue;
    }
    if (entry.status === "active") {
      const expectedChain = sha256Hex(canonicalSerialize({ prevHeadHash: rollingHash, patchContentHash: recomputed }));
      if (!constantTimeEqualHex(entry.chainedStackHash, expectedChain)) {
        errors.push({ code: "STACK_TAMPERED", message: `패치 ${entry.patchId}의 스택 체인 해시가 끊어졌습니다.` });
      }
      rollingHash = expectedChain;
      activeCount += 1;
    }
  }
  if (!constantTimeEqualHex(stack.activeHeadHash, rollingHash)) {
    errors.push({ code: "STACK_TAMPERED", message: "스택 헤드 해시가 활성 패치 체인 계산값과 일치하지 않습니다." });
  }
  return { ok: errors.length === 0, verifiedEntryCount: stack.entries.length, activeEntryCount: activeCount, recomputedHeadHash: rollingHash, errors };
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
