"use no memo";
// 선택 인물과 모델 로딩 상태를 같은 호스트에서 갱신한다.
import { useState } from "react";

import { resolveStageCast, type StageDialogueHost, type StageDialogueSelection } from "./studio-stage-dialogue-pair";

/** 물체 편집과 별개로 선택한 대화 상대를 현재 컷의 배치와 촬영에서 공유한다. */
export function useStageDialoguePair(h: StageDialogueHost & { readonly cutWorkId?: string | null; readonly cutDocumentKey?: string | null }) {
  const [saved, setSaved] = useState<{ scope: string; keys: StageDialogueSelection }>();
  const scope = JSON.stringify([h.cutWorkId, h.cutDocumentKey]);
  const selection = saved?.scope === scope ? saved.keys : undefined;
  const cast = resolveStageCast(h, selection);
  const [a, b] = cast.slots;
  const keys: StageDialogueSelection | undefined = a && b && !cast.stale ? [a.key, b.key] : undefined;
  const choose = (next?: StageDialogueSelection) => setSaved(next && { scope, keys: next });
  const remember = () => {
    if (keys && !selection) choose(keys);
  };
  return { cast, selection, keys, choose, remember };
}

export type StageDialoguePair = ReturnType<typeof useStageDialoguePair>;
