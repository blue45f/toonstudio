import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const cli = fileURLToPath(new URL("./verify-web-release-transition.mjs", import.meta.url));
const privateMarker = "fixture-private-body-not-for-reporting";
const releaseSha = (version) => version.repeat(40);

function releaseFiles(version) {
  const entry = `assets/entry-${version}.js`;
  return new Map([
    ["/studio", `<!doctype html><html lang="ko"><script type="module" src="/${entry}"></script><main>작업실</main></html>`],
    ["/.vite/build-meta.json", JSON.stringify({ gitSha: releaseSha(version), buildId: version.repeat(12) })],
    ["/.vite/manifest.json", JSON.stringify({
      "index.html": { file: entry, isEntry: true, dynamicImports: ["src/lazy.ts"], css: [`assets/entry-${version}.css`] },
      "src/lazy.ts": { file: `assets/lazy-${version}.js`, isDynamicEntry: true },
    })],
    ["/sw.js", `const manifest = {buildId:"${version.repeat(12)}",criticalUrls:["/${entry}"]};`],
    [`/${entry}`, `export const build = "${version}";`],
    [`/assets/lazy-${version}.js`, `export const lazy = "${version}";`],
    [`/assets/entry-${version}.css`, "body { color: #123; }"],
  ]);
}

async function createFixture() {
  const directory = await mkdtemp(join(tmpdir(), "web-release-cli-"));
  const distDirectory = join(directory, "dist");
  const versions = { a: releaseFiles("a"), b: releaseFiles("b") };
  for (const [pathname, body] of versions.b) {
    const destination = join(distDirectory, pathname === "/studio" ? "index.html" : pathname.slice(1));
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, body);
  }
  const state = { version: "a", corruptOldLazy: false, missingHtml: false };
  const server = createServer((request, response) => {
    const pathname = new URL(request.url, "http://127.0.0.1").pathname;
    const current = versions[state.version];
    if ((state.corruptOldLazy && pathname === "/assets/lazy-a.js") || (state.missingHtml && pathname.startsWith("/assets/__toonstudio_missing-"))) {
      response.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" });
      response.end(`<!doctype html><main>${privateMarker}</main>`);
      return;
    }
    const secFetchMode = String(request.headers["sec-fetch-mode"] ?? "");
    const accept = String(request.headers.accept ?? "");
    const isSpaRoute = pathname === "/studio" || (!pathname.startsWith("/assets/") && !/\.[a-z]+$/u.test(pathname));
    // 실제 Cloudflare Worker static-navigation과 동일하게 sec-fetch-mode: cors + */*는 문서 폴백에서 거부한다.
    if (isSpaRoute && pathname !== "/" && secFetchMode === "cors" && !/text\/html/iu.test(accept)) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      response.end("Not Found");
      return;
    }
    let body = current.get(pathname);
    if (body === undefined && pathname.startsWith("/assets/")) body = versions.a.get(pathname);
    if (body === undefined && !pathname.startsWith("/assets/") && !/\.[a-z]+$/u.test(pathname)) body = current.get("/studio");
    if (body === undefined) {
      response.writeHead(404, { "content-type": "text/plain", "cache-control": "no-store" });
      response.end("missing");
      return;
    }
    const type = pathname.endsWith(".js") ? "application/javascript" : pathname.endsWith(".css") ? "text/css" : pathname.endsWith(".json") ? "application/json" : "text/html";
    response.writeHead(200, { "content-type": type, "cache-control": "no-cache", "cf-cache-status": "HIT" });
    response.end(body);
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  return {
    directory, distDirectory, state,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    snapshot: join(directory, "before.json"),
    report: join(directory, "evidence.json"),
    async close() { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await rm(directory, { recursive: true, force: true }); },
  };
}

function runCli(fixture, operation, extra = []) {
  const args = [cli, operation, "--base-url", fixture.baseUrl, "--report", fixture.report];
  if (operation !== "audit") args.push("--dist", fixture.distDirectory, "--sha", releaseSha("b"), "--snapshot", fixture.snapshot);
  args.push(...extra);
  return new Promise((resolve, reject) => {
    // 실제 자식 CLI와 HTTP 서버를 함께 실행한다. spawnSync는 부모의 서버 응답을 막는다.
    const child = spawn(process.execPath, args, { cwd: fixture.directory, env: {}, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("전환 검증 CLI가 제한 시간 안에 종료되지 않았습니다")); }, 15000);
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("close", (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
  });
}

test("실제 CLI는 다른 작업 디렉터리에서 A 캡처·구 청크 보존과 B 전환 성공 증거를 저장한다", async () => {
  const fixture = await createFixture();
  try {
    const capture = await runCli(fixture, "capture");
    assert.equal(capture.code, 0, capture.stderr);
    const snapshot = JSON.parse(await readFile(fixture.snapshot, "utf8"));
    const captureReport = JSON.parse(await readFile(fixture.report, "utf8"));
    assert.equal(snapshot.releaseSha, releaseSha("a"));
    assert.equal(snapshot.baseUrl, fixture.baseUrl);
    assert.ok(snapshot.files.some(({ path }) => path === "/assets/lazy-a.js"));
    assert.equal(captureReport.stagedAssetCount, 3);
    assert.equal(await readFile(join(fixture.distDirectory, "assets/lazy-a.js"), "utf8"), 'export const lazy = "a";');
    fixture.state.version = "b";
    const verification = await runCli(fixture, "verify");
    assert.equal(verification.code, 0, verification.stderr);
    const report = JSON.parse(await readFile(fixture.report, "utf8"));
    assert.equal(report.ok, true);
    assert.ok(report.checks.length > 0);
    assert.deepEqual(JSON.parse(await readFile(fixture.snapshot, "utf8")), snapshot, "사후 검증은 배포 전 증거를 덮어쓰지 않는다");
  } finally { await fixture.close(); }
});

test("구 청크 HTML 응답은 실제 CLI 종료 코드 1과 실패 파일로 전달된다", async () => {
  const fixture = await createFixture();
  try {
    assert.equal((await runCli(fixture, "capture")).code, 0);
    fixture.state.version = "b";
    fixture.state.corruptOldLazy = true;
    const result = await runCli(fixture, "verify");
    assert.equal(result.code, 1, result.stderr);
    assert.equal(result.signal, null);
    const reportText = await readFile(fixture.report, "utf8");
    const report = JSON.parse(reportText);
    assert.equal(report.ok, false);
    assert.ok(report.checks.some(({ path, ok }) => path === "/assets/lazy-a.js" && ok === false));
    assert.doesNotMatch(reportText + result.stdout + result.stderr, new RegExp(privateMarker, "u"));
  } finally { await fixture.close(); }
});

test("읽기 전용 audit는 dist 없이 운영 누락 자산의 HTML 오응답을 실패로 기록한다", async () => {
  const fixture = await createFixture();
  try {
    await rm(fixture.distDirectory, { recursive: true });
    fixture.state.missingHtml = true;
    const result = await runCli(fixture, "audit");
    assert.equal(result.code, 1, result.stderr);
    const reportText = await readFile(fixture.report, "utf8");
    const report = JSON.parse(reportText);
    assert.equal(report.ok, false);
    assert.ok(report.checks.some(({ ok }) => ok === false));
    assert.doesNotMatch(reportText + result.stdout + result.stderr, new RegExp(privateMarker, "u"));
  } finally { await fixture.close(); }
});

test("손상된 snapshot을 CLI가 성공으로 바꾸지 않고 실패 증거로 남긴다", async () => {
  const fixture = await createFixture();
  try {
    await writeFile(fixture.snapshot, "{broken-json");
    const result = await runCli(fixture, "verify");
    assert.equal(result.code, 1);
    const report = JSON.parse(await readFile(fixture.report, "utf8"));
    assert.equal(report.ok, false);
  } finally { await fixture.close(); }
});

test("캡처 뒤 같은 SHA의 로컬 lazy 바이트가 바뀌면 CLI가 재사용을 차단한다", async () => {
  const fixture = await createFixture();
  try {
    const capture = await runCli(fixture, "capture");
    assert.equal(capture.code, 0, capture.stderr);
    await writeFile(join(fixture.distDirectory, "assets/lazy-b.js"), "export const lazy = 'modified-after-capture';");
    fixture.state.version = "b";
    const result = await runCli(fixture, "verify");
    assert.equal(result.code, 1);
    const report = JSON.parse(await readFile(fixture.report, "utf8"));
    assert.equal(report.ok, false);
    assert.match(report.error, /산출물.*변경/u);
  } finally { await fixture.close(); }
});

test("이미 목표 빌드로 전환한 뒤 capture를 실행하면 배포 전 증거를 만들지 않는다", async () => {
  const fixture = await createFixture();
  try {
    fixture.state.version = "b";
    const result = await runCli(fixture, "capture");
    assert.equal(result.code, 1, "배포 후 B 관측을 A→B 전환의 이전 증거로 쓰면 안 된다");
    const report = JSON.parse(await readFile(fixture.report, "utf8"));
    assert.equal(report.ok, false);
    await assert.rejects(() => readFile(fixture.snapshot), { code: "ENOENT" });
  } finally { await fixture.close(); }
});

test("CLI --concurrency 옵션은 유효한 값을 전달하고 숫자가 아니면 실패한다", async () => {
  const fixture = await createFixture();
  try {
    assert.equal((await runCli(fixture, "capture", ["--concurrency", "4"])).code, 0);
    fixture.state.version = "b";
    assert.equal((await runCli(fixture, "verify", ["--concurrency", "4"])).code, 0);
    const bad = await runCli(fixture, "audit", ["--concurrency", "invalid"]);
    assert.equal(bad.code, 1);
    const report = JSON.parse(await readFile(fixture.report, "utf8"));
    assert.equal(report.ok, false);
    assert.match(report.error ?? "", /concurrency/u);
  } finally { await fixture.close(); }
});
