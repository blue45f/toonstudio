import type { Bg3dVerifiedStoredRecord, resolveBg3dModelHashV12 } from "./studio-bg3d-model-library-loader";
import { attachmentMatchesRecord } from "./studio-bg3d-model-runtime-admission";
import { readSessionModelSource } from "./studio-bg3d-session-model-storage";
import type { StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";

interface ModelScene {
  readonly customModels: readonly { readonly modelId: string }[];
}

interface RendererModelRecovery {
  readonly live: ModelScene;
  readonly history: readonly ModelScene[];
  readonly attachments: ReadonlyMap<string, StudioBg3dModelAttachment>;
  readonly storageIds: ReadonlyMap<string, string>;
  readonly signal: AbortSignal;
  readonly isCurrent: () => boolean;
  readonly resolve: typeof resolveBg3dModelHashV12;
  readonly admit: (record: Bg3dVerifiedStoredRecord, cumulativeUsedBytes: number) => Promise<unknown>;
}

/**
 * 편집 중 추가한 모델은 원고를 저장하기 전까지 문서의 첨부 목록에 없을 수 있다.
 * 현재 배치를 먼저 복원한 뒤 실행 취소·다시 실행에 필요한 원본을 한 번씩만 읽는다.
 * 렌더러가 바뀌어도 모델과 원본의 양방향 연결은 편집 세션에 그대로 둔다.
 */
export async function recoverStudioBg3dRendererModels(
  input: RendererModelRecovery,
): Promise<"ready" | "incomplete" | "cancelled"> {
  const currentIds = new Set(input.live.customModels.map(model => model.modelId));
  const ids = new Set(currentIds);
  for (const scene of input.history) {
    for (const model of scene.customModels) ids.add(model.modelId);
  }
  const active = () => !input.signal.aborted && input.isCurrent();
  let cumulativeUsedBytes = 0;
  let incomplete = false;
  for (const id of ids) {
    if (!active()) return "cancelled";
    const attachment = input.attachments.get(id);
    if (!attachment || input.storageIds.get(attachment.id) !== id) {
      if (currentIds.has(id)) incomplete = true;
      continue;
    }
    try {
      // 현재 편집 세션에서 검증한 임시 원본은 첨부 객체 자체와 연결되어 있다.
      const record = readSessionModelSource(attachment, id) ?? (await input.resolve(attachment.hash, {
        signal: input.signal,
        ...(attachment.source === "local-library" ? { source: "local-library" as const } : {}),
      })).record;
      if (!active()) return "cancelled";
      if (!record || record.id !== id || !attachmentMatchesRecord(attachment, record)
        || input.attachments.get(id) !== attachment || input.storageIds.get(attachment.id) !== id) {
        if (currentIds.has(id)) incomplete = true;
        continue;
      }
      await input.admit(record, cumulativeUsedBytes);
      cumulativeUsedBytes += attachment.byteSize;
    } catch {
      // 이력에만 있는 모델의 오류로 현재 장면의 정상적인 저장까지 막지 않는다.
      if (currentIds.has(id)) incomplete = true;
    }
  }
  if (!active()) return "cancelled";
  return incomplete ? "incomplete" : "ready";
}
