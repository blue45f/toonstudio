#!/usr/bin/env bash
set -euo pipefail

track="${1:-}"
mkdir -p ".cache/ci/toonstudio/${track}/eslint"
temporary_configs=()

cleanup() {
  if ((${#temporary_configs[@]})); then
    rm -f "${temporary_configs[@]}"
  fi
}
trap cleanup EXIT

typecheck_group() {
  local label="$1"
  shift
  local config=".toonstudio-tsconfig-${track}-${label}.json"
  local engine="js"
  # Both groups exhausted the 6 GiB JS heap in real integration runs.
  # Keep their full transitive type graph and use the guarded native compiler.
  case "$track/$label" in
    ui/assets|ui/shell) engine="native" ;;
  esac
  temporary_configs+=("$config")

  node - "$config" "$engine" "$@" <<'NODE'
const fs = require("node:fs");
const [config, engine, ...files] = process.argv.slice(2);
const cacheName = config.replace(/^\.toonstudio-tsconfig-/, "").replace(/\.json$/, "");
fs.mkdirSync(".cache/ci/toonstudio", { recursive: true });
if (!config || files.length === 0) {
  throw new Error("A config path and at least one source file are required.");
}
fs.writeFileSync(config, `${JSON.stringify({
  extends: "./tsconfig.json",
  compilerOptions: {
    allowJs: false,
    checkJs: false,
    incremental: true,
    noEmit: true,
    skipLibCheck: true,
    tsBuildInfoFile: `.cache/ci/toonstudio/${cacheName}${engine === "native" ? ".native" : ""}.tsbuildinfo`,
  },
  // 검사 진입점은 files로 한정하고 웹의 기존 전역·외부 모듈 선언은 함께 읽는다.
  include: ["apps/web/src/**/*.d.ts"],
  exclude: [],
  files: ["apps/web/src/vite-env.d.ts", ...files],
}, null, 2)}\n`);
NODE

  echo "::group::Typecheck ${track}/${label}"
  # Do not fall back after a native checker failure.
  if [[ "$engine" == "native" ]]; then
    node scripts/run-native-standalone-typecheck.mjs "$config"
  else
    NODE_OPTIONS=--max-old-space-size=6144 pnpm exec tsc -p "$config" --pretty false
  fi
  echo "::endgroup::"
  rm -f "$config"
}

run_core() {
  typecheck_group foundation \
    apps/web/src/domains/creator/workspace/production-pipeline.ts \
    apps/web/src/domains/creator/reader-preview/reader-preview-analysis.ts

  typecheck_group assets \
    apps/web/src/domains/creator/assets/asset-passport.ts \
    apps/web/src/domains/creator/assets/asset-provider.ts \
    apps/web/src/domains/creator/lettering/font-audit.ts \
    apps/web/src/domains/creator/assets/marketplace-submission.ts \
    apps/web/src/domains/creator/project/plugin-registry.ts \
    apps/web/src/domains/creator/publishing/rights-graph.ts

  typecheck_group localization \
    apps/web/src/domains/creator/export/export-preflight.ts \
    apps/web/src/domains/creator/localization/localization-project-store.ts \
    apps/web/src/domains/creator/localization/localization-workflow.ts \
    apps/web/src/domains/creator/studio-shell/studio-platform-delivery-plan.ts \
    apps/web/src/domains/creator/export/studio-publish-package-export.ts

  typecheck_group diagnostics \
    apps/web/src/domains/creator/project/project-diagnostic-source-store.ts \
    apps/web/src/domains/creator/project/project-diagnostics.ts \
    apps/web/src/domains/creator/project/project-export-snapshot.ts \
    apps/web/src/domains/creator/project/project-feature-adapters.ts

  typecheck_group project \
    apps/web/src/domains/creator/project/project-readiness-store.ts \
    apps/web/src/domains/creator/project/project-readiness.ts \
    apps/web/src/domains/creator/project/project-view-destinations.ts \
    apps/web/src/domains/creator/studio-project-views.ts \
    apps/web/src/domains/creator/project/project-workspace-store.ts \
    apps/web/src/domains/creator/project/project-archive.ts

  typecheck_group story \
    apps/web/src/domains/creator/review/review-history-store.ts \
    apps/web/src/domains/creator/review/review-workflow.ts \
    apps/web/src/domains/creator/planning/series-kit-store.ts \
    apps/web/src/domains/creator/planning/series-kit.ts \
    apps/web/src/domains/creator/planning/story-bible.ts \
    apps/web/src/domains/creator/planning/storyboard-planner.ts \
    apps/web/src/domains/creator/project/template-system.ts

  typecheck_group media \
    apps/web/src/domains/creator/workspace/webtoon-quality.ts \
    apps/web/src/domains/creator/scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-bundle-transaction.ts \
    apps/web/src/domains/creator/motion-webtoon/motion-dialogue-cloud-renderer.ts \
    apps/web/src/domains/creator/presentation-ooxml/pptx-ooxml/ooxml-pptx-builder.ts

  typecheck_group suite \
    apps/web/src/domains/creator/project/project-feature-suite-store.ts

  typecheck_group ai \
    apps/web/src/domains/creator/ai/studio-ai-project-handoff.ts

  pnpm exec eslint --max-warnings=0 \
    --cache --cache-strategy content \
    --cache-location ".cache/ci/toonstudio/${track}/eslint/.eslintcache" \
    apps/web/src/domains/creator/ai/studio-ai-project-handoff.ts \
    apps/web/src/domains/creator/assets/asset-passport.ts \
    apps/web/src/domains/creator/assets/asset-provider.ts \
    apps/web/src/domains/creator/export/export-preflight.ts \
    apps/web/src/domains/creator/lettering/font-audit.ts \
    apps/web/src/domains/creator/localization/localization-project-store.ts \
    apps/web/src/domains/creator/localization/localization-workflow.ts \
    apps/web/src/domains/creator/assets/marketplace-submission.ts \
    apps/web/src/domains/creator/project/plugin-registry.ts \
    apps/web/src/domains/creator/workspace/production-pipeline.ts \
    apps/web/src/domains/creator/project/project-diagnostic-source-store.ts \
    apps/web/src/domains/creator/project/project-diagnostics.ts \
    apps/web/src/domains/creator/project/project-export-snapshot.ts \
    apps/web/src/domains/creator/project/project-feature-adapters.ts \
    apps/web/src/domains/creator/project/project-feature-suite-store.ts \
    apps/web/src/domains/creator/project/project-readiness-store.ts \
    apps/web/src/domains/creator/project/project-readiness.ts \
    apps/web/src/domains/creator/project/project-view-destinations.ts \
    apps/web/src/domains/creator/studio-project-views.ts \
    apps/web/src/domains/creator/project/project-workspace-store.ts \
    apps/web/src/domains/creator/review/review-history-store.ts \
    apps/web/src/domains/creator/review/review-workflow.ts \
    apps/web/src/domains/creator/publishing/rights-graph.ts \
    apps/web/src/domains/creator/planning/series-kit-store.ts \
    apps/web/src/domains/creator/planning/series-kit.ts \
    apps/web/src/domains/creator/planning/story-bible.ts \
    apps/web/src/domains/creator/planning/storyboard-planner.ts \
    apps/web/src/domains/creator/project/template-system.ts \
    apps/web/src/domains/creator/workspace/webtoon-quality.ts \
    apps/web/src/domains/creator/reader-preview/reader-preview-analysis.ts \
    apps/web/src/domains/creator/scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-bundle-transaction.ts \
    apps/web/src/domains/creator/motion-webtoon/motion-dialogue-cloud-renderer.ts \
    apps/web/src/domains/creator/presentation-ooxml/pptx-ooxml/ooxml-pptx-builder.ts \
    apps/web/src/domains/creator/project/project-archive.ts \
    apps/web/src/domains/creator/studio-shell/studio-platform-delivery-plan.ts \
    apps/web/src/domains/creator/export/studio-publish-package-export.ts

  pnpm exec vitest run \
    apps/web/src/domains/creator/studio-ai-job.test.ts \
    apps/web/src/domains/creator/ai/ai-provider.test.ts \
    apps/web/src/domains/creator/assets/asset-passport.test.ts \
    apps/web/src/domains/creator/assets/asset-provider.test.ts \
    apps/web/src/domains/creator/export/export-preflight.test.ts \
    apps/web/src/domains/creator/lettering/font-audit.test.ts \
    apps/web/src/domains/creator/localization/localization-project-store.test.ts \
    apps/web/src/domains/creator/localization/localization-workflow.test.ts \
    apps/web/src/domains/creator/assets/marketplace-submission.test.ts \
    apps/web/src/domains/creator/project/plugin-registry.test.ts \
    apps/web/src/domains/creator/project/project-diagnostics.test.ts \
    apps/web/src/domains/creator/project/project-export-snapshot.test.ts \
    apps/web/src/domains/creator/project/project-feature-suite-store.test.ts \
    apps/web/src/domains/creator/project/project-readiness-store.test.ts \
    apps/web/src/domains/creator/project/project-readiness.test.ts \
    apps/web/src/domains/creator/project/project-view-destinations.test.ts \
    apps/web/src/domains/creator/project/project-workspace-store.test.ts \
    apps/web/src/domains/creator/review/review-workflow.test.ts \
    apps/web/src/domains/creator/publishing/rights-graph.test.ts \
    apps/web/src/domains/creator/planning/series-kit.test.ts \
    apps/web/src/domains/creator/planning/series-kit-store.test.ts \
    apps/web/src/domains/creator/project/template-system.test.ts \
    apps/web/src/domains/integrations/AutomationHubPage.tools.test.tsx \
    apps/web/src/domains/integrations/AutomationHubPage.owner-scope.test.tsx \
    apps/web/src/domains/creator/vrm/studio-project-archive.test.ts \
    apps/web/src/domains/creator/studio-shell/studio-platform-delivery-plan.test.ts \
    apps/web/src/domains/creator/export/studio-publish-package.test.ts \
    apps/web/src/domains/creator/export/studio-publish-package-renderer.test.ts \
    --pool=forks --maxWorkers=2
}

run_ui() {
  typecheck_group assistant \
    apps/web/src/domains/creator/ai/StudioAiProjectHandoffHost.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectAssistantPanel.tsx

  typecheck_group assets \
    apps/web/src/domains/creator/studio-shell/StudioAssetHubPage.tsx \
    apps/web/src/domains/creator/studio-shell/StudioSeriesKitPanel.tsx

  typecheck_group export \
    apps/web/src/domains/creator/studio-shell/StudioExportPanel.tsx \
    apps/web/src/domains/creator/studio-shell/StudioLocalizationPanel.tsx

  typecheck_group diagnostics \
    apps/web/src/domains/creator/studio-shell/StudioProjectDiagnosticsBridge.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectReadinessPanel.tsx

  typecheck_group features \
    apps/web/src/domains/creator/studio-shell/StudioProjectFeatureSuitePanel.tsx \
    apps/web/src/domains/creator/studio-shell/useStudioProjectFeatureSuite.ts \
    apps/web/src/domains/creator/analytics/CreatorAnalyticsPage.tsx \
    apps/web/src/domains/integrations/AutomationHubPage.tsx

  typecheck_group shell \
    apps/web/src/domains/creator/studio-shell/StudioProjectIntegratedPage.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectShellPage.tsx \
    apps/web/src/domains/creator/studio-shell/useStudioProjectWorkspace.ts

  typecheck_group review \
    apps/web/src/domains/creator/studio-shell/StudioReviewPanel.tsx

  pnpm exec eslint --max-warnings=0 \
    --cache --cache-strategy content \
    --cache-location ".cache/ci/toonstudio/${track}/eslint/.eslintcache" \
    apps/web/src/domains/creator/ai/StudioAiProjectHandoffHost.tsx \
    apps/web/src/domains/creator/studio-shell/StudioAssetHubPage.tsx \
    apps/web/src/domains/creator/studio-shell/StudioExportPanel.tsx \
    apps/web/src/domains/creator/studio-shell/StudioLocalizationPanel.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectAssistantPanel.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectDiagnosticsBridge.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectFeatureSuitePanel.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectIntegratedPage.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectReadinessPanel.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectShellPage.tsx \
    apps/web/src/domains/creator/studio-shell/StudioReviewPanel.tsx \
    apps/web/src/domains/creator/studio-shell/StudioSeriesKitPanel.tsx \
    apps/web/src/domains/creator/studio-shell/useStudioProjectFeatureSuite.ts \
    apps/web/src/domains/creator/studio-shell/useStudioProjectWorkspace.ts \
    apps/web/src/domains/creator/analytics/CreatorAnalyticsPage.tsx \
    apps/web/src/domains/integrations/AutomationHubPage.tsx

  pnpm exec vitest run \
    apps/web/src/app/routes/groups/app-routes.test.tsx \
    apps/web/src/domains/creator/ai/studio-ai-project-handoff.test.ts \
    apps/web/src/domains/creator/ai/StudioAiProjectHandoffHost.test.tsx \
    apps/web/src/domains/creator/studio-integration-closure.test.ts \
    apps/web/src/domains/creator/studio-shell/StudioAssetHubPage.test.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectAssistantPanel.test.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectDiagnosticsBridge.test.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectFeatureSuitePanel.test.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectReadinessPanel.test.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectShellPage.integration.test.tsx \
    apps/web/src/domains/creator/studio-shell/StudioReviewPanel.test.tsx \
    --pool=forks --maxWorkers=2
}

run_editor() {
  pnpm exec eslint --max-warnings=0 \
    --cache --cache-strategy content \
    --cache-location ".cache/ci/toonstudio/${track}/eslint/.eslintcache" \
    apps/web/src/app/routes/groups/creator-route-pages.ts \
    apps/web/src/app/routes/groups/creator.routes.tsx \
    apps/web/src/domains/creator/brush/stroke-sandbox/StudioBrushIntegratedWorkbench.tsx \
    apps/web/src/domains/creator/brush/stroke-sandbox/StudioBrushLabPage.tsx \
    apps/web/src/domains/creator/brush/stroke-sandbox/StudioBrushProductCataloguePanel.tsx \
    apps/web/src/domains/creator/brush/stroke-sandbox/brush-studio-version-integration.ts \
    apps/web/src/domains/creator/canvas/studio-transient-canvas.ts \
    apps/web/src/domains/creator/canvas/studio-transient-canvas.test.ts \
    apps/web/src/domains/creator/studio-cuttoon-editor/StudioCuttoonEditorHosts.tsx \
    apps/web/src/domains/creator/studio-cuttoon-editor/StudioImportHandoffHost.tsx \
    apps/web/src/domains/creator/workspace/product-ia.ts

  pnpm exec vitest run \
    apps/web/src/app/routes/groups/creator-brush-lab-route-contract.test.ts \
    apps/web/src/domains/creator/brush/stroke-sandbox/brush-studio-version-integration.test.ts \
    apps/web/src/domains/creator/canvas/studio-transient-canvas.test.ts \
    apps/web/src/domains/creator/workspace/import-handoff.test.ts \
    apps/web/src/domains/creator/studio-cuttoon-editor/StudioImportHandoffHost.test.tsx \
    --pool=forks --maxWorkers=2
}

# Keep project lifecycle coverage in the permanent integration owner after the
# one-shot integration workflow is removed. Reuse its cleanup and cache policy.
run_lifecycle_core() {
  typecheck_group lifecycle \
    apps/web/src/domains/creator/project/project-creation.ts \
    apps/web/src/domains/creator/project/project-document-store.ts \
    apps/web/src/domains/creator/project/project-library-store.ts

  pnpm exec eslint --max-warnings=0 \
    --cache --cache-strategy content \
    --cache-location ".cache/ci/toonstudio/${track}/eslint/.eslintcache" \
    apps/web/src/domains/creator/project/project-creation.ts \
    apps/web/src/domains/creator/project/project-document-store.ts \
    apps/web/src/domains/creator/project/project-library-store.ts

  pnpm exec vitest run \
    apps/web/src/domains/creator/project/project-creation.test.ts \
    apps/web/src/domains/creator/project/project-document-store.test.ts \
    apps/web/src/domains/creator/project/project-library-store.test.ts \
    --pool=forks --maxWorkers=2
}

run_lifecycle_ui() {
  typecheck_group lifecycle \
    apps/web/src/domains/creator/studio-shell/StudioProjectCreatePage.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectDocumentsPanel.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectLibraryPage.tsx \
    apps/web/src/domains/creator/studio-shell/StudioAssetGovernancePanel.tsx

  pnpm exec eslint --max-warnings=0 \
    --cache --cache-strategy content \
    --cache-location ".cache/ci/toonstudio/${track}/eslint/.eslintcache" \
    apps/web/src/domains/creator/studio-shell/StudioProjectCreatePage.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectDocumentsPanel.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectLibraryPage.tsx \
    apps/web/src/domains/creator/studio-shell/StudioAssetGovernancePanel.tsx

  pnpm exec vitest run \
    apps/web/src/domains/creator/studio-shell/StudioProjectCreatePage.test.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectDocumentsPanel.test.tsx \
    apps/web/src/domains/creator/studio-shell/StudioProjectLibraryPage.test.tsx \
    apps/web/src/domains/creator/studio-shell/StudioAssetGovernancePanel.test.tsx \
    --pool=forks --maxWorkers=2
}

case "$track" in
  core) run_core; run_lifecycle_core ;;
  ui) run_ui; run_lifecycle_ui ;;
  editor) run_editor ;;
  *) echo "usage: $0 {core|ui|editor}" >&2; exit 2 ;;
esac
