/**
 * "채우기·선화" 탭 패널(선화 정리·자동 채색 힌트)이 자기 도구의 열기 요청(studio-image-fill-tools-open-request.ts)을
 * 받으면 화면 안으로 스크롤하고 첫 실행 단추에 초점을 준다. 돌려준 ref를 패널 루트에 단다.
 *
 * 대기 요청을 useSyncExternalStore로 보므로 탭이 Suspense로 늦게 마운트돼도(요청 뒤 마운트) 60초 안이면 꺼낸다. 두 패널이
 * 같은 탭에 함께 마운트되므로 다른 도구의 요청은 꺼내지 않는다. 레이아웃 변경이 그려진 다음 프레임에 스크롤·초점을 준다.
 */
import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";

import {
  getStudioImageFillToolRequestSnapshot,
  subscribeStudioImageFillToolRequest,
  takeStudioImageFillToolRequest,
  type StudioImageFillTool,
} from "./studio-image-fill-tools-open-request";

const getServerSnapshot = () => null;

export function useStudioImageFillToolFocus<T extends HTMLElement>(tool: StudioImageFillTool, onOpen?: () => void): RefObject<T | null> {
  const rootRef = useRef<T | null>(null);
  const request = useSyncExternalStore(subscribeStudioImageFillToolRequest, getStudioImageFillToolRequestSnapshot, getServerSnapshot);
  useEffect(() => {
    if (request?.tool !== tool || !takeStudioImageFillToolRequest(tool)) return;
    onOpen?.();
    // 꺼낸 뒤 스냅숏이 바뀌어도 이 프레임은 취소하지 않는다(언마운트되면 ref가 비어 아무것도 하지 않는다).
    requestAnimationFrame(() => {
      const root = rootRef.current;
      if (!root) return;
      root.scrollIntoView({ block: "nearest" });
      const target = root.querySelector<HTMLElement>("[data-studio-fill-tool-focus]:not(:disabled)") ?? root.querySelector<HTMLElement>("button:not(:disabled)") ?? root.querySelector<HTMLElement>("input:not(:disabled), select:not(:disabled)");
      target?.focus({ preventScroll: true });
    });
  }, [request, tool, onOpen]);
  return rootRef;
}
