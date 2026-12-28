/**
 * BYOK AI 3D 생성 패널용 시드 이미지 발행/구독 스토어.
 *
 * 10MB 인라인 전송 계약을 발행 시점에 먼저 검사하고, 구독 중인
 * StudioAdvancedAiTools 가 즉시 열리거나 이후 마운트 시 단 한 번 소비한다.
 */

import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";

import type { PanelImportRights } from "@toonstudio/contracts/panel-import-rights";

export const STUDIO_AI_3D_SEED_MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export interface StudioAi3dSeedRequest {
  readonly id: string;
  readonly file: File;
  readonly sourceRights?: PanelImportRights;
  readonly createdAt: number;
}

export interface PublishStudioAi3dSeedInput {
  readonly file: File;
  readonly sourceRights?: PanelImportRights;
  readonly now?: number;
}

type StudioAi3dSeedListener = (request: StudioAi3dSeedRequest) => void;

let pendingRequest: StudioAi3dSeedRequest | null = null;
const listeners = new Set<StudioAi3dSeedListener>();

export function publishStudioAi3dSeedRequest(
  input: PublishStudioAi3dSeedInput,
): StudioAi3dSeedRequest {
  const { file } = input;
  if (!(file instanceof File) || file.size <= 0 || !file.name.trim()) {
    throw new Error("비어 있지 않은 참조 이미지 파일이 필요해요.");
  }
  if (file.size > STUDIO_AI_3D_SEED_MAX_BYTES) {
    throw new Error("BYOK 3D 생성 참조 이미지는 최대 10MB까지 보낼 수 있어요.");
  }
  const mime = file.type.trim().toLowerCase();
  if (!ACCEPTED_MIME_TYPES.has(mime)) {
    throw new Error("PNG, JPEG, WebP 이미지만 3D 생성으로 보낼 수 있어요.");
  }
  const request: StudioAi3dSeedRequest = Object.freeze({
    id: createSecureRandomUuid("이 브라우저에서는 3D 시드 전달 ID를 만들 수 없어요."),
    file,
    ...(input.sourceRights ? { sourceRights: input.sourceRights } : {}),
    createdAt: input.now ?? Date.now(),
  });
  pendingRequest = request;
  for (const listener of [...listeners]) {
    listener(request);
  }
  return request;
}

export function getPendingStudioAi3dSeedRequest(): StudioAi3dSeedRequest | null {
  return pendingRequest;
}

export function consumeStudioAi3dSeedRequest(expectedId?: string): StudioAi3dSeedRequest | null {
  if (!pendingRequest) return null;
  if (expectedId !== undefined && pendingRequest.id !== expectedId) return null;
  const current = pendingRequest;
  pendingRequest = null;
  return current;
}

export function subscribeStudioAi3dSeedRequests(
  listener: StudioAi3dSeedListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearStudioAi3dSeedRequestsForTests(): void {
  pendingRequest = null;
  listeners.clear();
}

/**
 * BYOK/AI 3D 생성 GLB 결과를 검증된 배경 3D 라이브러리에 저장한다.
 * StudioAiToolPopoverBody 가 직접 동적 import 를 품지 않도록 여기로 분리한다.
 */
export async function saveGenerated3dModelToBg3dLibrary(
  blob: Blob,
  revisionId: string,
): Promise<void> {
  const { saveVerifiedBg3dModelV12 } = await import("../bg3d/bg3d-model-library");
  const fileName = `${revisionId.replace(/[^a-zA-Z0-9._-]/gu, "-")}.glb`;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await saveVerifiedBg3dModelV12({
    file: {
      name: fileName,
      size: bytes.byteLength,
      type: "model/gltf-binary",
      arrayBuffer: () => Promise.resolve(Uint8Array.from(bytes).buffer),
    },
    rights: { status: "unknown", commercialUse: false, attributionRequired: false },
    ingress: { kind: "studio-generated", modelFileExport: "allowed" },
  });
}
