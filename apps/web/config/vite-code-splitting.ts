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
