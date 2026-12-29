import { useCallback, useLayoutEffect, useState } from "react";

import type { StageRoomTarget } from "./StudioStageRoomLayout";

interface StageNotice {
  readonly text: string;
  readonly room?: { session?: string; revision?: number };
}

/** 같은 문구를 다른 도구가 다시 알리더라도 이전 가구 배치 취소와 함께 지우지 않는다. */
export function useStageStatus(target: StageRoomTarget | undefined) {
  const [notice, setNotice] = useState<StageNotice | null>(null);
  const setMessage = useCallback((text: string | null) => {
    setNotice(text === null ? null : { text });
  }, []);
  const announceRoom = useCallback((text: string) => {
    setNotice({ text, room: { session: target?.sessionKey, revision: target?.readRevision?.() } });
  }, [target]);
  const expired = notice?.room && (target?.sessionKey !== notice.room.session
    || target?.readRevision?.() !== notice.room.revision);
  useLayoutEffect(() => {
    if (expired) setNotice(current => current === notice ? null : current);
  }, [expired, notice]);
  return { message: expired ? null : notice?.text ?? null, setMessage, announceRoom };
}
