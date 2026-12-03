/**
 * 확장 도구 서랍의 상태 알림(role="status") 글자를 다루는 훅(REA 14회차 검토 반영).
 *
 * 알림 영역은 처음부터 빈칸으로 그려 두고 글자만 바꾼다. 영역이 글자와 함께 새로 붙으면 화면 읽기 프로그램이 놓치기
 * 쉽기 때문이다.
 * - `announce`: 사용자가 누른 동작의 결과. 바로 앞 알림과 같은 글자면 한 번 비운 뒤 잠시 뒤 다시 넣어 다시 읽게 한다.
 * - `show`: 끌기처럼 잦은 변경. 같은 글자면 그대로 두어 같은 말을 되풀이하지 않는다.
 */
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 같은 알림을 다시 넣기 전 비워 두는 시간. 한 화면 갱신 안에서 비우고 바로 채우면 브라우저가 접근성 트리 변경을
 * 하나로 합쳐 바뀐 게 없다고 볼 수 있어, 바로 다음 틱이 아니라 짧게 기다린다.
 */
export const STUDIO_EXPANDED_TOOL_NOTICE_REPEAT_DELAY_MS = 100;

export interface StudioExpandedToolLiveNotice {
  /** 지금 알림 영역에 넣을 글자. 알림이 없으면 빈 문자열이다. */
  readonly notice: string;
  readonly announce: (message: string) => void;
  readonly show: (message: string) => void;
}

export function useStudioExpandedToolLiveNotice(): StudioExpandedToolLiveNotice {
  const [notice, setNotice] = useState("");
  const shownRef = useRef("");
  /** 비운 뒤 다시 넣으려고 기다리는 글자. 기다리는 것이 없으면 null. */
  const pendingRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const write = useCallback((message: string) => {
    shownRef.current = message;
    setNotice(message);
  }, []);

  const cancelPending = useCallback(() => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
    pendingRef.current = null;
  }, []);

  // 화면이 닫히면 기다리던 다시 넣기를 버린다.
  useEffect(() => cancelPending, [cancelPending]);

  const show = useCallback((message: string) => {
    cancelPending();
    write(message);
  }, [cancelPending, write]);

  const announce = useCallback((message: string) => {
    const repeated = message === (pendingRef.current ?? shownRef.current);
    cancelPending();
    if (!repeated) {
      write(message);
      return;
    }
    write("");
    pendingRef.current = message;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      pendingRef.current = null;
      write(message);
    }, STUDIO_EXPANDED_TOOL_NOTICE_REPEAT_DELAY_MS);
  }, [cancelPending, write]);

  return { notice, announce, show };
}
