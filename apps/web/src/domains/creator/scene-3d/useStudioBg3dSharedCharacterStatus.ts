import { useLayoutEffect, useRef, useState } from "react";
import { planStageLinkedArtwork, type StudioStageArtworkChange } from "../bg3d/studio-stage-linked-artwork";

import {
  createStudioBg3dSharedStageEditorState,
  resolveStudioBg3dSharedStageEditorState,
  updateStudioBg3dSharedStageEditorStateFromEffectiveSession,
  updateStudioBg3dSharedStagePlacementForSession,
  type StudioBg3dSharedPlacementChange,
  type StudioBg3dSharedStageEditorSessionInput,
  type StudioBg3dSharedStageEditorStateUpdater,
  type StudioBg3dSharedStageMaterializationKind,
  type StudioBg3dSharedStageMutationKind,
} from "../bg3d/studio-bg3d-shared-stage-editor-session";
import {
  STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_KIND,
  STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_VERSION,
  inspectStudioShared3dCaptureReadiness,
  parseStudioShared3dCharacterStageTransform,
  studioShared3dCharacterStageTransformHash,
} from "../workspace/shared-3d-scene-runtime";
import { planStageFormationCharacters, type StageFormation } from "../bg3d/studio-stage-formation";
import { shouldCaptureStudioShared3dStageCharacters } from "../workspace/shared-3d-stage-capture-intent";

import type { StudioBg3dSharedCharacterGroundingResult } from "../bg3d/studio-bg3d-shared-character-grounding";
import type {
  StudioShared3dCharacterRuntimeStatus,
  StudioShared3dCharacterTransformCommitHandler,
  StudioShared3dCharacterTransformCommitResult,
  StudioShared3dCharacterTransformUpdateRequest,
} from "../workspace/shared-3d-scene-bridge";

/**
 * Owns the target-scoped Shared Stage draft while every model, pose and wardrobe document remains
 * source-owned. Late renderer callbacks are admitted only for the exact active editor session.
 */
export function useStudioBg3dSharedCharacterStatus(
  input: StudioBg3dSharedStageEditorSessionInput & { readonly selectedObjectIds?: ReadonlySet<string> },
  recordPlacement?: (change: StudioBg3dSharedPlacementChange) => boolean,
) {
  const sourceSharedCharacters = input.sceneSession?.characters ?? [];
  const [storedState, setStoredState] = useState(() =>
    createStudioBg3dSharedStageEditorState(input));
  const state = resolveStudioBg3dSharedStageEditorState(storedState, input);
  const previousObjects = useRef(input.selectedObjectIds);

  useLayoutEffect(() => {
    if (storedState !== state) setStoredState(state);
    // 가져오기·복제는 물체를 직접 선택한다. 이전 원고에서 남은 선택이 새 원고의 진입 인물을 지우지 않게 한다.
    const changed = previousObjects.current !== input.selectedObjectIds;
    previousObjects.current = input.selectedObjectIds;
    if (changed && input.selectedObjectIds?.size && state.selectedElementId !== null) {
      setStoredState(current => current.sessionIdentity === state.sessionIdentity
        ? Object.freeze({ ...current, selectedElementId: null })
        : current);
    }
  }, [input.selectedObjectIds, state, storedState]);

  const updateState = (updater: StudioBg3dSharedStageEditorStateUpdater) => {
    const observedStoredSessionIdentity = storedState.sessionIdentity;
    setStoredState((current) =>
      updateStudioBg3dSharedStageEditorStateFromEffectiveSession(
        current,
        observedStoredSessionIdentity,
        state,
        updater,
      ));
  };
  const setStatuses = (
    elementId: string,
    updater: (
      current: Readonly<Record<string, StudioShared3dCharacterRuntimeStatus>>,
    ) => Readonly<Record<string, StudioShared3dCharacterRuntimeStatus>>,
  ) => {
    updateState((current) => {
      if (current.artwork.get(elementId) !== state.artwork.get(elementId)) return current;
      const statuses = updater(current.statuses);
      return statuses === current.statuses ? current : Object.freeze({ ...current, statuses });
    });
  };
  const setGroundings = (
    elementId: string,
    updater: (
      current: Readonly<Record<string, StudioBg3dSharedCharacterGroundingResult>>,
    ) => Readonly<Record<string, StudioBg3dSharedCharacterGroundingResult>>,
  ) => {
    updateState((current) => {
      if (current.artwork.get(elementId) !== state.artwork.get(elementId)) return current;
      const groundings = updater(current.groundings);
      return groundings === current.groundings
        ? current
        : Object.freeze({ ...current, groundings });
    });
  };
  const setSelectedSharedCharacterElementId = (elementId: string | null) => {
    updateState((current) => current.selectedElementId === elementId
      ? current
      : Object.freeze({ ...current, selectedElementId: elementId }));
  };
  const setSharedStageMutationKind = (kind: StudioBg3dSharedStageMutationKind) => {
    updateState((current) => current.mutationKind === kind
      ? current
      : Object.freeze({ ...current, mutationKind: kind }));
  };
  const setSharedStageMaterializationKind = (
    kind: StudioBg3dSharedStageMaterializationKind,
  ) => {
    updateState((current) => current.materializationKind === kind
      ? current
      : Object.freeze({ ...current, materializationKind: kind }));
  };

  const sharedCharacterStatuses = state.statuses;
  const sharedCharacterGroundings = state.groundings;
  const sharedStageMutationKind = state.mutationKind;
  const sharedStageMaterializationKind = state.materializationKind;
  const sharedCharacters = sourceSharedCharacters.map((character) => {
    const stageTransform = state.placements.get(character.elementId) ?? character.stageTransform;
    return Object.freeze({
      ...character,
      ...state.artwork.get(character.elementId),
      ...(input.frozenCut ? { locked: true } : {}),
      stageTransform,
      placementHash: studioShared3dCharacterStageTransformHash(stageTransform),
      placementAuthority: "stage-override" as const,
    });
  });
  // 같은 이벤트 안에서 잇따라 온 배치도 직전 결과를 기준으로 검증한다.
  const livePlacement = useRef<{
    owner: object;
    characters: typeof sharedCharacters;
    captureIds: readonly string[];
    frozen: boolean;
  } | null>(null);
  const applyPlacement =
    (request: StudioShared3dCharacterTransformUpdateRequest, record: boolean): StudioShared3dCharacterTransformCommitResult => {
      const live = livePlacement.current;
      if (!live || live.owner !== state.placementOwner) {
        return { ok: false, code: "stale-source", message: "다른 장면의 인물 배치는 적용하지 않았어요." };
      }
      const source = live.characters.find(({ elementId }) => elementId === request.elementId);
      const transform = parseStudioShared3dCharacterStageTransform(request.transform);
      if (!source || !transform) {
        return Object.freeze({
          ok: false as const,
          code: "invalid-request" as const,
          message: "캐릭터 위치·높이·방향 값이 올바르지 않아 이 배경의 배치를 바꾸지 않았어요.",
        });
      }
      if (
        request.expectedRuntimeKey !== source.runtimeKey
        || (
          request.expectedPlacementHash !== undefined
          && request.expectedPlacementHash !== source.placementHash
        )
      ) {
        return Object.freeze({
          ok: false as const,
          code: "stale-source" as const,
          message: "캐릭터 원본이나 이 배경의 배치가 바뀌어 오래된 값을 적용하지 않았어요. 현재 값을 다시 확인해 주세요.",
        });
      }
      if (source.locked) {
        return Object.freeze({
          ok: false as const,
          code: "locked-source" as const,
          message: "고정된 컷이나 잠긴 레이어에 있는 인물은 움직일 수 없어요.",
        });
      }
      const afterPlacementHash = studioShared3dCharacterStageTransformHash(transform);
      const changed = source.placementHash !== afterPlacementHash;
      if (changed) {
        if (record && recordPlacement && !recordPlacement(Object.freeze({
          owner: live.owner, elementId: source.elementId, runtimeKey: source.runtimeKey, before: source.stageTransform, after: transform,
        }))) {
          return { ok: false, code: "commit-rejected", message: "현재 작업이 끝난 뒤에 인물을 이동해 주세요." };
        }
        live.characters = live.characters.map(actor => actor === source
          ? { ...actor, stageTransform: transform, placementHash: afterPlacementHash } : actor);
        updateState((current) =>
          updateStudioBg3dSharedStagePlacementForSession(
            current,
            current.sessionIdentity,
            source.elementId,
            transform,
          ));
      }
      return Object.freeze({
        ok: true as const,
        changed,
        receipt: Object.freeze({
          kind: STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_KIND,
          version: STUDIO_SHARED_3D_CHARACTER_TRANSFORM_RECEIPT_VERSION,
          elementId: source.elementId,
          beforeSourceHash: source.sourceHash,
          afterSourceHash: source.sourceHash,
          beforeRuntimeKey: source.runtimeKey,
          afterRuntimeKey: source.runtimeKey,
          authority: "stage-override" as const,
          beforePlacementHash: source.placementHash,
          afterPlacementHash,
          transform,
        }),
      });
    };

  const commitSharedCharacterTransform: StudioShared3dCharacterTransformCommitHandler = request => applyPlacement(request, true);
  const applyFormation = (formation: StageFormation, direction: "commit" | "undo" | "redo") => {
    const live = livePlacement.current;
    if (!live || live.frozen || live.owner !== state.placementOwner || formation.linked.length + formation.models.length < 2) return false;
    const changes = planStageFormationCharacters(live.characters, live.captureIds, formation.linked,
      direction === "undo" ? "undo" : "redo");
    if (!changes) return false;
    // 로컬 모델과 이력까지 모두 승인된 뒤에만 원고 인물의 배치 지도를 한 번 교체한다.
    if (direction === "commit" && !recordPlacement?.(Object.freeze({ ...formation, owner: live.owner }))) return false;
    if (!changes.size) return true;
    live.characters = live.characters.map(actor => {
      const stageTransform = changes.get(actor.elementId);
      return stageTransform ? { ...actor, stageTransform, placementHash: studioShared3dCharacterStageTransformHash(stageTransform) } : actor;
    });
    updateState(current => {
      const placements = new Map(current.placements);
      for (const [id, transform] of changes) placements.set(id, transform);
      return Object.freeze({ ...current, placements });
    });
    return true;
  };
  const applyHeldArtwork = (change: StudioStageArtworkChange, direction: "commit" | "undo" | "redo") => {
    const live = livePlacement.current;
    if (!live || live.frozen || live.owner !== state.placementOwner) return false;
    const plan = planStageLinkedArtwork(live.characters, change, direction, live.captureIds);
    if (!plan) return false;
    if (direction === "commit" && !recordPlacement?.(Object.freeze({ ...change, owner: live.owner }))) return false;
    const { elementId, runtimeKey } = plan.actor;
    const entry = Object.freeze({ heldArtwork: plan.after });
    live.characters = live.characters.map(character => character === plan.actor ? { ...character, ...entry } : character);
    live.captureIds = live.captureIds.filter(id => id !== elementId);
    updateState(current => {
      const artwork = new Map(current.artwork);
      artwork.set(elementId, entry);
      const statuses = { ...current.statuses, [runtimeKey]: "loading" as const };
      const groundings = { ...current.groundings };
      delete groundings[runtimeKey];
      return Object.freeze({ ...current, artwork, statuses, groundings });
    });
    return true;
  };
  const commitHeldArtwork = (change: StudioStageArtworkChange) => applyHeldArtwork(change, "commit");
  const commitStageFormation = (formation: StageFormation) => applyFormation(formation, "commit");
  const restoreSharedCharacterPlacement = (change: StudioBg3dSharedPlacementChange, direction: "undo" | "redo") => {
    if (change.owner !== state.placementOwner) return "다른 장면의 인물 배치는 적용하지 않았어요.";
    if ("heldArtwork" in change) {
      return applyHeldArtwork(change, direction) ? null : "인물이나 손에 든 소품이 바뀌었어요. 현재 장면을 확인해 주세요.";
    }
    if ("models" in change) {
      return applyFormation(change, direction) ? null : "인물의 원본이나 배치가 바뀌었어요. 현재 장면을 다시 확인해 주세요.";
    }
    const undo = direction === "undo";
    const result = applyPlacement({
      elementId: change.elementId, expectedRuntimeKey: change.runtimeKey,
      expectedPlacementHash: studioShared3dCharacterStageTransformHash(undo ? change.after : change.before),
      transform: undo ? change.before : change.after,
    }, false);
    return result.ok ? null : result.message;
  };

  const targetHasSavedSharedScene = Boolean(input.stageResolution?.backgroundBundleId);
  const targetHasLinkedCharacters = Boolean(
    input.stageResolution?.linkedCharacterElementIds.length
    || input.stageResolution?.missingCharacterElementIds.length
    || input.stageResolution?.replacedCharacterElementIds.length,
  );
  const selectSharedStageMutation = (kind: StudioBg3dSharedStageMutationKind) => {
    updateState((current) => Object.freeze({
      ...current,
      mutationKind: kind,
      materializationKind: "editable-lt-bundle" as const,
    }));
  };
  const includeSharedCharactersInCapture = Boolean(input.frozenCut) || shouldCaptureStudioShared3dStageCharacters({
    mutationKind: sharedStageMutationKind,
    targetHasLinkedCharacters,
  });
  const shouldStartOnSharedStageLayerTab = input.operation === "update"
    && input.stageResolution !== undefined
    && (
      input.stageResolution.phase !== "ready"
      || (targetHasSavedSharedScene && !targetHasLinkedCharacters)
    );
  const mayApplyEmptySharedStageMutation = targetHasSavedSharedScene
    && (
      sharedStageMutationKind === "unlink"
      || (
        sharedStageMutationKind === "relink"
        && (input.stageResolution?.missingCharacterElementIds.length ?? 0) > 0
      )
    );
  // 첫 진입 인물은 세션 생성 시 결정한다. 명시적으로 해제한 null은 그대로 유지한다.
  const effectiveSelectedSharedCharacter = input.selectedObjectIds?.size ? null
    : sharedCharacters.find(({ elementId }) => elementId === state.selectedElementId) ?? null;
  const effectiveSelectedSharedCharacterElementId = effectiveSelectedSharedCharacter?.elementId ?? null;
  const sharedCharacterCaptureReadiness = inspectStudioShared3dCaptureReadiness(
    input.sceneSession,
    sharedCharacterStatuses,
  );
  const sharedCharacterCaptureElementIds = includeSharedCharactersInCapture
    ? sharedCharacterCaptureReadiness.capturableElementIds
    : [];

  useLayoutEffect(() => {
    livePlacement.current = input.open ? {
      owner: state.placementOwner, characters: sharedCharacters,
      captureIds: includeSharedCharactersInCapture ? sharedCharacterCaptureReadiness.capturableElementIds : [],
      frozen: Boolean(input.frozenCut),
    } : null;
    return () => { livePlacement.current = null; };
  }, [input.open, input.frozenCut, state.placementOwner, sharedCharacters, includeSharedCharactersInCapture, sharedCharacterCaptureReadiness.capturableElementIds]);

  const updateSharedCharacterStatus = (
    runtimeKey: string,
    status: StudioShared3dCharacterRuntimeStatus,
  ) => {
    const actor = sharedCharacters.find(character => character.runtimeKey === runtimeKey);
    if (!actor) return;
    setStatuses(actor.elementId, (current) => {
      const next: Record<string, StudioShared3dCharacterRuntimeStatus> = {};
      for (const character of sharedCharacters) {
        const nextStatus = character.runtimeKey === runtimeKey
          ? status
          : current[character.runtimeKey];
        if (nextStatus) next[character.runtimeKey] = nextStatus;
      }
      const currentKeys = Object.keys(current);
      const nextKeys = Object.keys(next);
      return currentKeys.length === nextKeys.length
        && nextKeys.every((key) => current[key] === next[key])
        ? current
        : next;
    });
  };
  const updateSharedCharacterGrounding = (
    runtimeKey: string,
    result: StudioBg3dSharedCharacterGroundingResult | null,
  ) => {
    const actor = sharedCharacters.find(character => character.runtimeKey === runtimeKey);
    if (!actor) return;
    setGroundings(actor.elementId, (current) => {
      const next: Record<string, StudioBg3dSharedCharacterGroundingResult> = {};
      for (const character of sharedCharacters) {
        if (character.runtimeKey === runtimeKey) {
          if (result) next[runtimeKey] = result;
          continue;
        }
        const retained = current[character.runtimeKey];
        if (retained) next[character.runtimeKey] = retained;
      }
      const currentKeys = Object.keys(current);
      const nextKeys = Object.keys(next);
      const unchanged = currentKeys.length === nextKeys.length
        && nextKeys.every((key) => {
          const previous = current[key];
          const candidate = next[key];
          if (!previous || !candidate || previous.ok !== candidate.ok) return false;
          return candidate.ok
            ? previous.ok === true
              && previous.receipt.identity.placementHash
                === candidate.receipt.identity.placementHash
              && previous.receipt.diagnosis === candidate.receipt.diagnosis
              && previous.receipt.placementY === candidate.receipt.placementY
              && previous.receipt.gapY === candidate.receipt.gapY
              && previous.receipt.surface.source === candidate.receipt.surface.source
              && previous.receipt.surface.targetEntityId
                === candidate.receipt.surface.targetEntityId
            : previous.ok === false && previous.code === candidate.code;
        });
      return unchanged ? current : next;
    });
  };

  const sharedCharacterReadyCount = sharedCharacters.reduce(
    (count, character) =>
      count + (sharedCharacterStatuses[character.runtimeKey] === "ready" ? 1 : 0),
    0,
  );
  const sharedCharacterUnavailableCount = sharedCharacters.reduce(
    (count, character) =>
      count + (sharedCharacterStatuses[character.runtimeKey] === "unavailable" ? 1 : 0),
    0,
  );
  const sharedCharacterPreviewOmissionCount = sharedCharacters.reduce(
    (count, character) => count + character.compatibility.previewOmissions.length,
    0,
  );
  const sharedCharacterRelationshipLabel = !includeSharedCharactersInCapture
    ? `공유 캐릭터 ${sharedCharacters.length}명 · 미리보기만 표시`
    : sharedCharacterUnavailableCount > 0
      ? `공유 캐릭터 ${sharedCharacterReadyCount}/${sharedCharacters.length}명 · ${sharedCharacterUnavailableCount}명 확인 필요`
      : sharedCharacterReadyCount !== sharedCharacters.length
        ? `공유 캐릭터 ${sharedCharacterReadyCount}/${sharedCharacters.length}명 연결 준비 중`
        : sharedStageMutationKind === "connect" || sharedStageMutationKind === "relink"
          ? `공유 캐릭터 ${sharedCharacters.length}명 연결 예정`
          : targetHasLinkedCharacters
            ? `공유 캐릭터 ${sharedCharacters.length}명 연결됨`
            : `공유 캐릭터 ${sharedCharacters.length}명 · 미리보기만 표시`;

  return {
    commitSharedCharacterTransform,
    commitStageFormation,
    commitHeldArtwork,
    restoreSharedCharacterPlacement,
    effectiveSelectedSharedCharacter,
    effectiveSelectedSharedCharacterElementId,
    includeSharedCharactersInCapture,
    mayApplyEmptySharedStageMutation,
    selectSharedStageMutation,
    setSelectedSharedCharacterElementId,
    setSharedStageMaterializationKind,
    setSharedStageMutationKind,
    sharedCharacterCaptureElementIds,
    sharedCharacterCaptureReadiness,
    sharedCharacterGroundings,
    sharedCharacterPreviewOmissionCount,
    sharedCharacterReadyCount,
    sharedCharacterRelationshipLabel,
    sharedCharacterStatuses,
    sharedCharacterUnavailableCount,
    sharedCharacters,
    sharedStageMaterializationKind,
    sharedStageMutationKind,
    shouldStartOnSharedStageLayerTab,
    targetHasLinkedCharacters,
    targetHasSavedSharedScene,
    updateSharedCharacterGrounding,
    updateSharedCharacterStatus,
  } as const;
}
