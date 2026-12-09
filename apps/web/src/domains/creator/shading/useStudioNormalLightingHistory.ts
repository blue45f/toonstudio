import { useState } from "react";

import { createNormalLightingHistory, sameNormalLightingHistoryScope, updateNormalLightingHistory } from "./studio-normal-lighting-history";

import type { NormalLightingSettings } from "./studio-normal-lighting";
import type { NormalLightingHistoryScope } from "./studio-normal-lighting-history";

/** 범위가 바뀐 렌더에서 즉시 저장 설정으로 교체해 이전 문서의 초안이 화면에 남지 않게 한다. */
export function useStudioNormalLightingHistory(scope: NormalLightingHistoryScope, restored: NormalLightingSettings) {
  const [stored, setStored] = useState(() => createNormalLightingHistory(scope, restored));
  const history = sameNormalLightingHistoryScope(stored.scope, scope) ? stored : createNormalLightingHistory(scope, restored);
  if (history !== stored) setStored(history);
  const generation = history.generation;
  return {
    generation,
    settings: history.edits.present,
    canUndo: history.edits.past.length > 0,
    canRedo: history.edits.future.length > 0,
    change: (settings: NormalLightingSettings) => setStored((current) => updateNormalLightingHistory(current, { generation, kind: "change", settings })),
    undo: () => setStored((current) => updateNormalLightingHistory(current, { generation, kind: "undo" })),
    redo: () => setStored((current) => updateNormalLightingHistory(current, { generation, kind: "redo" })),
  };
}
