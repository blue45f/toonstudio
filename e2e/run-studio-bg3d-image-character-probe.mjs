import { createServer } from "node:http";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { chromium } from "playwright";

// 앱 빌드·public 복사·새 브라우저 설치 없이 실제 제품 shader와 이미지 경로만 검증한다.
const root = fileURLToPath(new URL("../", import.meta.url));
const native = process.env.STUDIO_BG3D_REQUIRE_NATIVE_GPU === "1";
const result = await build({
  root, configFile: false, publicDir: false, logLevel: "error", clearScreen: false,
  resolve: { alias: { "@": `${root}apps/web/src` } },
  define: { "process.env.NODE_ENV": '"production"' },
  build: { write: false, copyPublicDir: false, emptyOutDir: false, minify: false, target: "es2022",
    lib: { entry: `${root}e2e/fixtures/studio-bg3d-image-character-probe.ts`, name: "ToonStudioImageProbe", formats: ["iife"] },
  },
});
const outputs = Array.isArray(result) ? result : [result];
const chunks = outputs.flatMap(output => "output" in output ? output.output.filter(item => item.type === "chunk") : []);
const [script, ...extra] = chunks;
if (!script || extra.length) throw new Error("이미지 검증 JavaScript 번들이 하나가 아니에요.");
const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><title>이미지 캐릭터 GPU 검증</title>
<button id="run-probe" style="min-width:44px;min-height:44px">검증 실행</button><pre id="probe-report" role="status"></pre>
<script src="/probe.js"></script><script>
const button = document.getElementById("run-probe"), output = document.getElementById("probe-report");
button.onclick = async () => {
  button.disabled = true; output.dataset.complete = "false"; output.textContent = "검증 중";
  try { output.textContent = JSON.stringify({ ok: true, result: await ToonStudioImageProbe.runStudioBg3dImageCharacterProbe({ requireNativeGpu: ${native} }) }, null, 2); }
  catch (error) { output.textContent = JSON.stringify({ ok: false, error: String(error), stack: error instanceof Error ? error.stack : null }, null, 2); }
  finally { output.dataset.complete = "true"; button.disabled = false; }
}; button.click();
</script></html>`;
const server = createServer((request, response) => {
  response.setHeader("Cache-Control", "no-store");
  if (request.url === "/probe.js") { response.setHeader("Content-Type", "text/javascript; charset=utf-8"); response.end(script.code); }
  else if (request.url === "/") { response.setHeader("Content-Type", "text/html; charset=utf-8"); response.end(html); }
  else if (request.url === "/favicon.ico") { response.writeHead(204); response.end(); }
  else { response.writeHead(404); response.end(); }
});
await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
let browser;
const errors = [];
try {
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("로컬 검증 서버 주소가 없어요.");
  const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH, channel = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";
  browser = await chromium.launch({ headless: true,
    ...(executablePath ? { executablePath } : channel ? { channel } : {}),
    args: ["--no-sandbox", "--disable-dev-shm-usage", ...(native ? [] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])],
  });
  const page = await browser.newPage();
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto(`http://127.0.0.1:${address.port}/`, { waitUntil: "load" });
  await page.locator('#probe-report[data-complete="true"]').waitFor({ timeout: 60_000 });
  const report = { ...JSON.parse(await page.locator("#probe-report").innerText()), errors };
  if (process.env.STUDIO_BG3D_IMAGE_PROBE_REPORT) await writeFile(process.env.STUDIO_BG3D_IMAGE_PROBE_REPORT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (report.ok !== true || errors.length) process.exitCode = 1;
} finally {
  await browser?.close(); await new Promise(resolve => server.close(resolve));
}
