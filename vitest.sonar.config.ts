import { defineConfig, mergeConfig } from "vitest/config";

import baseConfig from "./vitest.config";

export default mergeConfig(
  baseConfig,
  defineConfig({
    test: {
      coverage: {
        enabled: true,
        provider: "v8",
        reporter: ["text-summary", "lcov"],
        reportsDirectory: "coverage/sonar",
        include: [
          "apps/web/src/domains/creator/StudioAssetLegacyPanel.tsx",
          "apps/web/src/domains/creator/StudioAssetToolPopoverWorkspace.tsx",
          "apps/web/src/domains/creator/StudioInsertHubWorkspace.tsx",
          "apps/web/src/domains/creator/workspace/StudioUnifiedAssetSmartFilters.tsx",
          "apps/web/src/domains/creator/workspace/StudioUnifiedAssetSmartLibrary.tsx",
          "apps/web/src/domains/creator/StudioUnifiedAssetSmartManager.tsx",
          "apps/web/src/domains/creator/StudioUnifiedAssetToolPopoverContent.tsx",
          "apps/web/src/domains/creator/StudioUnifiedAssetWorkspace.tsx",
          "apps/web/src/domains/creator/workspace/insert-hub-model.ts",
          "apps/web/src/domains/creator/workspace/tool-belt-lazy-ui.ts",
          "apps/web/src/domains/creator/workspace/unified-asset-catalog.ts",
          "apps/web/src/domains/creator/workspace/unified-asset-intelligence.ts",
          "apps/web/src/domains/creator/workspace/unified-asset-lazy-ui.ts",
          "apps/web/src/domains/creator/workspace/unified-asset-smart-library-chrome.tsx",
        ],
      },
    },
  }),
);
