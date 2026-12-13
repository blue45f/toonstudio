import { localBg3dCatalogPlugin } from "./config/local-bg3d-catalog";
import { collectBuiltStudioOfflineDrawingUrls } from "./config/studio-offline-drawing-assets";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { build as viteBuild, createLogger, defineConfig, type Logger, type Plugin } from "vite";

import { createWebReactCompilerPlugin } from "./vite-react-compiler-filter";
import { compactBootstrapAssets } from "./config/compact-bootstrap-assets";
import { publicEntryHintsPlugin } from "./config/vite-public-entry-hints";
import { createWebCodeSplittingGroups } from "./config/vite-code-splitting";
import { pigmentLicenseBoundaryPlugin } from "./config/vite-pigment-license-boundary";
import { engineeringTalkCiTargetCount } from "./config/vite-engineering-talk-ci-target-count";
import { adminQualityEntryPlugin } from "./config/vite-admin-quality-entry";
import { studioFoleyImportHashPlugin, studioFoleyPreloads } from "./config/vite-studio-foley-preload";
import { studioHeaderWarmup } from "./config/vite-studio-header-warmup";
import { STUDIO_I18N_NAMESPACES } from "./src/shared/lib/i18n-asset-manifest";
import {
  STUDIO_SERVICE_WORKER_STATIC_CRITICAL_URLS,
  planStudioServiceWorkerPrecache,
  studioServiceWorkerBuildId,
  type StudioServiceWorkerManifest,
  type StudioViteManifest,
} from "./src/app/service-worker/studio-service-worker-precache-plan";
import {
  STUDIO_CROSS_ORIGIN_ISOLATION_HEADERS,
  STUDIO_CROSS_ORIGIN_ISOLATION_WORKER_HEADERS,
  isStudioCrossOriginIsolationDocumentRequest,
  isStudioCrossOriginIsolationWorkerRequest,
} from "./src/app/studio-cross-origin-isolation";

const webRoot = fileURLToPath(new URL("./", import.meta.url));
const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));
const nodeRequire = createRequire(import.meta.url);

const reactCompilerRuntimeInteropModule = path.resolve(webRoot, "config/react-compiler-runtime-interop.mjs");
import { createLocalApiProxyConfig } from "./config/vite-local-api-proxy";
const reactCompilerRuntimeCommonJsModule = nodeRequire.resolve("react/compiler-runtime");

const apiTarget = process.env.NEST_API_URL ?? "http://127.0.0.1:4001";
// 첫 화면의 스크립트·스타일과 대역폭을 다투는 청크. 번역은 ko/en 폴백으로 불러온다.
const ENTRY_PRELOAD_EXCLUSIONS = [
  "studio-konva-runtime",
  "StudioVrmPoser",
  "three.module",
  "three-vrm.module",
  "GLTFLoader",
  "lucide-studio-core-icons",
  "studio-marketplace-cc0-catalog",
  "i18n",
];
const INITIAL_ICON_MODULES = new Set([
  // Exact named exports already consumed by the application shell (manifest audit).
  "rows-3",
  "book-open",
  "cloud",
  "download",
  "palette",
  "brush",
  "shield-check",
  "flower-2",
  "layers",
  "history",
  "message-circle",
  "images",
  "layout-grid",
  "flame",
  "circle-check",
  "package-check",
  "monitor-up",
  "scan-search",
  "boxes",
  "box",

  // Already in the app static closure: group leaf icons without loading new features.
  "calendar-days",
  "chart-column",
  "compass",
  "gamepad-2",
  "house",
  "library",
  "lightbulb",
  "message-square-quote",
  "moon",
  "settings",
  "store",
  "trending-up",
  "user-round-pen",
  "badge-check",
  "bell-ring",
  "circle-exclamation-point",
  "cloud-upload",
  "file-check-corner",
  "laptop",
  "map",
  "refresh-cw",
  "rotate-ccw-clock",
  "wifi-off",
  "x",
  "user-round",
  "workflow",

  "chevron-left",
  "chevron-right",
  "pause",
  "play",
  "sparkles",
  "star",
]);
const STUDIO_WORKSPACE_ICON_MODULES = new Set([
  // Already-static Studio icon leaves (production manifest audited 2026-09-13).
  // Share the core request/compression dictionary; no lazy-only icon is admitted.
  "activity",
  "aperture",
  "arrow-down",
  "arrow-down-to-line",
  "arrow-left",
  // 2026-10-15: 색상 교체 우물·협업 메뉴 등 정적 Studio 표면이 쓰는 잎 아이콘. 허용 목록에 없어서
  // 청크 하나(250B)를 따로 내려받았다 — 번들 기준선 복구에서 요청 수만 줄인다.
  "arrow-left-right",
  "arrow-right",
  "arrow-up",
  "ban",
  "book-marked",
  "box",
  "boxes",
  "bring-to-front",
  "bug",
  "camera",
  "circle-question-mark",
  "cloud-off",
  "combine",
  "contrast",
  "crop",
  "crosshair",
  "database",
  "ellipsis",
  "file-plus-corner",
  "file-text",
  "file-up",
  "files",
  "flip-vertical-2",
  "focus",
  "gauge",
  "info",
  "keyboard",
  "languages",
  "layers-2",
  "library-big",
  "life-buoy",
  "list-checks",
  "messages-square",
  "monitor-smartphone",
  "monitor-up",
  "package",
  "package-check",
  "panel-left-close",
  "panels-top-left",
  "person-standing",
  "pin",
  "presentation",
  "printer",
  "rotate-cw",
  "save",
  "scale",
  "scaling",
  "scan",
  "scan-search",
  "scan-text",
  "scroll-text",
  "search-x",
  "shield-alert",
  "shrink",
  "square-chart-gantt",
  "square-dashed",
  "square-play",
  "sticky-note",
  "tv",
  "users",
  "waves-horizontal",
  "zap",
]);
const KNOWN_BROWSER_EXTERNALIZATION_MODULES = [
  /node_modules\/.pnpm\/(?:ag-psd|@techstark\+opencv-js|canvaskit-wasm|opencascade\.js|@gltf-transform\+core|manifold-3d|rhino3dm|ktx2-encoder|@sparkjsdev\+spark)@/,
  /packages\/studio-brush-platform\/src\/libmypaint\/mypaint-wasm\.mjs$/,
];

function createStudioBuildLogger(): Logger {
  const logger = createLogger();
  const originalWarn = logger.warn.bind(logger);
  logger.warn = (message, options) => {
    if (
      typeof message === "string" &&
      message.includes("has been externalized for browser compatibility") &&
      KNOWN_BROWSER_EXTERNALIZATION_MODULES.some((pattern) => pattern.test(message))
    ) {
      return;
    }
    originalWarn(message, options);
  };
  return logger;
}

const STUDIO_CORE_ICON_MODULES = new Set([
  // These leaves already ship synchronously with the Studio editor.
  "external-link",
  "link-2",
  "radio",
  "file-archive",
  "grip-vertical",
  "triangle",
  "settings-2",

  "a-large-small",
  "align-justify",
  "arrow-up-to-line",
  "asterisk",
  "blend",
  "bookmark",
  "book-open",
  "brush",
  "check",
  "chevron-down",
  "chevron-left",
  "chevron-right",
  "chevron-up",
  "circle",
  "circle-check",
  "circle-dashed",
  "circle-dot",
  "circle-ellipsis",
  "clipboard-check",
  "cloud",
  "cloud-fog",
  "command",
  "copy",
  "credit-card",
  "download",
  "droplets",
  "eye",
  "eye-off",
  "eraser",
  "feather",
  "fence",
  "film",
  "flame",
  "flip-horizontal-2",
  "flower-2",
  "footprints",
  "gem",
  "grid-2x2",
  "grid-3x3",
  "grip",
  "hand",
  "heart",
  "highlighter",
  "history",
  "image",
  "image-plus",
  "images",
  "layers",
  "layers-3",
  "layout-grid",
  "layout-template",
  "leaf",
  "loader-circle",
  "lock",
  "lock-open",
  "maximize-2",
  "message-circle",
  "message-square",
  "minus",
  "minimize-2",
  "mouse-pointer-2",
  "move",
  "paint-bucket",
  "paint-roller",
  "paintbrush",
  "palette",
  "pen",
  "pen-line",
  "pen-tool",
  "pencil",
  "pipette",
  "plus",
  "redo-2",
  "rectangle-horizontal",
  "rectangle-vertical",
  "rows-3",
  "rotate-ccw",
  "scan-line",
  "scissors",
  "send",
  "shapes",
  "shield-check",
  "sliders-horizontal",
  "smartphone",
  "smile",
  "spline",
  "spray-can",
  "square",
  "star",
  "stamp",
  "sun",
  "trees",
  "trash-2",
  "type",
  "undo-2",
  "upload",
  "users-round",
  "video",
  "waves",
  "wand-sparkles",
  "wheat",
  "wind",
]);

function iconModuleName(id: string) {
  if (!id.includes("lucide-react") || !id.includes("/icons/")) return null;
  const fileName = id.slice(id.lastIndexOf("/") + 1);
  const match = fileName.match(/^(.+?)\.(?:[cm]?[jt]s)$/);
  return match ? match[1] : null;
}

function isInitialIconModule(id: string) {
  const moduleName = iconModuleName(id);
  return Boolean(moduleName && INITIAL_ICON_MODULES.has(moduleName));
}

function isStudioWorkspaceIconModule(id: string) {
  const moduleName = iconModuleName(id);
  return Boolean(moduleName && STUDIO_WORKSPACE_ICON_MODULES.has(moduleName));
}

function isStudioCoreIconModule(id: string) {
  const moduleName = iconModuleName(id);
  return Boolean(moduleName && STUDIO_CORE_ICON_MODULES.has(moduleName));
}

/**
 * Folder-move leftovers sometimes leave production specifiers pointing at `*.test.ts`.
 * Resolve the sibling implementation when one exists so the studio bundle never binds
 * runtime exports (e.g. STUDIO_RASTER_CRDT_VERSION) from a test module.
 */
/**
 * three r187 renamed `transformedNormalView` -> `normalView` in `three/tsl` while
 * `@pixiv/three-vrm@3.5.5` MToon nodes still import `transformedNormalView`.
 * Rewriting in-place avoids emitting a virtual wrapper chunk that would split
 * `studio-bg3d-three-webgpu-entry`'s single-owner closure in `check-studio-bundle`.
 */
function threeTslVrmCompatPlugin(): Plugin {
  return {
    name: "toonstudio-three-tsl-vrm-compat",
    enforce: "pre",
    transform(code, id) {
      if (!id.includes("three-vrm") || !code.includes("transformedNormalView")) {
        return null;
      }
      return {
        code: code.replaceAll(/\btransformedNormalView\b/g, "normalView"),
        map: null,
      };
    },
  };
}

function preferImplementationOverTestModulePlugin(): Plugin {
  return {
    name: "toonstudio-prefer-implementation-over-test-module",
    apply: "serve",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (process.env.VITEST || !importer) return null;
      if (!source.includes(".test.")) return null;
      if (/\.test\.tsx?(?:\?|$)/.test(importer)) return null;
      if (!/\.test\.tsx?(?:\?|$)/.test(source)) return null;
      const rewritten = source.replace(/\.test\.(tsx?)(?=\?|$)/, ".$1");
      return this.resolve(rewritten, importer, { ...options, skipSelf: true });
    },
  };
}

function studioCrossOriginIsolationPlugin(): Plugin {
  const applyHeaders = (
    request: {
      readonly url?: string;
      readonly method?: string;
      readonly headers: {
        readonly accept?: string;
        readonly "sec-fetch-dest"?: string;
      };
    },
    response: { setHeader(name: string, value: string): void },
  ) => {
    // The Service Worker script itself. `credentialless` matches the Studio
    // document's embedder policy: a worker may only control a client whose COEP
    // it is compatible with, and a non-isolated public page accepts it too.
    // `no-cache` keeps the field-recovery window short if a bad worker ships.
    if ((request.url ?? "").split("?")[0] === "/sw.js") {
      response.setHeader("Cache-Control", "no-cache");
      response.setHeader("Service-Worker-Allowed", "/");
      response.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
    }
    if (isStudioCrossOriginIsolationWorkerRequest({
      url: request.url,
      method: request.method,
      accept: request.headers.accept,
      secFetchDest: request.headers["sec-fetch-dest"],
    })) {
      for (const [name, value] of Object.entries(
        STUDIO_CROSS_ORIGIN_ISOLATION_WORKER_HEADERS,
      )) {
        response.setHeader(name, value);
      }
    }
    if (
      !isStudioCrossOriginIsolationDocumentRequest({
        url: request.url,
        method: request.method,
        accept: request.headers.accept,
        secFetchDest: request.headers["sec-fetch-dest"],
      })
    ) {
      return;
    }
    for (const [name, value] of Object.entries(STUDIO_CROSS_ORIGIN_ISOLATION_HEADERS)) {
      response.setHeader(name, value);
    }
  };

  return {
    name: "toonstudio-studio-cross-origin-isolation",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        applyHeaders(request, response);
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((request, response, next) => {
        applyHeaders(request, response);
        next();
      });
    },
  };
}

/**
 * Same-origin URLs the Studio route *blocks* on but that are not part of any JS
 * module graph: `AppRouter` `Promise.all`s these two dictionaries with the route
 * chunk, so the route cannot commit until they resolve.
 */

const STUDIO_SERVICE_WORKER_WARM_URLS = STUDIO_I18N_NAMESPACES.flatMap((namespace) =>
  ["ko", "en"].map((locale) => `/i18n/studio/${namespace}/${locale}.json`),
);

/**
 * Compiles `src/app/service-worker/studio-service-worker-entry.ts` into
 * `dist/sw.js`, injecting a precache manifest derived from the app build.
 *
 * A nested `vite.build()` (rather than an extra Rollup entry) is what keeps the
 * worker out of `dist/.vite/manifest.json`. `scripts/check-studio-bundle.mjs`
 * reads that manifest to police the eager module graph, so emitting the worker
 * as an app chunk would put a precache list on the studio bundle ratchet.
 */
function studioServiceWorkerPlugin(): Plugin {
  let root = process.cwd();
  let outDir = path.resolve(root, "dist");

  return {
    name: "toonstudio-service-worker",
    apply: "build",
    configResolved(config) {
      root = config.root;
      outDir = path.resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const manifestPath = path.join(outDir, ".vite", "manifest.json");
      // Only the app build emits a manifest; any nested/library build skips.
      if (!existsSync(manifestPath)) return;

      await compactBootstrapAssets(outDir);

      const manifest = JSON.parse(
        readFileSync(manifestPath, "utf8"),
      ) as StudioViteManifest;
      const outputPath = (url: string): string =>
        path.join(outDir, url.replace(/^\/+/u, ""));
      const sizeOf = (url: string): number | null => {
        try {
          return statSync(outputPath(url)).size;
        } catch {
          return null;
        }
      };
      const fingerprintOf = (url: string): string | null => {
        try {
          return createHash("sha256")
            .update(readFileSync(outputPath(url)))
            .digest("hex");
        } catch {
          return null;
        }
      };

      const plan = planStudioServiceWorkerPrecache({
        manifest,
        appEntryKey: "index.html",
        warmUrls: STUDIO_SERVICE_WORKER_WARM_URLS,
        staticCriticalUrls: STUDIO_SERVICE_WORKER_STATIC_CRITICAL_URLS,
        sizeOf,
        fingerprintOf,
      });
      for (const warning of plan.warnings) this.warn(warning);
      if (plan.violations.length > 0) {
        // Failing the build is the point: a precache that quietly grew into the
        // lazy graph would ship megabytes to every first-time visitor.
        throw new Error(
          `service worker precache plan rejected:\n  ${plan.violations.join("\n  ")}`,
        );
      }

      const offlineUrls = collectBuiltStudioOfflineDrawingUrls(manifest, outDir);
      const offlineBytes = offlineUrls.reduce((total, url) => total + (sizeOf(url) ?? 0), 0);
      if (offlineUrls.length > 1024 || offlineBytes > 32 * 1024 * 1024) {
        throw new Error("Offline drawing pack exceeds budget");
      }
      const swManifest: StudioServiceWorkerManifest = {
        buildId: studioServiceWorkerBuildId(plan, (value) =>
          createHash("sha256").update(value + offlineUrls.join("\n")).digest("hex"),
        ),
        shellUrls: plan.shellUrls,
        criticalUrls: plan.criticalUrls,
        warmUrls: plan.warmUrls,
        offlineUrls,
      };

      await viteBuild({
        configFile: false,
        envDir: false,
        root,
        logLevel: "warn",
        define: {
          __STUDIO_SERVICE_WORKER_MANIFEST__: JSON.stringify(swManifest),
        },
        build: {
          outDir,
          emptyOutDir: false,
          copyPublicDir: false,
          manifest: false,
          sourcemap: false,
          reportCompressedSize: false,
          // `iife`, not `module`: classic worker registration is the only shape
          // every supported browser accepts today.
          lib: {
            entry: path.resolve(
              root,
              "src/app/service-worker/studio-service-worker-entry.ts",
            ),
            formats: ["iife"],
            name: "toonstudioServiceWorker",
            fileName: () => "sw.js",
          },
        },
      });

      const gitHeadResult = spawnSync("git", ["rev-parse", "HEAD"], {
        cwd: repositoryRoot,
        encoding: "utf8",
      });
      const rawGitSha =
        gitHeadResult.status === 0 ? gitHeadResult.stdout.trim() : "";
      const buildGitSha = /^[0-9a-f]{40}$/u.test(rawGitSha) ? rawGitSha : null;
      writeFileSync(
        path.join(outDir, ".vite", "build-meta.json"),
        `${JSON.stringify(
          {
            gitSha: buildGitSha,
            buildId: swManifest.buildId,
          },
          null,
          2,
        )}\n`,
        "utf8",
      );

      this.warn(
        `service worker ${swManifest.buildId}: `
        + `${plan.criticalUrls.length} critical precache URLs (${plan.criticalBytes} B), `
        + `${plan.warmUrls.length} warm URLs (${plan.warmBytes} B)`,
      );
    },
  };
}

function viteServeCacheConfig(command: string): { cacheDir?: string } {
  const configuredCacheDir = process.env.TOONSPECTRUM_VITE_CACHE_DIR?.trim();
  return command === "serve" && configuredCacheDir
    ? { cacheDir: path.resolve(repositoryRoot, configuredCacheDir) }
    : {};
}

function debugStudioMicroChunkPlugin(): Plugin | null {
  if (process.env.TOONSPECTRUM_DEBUG_MICRO_CHUNK !== "1") return null;
  return {
    name: "debug-studio-micro-chunk",
    generateBundle(_options, bundle) {
      const target = Object.values(bundle).find(
        (entry) => entry.type === "chunk" && entry.name === "studio-core-micro-contracts",
      );
      if (!target || target.type !== "chunk") return;
      writeFileSync(
        path.resolve(repositoryRoot, ".qa/studio-core-micro-modules.json"),
        `${JSON.stringify(Object.keys(target.modules).sort(), null, 2)}\n`,
      );
    },
  };
}

/**
 * Opt-in bundle composition report (library scout REPORT §3.2): the numeric
 * bundle ratchet in `scripts/check-studio-bundle.mjs` says *how much* shipped;
 * this treemap says *what* shipped, as the evidence base for chunk-split work.
 * Only `BUNDLE_VISUALIZER=1` (see the `bundle:visualize` script) adds the
 * plugin, so a normal build's plugin list — and therefore its emitted
 * chunks — is unchanged. The report is written with the plugin's own file
 * writer (`emitFile` stays off) into the ignored `.qa/` directory, never into
 * `dist/`, so it cannot be deployed or served. `open: false` keeps CI and
 * headless runs from trying to launch a browser.
 *
 * The plugin is loaded with a dynamic `import()`, never a static import:
 * `rollup-plugin-visualizer` is ESM-only (its exports map has no `require`
 * condition) while this config is bundled as CommonJS (the root
 * package.json has no `"type": "module"`), so a static import — or a
 * `createRequire` call — fails config loading for *every* build, including
 * the ones that never enable the report. Vite resolves promised plugins
 * before the build starts, so the async load changes nothing else.
 */
function bundleVisualizerPlugin(): Promise<Plugin> | null {
  if (process.env.BUNDLE_VISUALIZER !== "1") return null;
  return import("rollup-plugin-visualizer").then(({ visualizer }) =>
    visualizer({
      filename: path.resolve(repositoryRoot, ".qa/bundle-visualizer.html"),
      title: "ToonStudio bundle visualizer",
      template: "treemap",
      gzipSize: true,
      brotliSize: true,
      open: false,
    }),
  );
}

export default defineConfig(({ command, mode, isPreview }) => ({
  ...(command === "build" ? { customLogger: createStudioBuildLogger() } : {}),
  ...viteServeCacheConfig(command),
  plugins: [
    localBg3dCatalogPlugin({ command, mode, isPreview }, process.env.TOONSTUDIO_LOCAL_SCENE_CATALOG, repositoryRoot),
    pigmentLicenseBoundaryPlugin(),
    studioFoleyImportHashPlugin(),
    threeTslVrmCompatPlugin(),
    preferImplementationOverTestModulePlugin(),
    studioCrossOriginIsolationPlugin(),
    publicEntryHintsPlugin(),
    studioServiceWorkerPlugin(),
    adminQualityEntryPlugin({ repositoryRoot }),
    engineeringTalkCiTargetCount(repositoryRoot),
    react(),
    createWebReactCompilerPlugin(),
    // Last on purpose: the visualizer must observe the final bundle.
    bundleVisualizerPlugin(),
  ],
  // 정적 카탈로그 모드에선 lib/server/* (예: live.ts) 가 브라우저 번들로 끌려오며
  // 모듈 로드 시점에 process.env.* 를 읽어 "process is not defined" 백스크린을 유발한다.
  // 브라우저엔 서버 env 가 없으므로 빈 객체로 치환해 서버 기본값으로 폴백시키고,
  // 라이브러리가 참조하는 NODE_ENV 만 보존한다. (NestJS api 는 별도 빌드라 실 env 유지)
  define: {
    "process.env": JSON.stringify({
      NODE_ENV: mode === "production" ? "production" : "development",
    }),
  },
  // Public VITE_* configuration is documented and stored at the repository root.
  // Without an explicit envDir, Vite follows `root` (apps/web) and silently drops
  // production-only values such as the Kakao JavaScript sharing key.
  envDir: repositoryRoot,
  root: webRoot,
  publicDir: path.resolve(webRoot, "public"),
  resolve: {
    alias: {
      "@": path.resolve(webRoot, "src"),
      "@toonstudio/core/creator-role": path.resolve(repositoryRoot, "packages/core/src/creator-role.ts"),
      ...(command === "serve"
        ? {
            // Vite 8.0.16 skips CommonJS named-import interop when React Compiler injects
            // react/compiler-runtime into an optimized dependency. Keep this dev-only shim
            // until Vite >=8.2.0 (vitejs/vite#23029) is the repository's locked version.
            "react/compiler-runtime": reactCompilerRuntimeInteropModule,
            "@toonstudio/react-compiler-runtime-cjs": reactCompilerRuntimeCommonJsModule,
          }
        : {}),
    },
    // Workspace hooks and their auto-installed peers must share the app renderer's dispatcher.
    // remotion도 단일 인스턴스여야 한다: 피어 조합이 갈린 복사본이 둘 번들되면 <Player>가
    // 제공하는 재생 컨텍스트를 워크스페이스 필름 패키지의 훅이 찾지 못해 재생 즉시 렌더
    // 오류(errorFallback)가 나고, 컴포지션 안의 오디오까지 함께 사라진다.
    dedupe: ["react", "react-dom", "remotion", "@remotion/player"],
  },
  // Industrial OCCT: allow Vite to emit wasm asset URLs for browser fetch/locateFile.
  // The .onnx entry covers the bundled U-2-Netp foreground model asset.
  assetsInclude: ["**/*.wasm", "**/*.onnx"],
  // Studio workers use route- and engine-level dynamic imports. Vite defaults workers to IIFE,
  // but Rolldown cannot code-split an IIFE bundle; emit native module workers so their lazy graph
  // remains valid instead of failing the production build with INVALID_OPTION.
  worker: {
    format: "es",
    plugins: () => [pigmentLicenseBoundaryPlugin("worker"), threeTslVrmCompatPlugin()],
  },
  optimizeDeps: {
    // 일반 개발은 이미지 설명 SDK 재탐색을 막고, 자동 탐색을 끈 검증은 편집기 의존성만 미리 변환한다.
    ...(process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS === "1"
      ? {
          noDiscovery: true,
          include: [
            "react",
            "react-dom",
            "react-dom/client",
            "react/jsx-runtime",
            "react/jsx-dev-runtime",
            // React Router's browser entry pulls in its CommonJS cookie helper.
            "react-router-dom",
            // 아이콘 배럴의 수천 개 개별 요청이 검증 화면 진입을 지연하지 않게 한다.
            "lucide-react",
            // QRCode's browser entry is CommonJS; prebundle it for the manuscript acceptance harness.
            "qrcode",
            // 자동 탐색을 끈 원고 검증에서도 Spectral의 CommonJS 진입점을 브라우저 모듈로 변환한다.
            "spectral.js",
            // Konva의 도형 등록은 원래 단일 모듈에 두고, 그 하위 CommonJS 의존성만 변환한다.
            "react-konva > react-reconciler",
            "react-konva > react-reconciler/constants.js",
            "react-konva > scheduler",
            // 원고의 3D 편집기를 처음 열 때 Fiber의 상태 선택기와 스케줄러도 ESM으로 제공한다.
            "@react-three/fiber > zustand > use-sync-external-store/shim/with-selector.js",
            "@react-three/fiber > scheduler",
            // 장면 도우미가 쓰는 Drei의 CommonJS 진입점은 Fiber의 의존성과 별도다.
            "@react-three/drei > stats.js",
            "@react-three/drei > zustand > use-sync-external-store/shim/with-selector.js",
            // 접속 모듈이 조용히 초기화 실패하지 않도록 Socket.IO 개발 경로의 CommonJS logger도 변환한다.
            "socket.io-client > debug",
            // 내보내기 엔진이 초기화 누락으로 호환 렌더러에 조용히 우회하지 않도록 한다.
            "canvaskit-wasm",
            // 모델·출력 패널의 PSD 모듈도 자동 탐색 없이 CommonJS를 ESM으로 변환한다.
            "ag-psd",
          ],
        }
      : { include: ["@anthropic-ai/sdk/helpers/zod"] }),
    // SQLite locates its WASM beside the ESM entry; prebundling loses that asset URL.
    exclude: ["opencascade.js", "@sqlite.org/sqlite-wasm"],
  },
  build: {
    outDir: path.resolve(repositoryRoot, "dist"),
    // The workspace output lives outside apps/web; discard obsolete hashed bundles each build.
    emptyOutDir: true,
    // CI reads this graph to enforce the mobile Studio's initial-JS budgets and lazy-only engines.
    manifest: true,
    modulePreload: {
      resolveDependencies(filename, deps, context) {
        if (context.hostType === "js") return studioFoleyPreloads(filename, deps);
        return deps.filter((dep) => !ENTRY_PRELOAD_EXCLUSIONS.some((chunkName) => dep.includes(chunkName)));
      },
    },
    rolldownOptions: {
      // Inline immutable imported values beyond conditionals to reduce the compressed graph
      // without changing chunk ownership, lazy boundaries or property side-effect assumptions.
      optimization: { inlineConst: { mode: "all" } },
      output: {
        codeSplitting: {
          groups: createWebCodeSplittingGroups({ isInitialIconModule, isStudioCoreIconModule, isStudioWorkspaceIconModule }),
        },
      },
    },
  },
  server: {
    port: 5173,
    warmup: studioHeaderWarmup(process.env.TOONSTUDIO_VITE_STUDIO_HEADER_WARMUP),
    // 감사 산출물과 임시 검증 DB의 쓰기는 앱 소스 HMR 대상이 아니다. 로컬/VM E2E 와처 한도 회피용 opt-in 비활성화도 지원한다.
    watch: process.env.TOONSTUDIO_VITE_DISABLE_WATCH === "1" ? null : {
      ignored: ["**/.qa/**"],
    },
    proxy: createLocalApiProxyConfig(apiTarget),
  },
  preview: {
    port: 4173,
    proxy: createLocalApiProxyConfig(apiTarget),
  },
}));
