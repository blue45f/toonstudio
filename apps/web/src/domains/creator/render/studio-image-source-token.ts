/**
 * 어느 그림인지만 적는 짧은 이름표.
 *
 * 그림 요소의 `src`는 data URL이라 만화 한 쪽이면 수 MB다. 열쇠에 그대로 넣으면 그릴 때마다 그만한 문자열을 새로 만들고,
 * 훅이 의존성을 비교할 때 그 글자를 끝까지 읽는다.
 */
import { useMemo } from "react";

let issued = 0;

function issueStudioImageSourceToken(src: string): string {
  issued += 1;
  return `${issued}:${src.length}`;
}

/** 그림이 같은 동안 같은 이름표를 준다. 다른 그림이 되면, 앞에 있던 그림으로 돌아온 것이라도 새 이름표가 된다. */
export function useStudioImageSourceToken(src: string): string {
  return useMemo(() => issueStudioImageSourceToken(src), [src]);
}
