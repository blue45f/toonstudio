import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { getNativeBundleReleaseCompletionBinding, loadNativeBundleRelease, LUMA_NATIVE_COMPOSITE_CONFIG_PATH, prepareNativeBundleReleaseCompletion } from "../scripts/lib/creator-bundle-native-release.mjs";
import { BG3D_COMPONENT_UI_ROUTE, readBg3dComponentUiProfile } from "./helpers/studio-bg3d-component-ui-contract.mjs";
import { runStudioBg3dComponentUi } from "./run-studio-bg3d-component-ui.mjs";

const ownRoot = fileURLToPath(new URL("../", import.meta.url));
const sourceRoot = path.resolve(process.env.STUDIO_BG3D_UI_SOURCE_ROOT ?? ownRoot);
const baseUrl = new URL(process.env.STUDIO_BG3D_UI_URL ?? "http://127.0.0.1:5261");
const qualityProfile = readBg3dComponentUiProfile(process.env.STUDIO_BG3D_COMPONENT_UI_PROFILE);
if (baseUrl.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(baseUrl.hostname)
    || baseUrl.username || baseUrl.password) throw new Error("보조 검증은 로컬 HTTP 서버에서만 실행해요.");
if (process.env.STUDIO_BG3D_UI_AUTH && process.env.STUDIO_BG3D_UI_AUTH !== "guest") {
  throw new Error("컴포넌트 보조 검증은 실제 게스트 경로만 사용해요.");
}
process.env.STUDIO_BG3D_UI_AUTH = "guest";
process.env.TOONSPECTRUM_VITE_DISABLE_OPTIMIZE_DEPS ??= "1";
process.env.TOONSTUDIO_VITE_DISABLE_WATCH ??= "1";
process.env.TOONSTUDIO_VITE_STUDIO_HEADER_WARMUP = "0";
process.env.VITE_STUDIO_LIVE_ORIGIN = "";
process.env.VITE_STUDIO_REALTIME_ORIGIN = "";
process.env.VITE_STUDIO_LIVE_DEV_PROXY_ENABLED = "false";

// 파일을 제품 소스에 쓰지 않고 동일 client compiler·alias·CSS·worker 처리를 받는 진입점만 제공한다.
const entryUrl = "/src/__studio-bg3d-component-ui.tsx";
const entryId = path.join(sourceRoot, "apps/web/src/__studio-bg3d-component-ui.tsx");
const fixture = path.join(ownRoot, "e2e/fixtures/studio-bg3d-component-ui.tsx");
const release = loadNativeBundleRelease({
  repoRoot: sourceRoot,
  webPublic: path.join(sourceRoot, "apps/web/public"),
  compositeConfigPath: LUMA_NATIVE_COMPOSITE_CONFIG_PATH,
});
const completion = getNativeBundleReleaseCompletionBinding(release.descriptor);
const usedNonces = new Set();
const html = `<!doctype html><html lang="ko"><head><meta charset="UTF-8"><meta name="color-scheme" content="dark light">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover"><meta name="text-scale" content="scale">
<title>배경 편집기 컴포넌트 보조 검증</title><script src="/bootstrap-compat.js"></script><script src="/bootstrap-theme.js"></script>
</head><body><div id="root"></div><script type="module" src="${entryUrl}"></script></body></html>`;
const fixturePlugin = {
  name: "studio-bg3d-component-ui-fixture",
  resolveId(id) { return id === entryUrl || id === entryId ? entryId : undefined; },
  load(id) { return id === entryId ? readFile(fixture, "utf8") : undefined; },
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const url = new URL(request.url ?? "/", baseUrl);
      if (url.pathname === completion.url) {
        // 같은 출시 인덱스의 검증된 원문을 루프백 테스트 서버에서만 공급한다.
        try {
          const { body } = prepareNativeBundleReleaseCompletion(release, {
            requestTarget: request.url, method: request.method, usedNonces,
          });
          response.writeHead(200, { "Content-Type": "application/json", "Content-Length": body.length, "Cache-Control": "no-store" });
          response.end(body);
        } catch (error) {
          next(error);
        }
        return;
      }
      if (url.pathname !== BG3D_COMPONENT_UI_ROUTE) return next();
      if (request.method !== "GET" && request.method !== "HEAD") { response.statusCode = 405; response.end(); return; }
      void server.transformIndexHtml(request.url ?? BG3D_COMPONENT_UI_ROUTE, html).then(transformed => {
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end(request.method === "HEAD" ? undefined : transformed);
      }).catch(next);
    });
  },
};
const server = await createServer({
  configFile: path.join(sourceRoot, "apps/web/vite.config.ts"), clearScreen: false, appType: "custom",
  plugins: [fixturePlugin],
  server: { host: "127.0.0.1", port: Number(baseUrl.port || "80"), strictPort: true, preTransformRequests: false },
});
try {
  await server.listen();
  const configuration = {
    configFile: server.config.configFile,
    preTransformRequests: server.config.server.preTransformRequests,
    clientPreTransformRequests: server.environments.client.config.dev.preTransformRequests,
    plugins: server.config.plugins.map(plugin => plugin.name),
    projectReactCompiler: server.config.plugins.some(plugin => plugin.name === "@rolldown/plugin-babel"),
    publicDir: server.config.publicDir,
    entryUrl,
    localReleaseIndex: completion,
    qualityProfile,
  };
  console.log("로컬 컴포넌트 보조 검증 서버 준비:", JSON.stringify(configuration));
  const report = await runStudioBg3dComponentUi({ sourceRoot, baseUrl, configuration, qualityProfile });
  if (!report.componentUiComplete) process.exitCode = 1;
} finally {
  await server.close();
  console.log("로컬 컴포넌트 보조 검증 서버를 종료했어요.");
}
