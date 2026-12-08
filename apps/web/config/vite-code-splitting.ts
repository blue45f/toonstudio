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
      test: (id: string) =>
        id.includes("vite/preload-helper")
        || id.includes("/node_modules/react/")
        || id.includes("/node_modules/react-dom/")
        || id.includes("/node_modules/scheduler/")
        || id.includes("/node_modules/react-router/")
        || id.includes("/node_modules/react-router-dom/"),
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
