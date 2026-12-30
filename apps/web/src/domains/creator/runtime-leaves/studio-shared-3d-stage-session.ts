/**
 * 배경이 보유한 배치와 원고 인물의 최신 모델·포즈를 합친다.
 * BG3D를 열었을 때만 불러오며 다른 컷의 인물을 자동으로 편입하지 않는다.
 */
import {
  createStudioShared3dSceneSession,
  createStudioShared3dSceneSessionFromElements,
  type StudioShared3dCharacterInput,
  type StudioShared3dCharacterSource,
  type StudioShared3dSceneSession,
} from "../workspace/shared-3d-scene-bridge";
import { findStudioShared3dStageEntryByBundleId } from "../workspace/shared-3d-stage-collection";
import { matchesStudioShared3dStageArtwork } from "../contracts/studio-shared-3d-stage-collection-normalize";

import type { StudioShared3dStageElementSource } from "../workspace/shared-3d-stage-document";

/** 기존 구도는 고정하고 새 인물만 옆으로 옮긴다. 단위는 미터다. */
function availablePlacement(added: StudioShared3dCharacterSource, cast: readonly StudioShared3dCharacterSource[]) {
  const { position: [x, y, z], rotationY } = added.stageTransform;
  for (let i = 0; i <= cast.length * 2; i++) {
    const nextX = x + (i % 2 === 0 ? -1 : 1) * Math.ceil(i / 2) * 0.9;
    if (cast.every(({ stageTransform: { position } }) =>
      Math.hypot(position[0] - nextX, position[2] - z) >= 0.72)) {
      return { position: [nextX, y, z] as const, rotationY };
    }
  }
  return added.stageTransform;
}

export function createStudioShared3dSceneSessionForStage(
  value: unknown,
  elements: readonly StudioShared3dStageElementSource[],
  bundleId: string | null | undefined,
  enteringElementId?: string,
  cast?: StudioShared3dSceneSession["enteringCast"],
): StudioShared3dSceneSession {
  const stage = findStudioShared3dStageEntryByBundleId(value, bundleId);
  const resolve = (id: string) => {
    const matches = elements.filter(el => el.id === id);
    if (matches.length !== 1) return;
    const source = createStudioShared3dSceneSessionFromElements(matches).characters[0];
    if (source?.elementId === id) return source;
  };
  const inputs: StudioShared3dCharacterInput[] = [];
  const matchesArtwork = stage && matchesStudioShared3dStageArtwork(stage, elements);
  let unavailable = 0;
  for (const character of stage?.characters ?? []) {
    const source = resolve(character.elementId);
    if (character.heldArtwork && (!matchesArtwork || source?.modelRuntimeKey !== character.modelRuntimeKey)) {
      unavailable++;
      continue;
    }
    if (source) inputs.push({
      elementId: source.elementId,
      label: source.label,
      locked: source.locked,
      scene: source.scene,
      stageTransform: character.placement,
      heldArtwork: character.heldArtwork,
      stageId: stage?.id,
    });
  }
  const current = createStudioShared3dSceneSession(inputs);
  if (unavailable) return Object.freeze({ ...current, omittedCharacterCount: current.omittedCharacterCount + unavailable });
  if (!enteringElementId) return current;
  const alreadyLinked = current.characters.some(c => c.elementId === enteringElementId);
  if (alreadyLinked) return Object.freeze({ ...current, enteringElementId });
  const added = resolve(enteringElementId);
  if (!added || current.characters.length !== (stage?.characters.length ?? 0)) return current;
  // 기존 배경을 바꾸거나 잠긴 인물을 이동하는 요청은 여기서 받지 않는다.
  const enteringCast = !stage && !bundleId && !added.locked && !added.compatibility.previewOmissions.length
    ? cast : undefined;
  const updated = createStudioShared3dSceneSession([...inputs, {
    elementId: added.elementId,
    label: added.label,
    locked: added.locked,
    scene: added.scene,
    stageTransform: enteringCast?.lead ?? availablePlacement(added, current.characters),
    stageId: stage?.id,
  }]);
  return updated.omittedCharacterCount || updated.characters.length !== inputs.length + 1
    ? current : Object.freeze({ ...updated, enteringElementId, ...(enteringCast ? { enteringCast } : cast && !stage && !bundleId ? { castBlocked: true } : {}) });
}
