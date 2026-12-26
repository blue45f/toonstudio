import { useLayoutEffect, useRef, useState, type PropsWithChildren } from "react";

import type { StudioBg3dShot } from "./studio-bg3d-scene-document";
import type { StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { stageModelContentKey, type StageDialogueHost, type StageDialogueSelection } from "./studio-stage-dialogue-pair";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { StageDialogueSelectionContext, type StageDialogueMemory } from "./useStageDialoguePair";

type Shots = readonly StudioBg3dShot[] | undefined;
export type StageDialogueHistory = Pick<StageDialogueHost, "customModels" | "attachmentByStorageModelIdRef">
  & Partial<Pick<StudioBg3dHistoryCommandRefs, "historyCommandTimelineRef" | "historyRef">>;

/** 아직 대화 컷을 저장하지 않았어도 명시적 교체 명령과 양쪽 자리가 맞으면 선택 순서를 유지한다. */
function followCastCommand(
  h: StageDialogueHistory | undefined, previous: StageDialogueHistory["customModels"], selected: StageDialogueSelection,
): StageDialogueSelection | undefined {
  const models = h?.customModels;
  const files = h?.attachmentByStorageModelIdRef?.current;
  const states = h?.historyRef?.current;
  const timeline = h?.historyCommandTimelineRef?.current;
  if (!models || !previous || models === previous || previous.length !== models.length || !files || !states || !timeline) return;
  const index = previous.findIndex((item, i) => item.modelId !== models[i].modelId);
  const from = previous[index], to = models[index];
  if (!from?.modelId || !to?.modelId || models.some((item, i) =>
    item.id !== previous[i].id || (i !== index && item.modelId !== previous[i].modelId))) return;
  const oldHash = files.get(from.modelId)?.hash, newHash = files.get(to.modelId)?.hash;
  if (!oldHash || !newHash || oldHash === newHash || !(stageWebtoonActorForHash(oldHash) || stageWebtoonActorForHash(newHash))) return;
  const source = stageModelContentKey(from.id, oldHash), target = stageModelContentKey(to.id, newHash);
  if (!selected.includes(source) || selected.includes(target)) return;

  // 커서 바로 오른쪽은 실행 취소, 왼쪽은 새 교체 또는 재실행이다. 이름 변경이나 다른 장면 복원은 제외한다.
  const { history, cursor } = timeline.readSnapshot();
  const current = states[cursor]?.customModels[index];
  if (current?.id !== to.id || current.modelId !== to.modelId) return;
  for (const adjacent of [cursor - 1, cursor + 1]) {
    const prior = states[adjacent]?.customModels[index];
    if (history[Math.min(cursor, adjacent)]?.commandId !== "studio.bg3d.model.recast"
      || prior?.id !== from.id || prior.modelId !== from.modelId) continue;
    return selected[0] === source ? [target, selected[1]] : [selected[0], target];
  }
}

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
export function StageDialoguePairBoundary({ children, shots, h }: PropsWithChildren<{ readonly shots?: Shots; readonly h?: StageDialogueHistory }>) {
  "use no memo";
  const memory = useState<StageDialogueMemory>();
  const [saved, setSaved] = memory;
  const models = h?.customModels;
  const previous = useRef({ shots, models });
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { shots, models };
    if (!saved || (before.shots === shots && before.models === models)) return;
    const keys = followCastCommand(h, before.models, saved.keys) ?? followRecast(before.shots, shots, saved.keys);
    if (keys !== saved.keys) setSaved(current => current === saved ? { ...saved, keys } : current);
  }, [h, models, shots, saved, setSaved]);
  return <StageDialogueSelectionContext.Provider value={memory}>{children}</StageDialogueSelectionContext.Provider>;
}