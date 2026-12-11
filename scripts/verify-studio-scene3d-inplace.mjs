import { verifyScene3dReview } from "./lib/scene3d-review-browser-proof.mjs";
import {
  mkdirSync,
  mkdtempSync,
  existsSync,
  realpathSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  createReadStream,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, extname } from "node:path";
import { decodePng } from "image-js";
import { chromium } from "playwright";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { REPO_ROOT, WEB_PUBLIC, WEB_VITE_ALIASES } from "./lib/repo-paths.mjs";
const output =
  process.env.TOONSPECTRUM_VERIFY_DIR ??
  mkdtempSync(join(tmpdir(), "scene3d-inplace-"));
mkdirSync(output, { recursive: true });
const operation = process.env.SCENE3D_INPLACE_OPERATION === "release" ? "release" : "lod";
const verifyReuse = process.env.SCENE3D_INPLACE_REUSE === "1";
const artifactName = operation === "release" ? "release-lod-2.glb" : "lod-2.glb";
const production = process.env.SCENE3D_SPECIALISTS_PRODUCTION_WORKER === "1";
const worker = production
  ? readdirSync(join(REPO_ROOT, "dist/assets")).find((name) =>
      /^specialist\.worker-.*\.js$/.test(name),
    )
  : null;
if (production && !worker)
  throw new Error("Build the production processing worker first.");
const csp = production
  ? readFileSync(join(REPO_ROOT, "dist/_headers"), "utf8")
      .split("\n")
      .find((line) => line.trim().startsWith("Content-Security-Policy:"))
      ?.split("Content-Security-Policy:")[1]
      ?.trim()
  : null;
if (production && !csp) throw new Error("Production CSP is missing.");
// 제품과 같은 릴리스의 해시 카탈로그를 서빙한다. 이전 고정 파일명은 제품 요청과 달라 404가 난다.
// 프로덕션 worker 모드에서는 아래 /assets/ 분기가 dist의 실제 카탈로그를 서빙한다.
const THEME_PACKS_PATH = JSON.parse(readFileSync(join(REPO_ROOT,
  "apps/web/src/domains/creator/bg3d/studio-bg3d-bundle-release.generated.json"), "utf8")).catalog.url;
const themePacksFile = join(WEB_PUBLIC, THEME_PACKS_PATH);
if (!production && !existsSync(themePacksFile))
  throw new Error(
    `번들 테마 팩 카탈로그가 체크아웃에 없습니다(희소 체크아웃에서 apps/web/public/assets 를 뺐다면 이 파일을 다시 넣어야 합니다): ${themePacksFile}`,
  );
const errors = [];
const warnings = [];
const server = await createServer({
  root: REPO_ROOT,
  configFile: false,
  envFile: false,
  publicDir: false,
  cacheDir: join(output, "vite-cache"),
  appType: "custom",
  logLevel: "error",
  resolve: { alias: [...WEB_VITE_ALIASES] },
  server: {
    host: "127.0.0.1",
    port: 0,
    fs: {
      allow: [REPO_ROOT, realpathSync(join(REPO_ROOT, "node_modules")), output],
    },
  },
  optimizeDeps: {
    noDiscovery: true,
    include: [
      "three",
      "react",
      "react-dom/client",
      "react/jsx-runtime",
      "zod",
      "@gltf-transform/core",
      "@gltf-transform/functions",
      "@gltf-transform/extensions",
      "meshoptimizer",
      "@sqlite.org/sqlite-wasm",
    ],
  },
  plugins: [
    react(),
    {
      name: "scene3d-inplace-verification",
      configureServer(vite) {
        vite.middlewares.use(async (req, res, next) => {
          const path = new URL(req.url ?? "/", "http://localhost").pathname;
          if (worker && path.startsWith("/assets/")) {
            const file = resolve(REPO_ROOT, "dist", "." + path);
            if (
              !file.startsWith(resolve(REPO_ROOT, "dist/assets") + "/") ||
              !existsSync(file)
            ) {
              res.statusCode = 404;
              res.end();
              return;
            }
            res.setHeader(
              "Content-Type",
              extname(file) === ".wasm"
                ? "application/wasm"
                : "application/javascript",
            );
            res.setHeader("Content-Security-Policy", csp);
            createReadStream(file).pipe(res);
            return;
          }
          if (path === THEME_PACKS_PATH) {
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(readFileSync(themePacksFile));
            return;
          }
          if (path !== "/__scene3d_inplace__") return next();
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(
            await vite.transformIndexHtml(
              req.url,
              '<!doctype html><html lang="ko"><head><link rel="icon" href="data:,"></head><body><script type="module" src="/apps/web/tools/browser-harnesses/studio-scene3d-inplace.tsx"></script></body></html>',
            ),
          );
        });
      },
    },
  ],
});
let browser;
let page;
try {
  await server.listen();
  const address = server.httpServer.address();
  if (!address || typeof address === "string")
    throw new Error("No verifier port.");
  browser = await chromium.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
    ],
  });
  page = await browser.newPage({ viewport: { width: 1000, height: 1100 } });
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error("PAGE", error.stack);
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
      console.error("BROWSER", message.text());
    } else if (message.type() === "warning") warnings.push(message.text());
  });
  page.on("requestfailed", (request) =>
    errors.push(`${request.url()}: ${request.failure()?.errorText}`),
  );
  await page.goto(
    `http://127.0.0.1:${address.port}/__scene3d_inplace__?operation=${operation}${worker ? "&worker=" + encodeURIComponent("/assets/" + worker) : ""}`,
    { waitUntil: "commit", timeout: 120000 },
  );
  const ready = async () => {
    await page.waitForFunction(
      () => Boolean(window.__scene3dInplace || window.__scene3dInplaceError),
      undefined,
      { timeout: 120000 },
    );
    const error = await page.evaluate(() => window.__scene3dInplaceError);
    if (error) throw new Error(error);
  };
  console.log("Waiting for the real OPFS editor fixture");
  await ready();
  await page
    .getByRole("button", { name: "선택 모델에서 원본 가져오기" })
    .click();
  if (operation === "release") {
    await page.locator("summary").filter({ hasText: "KTX2 텍스처·LOD 릴리스 생성" }).click();
    await page.getByRole("button", { name: "LOD+KTX2 릴리스 생성", exact: true }).click();
  } else await page.getByRole("button", { name: "LOD 3단계 생성" }).click();
  await page
    .getByRole("button", { name: `${artifactName} 선택 객체에 적용`, exact: true })
    .waitFor({ timeout: 120000 });
  // 다음 가공이나 LOD 선택이 현재 미리보기의 로더를 취소하기 전에 실제 첫 결과를 확인한다.
  const firstArtifact = operation === "release" ? "release-lod-0.glb" : "lod-0.glb";
  const expectedTextureRuntime = operation === "release" ? "ktx2-basis" : "standard";
  const firstPreview = page.locator(`canvas[data-review-ready="true"][data-review-artifact="${firstArtifact}"]`);
  const readFirstPreview = async (screenshot) => {
    const preview = await firstPreview.evaluate(
      (canvas) => ({
        artifact: canvas.dataset.reviewArtifact,
        textureRuntime: canvas.dataset.textureRuntime,
      }),
      undefined,
      { timeout: 60000 },
    );
    if (preview.textureRuntime !== expectedTextureRuntime)
      throw new Error(
        `${firstArtifact} 미리보기(${screenshot})의 텍스처 런타임이 다릅니다. 예상 ${expectedTextureRuntime}, 실제 ${preview.textureRuntime}.`,
      );
    // 준비 표시 뒤에도 첫 프레임을 기다린다. 화면 밖의 캔버스는 스크롤한 뒤 그려진다.
    await firstPreview.scrollIntoViewIfNeeded({ timeout: 60000 });
    const frame = firstPreview.and(page.locator("[data-review-frame-count]"));
    const png = await frame.screenshot({
      path: join(output, screenshot),
      scale: "css",
      timeout: 60000,
    });
    const { width, height, channels, data } = decodePng(png);
    const differsFrom = (pixel, background) =>
      [0, 1, 2].some((channel) =>
        Math.abs(data[pixel + channel] - data[background + channel]) > 8,
      );
    let renderedContentPixels = 0;
    // 중앙에 놓인 구형 모델을 같은 행의 양쪽 배경과 비교해 테두리와 빈 화면을 제외한다.
    for (let y = 40; y < height - 8; y++) {
      const row = y * width;
      const leftBackground = (row + 8) * channels;
      const rightBackground = (row + width - 9) * channels;
      for (let x = Math.ceil(width / 4); x < width * 0.75; x++) {
        const pixel = (row + x) * channels;
        if (differsFrom(pixel, leftBackground) && differsFrom(pixel, rightBackground))
          renderedContentPixels++;
      }
    }
    if (renderedContentPixels <= 500)
      throw new Error(
        `${firstArtifact} 미리보기(${screenshot})의 모델 픽셀이 부족합니다(${renderedContentPixels}px).`,
      );
    return { ...preview, renderedContentPixels, screenshot };
  };
  const initialPreviews = [await readFirstPreview("inplace-initial-preview.png")];
  let reusedBeforeApply = false;
  if (verifyReuse) {
    await page.getByRole("button", { name: operation === "release" ? "LOD+KTX2 릴리스 생성" : "LOD 3단계 생성", exact: true }).click();
    await page.getByText("검증된 가공 결과 재사용", { exact: false }).waitFor({ timeout: 120000 });
    await page.getByRole("button", { name: `${artifactName} 선택 객체에 적용`, exact: true }).waitFor({ timeout: 120000 });
    initialPreviews.push(await readFirstPreview("inplace-reused-initial-preview.png"));
    reusedBeforeApply = true;
  }
  await page.getByRole("button", { name: /^미리보기$|^Preview$/ }).nth(2).click();
  const previewCanvas = page.locator(`canvas[data-review-ready="true"][data-review-artifact="${artifactName}"]`);
  await previewCanvas.waitFor({ timeout: 60000 });
  const unchangedBeforeReview = await page.evaluate(() => window.__scene3dInplace.assertUnchanged());
  const comparison = await verifyScene3dReview(page, output, "inplace-comparison");
  const unchangedAfterReview = await page.evaluate(() => window.__scene3dInplace.assertUnchanged());
  await page
    .getByRole("button", { name: `${artifactName} 선택 객체에 적용`, exact: true })
    .click();
  await page.waitForFunction(() => document.body.innerText.includes("선택 객체에 적용했어요") || document.querySelector('[role="alert"]'), undefined, { timeout: 120000 });
  const alert = await page.locator('[role="alert"]').allTextContents();
  if (alert.length) throw new Error("In-place apply failed: " + alert.join("; "));
  // 적용 중 해제한 미리보기가 다시 로드된 뒤 페이지를 재열어 정상 WASM 요청을 취소하지 않는다.
  await previewCanvas.waitFor({ timeout: 60000 });
  const applied = await page.evaluate(() => window.__scene3dInplace.check());
  await page.screenshot({
    path: join(output, "inplace-applied.png"),
    fullPage: true,
  });
  await page.reload({ waitUntil: "commit", timeout: 120000 });
  await ready();
  const reopened = await page.evaluate(
    (serialized) => window.__scene3dInplace.reopen(serialized),
    applied.serialized,
  );
  await page.screenshot({
    path: join(output, "inplace-reopened.png"),
    fullPage: true,
  });
  const proof = {
    status: errors.length ? "failed" : "ok",
    browserVersion: browser.version(),
    builtProcessingWorker: worker,
    productionWorkerCspApplied: Boolean(csp),
    comparison,
    unchangedBeforeReview,
    unchangedAfterReview,
    reusedBeforeApply,
    initialPreviews,
    applied,
    reopened,
    errors,
    warnings,
  };
  writeFileSync(
    join(output, "summary.json"),
    JSON.stringify(proof, null, 2) + "\n",
  );
  console.log(JSON.stringify(proof, null, 2));
  process.exitCode = proof.status === "ok" ? 0 : 1;
} catch (error) {
  const stage = await page?.evaluate(() => window.__scene3dInplaceStage).catch(() => "page-unavailable");
  const failure = {
    stage,
    status: "failed",
    message: String(error),
    errors,
    warnings,
  };
  writeFileSync(join(output, "failure.json"), JSON.stringify(failure, null, 2));
  await page
    ?.screenshot({ path: join(output, "failure.png"), fullPage: true })
    .catch(() => {});
  console.error(error, failure);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await server.close();
}
