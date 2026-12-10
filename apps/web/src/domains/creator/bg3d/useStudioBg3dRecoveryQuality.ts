import { useState } from "react";

export interface StudioBg3dRecoveryQuality {
  readonly active: boolean;
  readonly activate: () => void;
}

/** 복구 품질은 Canvas가 아닌 편집 세션이 소유한다. 닫거나 다른 세션으로 가면 해제한다. */
export function useStudioBg3dRecoveryQuality(sessionKey: string | null): StudioBg3dRecoveryQuality {
  const [selection, setSelection] = useState({ sessionKey, active: false });
  if (selection.sessionKey !== sessionKey) setSelection({ sessionKey, active: false });
  return {
    active: sessionKey !== null && selection.sessionKey === sessionKey && selection.active,
    activate: () => {
      if (sessionKey !== null) setSelection(current => current.sessionKey === sessionKey ? { sessionKey, active: true } : current);
    },
  };
}
