import { createStudioManualChunks } from "./vite-manual-chunks";

export function createWebCodeSplittingGroups({
  isInitialIconModule,
  isStudioCoreIconModule,
  isStudioWorkspaceIconModule,
}: {
  readonly isInitialIconModule: (moduleId: string) => boolean;
  readonly isStudioCoreIconModule: (moduleId: string) => boolean;
  readonly isStudioWorkspaceIconModule: (moduleId: string) => boolean;
}) {
  return [
    {
      name: "react-runtime",
      priority: 100,
      minSize: 0,
      test: /vite\/preload-helper|\/node_modules\/(?:react|react-dom|scheduler|react-router|react-router-dom)\//u,
    },
    {
      // 공개 서비스 상태도 쓰는 Zod v4는 Studio 그룹보다 먼저 소유한다.
      // 재귀 의존성 수집이 Studio 내보내기 코드를 공개 경로에 싣지 않게 한다.
      name: "zod-runtime",
      priority: 75,
      minSize: 0,
      test: /[\\/]node_modules[\\/]zod[\\/]v4[\\/]/u,
    },
    {
      name: createStudioManualChunks({
        isInitialIconModule,
        isStudioCoreIconModule,
        isStudioWorkspaceIconModule,
      }),
      priority: 50,
      minSize: 0,
    },
  ];
}
