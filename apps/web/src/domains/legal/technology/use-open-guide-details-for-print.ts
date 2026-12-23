import { useEffect } from "react";

const FOLD_SELECTOR = "details[data-eng-disclosure], details[data-site-disclosure]";

/**
 * 인쇄(또는 PDF 저장) 직전에 `rootId` 요소 안의 접힌 상세를 모두 펼쳤다가
 * 인쇄가 끝나면 원래대로 되돌린다. 접힌 `<details>` 의 내용은 인쇄물에 나오지 않기 때문이다.
 * 기술 문서 쪽 틀(`EngineeringPageFrame`)이 모든 문서에 한 번 건다. 자기 인쇄 화면이 따로 있는 도감·발표 모드는 뺀다.
 * (컴포넌트 파일에서 훅을 내보내면 Fast Refresh 규칙에 걸리므로 별도 파일에 둔다.)
 */
export function useOpenGuideDetailsForPrint(rootId: string | null): void {
  useEffect(() => {
    if (rootId === null) return undefined;
    let opened: HTMLDetailsElement[] = [];
    const before = (): void => {
      const root = document.getElementById(rootId) ?? document;
      opened = [...root.querySelectorAll<HTMLDetailsElement>(FOLD_SELECTOR)].filter((element) => !element.open);
      for (const element of opened) element.open = true;
    };
    const after = (): void => {
      for (const element of opened) element.open = false;
      opened = [];
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, [rootId]);
}
