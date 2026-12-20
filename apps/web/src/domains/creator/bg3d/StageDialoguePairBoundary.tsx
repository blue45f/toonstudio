import { useLayoutEffect, useRef, useState, type PropsWithChildren } from "react";

import type { StudioBg3dShot } from "./studio-bg3d-scene-document";
import { stageModelContentKey, type StageDialogueSelection } from "./studio-stage-dialogue-pair";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { StageDialogueSelectionContext, type StageDialogueMemory } from "./useStageDialoguePair";

type Shots = readonly StudioBg3dShot[] | undefined;

function castSlot(key: string) {
  try {
    const value: unknown = JSON.parse(key);
    if (Array.isArray(value)) {
      const [, id, , hash] = value;
      if (typeof id === "string" && id && typeof hash === "string" && stageWebtoonActorForHash(hash)
        && key === stageModelContentKey(id, hash)) return id;
    }
  } catch {
    // 선택 키는 외부 원고에서 들어올 수 있다. 모르는 형식으로는 배역을 이어 주지 않는다.
    return null;
  }
  return null;
}

// 선택한 두 사람이 함께 저장된 동일한 컷에서 한 자리의 원본만 교체된 경우에 한한다.
// 이름이 같거나 같은 자리에 새로 불러온 모델을 자동으로 대화에 끼워 넣지 않는다.
function followRecast(previous: Shots, shots: Shots, selected: StageDialogueSelection): StageDialogueSelection {
  for (const before of previous ?? []) {
    const from = before.dialogue?.actorKeys;
    if (!from || !from.includes(selected[0]) || !from.includes(selected[1])) continue;
    const to = shots?.find(shot => shot.id === before.id)?.dialogue?.actorKeys;
    if (!to) continue;
    const index = from[0] === to[0] ? 1 : 0;
    if (from[index] === to[index] || from[1 - index] !== to[1 - index]) continue;
    const slot = castSlot(from[index]);
    if (slot && slot === castSlot(to[index])) {
      return selected[0] === from[0] ? to : [to[1], to[0]];
    }
  }
  return selected;
}

/** 한 컷의 도우미와 정밀 편집이 배역 키만 공유한다. 모델과 준비 상태는 각 화면에서 다시 확인한다. */
export function StageDialoguePairBoundary({ children, shots }: PropsWithChildren<{ readonly shots?: Shots }>) {
  const memory = useState<StageDialogueMemory>();
  const [saved, setSaved] = memory;
  const previous = useRef(shots);
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = shots;
    if (before === shots || !saved) return;
    const keys = followRecast(before, shots, saved.keys);
    if (keys !== saved.keys) setSaved(current => current === saved ? { ...saved, keys } : current);
  }, [shots, saved, setSaved]);
  return <StageDialogueSelectionContext.Provider value={memory}>{children}</StageDialogueSelectionContext.Provider>;
}