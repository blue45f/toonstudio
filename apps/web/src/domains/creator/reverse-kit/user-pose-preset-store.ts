/**
 * `/studio/poser` 사용자 저장 포즈 프리셋 SQLite KV 저장소(`studio-user-pose-presets`)
 * 및 `?refPose=` 5분 TTL 단일 소비 참고 오버레이·3D 추출 포즈 핸드오프.
 *
 * 온디바이스 MediaPipe 3D 포즈·손·표정 추정 결과(신뢰도 포함)를 배경 참고 오버레이와 함께
 * 포저로 전달하고, 가려진 관절이나 과장된 웹툰 비율은 사용자가 포저에서 직접 미세 보정한다.
 */

import { parsePanelImportRights, type PanelImportRights } from "../panel-detect/panel-import-rights";
import type {
  HandGripQuickPresetId,
  QuickExpressionPresetId,
} from "../scene-3d/studio-3d-tactile-pose-controls";
import {
  isStudioMannequinJointId,
  type StudioMannequinJointId,
} from "../scene-3d/studio-mannequin-model";
import { canonicalizeStudioMannequinHands, normalizeStudioMannequinPose, type StudioMannequinPersistentState, type StudioMannequinPose } from "../scene-3d/studio-mannequin-poses";
import { requireStudioAtomicKeyValueDatabase } from "../storage/studio-local-conditional-writes";
import { readStudioPoseAccount, studioPoseRowKey, StudioPoseRowConflict } from "../workspace/studio-private-pose-row";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import type {
  ExtractedPoseMetadata,
  PoseConfidenceGroupId,
} from "./reverse-cut-pose-extractor";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

export const USER_POSE_PRESETS_KV_NAMESPACE = "studio-user-pose-presets";
export const USER_POSE_PRESETS_KEY = "catalog";
export const USER_POSE_PRESETS_REVISION = 1 as const;
export const REF_POSE_QUERY = "refPose";
export const REF_POSE_TTL_MS = 5 * 60 * 1_000;
export const REF_POSE_LIMITATION_NOTICE_KO =
  "기기 안에서 MediaPipe로 3D 포즈·손·표정을 추정하고 부위별 신뢰도를 함께 표시해요. 가려진 관절이나 과장된 웹툰·애니 비율은 배경 참고 오버레이를 보며 포저에서 직접 미세 보정해 주세요.";

const REF_POSE_STORAGE_PREFIX = "toonstudio:reverse-kit:ref-pose";
const UUID_PATTERN = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
const SUPPORTED_DATA_URL_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/iu;
const SHA256_PREFIX_RE = /^sha256:[0-9a-f]{64}$/iu;
const MAX_PRESETS = 200;
const MAX_CAS_ATTEMPTS = 4;

const VALID_EXPRESSION_IDS: readonly QuickExpressionPresetId[] = [
  "calm",
  "smile",
  "angry",
  "sad",
  "surprise",
];
const VALID_HAND_GRIP_IDS: readonly HandGripQuickPresetId[] = [
  "phone-grip",
  "coffee-cup",
  "sword-hilt",
  "guitar-neck",
  "fist",
  "open-hand",
];
const VALID_CONFIDENCE_GROUPS = new Set<PoseConfidenceGroupId>([
  "torso",
  "leftArm",
  "rightArm",
  "leftLeg",
  "rightLeg",
]);

export type UserPosePresetStore = StudioAsyncKeyValueStore & {
  readonly kvGet?: (namespace: string, key: string) => Promise<string | null>;
  readonly kvCompareAndSet?: (
    namespace: string,
    key: string,
    expected: string | null,
    next: string | null,
  ) => Promise<boolean>;
};

export interface UserPosePresetRecord {
  readonly id: string;
  readonly name: string;
  readonly note: string;
  readonly cameraLensId: string;
  readonly cameraFovDeg: number;
  readonly shotId: string;
  readonly jointSolverId: string;
  readonly posePresetId: string | null;
  readonly bodyPresetId: string;
  readonly expressionId: string;
  readonly lightingMoodId: string;
  readonly handGripId: string;
  readonly bodyParams?: Readonly<Record<string, number>>;
  readonly pose?: StudioMannequinPose;
  readonly hands?: StudioMannequinPersistentState["hands"];
  readonly refOverlayHash?: `sha256:${string}`;
  readonly extractedPose?: ExtractedPoseMetadata;
  readonly createdAt: number;
}

export interface SaveUserPosePresetInput {
  readonly id?: string;
  readonly name: string;
  readonly note?: string;
  readonly cameraLensId: string;
  readonly cameraFovDeg: number;
  readonly shotId: string;
  readonly jointSolverId: string;
  readonly posePresetId?: string | null;
  readonly bodyPresetId: string;
  readonly expressionId: string;
  readonly lightingMoodId: string;
  readonly handGripId: string;
  readonly bodyParams?: Readonly<Record<string, number>>;
  readonly pose?: StudioMannequinPose;
  readonly hands?: StudioMannequinPersistentState["hands"];
  readonly refOverlayHash?: string;
  readonly extractedPose?: ExtractedPoseMetadata | null;
  readonly now?: () => number;
}

export interface RefPoseOverlayPayload {
  readonly schema: "toonstudio.ref-pose-overlay";
  readonly version: 1;
  readonly id: string;
  readonly name: string;
  readonly pngDataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly contentHash: `sha256:${string}`;
  readonly sourceRights: PanelImportRights;
  readonly extractedPose?: ExtractedPoseMetadata;
  readonly limitationKo: string;
  readonly createdAt: number;
  readonly expiresAt: number;
}

export interface StageRefPoseOverlayInput {
  readonly name: string;
  readonly pngDataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly contentHash: string;
  readonly sourceRights: PanelImportRights & { readonly confirmed?: boolean };
  readonly extractedPose?: ExtractedPoseMetadata | null;
  readonly now?: () => number;
  readonly generateId?: () => string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value: string, maxLength: number): string {
  return value.replace(/\s+/gu, " ").trim().slice(0, maxLength);
}

function sanitizeBodyParams(input: unknown): Readonly<Record<string, number>> | undefined {
  if (!isRecord(input)) return undefined;
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === "number" && Number.isFinite(value) && key.length <= 40) {
      out[key] = value;
    }
  }
  return Object.keys(out).length > 0 ? Object.freeze(out) : undefined;
}

function sanitizeVec3Tuple(value: unknown): readonly [number, number, number] | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const [x, y, z] = value;
  if (
    typeof x !== "number" || !Number.isFinite(x)
    || typeof y !== "number" || !Number.isFinite(y)
    || typeof z !== "number" || !Number.isFinite(z)
  ) {
    return null;
  }
  return Object.freeze([x, y, z] as const);
}

function parseExtractedPoseMetadata(value: unknown): ExtractedPoseMetadata | undefined {
  if (!isRecord(value)) return undefined;
  const status = value.status === "extracted" || value.status === "overlay-only" ? value.status : null;
  if (!status) return undefined;
  const overallConfidence = typeof value.overallConfidence === "number" && Number.isFinite(value.overallConfidence)
    ? Math.max(0, Math.min(1, value.overallConfidence))
    : 0;
  const quality = value.quality === "high" || value.quality === "medium" || value.quality === "low"
    ? value.quality
    : "low";
  const lowConfidenceGroups = Array.isArray(value.lowConfidenceGroups)
    ? value.lowConfidenceGroups.filter((g): g is PoseConfidenceGroupId =>
        typeof g === "string" && VALID_CONFIDENCE_GROUPS.has(g as PoseConfidenceGroupId))
    : [];
  const mannequinJoints: Partial<Record<StudioMannequinJointId, readonly [number, number, number]>> = {};
  if (isRecord(value.mannequinJoints)) {
    for (const [key, rawVec] of Object.entries(value.mannequinJoints)) {
      if (!isStudioMannequinJointId(key)) continue;
      const vec = sanitizeVec3Tuple(rawVec);
      if (vec) mannequinJoints[key] = vec;
    }
  }
  const pelvisOffset = sanitizeVec3Tuple(value.pelvisOffset) ?? undefined;
  let bones: Readonly<Record<string, readonly [number, number, number]>> | undefined;
  if (isRecord(value.bones)) {
    const cleanBones: Record<string, readonly [number, number, number]> = {};
    let boneCount = 0;
    for (const [key, rawVec] of Object.entries(value.bones)) {
      if (key.length === 0 || key.length > 48 || boneCount >= 64) continue;
      const vec = sanitizeVec3Tuple(rawVec);
      if (vec) {
        cleanBones[key] = vec;
        boneCount += 1;
      }
    }
    if (boneCount > 0) bones = Object.freeze(cleanBones);
  }
  const expressionId = VALID_EXPRESSION_IDS.find(id => id === value.expressionId);
  const grip = (raw: unknown) => VALID_HAND_GRIP_IDS.find(id => id === raw);
  const handGrips: Partial<Record<"left" | "right", HandGripQuickPresetId>> = {};
  if (status === "extracted" && isRecord(value.handGrips)) {
    for (const side of ["left", "right"] as const) {
      const id = grip(value.handGrips[side]);
      if (id) handGrips[side] = id;
    }
  }
  const appliedJointCount = typeof value.appliedJointCount === "number"
    && Number.isSafeInteger(value.appliedJointCount)
    && value.appliedJointCount >= 0
    ? value.appliedJointCount
    : Object.keys(mannequinJoints).length;

  return Object.freeze({
    status,
    overallConfidence,
    quality,
    lowConfidenceGroups: Object.freeze([...new Set(lowConfidenceGroups)]),
    mannequinJoints: Object.freeze(mannequinJoints),
    ...(pelvisOffset ? { pelvisOffset } : {}),
    ...(bones ? { bones } : {}),
    expressionId: expressionId ?? "calm",
    expressionDetected: status === "extracted" && value.expressionDetected === true && !!expressionId,
    handGrips: Object.freeze(handGrips),
    handGripId: grip(value.handGripId) ?? "open-hand",
    appliedJointCount,
  });
}

function parsePresetRecord(value: unknown): UserPosePresetRecord | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || !value.id.trim()) return null;
  if (typeof value.name !== "string" || !value.name.trim()) return null;
  if (typeof value.cameraLensId !== "string" || typeof value.shotId !== "string") return null;
  if (typeof value.jointSolverId !== "string" || typeof value.bodyPresetId !== "string") return null;
  if (typeof value.expressionId !== "string" || typeof value.lightingMoodId !== "string") return null;
  if (typeof value.handGripId !== "string") return null;
  const fov = typeof value.cameraFovDeg === "number" && Number.isFinite(value.cameraFovDeg)
    ? Math.max(10, Math.min(120, value.cameraFovDeg))
    : 42;
  const createdAt = typeof value.createdAt === "number" && Number.isSafeInteger(value.createdAt) && value.createdAt >= 0
    ? value.createdAt
    : 0;
  const refOverlayHash = typeof value.refOverlayHash === "string" && SHA256_PREFIX_RE.test(value.refOverlayHash)
    ? (value.refOverlayHash as `sha256:${string}`)
    : undefined;
  const bodyParams = sanitizeBodyParams(value.bodyParams);
  const extractedPose = parseExtractedPoseMetadata(value.extractedPose);
  const pose = isRecord(value.pose) && isRecord(value.pose.joints) && sanitizeVec3Tuple(value.pose.pelvisOffset)
    ? normalizeStudioMannequinPose(value.pose) : undefined;
  const hands = pose ? canonicalizeStudioMannequinHands(value.hands) : undefined;
  return Object.freeze({
    id: cleanText(value.id, 80),
    name: cleanText(value.name, 80),
    note: typeof value.note === "string" ? cleanText(value.note, 200) : "",
    cameraLensId: cleanText(value.cameraLensId, 60),
    cameraFovDeg: fov,
    shotId: cleanText(value.shotId, 40),
    jointSolverId: cleanText(value.jointSolverId, 60),
    posePresetId: typeof value.posePresetId === "string" && value.posePresetId.trim() ? cleanText(value.posePresetId, 80) : null,
    bodyPresetId: cleanText(value.bodyPresetId, 40),
    expressionId: cleanText(value.expressionId, 40),
    lightingMoodId: cleanText(value.lightingMoodId, 40),
    handGripId: cleanText(value.handGripId, 40),
    ...(bodyParams ? { bodyParams } : {}),
    ...(pose ? { pose } : {}),
    ...(hands ? { hands } : {}),
    ...(refOverlayHash ? { refOverlayHash } : {}),
    ...(extractedPose ? { extractedPose } : {}),
    createdAt,
  });
}

const DEFAULT_POSE_STORE_LOCK = Object.freeze({});
const poseStoreMutexes = new WeakMap<object, Promise<void>>();

async function withPoseStoreMutex<T>(
  storeKey: object,
  operation: () => Promise<T>,
): Promise<T> {
  const previous = poseStoreMutexes.get(storeKey) ?? Promise.resolve();
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => gate, () => gate);
  poseStoreMutexes.set(storeKey, tail);
  await previous.catch(() => undefined);
  try {
    return await operation();
  } finally {
    release();
    if (poseStoreMutexes.get(storeKey) === tail) {
      poseStoreMutexes.delete(storeKey);
    }
  }
}

async function defaultPoseStore(): Promise<UserPosePresetStore> {
  const { acquireStudioLocalDatabase } = await import("../workspace/local-database-runtime");
  const database = requireStudioAtomicKeyValueDatabase(await acquireStudioLocalDatabase());
  return {
    ...database.asAsyncKeyValueStore(USER_POSE_PRESETS_KV_NAMESPACE),
    kvGet: (namespace, key) => database.kvGet(namespace, key),
    kvCompareAndSet: (namespace, key, expected, next) =>
      database.kvCompareAndSet(namespace, key, expected, next),
  };
}

function parsePresetCatalogRaw(raw: string | null): UserPosePresetRecord[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`포즈 프리셋 저장소를 읽지 못했어요: ${(error as Error).message}`, { cause: error });
  }
  if (!isRecord(parsed) || parsed.revision !== USER_POSE_PRESETS_REVISION || !Array.isArray(parsed.records)) {
    throw new Error("포즈 프리셋 저장소 형식이 올바르지 않아요.");
  }
  const items: UserPosePresetRecord[] = [];
  for (const row of parsed.records) {
    const valid = parsePresetRecord(row);
    if (!valid) throw new Error("저장된 포즈 프리셋 중 손상된 항목이 있어요.");
    items.push(valid);
  }
  return items;
}

async function mutatePresetCatalog<T>(
  store: UserPosePresetStore | undefined,
  transform: (existing: readonly UserPosePresetRecord[]) => {
    readonly next: readonly UserPosePresetRecord[];
    readonly result: T;
    readonly changed: boolean;
  },
): Promise<T> {
  const account = readStudioPoseAccount();
  const key = studioPoseRowKey(USER_POSE_PRESETS_KEY, account);
  const lockKey = store ?? DEFAULT_POSE_STORE_LOCK;
  return withPoseStoreMutex(lockKey, async () => {
    account.check();
    const target = store ?? (await defaultPoseStore());
    account.check();
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
      const raw = typeof target.kvGet === "function"
        ? await target.kvGet(USER_POSE_PRESETS_KV_NAMESPACE, key)
        : await target.get(key);
      account.check();
      const existing = parsePresetCatalogRaw(raw);
      const { next, result, changed } = transform(existing);
      if (!changed) return result;
      const serialized = JSON.stringify({ revision: USER_POSE_PRESETS_REVISION, records: next });
      if (target.kvCompareAndSet) {
        const committed = await target.kvCompareAndSet(USER_POSE_PRESETS_KV_NAMESPACE, key, raw, serialized);
        account.check();
        if (!committed) continue;
        return result;
      }
      // SQLite 원자적 쓰기를 사용하지 않는 메모리 저장소는 주입된 경우에만 허용한다.
      if (!store) throw new Error("포즈 저장소가 원자적 쓰기를 지원하지 않아요.");
      await target.set(key, serialized);
      account.check();
      return result;
    }
    throw new Error("다른 포즈 프리셋 저장과 겹쳤어요. 다시 시도해 주세요.");
  });
}

export async function listUserPosePresets(
  store?: UserPosePresetStore,
): Promise<readonly UserPosePresetRecord[]> {
  const account = readStudioPoseAccount();
  const key = studioPoseRowKey(USER_POSE_PRESETS_KEY, account);
  const target = store ?? (await defaultPoseStore());
  account.check();
  const raw = typeof target.kvGet === "function"
    ? await target.kvGet(USER_POSE_PRESETS_KV_NAMESPACE, key)
    : await target.get(key);
  account.check();
  const list = parsePresetCatalogRaw(raw);
  return Object.freeze([...list].sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id)));
}

export async function saveUserPosePreset(
  input: SaveUserPosePresetInput,
  store?: UserPosePresetStore,
): Promise<UserPosePresetRecord> {
  const name = cleanText(input.name, 80);
  if (!name) throw new Error("프리셋 이름을 입력해 주세요.");
  const createdAt = Math.max(0, Math.floor((input.now ?? Date.now)()));
  const id = cleanText(input.id ?? `pose-${createdAt}-${Math.random().toString(36).slice(2, 8)}`, 80);
  const candidate = parsePresetRecord({
    id,
    name,
    note: input.note ?? "",
    cameraLensId: input.cameraLensId,
    cameraFovDeg: input.cameraFovDeg,
    shotId: input.shotId,
    jointSolverId: input.jointSolverId,
    posePresetId: input.posePresetId ?? null,
    bodyPresetId: input.bodyPresetId,
    expressionId: input.expressionId,
    lightingMoodId: input.lightingMoodId,
    handGripId: input.handGripId,
    bodyParams: input.bodyParams,
    pose: input.pose,
    hands: input.hands,
    refOverlayHash: input.refOverlayHash,
    extractedPose: input.extractedPose ?? undefined,
    createdAt,
  });
  if (!candidate) throw new Error("포즈 프리셋 데이터가 올바르지 않아요.");

  let baseline: string | undefined;
  return mutatePresetCatalog(store, (existing) => {
    const observed = JSON.stringify(existing.find(item => item.id === candidate.id) ?? null);
    baseline ??= observed;
    if (observed !== baseline) throw new StudioPoseRowConflict();
    const next = existing
      .filter((entry) => entry.id !== candidate.id)
      .concat(candidate)
      .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id))
      .slice(0, MAX_PRESETS);
    return { next, result: candidate, changed: true };
  });
}

function matchesPreset(existing: readonly UserPosePresetRecord[], expected: UserPosePresetRecord): boolean {
  return JSON.stringify(existing.find(item => item.id === expected.id)) === JSON.stringify(expected);
}

export async function isStoredUserPosePresetCurrent(
  expected: UserPosePresetRecord, store?: UserPosePresetStore,
): Promise<boolean> {
  return matchesPreset(await listUserPosePresets(store), expected);
}

export async function deleteUserPosePreset(
  presetId: string,
  store?: UserPosePresetStore,
  expected?: UserPosePresetRecord,
): Promise<boolean> {
  return mutatePresetCatalog(store, (existing) => {
    if (expected && (expected.id !== presetId || !matchesPreset(existing, expected))) throw new StudioPoseRowConflict();
    const next = existing.filter((entry) => entry.id !== presetId);
    const changed = next.length !== existing.length;
    return { next, result: changed, changed };
  });
}

function refPoseKey(id: string): string {
  return `${studioPoseRowKey(REF_POSE_STORAGE_PREFIX)}:${id}`;
}

function hasRefPoseRightsConfirmation(value: unknown): boolean {
  // 정규화된 권리 영수증에는 confirmed가 없다. 명시적인 거부는 양쪽에서 차단한다.
  return isRecord(value) && (!Object.hasOwn(value, "confirmed") || value.confirmed === true);
}

function parseRefPosePayload(value: unknown): RefPoseOverlayPayload | null {
  if (!isRecord(value)) return null;
  if (value.schema !== "toonstudio.ref-pose-overlay" || value.version !== 1) return null;
  if (typeof value.id !== "string" || !UUID_PATTERN.test(value.id)) return null;
  if (typeof value.name !== "string" || !value.name.trim()) return null;
  if (typeof value.pngDataUrl !== "string" || !SUPPORTED_DATA_URL_RE.test(value.pngDataUrl)) return null;
  if (typeof value.contentHash !== "string" || !SHA256_PREFIX_RE.test(value.contentHash)) return null;
  if (typeof value.width !== "number" || !Number.isSafeInteger(value.width) || value.width < 1 || value.width > 4096) return null;
  if (typeof value.height !== "number" || !Number.isSafeInteger(value.height) || value.height < 1 || value.height > 4096) return null;
  if (typeof value.createdAt !== "number" || !Number.isSafeInteger(value.createdAt)) return null;
  if (typeof value.expiresAt !== "number" || !Number.isSafeInteger(value.expiresAt)) return null;
  if (value.createdAt < 0 || value.expiresAt !== value.createdAt + REF_POSE_TTL_MS) return null;
  if (!hasRefPoseRightsConfirmation(value.sourceRights)) return null;
  const sourceRights = parsePanelImportRights(value.sourceRights);
  if (!sourceRights) return null;
  const extractedPose = parseExtractedPoseMetadata(value.extractedPose);
  return Object.freeze({
    schema: "toonstudio.ref-pose-overlay",
    version: 1,
    id: value.id,
    name: cleanText(value.name, 80),
    pngDataUrl: value.pngDataUrl,
    width: value.width,
    height: value.height,
    contentHash: value.contentHash as `sha256:${string}`,
    sourceRights,
    ...(extractedPose ? { extractedPose } : {}),
    limitationKo: REF_POSE_LIMITATION_NOTICE_KO,
    createdAt: value.createdAt,
    expiresAt: value.expiresAt,
  });
}

function readRefPoseSlot(raw: string, id: string, now: number): RefPoseOverlayPayload | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  const parsed = parseRefPosePayload(value);
  if (!parsed || parsed.id !== id) return null;
  return now >= parsed.createdAt && now < parsed.expiresAt ? parsed : null;
}

// 포저로 이동하지 않은 경우에도 다음 전달 전에 이미지와 권리 기록을 회수한다.
function pruneRefPoseSlots(now: number): void {
  const storage = window.sessionStorage;
  const staleKeys: string[] = [];
  const prefix = refPoseKey("");
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    const id = key.slice(prefix.length);
    if (!UUID_PATTERN.test(id)) continue;
    const raw = storage.getItem(key);
    if (raw !== null && !readRefPoseSlot(raw, id, now)) staleKeys.push(key);
  }
  for (const key of staleKeys) storage.removeItem(key);
}

/**
 * `/studio/poser?refPose=<id>` 로 전달할 배경 참고 이미지와 추출 포즈 메타데이터를 5분 TTL 단일 소비 슬롯에 저장한다.
 */
export function stageRefPoseOverlay(
  input: StageRefPoseOverlayInput,
): { readonly id: string; readonly href: string; readonly expiresAt: number } {
  if (!hasRefPoseRightsConfirmation(input.sourceRights)) {
    throw new Error("원고 권리 확인이 없어 포저 참고 오버레이를 전달할 수 없어요.");
  }
  const sourceRights = parsePanelImportRights(input.sourceRights);
  if (!sourceRights) {
    throw new Error("권리 확인 기록이 올바르지 않아 포저로 보내지 못했어요.");
  }
  const pngDataUrl = input.pngDataUrl.trim();
  if (!SUPPORTED_DATA_URL_RE.test(pngDataUrl)) {
    throw new Error("PNG, JPEG, WebP 이미지 형식만 포저 참고로 보낼 수 있어요.");
  }
  if (!SHA256_PREFIX_RE.test(input.contentHash)) {
    throw new Error("참고 이미지 SHA-256 해시가 올바르지 않아요.");
  }
  if (!Number.isSafeInteger(input.width) || input.width < 1 || input.width > 4096 || !Number.isSafeInteger(input.height) || input.height < 1 || input.height > 4096) {
    throw new Error("포저 참고 이미지는 가로·세로 4096px 이하만 보낼 수 있어요.");
  }
  const now = Math.floor((input.now ?? Date.now)());
  const id = input.generateId ? input.generateId() : createSecureRandomUuid("포저 참고 전달 ID를 만들지 못했어요.");
  if (!UUID_PATTERN.test(id)) throw new Error("포저 참고 전달 ID 형식이 올바르지 않아요.");
  const expiresAt = now + REF_POSE_TTL_MS;
  if (now < 0 || !Number.isSafeInteger(expiresAt)) throw new Error("포저 참고 이미지의 만료 시각이 올바르지 않아요.");
  const extractedPose = parseExtractedPoseMetadata(input.extractedPose);
  const payload: RefPoseOverlayPayload = Object.freeze({
    schema: "toonstudio.ref-pose-overlay",
    version: 1,
    id,
    name: cleanText(input.name, 80) || "참고 실루엣",
    pngDataUrl,
    width: input.width,
    height: input.height,
    contentHash: input.contentHash as `sha256:${string}`,
    sourceRights,
    ...(extractedPose ? { extractedPose } : {}),
    limitationKo: REF_POSE_LIMITATION_NOTICE_KO,
    createdAt: now,
    expiresAt,
  });
  pruneRefPoseSlots(now);
  window.sessionStorage.setItem(refPoseKey(id), JSON.stringify(payload));
  return { id, href: `/studio/poser?${REF_POSE_QUERY}=${encodeURIComponent(id)}`, expiresAt };
}

/**
 * `?refPose=<id>` 페이로드를 읽고 즉시 삭제한다(단일 소비 · 5분 만료).
 */
export function consumeRefPoseOverlay(
  id: string | null | undefined,
  now: number = Date.now(),
): RefPoseOverlayPayload | null {
  const requestedId = id?.trim();
  if (!requestedId || !UUID_PATTERN.test(requestedId)) return null;
  try {
    const storage = window.sessionStorage;
    const key = refPoseKey(requestedId);
    const raw = storage.getItem(key);
    if (raw === null) return null;
    storage.removeItem(key);
    return readRefPoseSlot(raw, requestedId, now);
  } catch (error) {
    void error;
    return null;
  }
}
