import { createStudioManualChunks, REACT_RUNTIME_MODULE_ID } from "./vite-manual-chunks";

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
      test: REACT_RUNTIME_MODULE_ID,
    },
    {
      // Public Zod v4 ESM dependencies must be assigned before Studio's recursive groups.
      // Keep separate pnpm versions in separate groups; v3, mini and CJS are not entry matches.
      name: (id: string) => {
        const normalizedId = id.replaceAll("\\", "/");
        if (!/\/node_modules\/zod\/(?:index\.js|v4\/(?:classic|core)\/.*\.js)$/u.test(normalizedId)) return;
        const version = normalizedId.match(/\/\.pnpm\/zod@([^/]+)\/node_modules\/zod\//u)?.[1];
        if (version && !version.startsWith("4.")) return;
        return version ? `public-zod-v4-${version}` : "public-zod-v4";
      },
      priority: 75,
      minSize: 0,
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
