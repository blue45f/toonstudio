/** 실제 런타임과 검증 캐시를 같은 순간에 읽고 재질 변경을 한 번의 장면 명령으로 커밋한다. */
import type { RefObject } from "react";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { BgPrimitive } from "../studio-background-3d-primitives";
import { createStudioBg3dHistorySnapshot, type StudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import { readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import { tryAdaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { collectStudioBg3dMaterialRows, planStudioBg3dMaterialEdit, type StudioBg3dMaterialAction,
  type StudioBg3dMaterialPlan, type StudioBg3dMaterialSources } from "./studio-bg3d-material-editing-plan";
import type { StudioBg3dModelAttachment, StudioBg3dSceneDocument } from "./studio-bg3d-scene-document-types";
import type { StudioBg3dCanonicalDocumentMutation, StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";

export interface StudioBg3dMaterialEditorContext {
  readonly live: RefObject<StudioBg3dCanonicalDocumentSnapshot>;
  readonly cache: ReadonlyMap<string, StudioBg3dModelRootCacheEntry>;
  readonly attachments: ReadonlyMap<string, StudioBg3dModelAttachment>;
  readonly materialBackend: StudioBg3dMaterialBackend;
  readonly selectedIds: ReadonlySet<string>;
  readonly ready: boolean;
  readonly cacheRevision: number;
  readonly sessionKey: string;
  isBlocked(): boolean;
  isCurrent(): boolean;
  replace(mutation: StudioBg3dCanonicalDocumentMutation): StudioBg3dCanonicalDocumentSnapshot;
  commitHistory(primitives: readonly BgPrimitive[], models: readonly BgCustomModelInstance[], document: StudioBg3dSceneDocument,
    before: StudioBg3dHistorySnapshot, options: { commandId: string; label: string; source: "inspector" }): void;
  markPending(ids: readonly string[]): void;
  selectEntity(id: string): void;
}

export function readStudioBg3dMaterialEditorScene(context: Pick<StudioBg3dMaterialEditorContext, "live" | "cache" | "attachments" | "materialBackend">) {
  const live = context.live.current;
  const adapted = tryAdaptStudioBg3dRuntimeToDocument({ primitives: live.primitives, customModels: live.customModels,
    baseDocument: live.document, attachmentByStorageModelId: context.attachments });
  if (!adapted.ok || adapted.value.diagnostics.length || adapted.value.omittedDiagnosticCount
    || adapted.value.counts.droppedPrimitives || adapted.value.counts.droppedCustomModels) {
    throw new Error("현재 장면의 모든 오브젝트를 보존한 뒤 재질을 편집할 수 있어요.");
  }
  const document = adapted.value.document;
  const sources: Map<string, StudioBg3dModelRootCacheEntry["root"]> = new Map();
  const attachmentHashes = new Map<string, string>();
  for (const [storageId, attachment] of context.attachments) {
    const entry = readStudioBg3dModelCacheEntry(context.cache, storageId, context.materialBackend);
    if (!entry || entry.record.id !== storageId || entry.record.contentHash !== attachment.hash || entry.record.byteSize !== attachment.byteSize) continue;
    if (!document.attachments.some((item) => item.hash === attachment.hash && item.byteSize === attachment.byteSize)) continue;
    sources.set(attachment.hash, entry.root);
    attachmentHashes.set(storageId, attachment.hash);
  }
  const missingSources = document.attachments.some((attachment) => !sources.has(attachment.hash));
  return { live, document, sources: sources satisfies StudioBg3dMaterialSources, attachmentHashes,
    rows: collectStudioBg3dMaterialRows(document, sources), missingSources };
}

export function assertStudioBg3dMaterialEditorCurrent(context: StudioBg3dMaterialEditorContext,
  expectedRevision: number, expectedSession: string): void {
  if (!context.ready || context.isBlocked() || !context.isCurrent()) throw new Error("장면의 다른 작업이 끝난 뒤 재질을 변경해 주세요.");
  if (context.live.current.revision !== expectedRevision || context.sessionKey !== expectedSession) {
    throw new Error("편집하는 동안 장면이 바뀌었어요. 현재 재질을 확인하고 다시 적용해 주세요.");
  }
}

/** 저장소 원본 준비와 표면 검증이 모두 끝난 뒤 동기 장면 명령 하나로 게시한다. */
export function commitStudioBg3dMaterialPlan(context: StudioBg3dMaterialEditorContext,
  scene: ReturnType<typeof readStudioBg3dMaterialEditorScene>, plan: StudioBg3dMaterialPlan,
  actionType: StudioBg3dMaterialAction["type"] | "library", expectedSession: string): void {
  assertStudioBg3dMaterialEditorCurrent(context, scene.live.revision, expectedSession);
  const nodes = new Map(plan.document.nodes.map((node) => [node.id, node]));
  const models = scene.live.customModels.map((model): BgCustomModelInstance => {
    const node = nodes.get(model.id);
    if (!node || node.kind !== "model") throw new Error("모델 연결이 달라 변경하지 않았어요.");
    // 표면 연결은 인스턴스마다 독립이다. 공유 ID 편집만 모든 같은 재질에 전파한다.
    const { materialSlots: _previous, ...rest } = model;
    return { ...rest, ...(node.materialSlots ? { materialSlots: node.materialSlots.map((binding) => ({ ...binding })) } : {}) };
  });
  const before = createStudioBg3dHistorySnapshot({ ...scene.live, document: scene.document });
  context.commitHistory(scene.live.primitives, models, plan.document, before,
    { commandId: `studio.bg3d.material.${actionType}`, label: plan.label, source: "inspector" });
  context.replace({ customModels: models, document: plan.document });
  context.markPending(plan.affectedNodeIds);
}

export function commitStudioBg3dMaterialEdit(context: StudioBg3dMaterialEditorContext, action: StudioBg3dMaterialAction,
  expectedRevision: number, expectedSession: string): void {
  assertStudioBg3dMaterialEditorCurrent(context, expectedRevision, expectedSession);
  const scene = readStudioBg3dMaterialEditorScene(context);
  if (scene.missingSources) throw new Error("공유하는 모든 원본 재질을 불러온 뒤 변경할 수 있어요.");
  const plan = planStudioBg3dMaterialEdit(scene.document, scene.sources, action);
  commitStudioBg3dMaterialPlan(context, scene, plan, action.type, expectedSession);
}
