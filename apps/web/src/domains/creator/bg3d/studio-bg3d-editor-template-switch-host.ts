
"use no memo";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { BgPrimitive } from "../studio-background-3d-primitives";
import { BG_SCENE_TEMPLATES, instantiateSceneTemplate } from "../workspace/background-3d-scene-templates";
import { createStudioBg3dHistorySnapshot, type StudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { isStudioBg3dPhysicsTransientPhase, type StudioBg3dPhysicsPhase } from "./studio-bg3d-physics-ui";
import { STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { isStudioBg3dSceneEditReady } from "./studio-bg3d-scene-edit-readiness";
import { allocateStudioBg3dTemplateInstanceNodeIds, orderStudioBg3dHierarchySelectionRootsFirst } from "./studio-bg3d-template-instance";
import { planStudioBg3dCatalogTemplateSwitch, type StudioBg3dTemplateSources } from "./studio-bg3d-template-switch-plan";
import { arrangeClassroomDesks, type ClassroomPlacementSources } from "./studio-bg3d-classroom-seating";
import type { StudioBg3dCanonicalDocumentState } from "./useStudioBg3dCanonicalDocumentState";
import { formatNumber } from "@/shared/lib/format";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

/** Editor-owned state only: module dependencies do not live on the host bag. */
export interface StudioBg3dEditorTemplateSwitchHost extends StudioBg3dTemplateSources, ClassroomPlacementSources {
  readonly open: boolean;
  readonly frozenCut?: boolean;
  readonly modelRenderer: unknown;
  readonly isRestoringScene: boolean;
  readonly physicsPhaseRef: { readonly current: StudioBg3dPhysicsPhase };
  readonly physicsRuntimeSourceRef: StudioBg3dCanonicalDocumentState["liveSceneRef"];
  readonly generateId: () => string;
  readonly commitImmediateHistoryTransition: (
    primitives: readonly BgPrimitive[],
    customModels: readonly BgCustomModelInstance[],
    document: StudioBg3dSceneDocument,
    before?: StudioBg3dHistorySnapshot,
  ) => void;
  readonly replaceCanonicalDocumentState: StudioBg3dCanonicalDocumentState["replaceCanonicalDocumentState"];
  readonly setError: (error: string | null) => void;
  readonly setSelectedIds: (ids: Set<string>) => void;
  addSceneTemplate: (templateId: string) => boolean;
}

/** Override the append-only command with one active catalog template and one history transition. */
export function attachStudioBg3dEditorTemplateSwitchHost(h: StudioBg3dEditorTemplateSwitchHost): void {
  const {
    commitImmediateHistoryTransition,
    generateId,
    physicsPhaseRef,
    physicsRuntimeSourceRef,
    replaceCanonicalDocumentState,
    setError,
    setSelectedIds,
  } = h;

  h.addSceneTemplate = (templateId: string) => {
    if (!isStudioBg3dSceneEditReady(h) || h.frozenCut) return false;
    if (isStudioBg3dPhysicsTransientPhase(physicsPhaseRef.current)) return false;
    const template = BG_SCENE_TEMPLATES.find((entry) => entry.id === templateId);
    if (!template) return false;

    const live = physicsRuntimeSourceRef.current;
    let adjustedName = "";
    const switchPlan = planStudioBg3dCatalogTemplateSwitch({
      primitives: live.primitives,
      customModels: live.customModels,
      document: live.document,
      sources: h,
      onAdjustedSetting: name => { adjustedName = name; },
    });
    if (!switchPlan) {
      setError(adjustedName ? translateBilingualPair("StudioBg3dTemplateSwitch",
        "‘{name}’의 위치나 방향, 크기가 바뀌어 교체를 멈췄어요. 방금 바꿨다면 ‘장면 실행 취소’ 후 다시 고르세요. 또는 ‘배치·포즈’에서 이 배경만 선택해 삭제하세요.",
        "You moved, rotated or resized “{name}”, so we kept it. If that was your last edit, choose “Undo scene edit” and try again. You can also select and delete just this background in Arrange & pose.")
        .replace("{name}", () => adjustedName) : translateBilingualPair("StudioBg3dTemplateSwitch",
        "배경을 교체하지 않았어요. 배경 수와 잠금, 연결된 외부 오브젝트와 저장한 구도를 확인해 주세요.",
        "The background was kept. Check for multiple backgrounds, locks, linked objects or saved views."));
      return false;
    }
    const rawParts = instantiateSceneTemplate(template, switchPlan.insertionOffset);
    if (rawParts.length === 0) return false;
    const nodeLimit = Math.min(
      STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
      live.document.budgets.complexity.maxNodes,
    );
    const finalNodeCount = switchPlan.retainedPrimitives.length
      + switchPlan.retainedCustomModels.length
      + rawParts.length;
    if (finalNodeCount > nodeLimit) {
      setError(`이 장면에는 오브젝트를 최대 ${formatNumber(nodeLimit)}개까지 둘 수 있어요.`);
      return false;
    }
    const arranged = template.id === "classroom" ? arrangeClassroomDesks(rawParts, switchPlan, h) : rawParts;
    if (!arranged) {
      setError(translateBilingualPair("StudioBg3dTemplateSwitch",
        "책걸상을 놓을 자리가 부족해 기존 장면을 유지했어요. 소품을 옮긴 뒤 다시 시도해 주세요.",
        "There isn't enough space for the classroom desks. The scene was kept. Move a prop and try again."));
      return false;
    }
    const allocation = allocateStudioBg3dTemplateInstanceNodeIds({
      sourceKind: "catalog",
      sourceId: template.id,
      insertionOffset: switchPlan.insertionOffset,
      nodeCount: rawParts.length,
      occupiedNodeIds: switchPlan.occupiedNodeIds,
      createSeed: () => generateId(),
    });
    if (!allocation) {
      setError("템플릿을 한 묶음으로 추적할 안전한 식별자를 만들지 못해 장면을 변경하지 않았어요.");
      return false;
    }
    const parts = arranged.map((part, index) => ({
      ...part,
      id: allocation.nodeIds[index],
    }));
    const nextPrimitives = [...switchPlan.retainedPrimitives, ...parts];
    const nextCustomModels = [...switchPlan.retainedCustomModels];
    const before = createStudioBg3dHistorySnapshot({
      primitives: live.primitives,
      customModels: live.customModels,
      document: live.document,
    });
    commitImmediateHistoryTransition(
      nextPrimitives,
      nextCustomModels,
      switchPlan.document ?? live.document,
      before,
    );
    replaceCanonicalDocumentState({
      primitives: nextPrimitives,
      customModels: nextCustomModels,
      document: switchPlan.document ?? live.document,
    });
    // 프리셋을 적용한 뒤에는 템플릿의 첫 번째 계층 루트만 선택한다. 추가된 노드 전부를
    // 선택하면 교실 템플릿처럼 111개가 한 번에 선택돼 변환 핸들과 "선택 111개" 배지가
    // 방 전체를 뒤덮는다. 다른 삽입(절차 자산·모델 가져오기·레시피)도 삽입한 항목 하나만
    // 선택하는 같은 규칙을 쓴다.
    const selectedRoots = orderStudioBg3dHierarchySelectionRootsFirst(parts);
    setSelectedIds(new Set(selectedRoots.slice(0, 1)));
    setError(null);
    return true;
  };
}
