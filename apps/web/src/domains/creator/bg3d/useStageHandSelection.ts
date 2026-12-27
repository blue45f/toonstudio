"use no memo";
import { createContext, useContext, useMemo, useState } from "react";

import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import type { StageHandFingerPoseSpec } from "./studio-stage-proportion-ik-rig";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import { framingScope } from "./useStageFramingNavigation";

type Side = StageHandFingerPoseSpec["side"];
type Choice = { readonly single?: Exclude<Side, "both">; readonly fingers: Side };
type Scope = Pick<StudioUnifiedStageHostLike, "open" | "isRestoringScene" | "operation" | "cutWorkId" | "cutDocumentKey">
  & { readonly sharedStageSessionScopeKey?: string };
type Choices = { readonly scope: string; readonly actors: ReadonlyMap<string, Choice> };

/** 원고에는 자세와 소품만 저장한다. 손 선택은 지금 열어 둔 한 컷에서만 기억한다. */
export function useStageHandMemory(h: Scope) {
  const scope = h.open === false || h.isRestoringScene ? null : framingScope(h);
  const [saved, save] = useState<Choices>();
  if (saved && saved.scope !== scope) save(undefined);
  return useMemo(() => ({ scope, saved, save }), [scope, saved]);
}

export const StageHandMemory = createContext<ReturnType<typeof useStageHandMemory> | null>(null);

/** 같은 모델을 두 번 놓은 경우와 같은 자리에 새 배역을 불러온 경우를 모두 구분한다. */
export function useStageHandSelection(h: Scope, actor: StudioStageModel | null | undefined, hash?: string | null) {
  const shared = useContext(StageHandMemory);
  const local = useStageHandMemory(h);
  const { scope, saved, save } = shared ?? local;
  const key = actor && JSON.stringify([actor.id, actor.modelId, hash]);
  const choice = key ? saved?.actors.get(key) : undefined;
  const select = (side: Side) => {
    if (!key || !scope || h.open === false || h.isRestoringScene || framingScope(h) !== scope) return;
    save(previous => {
      if (previous && previous.scope !== scope) return previous;
      const current = previous?.actors.get(key);
      if ((current?.fingers ?? "both") === side) return previous;
      // 양손은 손가락 조절 범위다. 확대와 소품에는 마지막으로 직접 고른 한 손을 쓴다.
      const single = side === "both" ? current?.single : side;
      return { scope, actors: new Map(previous?.actors).set(key, { single, fingers: side }) };
    });
  };
  const fingers: Side = choice?.fingers ?? "both";
  return { single: choice?.single, fingers, select };
}

export type StageHandSelection = ReturnType<typeof useStageHandSelection>;
