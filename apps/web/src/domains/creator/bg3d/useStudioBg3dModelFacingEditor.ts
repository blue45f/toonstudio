"use no memo";
import { useRef, useState } from "react";
import type { StudioBg3dNodeOrganization, StudioBg3dSceneDocument } from "./studio-bg3d-scene-document-types";
import { collectStudioBg3dMaterialSelection } from "./studio-bg3d-material-editing-plan";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { tryAdaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dMaterialEditorContext } from "./studio-bg3d-material-editor-controller";
import type { StudioBg3dImageFacing } from "./studio-bg3d-image-character-format";

export interface StudioBg3dModelFacingEditor {
  readonly count: number; readonly value: StudioBg3dImageFacing | "mixed"; readonly disabled: boolean;
  readonly error: string | null; readonly receipt: string | null; set(mode: StudioBg3dImageFacing): void;
}
function selectedObjects(context: StudioBg3dMaterialEditorContext) {
  const live = context.live.current, selection = collectStudioBg3dMaterialSelection(live.document, context.selectedIds);
  return [...live.primitives, ...live.customModels].filter((object) => selection.has(object.id));
}
function isLocked(document: StudioBg3dSceneDocument, id: string): boolean {
  const nodes = new Map(document.nodes.map((node) => [node.id, node])), seen = new Set<string>();
  let node = nodes.get(id);
  while (node) {
    if (node.locked || seen.has(node.id)) return true;
    seen.add(node.id); node = node.parentId ? nodes.get(node.parentId) : undefined;
  }
  return false;
}

/** 문서·런타임·undo를 같은 동기 명령에서 바꾸며 그룹 선택도 개별 모델에 한 번씩 적용한다. */
export function commitStudioBg3dModelFacing(context: StudioBg3dMaterialEditorContext, mode: StudioBg3dImageFacing): number {
  if (!context.ready || context.isBlocked() || !context.isCurrent() || (mode !== "fixed" && mode !== "upright" && mode !== "camera"))
    throw new Error("장면의 다른 작업이 끝난 뒤 표시 방향을 변경해 주세요.");
  const live = context.live.current, targets = selectedObjects(context);
  if (!targets.length || targets.some((model) => isLocked(live.document, model.id))) throw new Error("잠기지 않은 객체를 먼저 선택해 주세요.");
  const ids = new Set(targets.map((model) => model.id));
  if (targets.every((object) => (object.billboard ?? "fixed") === mode)) return 0;
  const setFacing = <T extends StudioBg3dNodeOrganization & { readonly id: string }>(object: T): T => {
    if (!ids.has(object.id)) return object;
    const next = { ...object, billboard: mode === "fixed" ? undefined : mode };
    if (mode === "fixed") delete next.billboard;
    return next;
  };
  const primitives = live.primitives.map(setFacing), models = live.customModels.map(setFacing);
  const adapted = tryAdaptStudioBg3dRuntimeToDocument({ primitives, customModels: models,
    baseDocument: live.document, attachmentByStorageModelId: context.attachments });
  if (!adapted.ok || adapted.value.diagnostics.length || adapted.value.omittedDiagnosticCount
    || adapted.value.counts.droppedPrimitives || adapted.value.counts.droppedCustomModels) throw new Error("모든 장면 오브젝트를 보존한 뒤 방향을 변경할 수 있어요.");
  const serialized = serializeStudioBg3dSceneDocument(adapted.value.document), document = serialized ? parseStudioBg3dSceneDocument(serialized) : null;
  if (!document) throw new Error("표시 방향을 저장할 수 없어 장면을 변경하지 않았어요.");
  const before = createStudioBg3dHistorySnapshot(live);
  context.commitHistory(primitives, models, document, before, { commandId: "studio.bg3d.model.facing", label: "객체 표시 방향 변경", source: "inspector" });
  context.replace({ primitives, customModels: models, document });
  return targets.length;
}

export function useStudioBg3dModelFacingEditor(context: StudioBg3dMaterialEditorContext): StudioBg3dModelFacingEditor {
  const latest = useRef(context); latest.current = context;
  const [error, setError] = useState<string | null>(null), [receipt, setReceipt] = useState<string | null>(null);
  const models = selectedObjects(context), values = new Set(models.map((model) => model.billboard ?? "fixed"));
  const value = values.size > 1 ? "mixed" : models[0]?.billboard ?? "fixed";
  return { count: models.length, value, disabled: !context.ready || context.isBlocked() || !context.isCurrent()
    || !models.length || models.some((model) => isLocked(context.live.current.document, model.id)), error, receipt,
    set(mode) { try { const count = commitStudioBg3dModelFacing(latest.current, mode); setError(null); setReceipt(count ? "객체 표시 방향을 저장했어요." : null); }
      catch (cause) { setReceipt(null); setError(cause instanceof Error ? cause.message : "표시 방향을 바꾸지 못했어요."); } },
  };
}
