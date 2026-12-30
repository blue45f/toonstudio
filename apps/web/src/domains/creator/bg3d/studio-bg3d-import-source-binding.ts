import { getLang } from "@/shared/lib/i18n";
import { resolveBundledVrmDisplayName } from "../vrm/studio-vrm-display-name";
import {
  normalizeStudioGeneric3dSourceFormat,
  parseStudioGeneric3dWorkflowMetadata,
} from "../workspace/generic-3d-workflow-metadata";
import {
  canSelectStudioBg3dBundledAsset, getStudioBg3dEnvironmentAsset, getStudioBg3dEnvironmentAssetByHash,
} from "./studio-bg3d-environment-catalog";
import { canSelectStudioStageCatalogEntry } from "./studio-stage-catalog-review";
import { stageCatalogEntryForHash } from "./studio-stage-model-identity";
import { createStudioBg3dModelAttachment } from "./studio-bg3d-model-library-loader";
import { readStudioBg3dImageCharacterSource } from "./studio-bg3d-image-character-source";
import { readStudioBg3dModelCacheEntry } from "./studio-bg3d-model-material-variant";
import { StudioBg3dModelPlacementAdmissionError } from "./studio-bg3d-model-placement-admission";
import {
  attachmentMatchesRecord, bindModelAttachment, withStudioGeneric3dWorkflowMetadata, type StudioBg3dModelRootCacheEntry,
} from "./studio-bg3d-model-runtime-admission";
import {
  confirmSessionModelStorage, readSessionModelSource, rememberSessionModelSource,
  retainSessionModelSource, verifyStudioModelSourceReuse,
} from "./studio-bg3d-session-model-storage";
import type { StudioGeneric3dSourceFormat } from "../workspace/generic-3d-model-mode";
import type { Bg3dModelUploadSource, Bg3dVerifiedStoredRecord } from "./bg3d-model-library";
import type { StudioBg3dGlbValidationPolicy } from "./studio-bg3d-device-quality";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import type { StudioBg3dImportPlacements } from "./studio-bg3d-import-placement";
import {
  hasStudioBg3dArtworkPropSize, resolveStudioBg3dMetricPlacementScale, type StudioBg3dCatalogMount,
} from "./studio-bg3d-model-metric-placement";
import type { StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";

type BindingContext = Pick<StudioBg3dModelImportActionsContext,
  "attachmentByStorageModelIdRef" | "storageModelIdByAttachmentIdRef" | "genericModelClassifications"
  | "modelRootCacheRef" | "materialBackend">;

/** 검증된 첨부의 기본 파일명만 새 개체의 표시명으로 바꾼다. 보관함·원고의 원본과 권리는 유지한다. */
export function studioBg3dPlacementName(
  modelId: string, name: string, attachment: Pick<StudioBg3dModelAttachment, "hash" | "byteSize" | "source">,
): string {
  const { hash, byteSize, source } = attachment;
  const asset = source === "bundled" ? getStudioBg3dEnvironmentAsset(modelId) : getStudioBg3dEnvironmentAssetByHash(hash);
  if (source === "bundled" && asset?.id !== modelId) return name;
  if (asset && (asset.sha256 !== hash || asset.byteSize !== byteSize || asset.fileName !== name + ".glb"
    || !canSelectStudioBg3dBundledAsset(asset.id))) return name;
  // 물레처럼 두 목록에 모두 있는 소품은 같은 검수본의 번역을 쓴다.
  const entry = stageCatalogEntryForHash(hash);
  if (!entry || (asset && entry.id !== asset.id)) return asset?.name ?? name;
  const fileStem = entry.assetUrl.split("/").pop()?.replace(/\.(?:glb|vrm)$/iu, "");
  if (entry.byteLength !== byteSize || (entry.id !== name && fileStem !== name)
    || !canSelectStudioStageCatalogEntry(entry)) return name;
  const locale = getLang();
  const label = locale === "ko" ? entry.labelKo : entry.labelEn;
  return entry.kind === "vrm-character" ? resolveBundledVrmDisplayName(entry.id, label, locale) : label;
}

function sourceConflict(): never {
  throw new StudioBg3dModelPlacementAdmissionError("cached-record-mismatch",
    "같은 3D 모델의 원본 정보나 권리, 분류가 달라 추가하지 않았어요. 기존 장면은 유지했어요.");
}

function findBoundStorageId(attachments: ReadonlyMap<string, StudioBg3dModelAttachment>, incoming: Bg3dVerifiedStoredRecord) {
  let boundId: string | undefined;
  for (const [modelId, attachment] of attachments) {
    if (modelId !== incoming.id && attachment.hash !== incoming.contentHash) continue;
    if (boundId !== undefined) sourceConflict();
    boundId = modelId;
  }
  return boundId;
}

/** 위치가 명시된 입력은 보관함이 중복 해시를 합쳐도 한 인스턴스씩 배치한다. 누락은 허용하지 않는다. */
export async function expandStudioBg3dPlacementRecords(
  inputs: readonly Bg3dModelUploadSource[], stored: readonly Bg3dVerifiedStoredRecord[], signal: AbortSignal,
): Promise<readonly Bg3dVerifiedStoredRecord[]> {
  const byHash = new Map<string, Bg3dVerifiedStoredRecord>(stored.map(record => [record.contentHash, record]));
  if (!stored.length || byHash.size !== stored.length || stored.length >= inputs.length) sourceConflict();
  const result: Bg3dVerifiedStoredRecord[] = [];
  for (const input of inputs) {
    signal.throwIfAborted();
    const bytes = await input.arrayBuffer();
    signal.throwIfAborted();
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    signal.throwIfAborted();
    const hash = "sha256:" + Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
    const record = byHash.get(hash);
    if (!record || record.byteSize !== bytes.byteLength || record.byteSize !== input.size) sourceConflict();
    result.push(record);
  }
  if (new Set(result).size !== stored.length) sourceConflict();
  return result;
}

/** 영구 보관함에서 다시 선택해도 이미 장면에 연결된 임시 원본과 분류를 유지한다. */
export async function resolveStudioBg3dLibrarySource(
  ctx: BindingContext, incoming: Bg3dVerifiedStoredRecord, formats: ReadonlyMap<string, StudioGeneric3dSourceFormat>,
  assertCurrent: () => void,
): Promise<Bg3dVerifiedStoredRecord> {
  const boundId = findBoundStorageId(ctx.attachmentByStorageModelIdRef.current, incoming);
  if (boundId === undefined || boundId === incoming.id) return incoming;
  const existing = ctx.attachmentByStorageModelIdRef.current.get(boundId);
  if (!existing || !readSessionModelSource(existing, boundId)) sourceConflict();
  const format = formats.get(incoming.id) ?? formats.get(boundId)
    ?? parseStudioGeneric3dWorkflowMetadata(existing)?.sourceFormat ?? "glb";
  const classification = ctx.genericModelClassifications.get(incoming.id);
  const { bindings, assertBindingsCurrent } = await planStudioBg3dImportBindings({
    ctx, records: [incoming], formats: [format], placements: [classification ? { classification } : undefined], assertCurrent,
  });
  assertBindingsCurrent();
  const matched = bindings[0];
  if (!matched || matched.attachment !== existing) sourceConflict();
  return matched.record;
}

interface ImportBinding {
  record: Bg3dVerifiedStoredRecord;
  attachment: StudioBg3dModelAttachment;
  sourceFormat: StudioGeneric3dSourceFormat;
  mount: StudioBg3dCatalogMount | undefined;
  existing: boolean;
}

/** 원고에는 해시당 첨부 하나만 허용된다. 현재 장면·이력과 이번 묶음을 함께 검사한 뒤에만 배치를 시작한다. */
export async function planStudioBg3dImportBindings(args: {
  readonly ctx: BindingContext;
  readonly records: readonly Bg3dVerifiedStoredRecord[];
  readonly formats: readonly StudioGeneric3dSourceFormat[];
  readonly placements: StudioBg3dImportPlacements;
  readonly catalogMount?: StudioBg3dCatalogMount;
  readonly sessionPolicy?: StudioBg3dGlbValidationPolicy;
  readonly assertCurrent: () => void;
}) {
  const { ctx, records, sessionPolicy, assertCurrent } = args;
  const nextAttachmentByStorageId = new Map(ctx.attachmentByStorageModelIdRef.current);
  const nextStorageIdByAttachment = new Map(ctx.storageModelIdByAttachmentIdRef.current);
  // GPU 디코드 중 사용자가 바꾼 분류나 다른 모델 연결을 예전 복사본으로 덮어쓰지 않는다.
  const originalAttachments = [...nextAttachmentByStorageId];
  const originalStorageIds = [...nextStorageIdByAttachment];
  const assertBindingsCurrent = () => {
    const attachments = ctx.attachmentByStorageModelIdRef.current;
    const storageIds = ctx.storageModelIdByAttachmentIdRef.current;
    if (attachments.size !== originalAttachments.length || storageIds.size !== originalStorageIds.length
      || originalAttachments.some(([id, attachment]) => attachments.get(id) !== attachment)
      || originalStorageIds.some(([id, storageId]) => storageIds.get(id) !== storageId)) {
      throw new StudioBg3dModelPlacementAdmissionError("cached-record-mismatch",
        "가져오는 동안 모델 연결이나 분류가 바뀌어 추가하지 않았어요. 다시 시도해 주세요.");
    }
  };
  const bindings: ImportBinding[] = [];

  for (const [index, incoming] of records.entries()) {
    const sourceFormat = normalizeStudioGeneric3dSourceFormat(args.formats[index] ?? "glb") ?? "glb";
    const classification = args.placements[index]?.classification;
    const mount = sourceFormat === "glb" ? args.catalogMount : undefined;
    const candidate = await createStudioBg3dModelAttachment(incoming);
    assertCurrent();
    const boundId = findBoundStorageId(nextAttachmentByStorageId, incoming);

    let record = incoming;
    let attachment: StudioBg3dModelAttachment;
    if (boundId !== undefined) {
      const existing = nextAttachmentByStorageId.get(boundId);
      if (!existing || nextStorageIdByAttachment.get(existing.id) !== boundId
        || existing.source !== candidate.source || !attachmentMatchesRecord(existing, incoming)) sourceConflict();
      const workflow = parseStudioGeneric3dWorkflowMetadata(existing);
      const boundClassification = workflow?.classification ?? ctx.genericModelClassifications.get(boundId);
      if ((workflow?.sourceFormat ?? "glb") !== sourceFormat
        || (classification && classification !== boundClassification)) sourceConflict();

      const session = readSessionModelSource(existing, boundId);
      const known = session ?? readStudioBg3dModelCacheEntry(ctx.modelRootCacheRef.current, boundId, ctx.materialBackend)?.record;
      if (session && !sessionPolicy) {
        if (!await confirmSessionModelStorage(existing, incoming)) sourceConflict();
      } else if (known && !await verifyStudioModelSourceReuse(known, incoming)) sourceConflict();
      assertCurrent();
      // 임시 원본 A를 영구 ID B로 저장해도 장면과 되돌리기 이력에서는 A를 계속 쓴다.
      if (session || sessionPolicy) {
        if (!known) sourceConflict();
        record = known;
      }
      if (record.id !== boundId) sourceConflict();
      attachment = existing;
    } else {
      const workflow = withStudioGeneric3dWorkflowMetadata(candidate, {
        sourceFormat,
        classification: classification ?? ctx.genericModelClassifications.get(incoming.id) ?? null,
      });
      attachment = sourceFormat === "skp" || mount || classification === "character"
        ? { ...workflow, metricPolicy: "authored-metres" } : workflow;
      if (sessionPolicy) rememberSessionModelSource(attachment, record, sessionPolicy);
    }
    if (!bindModelAttachment({
      attachmentByStorageModelId: nextAttachmentByStorageId,
      storageModelIdByAttachmentId: nextStorageIdByAttachment,
    }, record, attachment)) sourceConflict();
    bindings.push({ record, attachment, sourceFormat, mount, existing: ctx.attachmentByStorageModelIdRef.current.has(record.id) });
  }
  return { bindings, nextAttachmentByStorageId, nextStorageIdByAttachment, assertBindingsCurrent };
}

/** 영구·임시 보관함은 같은 치수를 쓴다. 기존 소품 첨부와 사용자가 지정한 배치 높이는 유지한다. */
export function resolveStudioBg3dImportDimensions(
  binding: ImportBinding, cached: StudioBg3dModelRootCacheEntry, attachments: Map<string, StudioBg3dModelAttachment>,
) {
  const { record, sourceFormat } = binding;
  const imageCharacter = Boolean(readStudioBg3dImageCharacterSource(cached.root));
  const prop = !imageCharacter && sourceFormat === "glb" && hasStudioBg3dArtworkPropSize(cached);
  let attachment = attachments.get(record.id) ?? binding.attachment;
  if ((imageCharacter || (prop && !binding.existing)) && !attachment.metricPolicy) {
    attachment = retainSessionModelSource(attachment, { ...attachment, metricPolicy: "authored-metres" });
    attachments.set(record.id, attachment);
  }
  const mount: StudioBg3dCatalogMount | undefined = binding.mount ?? (imageCharacter ? "floor" : undefined);
  const scale = resolveStudioBg3dMetricPlacementScale(sourceFormat === "skp" || imageCharacter || prop ? attachment : {}, cached);
  return { attachment, mount, scale, imageCharacter };
}
