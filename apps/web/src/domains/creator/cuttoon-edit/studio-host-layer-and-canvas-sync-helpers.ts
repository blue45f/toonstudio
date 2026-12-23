import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type Konva from "konva";
import type { StudioFilterTargetLabel } from "../filter/studio-filter-target-presentation";
import { isEffectivelyHidden, reorderLayerItem, type LayerGroup } from "../layer/layers";
import { EMPTY_STUDIO_LAYER_SOLO_STATE, type StudioLayerSoloState } from "../layer/studio-layer-solo";
import type { StudioEditAvailability } from "../studio-edit-controls";
import type { El } from "../studio-element-model";
import { createStudioAutosaveMonotonicGate } from "../studio-cuttoon-editor/runtime/studio-autosave-monotonic-gate";
import { clampGlobalFrameIndex } from "../timeline/anim-tracks";
import type { StudioClip } from "../workspace/clips";

export function runStudioLifecycleBaselineSyncEffect(input: {
  readonly workHydrated: boolean;
  readonly studioAuthUserId: string | null;
  readonly workId: string | null;
  readonly remixId: string | null;
  readonly autosaveKey: string;
  readonly studioLifecycleBaselineScopeRef: MutableRefObject<string | null>;
  readonly autosaveMonotonicGateRef: MutableRefObject<ReturnType<typeof createStudioAutosaveMonotonicGate>>;
  readonly studioLifecycleDurableGenerationRef: MutableRefObject<number>;
  readonly studioRevisionProjectGenerationRef: MutableRefObject<number>;
  readonly saveSyncNoteBaseline: (generation: number) => void;
  readonly studioLifecycleDurablePendingFingerprintRef: MutableRefObject<string>;
}): void {
  if (!input.workHydrated) return;
  const scope = JSON.stringify([input.studioAuthUserId, input.workId, input.remixId]);
  if (input.studioLifecycleBaselineScopeRef.current === scope) return;
  input.studioLifecycleBaselineScopeRef.current = scope;
  input.autosaveMonotonicGateRef.current.reset(input.autosaveKey);
  input.studioLifecycleDurableGenerationRef.current = input.studioRevisionProjectGenerationRef.current;
  input.saveSyncNoteBaseline(input.studioRevisionProjectGenerationRef.current);
  input.studioLifecycleDurablePendingFingerprintRef.current = "";
}

export function runStudioMoveLayer(input: {
  readonly elements: El[];
  readonly id: string;
  readonly dir: "up" | "down";
  readonly commit: (nextElements: El[]) => boolean;
}): void {
  const next = reorderLayerItem(input.elements, input.id, input.dir === "up" ? "forward" : "backward");
  if (next === input.elements) return;
  input.commit(next);
}

export function runStudioShowAllLocallyHiddenLayers(input: {
  readonly layerSoloState: StudioLayerSoloState;
  readonly setLayerSoloState: Dispatch<SetStateAction<StudioLayerSoloState>>;
  readonly setLocalHiddenElementIds: Dispatch<SetStateAction<ReadonlySet<string>>>;
  readonly announceDrawingShortcut: (message: string) => void;
}): void {
  if (input.layerSoloState.soloId !== null) {
    input.setLayerSoloState(EMPTY_STUDIO_LAYER_SOLO_STATE);
  }
  input.setLocalHiddenElementIds((current) => (current.size === 0 ? current : new Set()));
  input.announceDrawingShortcut(
    input.layerSoloState.soloId !== null
      ? "레이어 솔로 해제 · 나만 숨긴 레이어 모두 표시"
      : "나만 숨긴 레이어 모두 표시",
  );
}

export function runStudioDeleteClip(input: {
  readonly id: string;
  readonly commitSavedClipMutation: (
    persisted: (
      repository: import("../workspace/saved-clip-sqlite-repository").StudioSavedClipSqliteRepository,
    ) => Promise<StudioClip[]>,
    memoryUpdate: (current: readonly StudioClip[]) => StudioClip[],
  ) => Promise<unknown>;
  readonly deleteInMemory: (current: readonly StudioClip[], id: string) => StudioClip[];
}): Promise<unknown> {
  return input.commitSavedClipMutation(
    (repository) => repository.delete(input.id),
    (current) => input.deleteInMemory(current, input.id),
  );
}

export interface StudioEditAvailabilityDerived {
  readonly documentEmpty: boolean;
  readonly hasElementSelection: boolean;
  readonly hasSingleElementSelection: boolean;
  readonly hasPixelSelection: boolean;
  readonly hasPixelEditing: boolean;
  readonly availability: StudioEditAvailability;
}

export function deriveStudioFilterTargetPresentation(input: {
  readonly selected: El | null;
  readonly selectedImageMutationLocked: boolean;
  readonly groups: LayerGroup[];
  readonly studioSelectedFilterLayerId: string | null | undefined;
}): {
  readonly menuSelectedAnimatedImage: boolean;
  readonly studioDirectImageFilterTarget: boolean;
  readonly studioFilterTargetLabel: StudioFilterTargetLabel;
} {
  const menuSelectedAnimatedImage =
    input.selected?.type === "image"
    && (Boolean(input.selected.isAnimatedGif) || (input.selected.frames?.length ?? 0) > 1);
  const studioDirectImageFilterTarget =
    input.selected?.type === "image"
    && !input.selectedImageMutationLocked
    && !menuSelectedAnimatedImage
    && !isEffectivelyHidden(input.selected, input.groups);
  const studioFilterTargetLabel: StudioFilterTargetLabel = studioDirectImageFilterTarget
    ? "선택 이미지"
    : input.studioSelectedFilterLayerId
      ? "선택 레이어"
      : "현재 페이지 합성본";
  return {
    menuSelectedAnimatedImage,
    studioDirectImageFilterTarget,
    studioFilterTargetLabel,
  };
}

export function runStudioTimelinePageResetEffect(input: {
  readonly setTimelinePlayhead: Dispatch<SetStateAction<number>>;
  readonly setTimelinePlaying: Dispatch<SetStateAction<boolean>>;
  readonly setTimelineFocusedTrackId: Dispatch<SetStateAction<string | null>>;
}): void {
  input.setTimelinePlayhead(0);
  input.setTimelinePlaying(false);
  input.setTimelineFocusedTrackId(null);
}

export function runStudioClampTimelinePlayheadEffect(input: {
  readonly frameCount: number;
  readonly setTimelinePlayhead: Dispatch<SetStateAction<number>>;
}): void {
  input.setTimelinePlayhead((previous) => clampGlobalFrameIndex(input.frameCount, previous));
}

export function runStudioOpenQuickActionsAtCanvasPointer(input: {
  readonly stage: Konva.Stage | null;
  readonly openAt: (anchor: { x: number; y: number }) => void;
}): void {
  const pointer = input.stage?.getPointerPosition();
  const rect = input.stage?.container().getBoundingClientRect();
  input.openAt(
    pointer && rect
      ? { x: rect.left + pointer.x, y: rect.top + pointer.y }
      : { x: globalThis.innerWidth / 2, y: globalThis.innerHeight / 2 },
  );
}
