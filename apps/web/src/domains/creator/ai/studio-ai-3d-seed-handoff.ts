/**
 * BYOK AI 3D 생성 패널용 시드 이미지 발행/구독 스토어.
 *
 * 10MB 인라인 전송 계약을 발행 시점에 먼저 검사하고, 구독 중인
 * StudioAdvancedAiTools 가 즉시 열리거나 이후 마운트 시 단 한 번 소비한다.
 */

import { createSecureRandomUuid } from "@/shared/lib/secure-random-id";
import { useApp } from "@/shared/lib/store";

import type { PanelImportRights } from "@toonstudio/contracts/panel-import-rights";

import type { StudioArtworkSelection } from "../cuttoon-editor/studio-artwork-selection";
import { captureStudio3dHandoffAccount } from "./studio-3d-handoff-account";

export const STUDIO_AI_3D_SEED_MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export interface StudioAi3dSeedRequest {
  readonly id: string;
  readonly file: File;
  readonly sourceRights?: PanelImportRights;
  readonly selectionCurrent?: () => boolean;
  readonly createdAt: number;
}

export interface PublishStudioAi3dSeedInput {
  readonly file: File;
  readonly sourceRights?: PanelImportRights;
  readonly selectionCurrent?: () => boolean;
  readonly now?: number;
}

type StudioAi3dSeedListener = (request: StudioAi3dSeedRequest) => void;

/** 편집기의 계정·원고·페이지마다 별도 인계함을 사용한다. 원화는 직렬화하지 않는다. */
export interface StudioAi3dSeedInbox {
  readonly ownerId: string | null;
  readonly scope: string;
  readonly enabled: boolean;
  readonly account?: ReturnType<typeof captureStudio3dHandoffAccount>;
  readonly readSelection?: () => StudioArtworkSelection | null;
  pending?: StudioAi3dSeedRequest;
  discard?: () => void;
  listeners?: Set<StudioAi3dSeedListener>;
}

const standalone: StudioAi3dSeedInbox = { ownerId: null, scope: "", enabled: true };

export function publishStudioAi3dSeedRequest(
  input: PublishStudioAi3dSeedInput,
  inbox: StudioAi3dSeedInbox = standalone,
): StudioAi3dSeedRequest {
  const { userId, authGeneration } = useApp.getState();
  if (!inbox.enabled || input.selectionCurrent?.() === false
    || (inbox !== standalone && (inbox.ownerId !== userId || !inbox.account?.isCurrent()))) {
    throw new Error("현재 원고와 계정을 확인한 뒤 다시 시도해 주세요.");
  }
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
    ...(input.selectionCurrent ? { selectionCurrent: input.selectionCurrent } : {}),
    createdAt: input.now ?? Date.now(),
  });
  inbox.discard?.();
  const discard = () => {
    if (inbox.pending !== request) return;
    delete inbox.pending;
    delete inbox.discard;
    unsubscribe();
  };
  const unsubscribe = useApp.subscribe(state => {
    if (state.authGeneration !== authGeneration || state.userId !== userId) discard();
  });
  inbox.pending = request;
  inbox.discard = discard;
  for (const listener of inbox.listeners ?? []) listener(request);
  return request;
}

export function getPendingStudioAi3dSeedRequest(inbox: StudioAi3dSeedInbox = standalone): StudioAi3dSeedRequest | null {
  return inbox.pending ?? null;
}

export function consumeStudioAi3dSeedRequest(
  expectedId?: string, inbox: StudioAi3dSeedInbox = standalone,
): StudioAi3dSeedRequest | null {
  const current = inbox.pending;
  if (!current || (expectedId !== undefined && current.id !== expectedId)) return null;
  inbox.discard?.();
  if (current.selectionCurrent?.() === false) return null;
  return inbox === standalone || inbox.account?.isCurrent() ? current : null;
}

export function subscribeStudioAi3dSeedRequests(
  listener: StudioAi3dSeedListener,
  inbox: StudioAi3dSeedInbox = standalone,
): () => void {
  (inbox.listeners ??= new Set()).add(listener);
  return () => { inbox.listeners?.delete(listener); };
}

export function clearStudioAi3dSeedRequestsForTests(): void {
  standalone.discard?.();
  standalone.listeners?.clear();
}

/**
 * BYOK/AI 3D 생성 GLB 결과를 검증된 배경 3D 라이브러리에 저장한다.
 * StudioAiToolPopoverBody 가 직접 동적 import 를 품지 않도록 여기로 분리한다.
 */
export async function saveGenerated3dModelToBg3dLibrary(
  blob: Blob,
  revisionId: string,
  ownerId: string | undefined,
  signal: AbortSignal,
): Promise<void> {
  const account = captureStudio3dHandoffAccount();
  function check() {
    if (signal.aborted || !ownerId || ownerId !== account.userId || !account.isCurrent()) {
      throw new DOMException("계정이나 원고가 바뀌어 저장을 중단했어요.", "AbortError");
    }
  }
  check();
  const { saveVerifiedBg3dModelV12 } = await import("../bg3d/bg3d-model-library");
  check();
  // 보관함이 계정을 고정하고 용량을 검사한 뒤에만 GLB를 읽는다.
  await saveVerifiedBg3dModelV12({
    file: {
      name: `${revisionId.replace(/[^a-zA-Z0-9._-]/gu, "-")}.glb`,
      size: blob.size,
      type: "model/gltf-binary",
      arrayBuffer: async () => {
        check();
        const bytes = await blob.arrayBuffer();
        check();
        return bytes;
      },
    },
    rights: { status: "unknown", commercialUse: false, attributionRequired: false },
    ingress: { kind: "studio-generated", modelFileExport: "allowed" },
  }, { signal });
  check();
}
