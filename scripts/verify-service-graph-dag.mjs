import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mts", ".mjs"]);
const ARCHITECTURE_LAYERS = new Set(["app", "domains", "platform", "shared"]);

// 기존 레거시 이관 부채(신규 유입만 차단하고 0 증가를 강제한다).
const LEGACY_SHARED_TO_APP_ALLOWLIST = new Set([
  "shared/pwa/usePwaOfflineReadiness.ts",
  "shared/components/SiteBackgroundMusicPlayer.tsx",
  "shared/components/unified-search-providers.ts",
  "shared/components/site-header.tsx",
]);

const LEGACY_PLATFORM_TO_DOMAIN_AUTH_ALLOWLIST = new Set([
  "platform/api.ts",
  "platform/me-client.ts",
  "platform/creator-client.ts",
]);

const LEGACY_PLATFORM_TO_DOMAIN_EDGE_ALLOWLIST = new Set([
  "platform/creator-client.ts->domains/creator/workspace/shared-asset-preview.ts",
]);

const LEGACY_AI_CYCLE_EDGE_ALLOWLIST = new Set([
  "domains/creator/ai/studio-ai-comic-director-media.ts->domains/creator/ai/studio-ai-free-image-repair.ts",
  "domains/creator/ai/studio-ai-free-image-repair.ts->domains/creator/ai/studio-ai-comic-director-media.ts",
]);

const BANNED_LEGACY_ROUTE_BASES = new Set([
  "/shaper",
  "/brush-lab",
  "/studio/brush-lab",
  "/marketplace",
  "/new",
]);

const ISOLATED_ARCHITECTURE_PREFIXES = [
  "shared/architecture/",
  "shared/components/ai-assist/",
  "domains/creator/ai/",
];

function toPosix(filePath) {
  return filePath.split(path.sep).join("/");
}

function isRuntimeTestFile(relPath) {
  const posix = toPosix(relPath);
  return (
    posix.includes("/__tests__/")
    || /\.(test|spec)\.[cm]?[jt]sx?$/u.test(posix)
    || posix.endsWith(".d.ts")
  );
}

function walkSourceFiles(dirPath, collected = []) {
  if (!fs.existsSync(dirPath)) return collected;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "dist") continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, collected);
    } else if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      collected.push(full);
    }
  }
  return collected;
}

/**
 * Type-only import/export 문장은 런타임 순환/레이어 의존 그래프에서 제외한다.
 */
function extractRuntimeImportSpecifiers(source) {
  const specs = new Set();
  const importExportPattern = /(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^;"'`]*?\bfrom\s+)?["']([^"']+)["']/gu;
  for (const match of source.matchAll(importExportPattern)) {
    const spec = match[1];
    if (spec) specs.add(spec);
  }
  const dynamicPattern = /\bimport\(\s*["']([^"']+)["']\s*\)/gu;
  for (const match of source.matchAll(dynamicPattern)) {
    const spec = match[1];
    if (spec) specs.add(spec);
  }
  return [...specs];
}

function resolveWebImport(webSrcRoot, fromFile, specifier) {
  let candidateBase = null;
  if (specifier.startsWith("@/")) {
    candidateBase = path.join(webSrcRoot, specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    candidateBase = path.resolve(path.dirname(fromFile), specifier);
  } else {
    return null;
  }

  const candidates = [
    candidateBase,
    ...["ts", "tsx", "js", "jsx", "mts", "mjs"].map((ext) => `${candidateBase}.${ext}`),
    ...["ts", "tsx", "js", "jsx", "mts", "mjs"].map((ext) => path.join(candidateBase, `index.${ext}`)),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return toPosix(path.relative(webSrcRoot, candidate));
    }
  }
  return null;
}

function layerOfRelPath(relPosix) {
  const top = relPosix.split("/")[0];
  return ARCHITECTURE_LAYERS.has(top) ? top : null;
}

function findCyclesInGraph(adjacency) {
  const state = new Map(); // 0=unvisited, 1=visiting, 2=done
  const stack = [];
  const cycles = [];
  const seenCycleKeys = new Set();

  function dfs(node) {
    state.set(node, 1);
    stack.push(node);
    const neighbors = adjacency.get(node) ?? [];
    for (const next of neighbors) {
      const nextState = state.get(next) ?? 0;
      if (nextState === 1) {
        const startIdx = stack.indexOf(next);
        const cycle = [...stack.slice(startIdx), next];
        const key = cycle.slice(0, -1).sort().join("|");
        if (!seenCycleKeys.has(key)) {
          seenCycleKeys.add(key);
          cycles.push(cycle);
        }
      } else if (nextState === 0) {
        dfs(next);
      }
    }
    stack.pop();
    state.set(node, 2);
  }

  for (const node of [...adjacency.keys()].sort()) {
    if ((state.get(node) ?? 0) === 0) dfs(node);
  }
  return cycles;
}

function collectRegisteredRoutes(webSrcRoot) {
  const routes = new Set(["/"]);
  const appRoutesDir = path.join(webSrcRoot, "app", "routes");
  const candidateFiles = walkSourceFiles(appRoutesDir).filter((file) => {
    const rel = toPosix(path.relative(webSrcRoot, file));
    return (
      !isRuntimeTestFile(rel)
      && !rel.endsWith("legacy.routes.tsx")
      && !rel.includes("redirect")
    );
  });

  for (const rel of [
    "domains/creator/studio-route-registry.ts",
    "domains/creator/studio-router/studio-route-manifest.ts",
  ]) {
    const full = path.join(webSrcRoot, rel);
    if (fs.existsSync(full)) candidateFiles.push(full);
  }

  for (const file of candidateFiles) {
    const content = fs.readFileSync(file, "utf8");
    for (const match of content.matchAll(/:surface\(([^)]+)\)/gu)) {
      const parts = match[1]?.split("|") ?? [];
      for (const surface of parts) {
        const clean = surface.trim();
        if (clean) routes.add(`/studio/${clean}`);
      }
    }
    for (const match of content.matchAll(/\b(?:path|canonicalPath)\s*:\s*["']([^"']+)["']/gu)) {
      const raw = match[1];
      if (raw?.startsWith("/")) {
        routes.add(raw.split(/[?#]/u, 1)[0]);
      }
    }
    for (const match of content.matchAll(/["'](\/studio\/[a-z0-9\-/:]+)["']/giu)) {
      const raw = match[1];
      if (raw && !raw.includes("*")) {
        routes.add(raw.split(/[?#]/u, 1)[0]);
      }
    }
  }
  return routes;
}

function matchesRegisteredRoute(routePath, registeredRoutes) {
  const cleanBase = routePath.split(/[?#]/u, 1)[0];
  if (registeredRoutes.has(cleanBase)) return true;
  if (cleanBase.startsWith("/studio/")) {
    for (const candidate of registeredRoutes) {
      if (!candidate.includes(":")) continue;
      const pattern = `^${candidate.replace(/:[^/]+/gu, "[^/]+")}$`;
      if (new RegExp(pattern, "u").test(cleanBase)) return true;
    }
  }
  return false;
}

function collectPaletteCatalogIds(webSrcRoot) {
  const toolIds = new Set();
  const studioCommandIds = new Set();
  for (const rel of [
    "shared/components/command-palette-data.ts",
    "shared/components/command-palette-competitor-aliases.ts",
  ]) {
    const full = path.join(webSrcRoot, rel);
    if (!fs.existsSync(full)) continue;
    const content = fs.readFileSync(full, "utf8");
    for (const match of content.matchAll(/\bid\s*:\s*["'](tool-[a-z0-9-]+)["']/gu)) {
      if (match[1]) toolIds.add(match[1]);
    }
    for (const match of content.matchAll(/["'](tool-[a-z0-9-]+)["']\s*:/gu)) {
      if (match[1]) toolIds.add(match[1]);
    }
    for (const match of content.matchAll(/\bstudioCommandId\s*:\s*["']([a-z0-9.-]+)["']/gu)) {
      if (match[1]) studioCommandIds.add(match[1]);
    }
    for (const match of content.matchAll(/["']tool-[a-z0-9-]+["']\s*:\s*["']([a-z0-9.-]+)["']/gu)) {
      if (match[1]) studioCommandIds.add(match[1]);
    }
  }
  return { toolIds, studioCommandIds };
}

async function loadFeatureGraphModule(featureGraphFile) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "fg-dag-loader-"));
  try {
    const dir = path.dirname(featureGraphFile);
    const nodesTs = path.join(dir, "studio-feature-nodes.ts");
    if (fs.existsSync(nodesTs)) {
      const nodesJs = stripTypeScriptTypes(fs.readFileSync(nodesTs, "utf8"), { mode: "strip" });
      fs.writeFileSync(path.join(tempDir, "studio-feature-nodes.mjs"), nodesJs, "utf8");
    }
    const graphTs = fs.readFileSync(featureGraphFile, "utf8");
    const graphJs = stripTypeScriptTypes(graphTs, { mode: "strip" }).replace(
      /from\s+["']\.\/studio-feature-nodes["']/gu,
      'from "./studio-feature-nodes.mjs"',
    );
    const graphMjs = path.join(tempDir, "studio-feature-graph.mjs");
    fs.writeFileSync(graphMjs, graphJs, "utf8");
    return await import(`${pathToFileURL(graphMjs).href}?t=${Date.now()}`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function inspectFeatureGraphDag(featureGraphFile, webSrcRoot, checkExternalCatalogs) {
  return loadFeatureGraphModule(featureGraphFile).then((mod) => {
    const nodes = mod.STUDIO_FEATURE_NODES ?? [];
    const entryRoots = mod.STUDIO_FEATURE_ENTRY_ROOTS ?? [];
    const registeredRoutes = checkExternalCatalogs ? collectRegisteredRoutes(webSrcRoot) : null;
    const catalog = checkExternalCatalogs ? collectPaletteCatalogIds(webSrcRoot) : null;

    const violations = [];
    const nodeById = new Map();
    for (const node of nodes) {
      if (nodeById.has(node.id)) {
        violations.push({
          type: "feature-duplicate-id",
          nodeId: node.id,
          detail: `중복 기능 노드 ID: ${node.id}`,
        });
      }
      nodeById.set(node.id, node);
    }

    const forwardAdj = new Map();
    const dependsAdj = new Map();
    for (const node of nodes) {
      forwardAdj.set(node.id, []);
      dependsAdj.set(node.id, []);
    }

    for (const node of nodes) {
      for (const dep of node.dependsOn ?? []) {
        if (!nodeById.has(dep)) {
          violations.push({
            type: "feature-broken-edge",
            nodeId: node.id,
            detail: `${node.id}.dependsOn에 존재하지 않는 노드 '${dep}' 참조`,
          });
        } else {
          forwardAdj.get(dep).push(node.id);
          dependsAdj.get(node.id).push(dep);
        }
      }
      for (const nextId of node.nextSteps ?? []) {
        if (!nodeById.has(nextId)) {
          violations.push({
            type: "feature-broken-edge",
            nodeId: node.id,
            detail: `${node.id}.nextSteps에 존재하지 않는 노드 '${nextId}' 참조`,
          });
        } else {
          forwardAdj.get(node.id).push(nextId);
        }
      }

      const cleanRoute = String(node.route ?? "").split(/[?#]/u, 1)[0];
      if (!node.route || !String(node.route).startsWith("/")) {
        violations.push({
          type: "feature-invalid-route",
          nodeId: node.id,
          detail: `${node.id}의 경로 '${node.route}'가 절대 경로('/')가 아닙니다.`,
        });
      } else if (BANNED_LEGACY_ROUTE_BASES.has(cleanRoute)) {
        violations.push({
          type: "feature-legacy-route",
          nodeId: node.id,
          detail: `${node.id}가 금지된 레거시 별칭 경로 '${node.route}'를 사용합니다.`,
        });
      } else if (registeredRoutes && registeredRoutes.size > 1 && !matchesRegisteredRoute(node.route, registeredRoutes)) {
        violations.push({
          type: "feature-orphan-route",
          nodeId: node.id,
          detail: `${node.id}의 경로 '${node.route}'가 앱 라우터 정본에 등록되어 있지 않습니다.`,
        });
      }

      if (catalog && catalog.toolIds.size > 0) {
        for (const toolId of node.toolIds ?? []) {
          if (!catalog.toolIds.has(toolId)) {
            violations.push({
              type: "feature-unknown-tool",
              nodeId: node.id,
              detail: `${node.id}의 도구 ID '${toolId}'가 팔레트 카탈로그에 없습니다.`,
            });
          }
        }
      }
      if (catalog && catalog.studioCommandIds.size > 0 && node.studioCommandId) {
        if (!catalog.studioCommandIds.has(node.studioCommandId)) {
          violations.push({
            type: "feature-unknown-command",
            nodeId: node.id,
            detail: `${node.id}의 스튜디오 명령 '${node.studioCommandId}'를 팔레트/브리지 카탈로그에서 찾지 못했습니다.`,
          });
        }
      }
    }

    const forwardCycles = findCyclesInGraph(forwardAdj);
    for (const cycle of forwardCycles) {
      violations.push({
        type: "feature-graph-cycle",
        nodeId: cycle[0],
        detail: `서비스 기능 그래프 순환 감지: ${cycle.join(" -> ")}`,
      });
    }
    const dependsCycles = findCyclesInGraph(dependsAdj);
    for (const cycle of dependsCycles) {
      violations.push({
        type: "feature-depends-cycle",
        nodeId: cycle[0],
        detail: `선행 의존성(dependsOn) 순환 감지: ${cycle.join(" -> ")}`,
      });
    }

    const reachable = new Set();
    const queue = [];
    for (const rootId of entryRoots) {
      if (!nodeById.has(rootId)) {
        violations.push({
          type: "feature-missing-root",
          nodeId: rootId,
          detail: `진입 루트 '${rootId}'가 STUDIO_FEATURE_NODES에 없습니다.`,
        });
        continue;
      }
      reachable.add(rootId);
      queue.push(rootId);
    }
    while (queue.length > 0) {
      const current = queue.shift();
      for (const next of forwardAdj.get(current) ?? []) {
        if (!reachable.has(next)) {
          reachable.add(next);
          queue.push(next);
        }
      }
    }

    const orphanNodeIds = [];
    for (const node of nodes) {
      if (!reachable.has(node.id)) {
        orphanNodeIds.push(node.id);
        violations.push({
          type: "feature-orphan-node",
          nodeId: node.id,
          detail: `고아 기능 노드: 진입 루트(${entryRoots.join(", ")})에서 '${node.id}'에 도달할 수 없습니다.`,
        });
      }
    }

    const integrity = typeof mod.verifyFeatureGraphIntegrity === "function"
      ? mod.verifyFeatureGraphIntegrity(nodes, entryRoots)
      : null;

    return {
      nodeCount: nodes.length,
      entryRootCount: entryRoots.length,
      reachableCount: reachable.size,
      orphanNodeIds,
      cycleCount: forwardCycles.length + dependsCycles.length,
      selfIntegrityOk: integrity ? integrity.ok : true,
      violations,
    };
  });
}

export async function verifyServiceGraphDag(options = {}) {
  const rootDir = path.resolve(options.rootDir ?? process.cwd());
  const webSrcRoot = path.join(rootDir, "apps", "web", "src");
  const useRepoLegacyAllowlist = options.strictNoLegacy !== true
    && fs.existsSync(path.join(rootDir, "package.json"))
    && fs.existsSync(path.join(webSrcRoot, "app", "routes", "route-manifest.ts"));

  const runtimeFiles = walkSourceFiles(webSrcRoot).filter((full) => {
    const rel = toPosix(path.relative(webSrcRoot, full));
    return layerOfRelPath(rel) !== null && !isRuntimeTestFile(rel);
  });

  const layerViolations = [];
  const architectureAdjacency = new Map();
  const domainCrossFileAdjacency = new Map();

  for (const full of runtimeFiles) {
    const fromRel = toPosix(path.relative(webSrcRoot, full));
    const fromLayer = layerOfRelPath(fromRel);
    const source = fs.readFileSync(full, "utf8");
    const specs = extractRuntimeImportSpecifiers(source);

    const trackInArchDag = ISOLATED_ARCHITECTURE_PREFIXES.some((prefix) => fromRel.startsWith(prefix));
    if (trackInArchDag && !architectureAdjacency.has(fromRel)) {
      architectureAdjacency.set(fromRel, []);
    }
    if (!domainCrossFileAdjacency.has(fromRel)) {
      domainCrossFileAdjacency.set(fromRel, []);
    }

    for (const spec of specs) {
      const targetRel = resolveWebImport(webSrcRoot, full, spec);
      if (!targetRel) continue;
      const targetLayer = layerOfRelPath(targetRel);
      if (!targetLayer) continue;

      if (trackInArchDag && ISOLATED_ARCHITECTURE_PREFIXES.some((prefix) => targetRel.startsWith(prefix))) {
        const edgeKey = `${fromRel}->${targetRel}`;
        if (!useRepoLegacyAllowlist || !LEGACY_AI_CYCLE_EDGE_ALLOWLIST.has(edgeKey)) {
          architectureAdjacency.get(fromRel).push(targetRel);
        }
      }

      const isLegacyAllowedSharedToApp =
        useRepoLegacyAllowlist
        && fromLayer === "shared"
        && targetLayer === "app"
        && LEGACY_SHARED_TO_APP_ALLOWLIST.has(fromRel);
      const isLegacyAllowedPlatformToDomain =
        useRepoLegacyAllowlist
        && fromLayer === "platform"
        && ((targetRel.startsWith("domains/auth/public/") && LEGACY_PLATFORM_TO_DOMAIN_AUTH_ALLOWLIST.has(fromRel))
          || LEGACY_PLATFORM_TO_DOMAIN_EDGE_ALLOWLIST.has(`${fromRel}->${targetRel}`));

      if (fromLayer === "shared" && targetLayer === "domains") {
        layerViolations.push({
          type: "layer-shared-to-domains",
          from: fromRel,
          to: targetRel,
          detail: `레이어 역전 금지(shared -> domains): ${fromRel} -> ${targetRel}`,
        });
      } else if (fromLayer === "shared" && targetLayer === "app" && !isLegacyAllowedSharedToApp) {
        layerViolations.push({
          type: "layer-shared-to-app",
          from: fromRel,
          to: targetRel,
          detail: `허용되지 않은 레이어 역전(shared -> app): ${fromRel} -> ${targetRel}`,
        });
      } else if (fromLayer === "platform" && (targetLayer === "domains" || targetLayer === "app") && !isLegacyAllowedPlatformToDomain) {
        layerViolations.push({
          type: `layer-platform-to-${targetLayer}`,
          from: fromRel,
          to: targetRel,
          detail: `허용되지 않은 레이어 역전(platform -> ${targetLayer}): ${fromRel} -> ${targetRel}`,
        });
      } else if (fromLayer === "domains" && targetLayer === "app") {
        layerViolations.push({
          type: "layer-domains-to-app",
          from: fromRel,
          to: targetRel,
          detail: `허용되지 않은 레이어 역전(domains -> app): ${fromRel} -> ${targetRel}`,
        });
      }

      if (
        fromLayer !== targetLayer
        && !isLegacyAllowedSharedToApp
        && !isLegacyAllowedPlatformToDomain
      ) {
        domainCrossFileAdjacency.get(fromRel).push(targetRel);
      }
    }
  }

  const architectureCycles = findCyclesInGraph(architectureAdjacency);
  const crossLayerCycles = findCyclesInGraph(domainCrossFileAdjacency);
  const cycleViolations = [
    ...architectureCycles.map((cycle) => ({
      type: "architecture-module-cycle",
      from: cycle[0],
      to: cycle[cycle.length - 1],
      detail: `코어 아키텍처 모듈 순환 참조: ${cycle.join(" -> ")}`,
    })),
    ...crossLayerCycles.map((cycle) => ({
      type: "cross-layer-cycle",
      from: cycle[0],
      to: cycle[cycle.length - 1],
      detail: `레이어 간 순환 참조: ${cycle.join(" -> ")}`,
    })),
  ];

  const featureGraphPath = path.join(webSrcRoot, "shared", "architecture", "studio-feature-graph.ts");
  let featureGraphReport = null;
  if (fs.existsSync(featureGraphPath)) {
    featureGraphReport = await inspectFeatureGraphDag(featureGraphPath, webSrcRoot, useRepoLegacyAllowlist);
  } else if (options.requireFeatureGraph !== false) {
    featureGraphReport = {
      nodeCount: 0,
      entryRootCount: 0,
      reachableCount: 0,
      orphanNodeIds: [],
      cycleCount: 0,
      selfIntegrityOk: false,
      violations: [
        {
          type: "feature-graph-missing",
          nodeId: "studio-feature-graph.ts",
          detail: "apps/web/src/shared/architecture/studio-feature-graph.ts 파일이 없습니다.",
        },
      ],
    };
  }

  const allViolations = [
    ...layerViolations,
    ...cycleViolations,
    ...(featureGraphReport?.violations ?? []),
  ];

  return {
    ok: allViolations.length === 0,
    rootDir,
    scannedRuntimeFiles: runtimeFiles.length,
    architectureModulesChecked: architectureAdjacency.size,
    layerViolations,
    cycleViolations,
    featureGraph: featureGraphReport,
    violations: allViolations,
  };
}

async function runCli() {
  const args = process.argv.slice(2);
  const asJson = args.includes("--json");
  const strictNoLegacy = args.includes("--strict-no-legacy");
  const rootFlagIndex = args.indexOf("--root");
  const rootDir = rootFlagIndex >= 0 && args[rootFlagIndex + 1] ? args[rootFlagIndex + 1] : process.cwd();

  const report = await verifyServiceGraphDag({ rootDir, strictNoLegacy });
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else if (report.ok) {
    const fg = report.featureGraph;
    const fgSummary = fg
      ? `기능 그래프 ${fg.reachableCount}/${fg.nodeCount} 도달 가능(순환 ${fg.cycleCount}건, 고아 ${fg.orphanNodeIds.length}건)`
      : "기능 그래프 없음";
    console.log(
      `[verify-service-graph-dag] 통과 · 런타임 파일 ${report.scannedRuntimeFiles}개, 아키텍처 모듈 ${report.architectureModulesChecked}개, ${fgSummary}`,
    );
  } else {
    console.error(`[verify-service-graph-dag] 실패 · 위반 ${report.violations.length}건`);
    for (const item of report.violations) {
      console.error(`  - [${item.type}] ${item.detail}`);
    }
  }
  process.exitCode = report.ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  await runCli();
}
