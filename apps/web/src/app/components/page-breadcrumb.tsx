import { Suspense, type ReactNode } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";

const ResolvedPageBreadcrumb = lazyRetry(
  () => import("./ResolvedPageBreadcrumb").then((module) => ({ default: module.ResolvedPageBreadcrumb })),
  "ResolvedPageBreadcrumb",
);

// 위치 줄을 받는 동안에도 해당 페이지는 자체 로딩과 렌더링을 계속한다.
export function withPageBreadcrumb(pathname: string, element: ReactNode) {
  return <>
    <Suspense fallback={null}>
      <ResolvedPageBreadcrumb pathname={pathname} />
    </Suspense>
    {element}
  </>;
}
