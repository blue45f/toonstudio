/**
 * `/studio/poser` 사용자 저장 포즈 프리셋 SQLite KV 저장소(`studio-user-pose-presets`)
 * 및 `?refPose=` 5분 TTL 단일 소비 참고 오버레이 핸드오프.
 *
 * 정직한 기술 한계: SlimSAM 온디바이스 모델은 2D 이미지에서 3D 관절을 자동 추출하지 않으므로
 * 배경 참고 오버레이를 겹쳐 보여 주고 사용자가 맞춘 포즈 상태만 프리셋으로 저장한다.
 */

import { parsePanelImportRights, type PanelImportRights } from "../panel-detect/panel-import-rights";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

export const USER_POSE_PRESETS_KV_NAMESPACE = "studio-user-pose-presets";
export const USER_POSE_PRESETS_KEY = "catalog";
export const USER_POSE_PRESETS_REVISION = 1 as const;
export const REF_POSE_QUERY = "refPose";
export const REF_POSE_TTL_MS = 5 * 60 * 1_000;
export const REF_POSE_LIMITATION_NOTICE_KO =
  "기기 안에서 배경 참고용으로 겹쳐 드려요. 사진에서 3D 관절을 자동 추출하는 기능은 지원하지 않아요.";

const REF_POSE_STORAGE_PREFIX = "toonstudio:reverse-kit:ref-pose:";
const UUID_PATTERN = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
const SUPPORTED_DATA_URL_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/iu;
const SHA256_PREFIX_RE = /^sha256:[0-9a-f]{64}$/iu;
const MAX_PRESETS = 200;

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
  readonly refOverlayHash?: `sha256:${string}`;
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
  readonly refOverlayHash?: string;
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
    ...(refOverlayHash ? { refOverlayHash } : {}),
    createdAt,
  });
}

async function defaultPoseStore(): Promise<StudioAsyncKeyValueStore> {
  const { acquireStudioLocalDatabase } = await import("../workspace/local-database-runtime");
  const database = await acquireStudioLocalDatabase();
  return database.asAsyncKeyValueStore(USER_POSE_PRESETS_KV_NAMESPACE);
}

async function loadPresetList(store: StudioAsyncKeyValueStore): Promise<UserPosePresetRecord[]> {
  const raw = await store.get(USER_POSE_PRESETS_KEY);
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

export async function listUserPosePresets(
  store?: StudioAsyncKeyValueStore,
): Promise<readonly UserPosePresetRecord[]> {
  const target = store ?? (await defaultPoseStore());
  const list = await loadPresetList(target);
  return Object.freeze([...list].sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id)));
}

export async function saveUserPosePreset(
  input: SaveUserPosePresetInput,
  store?: StudioAsyncKeyValueStore,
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
    refOverlayHash: input.refOverlayHash,
    createdAt,
  });
  if (!candidate) throw new Error("포즈 프리셋 데이터가 올바르지 않아요.");

  const target = store ?? (await defaultPoseStore());
  const existing = await loadPresetList(target);
  const next = existing
    .filter((entry) => entry.id !== candidate.id)
    .concat(candidate)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, MAX_PRESETS);
  await target.set(
    USER_POSE_PRESETS_KEY,
    JSON.stringify({ revision: USER_POSE_PRESETS_REVISION, records: next }),
  );
  return candidate;
}

export async function deleteUserPosePreset(
  presetId: string,
  store?: StudioAsyncKeyValueStore,
): Promise<boolean> {
  const target = store ?? (await defaultPoseStore());
  const existing = await loadPresetList(target);
  const next = existing.filter((entry) => entry.id !== presetId);
  if (next.length === existing.length) return false;
  await target.set(
    USER_POSE_PRESETS_KEY,
    JSON.stringify({ revision: USER_POSE_PRESETS_REVISION, records: next }),
  );
  return true;
}

function refPoseKey(id: string): string {
  return `${REF_POSE_STORAGE_PREFIX}${id}`;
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
  const sourceRights = parsePanelImportRights(value.sourceRights);
  if (!sourceRights) return null;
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
    limitationKo: REF_POSE_LIMITATION_NOTICE_KO,
    createdAt: value.createdAt,
    expiresAt: value.expiresAt,
  });
}

/**
 * `/studio/poser?refPose=<id>` 로 전달할 배경 참고 이미지를 5분 TTL 단일 소비 슬롯에 저장한다.
 */
export function stageRefPoseOverlay(
  storage: Storage,
  input: StageRefPoseOverlayInput,
): { readonly id: string; readonly href: string; readonly expiresAt: number } {
  if (!isRecord(input.sourceRights) || (Object.hasOwn(input.sourceRights, "confirmed") && input.sourceRights.confirmed !== true)) {
    throw new Error("원고 권리 확인이 없어 포저 참고 오버레이를 전달할 수 없어요.");
  }
  const sourceRights = parsePanelImportRights(input.sourceRights);
  if (!sourceRights) {
    throw new Error("권리 확인 기록이 올바르지 않아 포저로 보내지 못했어요.");
  }
  if (!SUPPORTED_DATA_URL_RE.test(input.pngDataUrl.trim())) {
    throw new Error("PNG, JPEG, WebP 이미지 형식만 포저 참고로 보낼 수 있어요.");
  }
  if (!SHA256_PREFIX_RE.test(input.contentHash)) {
    throw new Error("참고 이미지 SHA-256 해시가 올바르지 않아요.");
  }
  if (!Number.isSafeInteger(input.width) || input.width < 1 || input.width > 4096 || !Number.isSafeInteger(input.height) || input.height < 1 || input.height > 4096) {
    throw new Error("포저 참고 이미지는 가로·세로 4096px 이하만 보낼 수 있어요.");
  }
  const now = Math.max(0, Math.floor((input.now ?? Date.now)()));
  const id = input.generateId ? input.generateId() : createSecureRandomUuid("포저 참고 전달 ID를 만들지 못했어요.");
  if (!UUID_PATTERN.test(id)) throw new Error("포저 참고 전달 ID 형식이 올바르지 않아요.");
  const expiresAt = now + REF_POSE_TTL_MS;
  const payload: RefPoseOverlayPayload = Object.freeze({
    schema: "toonstudio.ref-pose-overlay",
    version: 1,
    id,
    name: cleanText(input.name, 80) || "참고 실루엣",
    pngDataUrl: input.pngDataUrl,
    width: input.width,
    height: input.height,
    contentHash: input.contentHash as `sha256:${string}`,
    sourceRights,
    limitationKo: REF_POSE_LIMITATION_NOTICE_KO,
    createdAt: now,
    expiresAt,
  });
  storage.setItem(refPoseKey(id), JSON.stringify(payload));
  return { id, href: `/studio/poser?${REF_POSE_QUERY}=${encodeURIComponent(id)}`, expiresAt };
}

/**
 * `?refPose=<id>` 페이로드를 읽고 즉시 삭제한다(단일 소비 · 5분 만료).
 */
export function consumeRefPoseOverlay(
  storage: Storage,
  id: string | null | undefined,
  now: number = Date.now(),
): RefPoseOverlayPayload | null {
  if (!id || !UUID_PATTERN.test(id.trim())) return null;
  const key = refPoseKey(id.trim());
  const raw = storage.getItem(key);
  if (!raw) return null;
  storage.removeItem(key);
  try {
    const parsed = parseRefPosePayload(JSON.parse(raw));
    if (!parsed) return null;
    if (now >= parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}
