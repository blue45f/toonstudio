import type { Object3D } from "three";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { stepStudioBg3dSkpInteractionState } from "../contracts/studio-bg3d-skp-interaction-state";
import { collectStudioBg3dEffectivelyVisibleEntityIds, readStudioBg3dHiddenTagSet } from "./studio-bg3d-hierarchy";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { collectStudioBg3dSkpInteractiveComponents, findStudioBg3dSkpInteractionPath } from "./studio-bg3d-skp-interaction-runtime";
import { tryAdaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import type { StudioBg3dMeasurementCommandHost } from "./studio-bg3d-measurement-command";
import type { StudioBg3dModelAttachment } from "./studio-bg3d-scene-document-types";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";

export interface StudioBg3dSkpInteractionCommandHost {
  readonly live: { readonly current: StudioBg3dCanonicalDocumentSnapshot };
  readonly attachments: { readonly current: ReadonlyMap<string, StudioBg3dModelAttachment> };
  readonly session: { readonly current: object | null };
  isAvailable(): boolean;
  modelRoot(model: BgCustomModelInstance): Object3D | null;
  commitHistory: StudioBg3dMeasurementCommandHost["commitImmediateHistoryTransition"];
  replace: StudioBg3dMeasurementCommandHost["replaceCanonicalDocumentState"];
}

function editableModel(live: StudioBg3dCanonicalDocumentSnapshot, id: string): BgCustomModelInstance {
  const model = live.customModels.find((item) => item.id === id);
  if (!model) throw new Error("조작할 모델을 다시 선택해 주세요.");
  const entities = [...live.primitives, ...live.customModels], byId = new Map(entities.map((entity) => [entity.id, entity]));
  if (!collectStudioBg3dEffectivelyVisibleEntityIds(entities, readStudioBg3dHiddenTagSet(live.document)).has(id)) {
    throw new Error("숨긴 모델은 표시한 뒤 조작해 주세요.");
  }
  const visited = new Set<string>();
  for (let current = byId.get(id); current; current = current.parentId ? byId.get(current.parentId) : undefined) {
    if (current.locked || visited.has(current.id)) throw new Error("잠긴 모델 또는 부모의 잠금을 해제해 주세요.");
    visited.add(current.id);
  }
  if (model.animation || model.pose || model.constraints?.enabled) throw new Error("리깅·클립 재생을 해제한 뒤 구성요소를 조작해 주세요.");
  return model;
}

/** 한 번의 클릭은 한 정본 revision과 한 history 항목을 만든다. */
export function commitStudioBg3dSkpInteraction(host: StudioBg3dSkpInteractionCommandHost,
  input: { readonly instanceId: string; readonly path: string; readonly reset?: boolean; readonly expectedRevision: number }): void {
  if (!host.isAvailable() || !host.session.current) throw new Error("진행 중인 장면 작업이 끝난 뒤 구성요소를 조작해 주세요.");
  const live = host.live.current, session = host.session.current, attachments = host.attachments.current;
  if (live.revision !== input.expectedRevision) throw new Error("장면이 변경됐어요. 현재 구성요소를 다시 선택해 주세요.");
  const model = editableModel(live, input.instanceId), root = host.modelRoot(model);
  if (!root) throw new Error("모델을 불러온 뒤 구성요소를 조작해 주세요.");
  const component = collectStudioBg3dSkpInteractiveComponents(root).find((item) => item.path === input.path);
  if (!component) throw new Error("원본 모델에서 이 구성요소를 찾지 못했어요.");
  if (!component.program.ok) throw new Error(component.program.messageKo);
  if (findStudioBg3dSkpInteractionPath(component.object) !== input.path) throw new Error("숨긴 구성요소는 조작할 수 없어요.");
  const skpInteractions = stepStudioBg3dSkpInteractionState(model.skpInteractions, input.path, input.reset);
  if (JSON.stringify(skpInteractions) === JSON.stringify(model.skpInteractions)) return;
  const { skpInteractions: _previous, ...base } = model;
  const models = live.customModels.map((item) => item === model ? { ...base, ...(skpInteractions ? { skpInteractions } : {}) } : item);
  const adapted = tryAdaptStudioBg3dRuntimeToDocument({ primitives: live.primitives, customModels: models,
    baseDocument: live.document, attachmentByStorageModelId: attachments });
  if (!adapted.ok || adapted.value.diagnostics.length || adapted.value.omittedDiagnosticCount
    || adapted.value.counts.emittedPrimitives !== live.primitives.length || adapted.value.counts.emittedCustomModels !== models.length) {
    throw new Error("현재 장면과 구성요소 상태를 손실 없이 저장할 수 없어요.");
  }
  const stillAvailable = host.isAvailable(), currentRoot = host.modelRoot(model);
  if (!stillAvailable || currentRoot !== root || host.live.current !== live || host.live.current.revision !== input.expectedRevision
    || host.session.current !== session || host.attachments.current !== attachments) {
    throw new Error("검증 중 장면 또는 모델이 바뀌어 구성요소를 조작하지 않았어요.");
  }
  const before = createStudioBg3dHistorySnapshot(live);
  host.commitHistory(live.primitives, models, adapted.value.document, before, {
    commandId: input.reset ? "studio.bg3d.skp-component.reset" : "studio.bg3d.skp-component.step",
    label: input.reset ? "구성요소 원래 상태로" : "구성요소 상태 조작", source: "menu",
  });
  host.replace({ customModels: models, document: adapted.value.document });
}
