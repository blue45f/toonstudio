import { Suspense, useLayoutEffect, useState, type ReactNode } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";

const LazyStudioCommandSearchStandby = lazyRetry(
  () => import("./StudioCommandSearchStandby").then((module) => ({ default: module.StudioCommandSearchStandby })),
  "StudioCommandSearchStandby",
);

/**
 * 데스크톱 간편 모드에서만 첫 표시까지 기다리고, 이후 닫힘·재개방 때 패널 상태를 보존한다.
 * 간편 모드에서는 인스펙터가 아직 없어도 F1·⌘K가 원고 명령 검색을 열도록 대기 검색 호스트를
 * 함께 둔다(인스펙터 호스트가 붙으면 대기 호스트는 스스로 양보한다).
 */
export function StudioInspectorFirstDisplay({ compact, layersOpen, children }: {
  readonly compact: boolean;
  readonly layersOpen: boolean;
  readonly children: ReactNode;
}) {
  const requested = !compact || layersOpen;
  const [wasDisplayed, setWasDisplayed] = useState(requested);
  useLayoutEffect(() => {
    if (requested && !wasDisplayed) setWasDisplayed(true);
  }, [requested, wasDisplayed]);
  return (
    <>
      {compact ? <Suspense fallback={null}><LazyStudioCommandSearchStandby /></Suspense> : null}
      {requested || wasDisplayed ? <Suspense fallback={null}>{children}</Suspense> : null}
    </>
  );
}
