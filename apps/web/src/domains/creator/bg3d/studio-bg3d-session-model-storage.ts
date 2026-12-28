import type {
  Bg3dModelAdmissionOptions, Bg3dVerifiedStoredRecord,
} from "./bg3d-model-library";
import type { StudioBg3dGlbValidationPolicy } from "./studio-bg3d-device-quality";
import { hasStudioBg3dImportAiUse, type StudioBg3dImportAiUse } from "./studio-bg3d-import-ai-use";
import type { StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";
import {
  admitStoredBg3dModelForRenderingV12, importVerifiedBg3dModelsAtomicallyV12,
} from "./studio-bg3d-model-library-loader";

type Attachment = StudioBg3dModelAttachment;
type Models = readonly { readonly modelId: string }[];

interface SessionSource {
  readonly record: Bg3dVerifiedStoredRecord;
  readonly policy: StudioBg3dGlbValidationPolicy;
  /** 실행 취소 이력은 원래 임시 ID를 쓰고, 보관함 삭제와 재개방 검사는 영구 ID를 쓴다. */
  storedId: string | null;
  aiUse?: StudioBg3dImportAiUse;
  /** 원본 저장 후 표기만 실패한 경우 같은 영구 레코드로 재시도한다. */
  pendingAiRecord?: Bg3dVerifiedStoredRecord;
}

// 다른 원고에 같은 해시가 있어도 임시 원본을 돌려주지 않는다. 연결을 놓으면 Blob도 수거할 수 있다.
const sources = new WeakMap<Attachment, SessionSource>();
const temporary = new WeakSet<Bg3dVerifiedStoredRecord>();

export const SESSION_MODEL_STORAGE_NOTICE =
  "모델 원본이나 권리 표기를 보관함에 저장하지 못했어요. 다른 작업 창을 닫고 다시 시도해 주세요. 지금 닫으면 임시 모델이나 표기를 잃을 수 있어요.";

export function rememberSessionModelSource(
  attachment: Attachment,
  record: Bg3dVerifiedStoredRecord,
  policy: StudioBg3dGlbValidationPolicy,
) {
  if (record.contentHash !== attachment.hash || record.byteSize !== attachment.byteSize || record.mime !== attachment.mime) {
    throw new Error("attachment-binding");
  }
  temporary.add(record);
  sources.set(attachment, { record, policy, storedId: null });
}

export function rememberSessionModelAiUse(
  attachment: Attachment | undefined, record: Bg3dVerifiedStoredRecord, choice: StudioBg3dImportAiUse,
) {
  const source = attachment && sources.get(attachment);
  if (source?.record === record && !source.aiUse && source.storedId === null && hasStudioBg3dImportAiUse(choice)) {
    source.aiUse = { ...choice };
  }
}

export function readSessionModelSource(attachment: Attachment, storageId: string): Bg3dVerifiedStoredRecord | undefined {
  const record = sources.get(attachment)?.record;
  return record?.id === storageId && record.contentHash === attachment.hash ? record : undefined;
}

export function retainSessionModelSource(existing: Attachment, next: Attachment) {
  const source = sources.get(existing);
  if (source && existing.id === next.id && existing.hash === next.hash) sources.set(next, source);
  return next;
}

/** 보관함 잠금 시에는 임시 ID로 저장소를 다시 읽을 수 없어 검증했던 바이트를 같은 정책으로 재검사한다. */
export async function admitStudioModelSource(record: Bg3dVerifiedStoredRecord, options: Bg3dModelAdmissionOptions) {
  if (!temporary.has(record)) return admitStoredBg3dModelForRenderingV12(record.id, options);
  const library = await import("./bg3d-model-library");
  return library.revalidateStoredBg3dModelForRendering(record, options);
}

/** 같은 바이트도 출처·내보내기 권한이 다르면 기존 원본으로 대체하지 않는다. */
export async function verifyStudioModelSourceReuse(
  existing: Bg3dVerifiedStoredRecord, incoming: Bg3dVerifiedStoredRecord,
): Promise<boolean> {
  if (incoming.contentHash !== existing.contentHash || incoming.byteSize !== existing.byteSize
    || incoming.mime !== existing.mime) return false;
  const { assertStudioBg3dModelSourceDedup, sameStudioBg3dModelRights } = await import("./studio-bg3d-model-source-storage");
  if (!sameStudioBg3dModelRights(existing.rights, incoming.rights)) return false;
  try {
    // 보관함에서 다시 읽은 레코드의 경우, 직접 검증한 임시 원본을 신규 입력 쪽에 놓는다.
    if (temporary.has(existing)) assertStudioBg3dModelSourceDedup(incoming, existing);
    else assertStudioBg3dModelSourceDedup(existing, incoming);
    return true;
  } catch {
    return false;
  }
}

/** 장면과 양쪽 이력에서 임시 ID를 참조하는 동안에는 그 영구 원본의 삭제를 막는다. */
export function sessionUsesStudioModelStorage(
  id: string, connections: ReadonlyMap<string, Attachment>, models: Models,
  history?: readonly { readonly customModels: Models }[],
): boolean {
  for (const [modelId, attachment] of connections) {
    if (modelId === id || sources.get(attachment)?.storedId !== id) continue;
    if (!history || models.some(model => model.modelId === modelId)
      || history.some(scene => scene.customModels.some(model => model.modelId === modelId))) return true;
  }
  return false;
}

export function forgetStudioModelStorage(id: string, connections: ReadonlyMap<string, Attachment>) {
  for (const attachment of connections.values()) {
    const source = sources.get(attachment);
    if (source?.storedId === id) {
      source.storedId = null;
      delete source.pendingAiRecord;
    }
  }
}

function rememberStoredRecord(source: SessionSource, stored: Bg3dVerifiedStoredRecord) {
  if (source.storedId === stored.id) return;
  source.storedId = stored.id;
  if (source.aiUse) source.pendingAiRecord = stored;
}

async function persistSessionAiUse(source: SessionSource, signal?: AbortSignal) {
  const { aiUse, pendingAiRecord } = source;
  if (!pendingAiRecord || !aiUse) return true;
  const current = () => !signal?.aborted && source.pendingAiRecord === pendingAiRecord;
  try {
    const { persistStudioBg3dVerifiedImportAiUse } = await import("./studio-bg3d-import-aigc-marker");
    // 한 원본씩 저장해야 이미 기록된 해시와 새 해시가 섞여도 실패한 표기만 구별할 수 있다.
    const result = await persistStudioBg3dVerifiedImportAiUse([pendingAiRecord], aiUse, signal ?? new AbortController().signal, current);
    if (!current() || (result !== "saved" && result !== "existing" && result !== "marker-conflict")) return false;
    delete source.pendingAiRecord;
    return true;
  } catch {
    return false;
  }
}

/** 일반 가져오기가 같은 임시 원본을 보관함에 저장한 경우에도 실제 발급된 ID를 기억한다. */
export async function confirmSessionModelStorage(attachment: Attachment, stored: Bg3dVerifiedStoredRecord) {
  const source = sources.get(attachment);
  if (!source || !await verifyStudioModelSourceReuse(source.record, stored)) return false;
  rememberStoredRecord(source, stored);
  // 호출자는 false를 원본 충돌로 처리한다. 표기만 실패하면 원고에 넣을 때 다시 시도한다.
  if (source.pendingAiRecord) await persistSessionAiUse(source);
  return true;
}

function activeSources(models: Models, connections: ReadonlyMap<string, Attachment>) {
  const active = new Set<SessionSource>();
  for (const model of models) {
    const attachment = connections.get(model.modelId);
    const source = attachment && sources.get(attachment);
    if (source && (source.storedId === null || source.pendingAiRecord)) active.add(source);
  }
  return [...active];
}

export function hasTemporaryStudioModels(models: Models, connections: ReadonlyMap<string, Attachment>) {
  return activeSources(models, connections).length > 0;
}

/** 보관함 잠금이 풀려도 가져올 때 확인하지 못한 출처나 반출 권한을 추가하지 않는다. */
function sessionModelIngress({ sourceRestriction: restriction }: Bg3dVerifiedStoredRecord) {
  const kind = restriction?.origin?.kind;
  if (!restriction || !kind) return {};
  if (kind === "bundle-pack" || restriction.modelFileExport === "service-only" || restriction.parent) {
    throw new Error("source-restriction-conflict");
  }
  return { ingress: { kind, modelFileExport: restriction.modelFileExport } };
}

/** 임시 ID는 편집 이력에서 유지하고 재개방에 필요한 원본은 검증된 해시로 영구 저장한다. */
export async function persistTemporaryStudioModels(
  models: Models,
  connections: ReadonlyMap<string, Attachment>,
  signal?: AbortSignal,
): Promise<boolean> {
  const active = activeSources(models, connections);
  const first = active[0];
  if (!first) return true;
  const pending = active.filter(source => source.storedId === null);
  const policy = (pending.find(item => item.policy.profile === "mobile") ?? pending[0] ?? first).policy;
  if (signal?.aborted) return false;
  try {
    const saved = !pending.length ? [] : await importVerifiedBg3dModelsAtomicallyV12(pending.map(({ record }) => ({
      file: {
        name: record.name.toLowerCase().endsWith(".glb") ? record.name : record.name + ".glb",
        size: record.byteSize, type: record.mime, arrayBuffer: () => record.blob.arrayBuffer(),
      },
      rights: record.rights, expectedSha256: record.contentHash,
      ...sessionModelIngress(record),
    })), { ...policy, executionBackend: "worker", signal });
    const receipts = new Map<SessionSource, Bg3dVerifiedStoredRecord>();
    for (const source of pending) {
      const stored = saved.find(record => record.contentHash === source.record.contentHash);
      if (!stored || !await verifyStudioModelSourceReuse(source.record, stored)) return false;
      receipts.set(source, stored);
    }
    if (signal?.aborted) return false;
    for (const [source, stored] of receipts) rememberStoredRecord(source, stored);
    for (const source of active) {
      if (signal?.aborted) return false;
      if (source.pendingAiRecord && !await persistSessionAiUse(source, signal)) return false;
    }
    return !signal?.aborted;
  } catch {
    // 잠금이 계속되거나 권리·원본 검증이 실패하면 원고를 변경하지 않고 같은 파일로 재시도할 수 있게 둔다.
    return false;
  }
}

/** 저장을 기다리는 동안 다른 편집 세션으로 이동했다면 확인 창이나 닫기 동작을 넘기지 않는다. */
export async function canCloseTemporaryStudioDraft(
  models: Models,
  connections: ReadonlyMap<string, Attachment>,
  isCurrent: () => boolean,
  confirmDiscard: (message: string) => boolean,
): Promise<boolean> {
  if (!isCurrent()) return false;
  const saved = await persistTemporaryStudioModels(models, connections);
  if (!isCurrent()) return false;
  if (saved) return true;
  try {
    return confirmDiscard("모델 원본이나 권리 표기를 보관함에 저장하지 못했어요. 지금 닫으면 장면이나 표기를 잃을 수 있어요. 그래도 닫을까요?");
  } catch {
    // 확인 창이 차단된 브라우저에서는 편집을 유지한다.
    return false;
  }
}
