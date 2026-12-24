#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, relative, resolve } from "node:path";

const root = resolve(process.cwd());
const webRoot = resolve(root, "apps/web/src");
const extensions = [".ts", ".tsx", ".js", ".jsx", ".mjs"];

function walk(directory) {
  const files = [];
  if (!existsSync(directory)) return files;
  for (const name of readdirSync(directory)) {
    const path = join(directory, name);
    const stats = statSync(path);
    if (stats.isDirectory()) files.push(...walk(path));
    else if (extensions.includes(extname(path))) files.push(normalize(path));
  }
  return files;
}

const sourceFiles = new Set(walk(webRoot));

function resolveModule(fromFile, specifier) {
  let base;
  if (specifier.startsWith("@/")) {
    base = resolve(webRoot, specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    base = resolve(dirname(fromFile), specifier);
  } else {
    return null;
  }

  const candidates = [
    base,
    ...extensions.map((extension) => `${base}${extension}`),
    ...extensions.map((extension) => join(base, `index${extension}`)),
  ].map(normalize);
  return candidates.find((candidate) => sourceFiles.has(candidate)) ?? null;
}

function importsFor(file) {
  const source = readFileSync(file, "utf8");
  const imports = new Set();
  const patterns = [
    /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/gu,
    /import\(\s*["']([^"']+)["']\s*\)/gu,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const resolved = resolveModule(file, match[1]);
      if (resolved) imports.add(resolved);
    }
  }
  return imports;
}

const graph = new Map();
for (const file of sourceFiles) graph.set(file, importsFor(file));

const roots = [
  "apps/web/src/app/routes/groups/creator.routes.tsx",
  "apps/web/src/app/routes/groups/integrations.routes.tsx",
  "apps/web/src/domains/creator/studio-shell/StudioProjectIntegratedPage.tsx",
  "apps/web/src/domains/creator/studio-shell/StudioAssetHubPage.tsx",
  "apps/web/src/domains/creator/StudioCuttoonEditor.tsx",
].map((path) => resolve(root, path)).filter(existsSync);

const visited = new Set();
const queue = [...roots];
while (queue.length > 0) {
  const file = queue.shift();
  if (!file || visited.has(file)) continue;
  visited.add(file);
  for (const dependency of graph.get(file) ?? []) {
    if (!visited.has(dependency)) queue.push(dependency);
  }
}

const required = [
  "apps/web/src/domains/creator/workspace/route-registry.ts",
  "apps/web/src/domains/creator/studio-project-views.ts",
  "apps/web/src/domains/creator/project/project-view-destinations.ts",
  "apps/web/src/domains/creator/project/project-workspace-store.ts",
  "apps/web/src/domains/creator/project/project-diagnostics.ts",
  "apps/web/src/domains/creator/project/project-readiness.ts",
  "apps/web/src/domains/creator/planning/story-bible.ts",
  "apps/web/src/domains/creator/planning/storyboard-planner.ts",
  "apps/web/src/domains/creator/workspace/production-pipeline.ts",
  "apps/web/src/domains/creator/project/template-system.ts",
  // 샘플 계획이 아니라 실제 화면에서 사용하는 소유 모듈을 보호한다.
  "apps/web/src/domains/creator/reader-preview/reader-preview-analysis.ts",
  "apps/web/src/domains/creator/scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-bundle-transaction.ts",
  "apps/web/src/domains/creator/motion-webtoon/motion-dialogue-cloud-renderer.ts",
  "apps/web/src/domains/creator/presentation-ooxml/pptx-ooxml/ooxml-pptx-builder.ts",
  "apps/web/src/domains/creator/analytics/CreatorAnalyticsPage.tsx",
  "apps/web/src/domains/integrations/AutomationHubPage.tsx",
  "apps/web/src/domains/creator/project/project-archive.ts",
  "apps/web/src/domains/creator/studio-shell/studio-platform-delivery-plan.ts",
  "apps/web/src/domains/creator/export/studio-publish-package-export.ts",
  "apps/web/src/domains/creator/planning/series-kit.ts",
  "apps/web/src/domains/creator/localization/localization-workflow.ts",
  "apps/web/src/domains/creator/review/review-workflow.ts",
  "apps/web/src/domains/creator/export/export-preflight.ts",
  "apps/web/src/domains/creator/assets/asset-passport.ts",
  "apps/web/src/domains/creator/assets/asset-provider.ts",
  "apps/web/src/domains/creator/publishing/rights-graph.ts",
  "apps/web/src/domains/creator/lettering/font-audit.ts",
  "apps/web/src/domains/creator/assets/marketplace-submission.ts",
  "apps/web/src/domains/creator/project/plugin-registry.ts",
  "apps/web/src/domains/creator/assistant/studio-webtoon-assistant-document.ts",
  "apps/web/src/domains/creator/storyworld/studio-storyworld-project-projection.ts",
  "apps/web/src/domains/creator/canvas/studio-canvas-image-io.ts",
  "apps/web/src/domains/creator/timeline/webcodecs-image-decode.ts",
  "apps/web/src/domains/creator/render/raster-vectorize-product.ts",
  "apps/web/src/domains/creator/export/studio-vector-pdf-product.ts",
  "apps/web/src/domains/creator/color/StudioColorProofContext.tsx",
  "apps/web/src/domains/creator/color/StudioColorProofDialog.tsx",
  "apps/web/src/domains/creator/project/StudioPageGradePanel.tsx",
  "apps/web/src/domains/creator/music/StudioMusicPage.tsx",
  "apps/web/src/domains/creator/music/studio-music-publication.ts",
  "apps/web/src/domains/creator/assets/StudioAssetMenuPanel.tsx",
  "apps/web/src/platform/creator-client.ts",
  "apps/web/src/domains/creator/WebtoonFxPlayer.tsx",
  "apps/web/src/domains/creator/project/project-feature-suite-store.ts",
  "apps/web/src/domains/creator/studio-shell/StudioProjectFeatureSuitePanel.tsx",
  "apps/web/src/domains/creator/studio-shell/StudioProjectAssistantPanel.tsx",
  "apps/web/src/domains/creator/studio-shell/StudioSeriesKitPanel.tsx",
  "apps/web/src/domains/creator/studio-shell/StudioLocalizationPanel.tsx",
  "apps/web/src/domains/creator/studio-shell/StudioReviewPanel.tsx",
  "apps/web/src/domains/creator/studio-shell/StudioExportPanel.tsx",
  "apps/web/src/domains/creator/studio-shell/StudioProjectReadinessPanel.tsx",
  "apps/web/src/domains/creator/studio-shell/creator-essentials/CreatorEssentialsPage.tsx",
  "apps/web/src/domains/creator/studio-shell/creator-essentials/creator-essentials-catalog.ts",
].map((path) => normalize(resolve(root, path)));

const missing = required.filter((file) => !existsSync(file));
const unreachable = required.filter((file) => existsSync(file) && !visited.has(file));

if (missing.length || unreachable.length) {
  console.error("ToonStudio feature reachability verification failed.");
  for (const file of missing) console.error(`- missing: ${relative(root, file)}`);
  for (const file of unreachable) console.error(`- unreachable from product roots: ${relative(root, file)}`);
  process.exit(1);
}

console.log(`ToonStudio feature reachability passed (${required.length} required modules, ${visited.size} reachable source modules).`);
