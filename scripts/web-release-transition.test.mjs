import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  DEFAULT_BUILD_META_RETRY_DELAYS_MS,
  DEFAULT_STALE_BUILD_META_RETRY_DELAYS_MS,
  DEFAULT_CONCURRENCY,
  auditLiveRelease,
  buildLocalRelease,
  captureLiveRelease,
  stageRetainedWebAssets,
  verifyWebReleaseTransition,
} from "./lib/web-release-transition.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const schema = "toonstudio.web-release-transition.v1";
const privateMarker = "fixture-response-body-must-not-enter-evidence";
const shaFor = (version) => version.repeat(40);
const buildFor = (version) => version.repeat(12);
const digest = (body) => createHash("sha256").update(body).digest("hex");

function releaseFiles(version) {
  const entry = `assets/entry-${version}.js`;
  const shared = `assets/shared-${version}.js`;
  const lazy = `assets/lazy-${version}.js`;
  const nested = `assets/nested-${version}.js`;
  const manifest = {
    "index.html": { file: entry, isEntry: true, imports: ["_shared.js"], dynamicImports: ["src/lazy.ts"], css: [`assets/entry-${version}.css`] },
    "_shared.js": { file: shared },
    "src/lazy.ts": { file: lazy, isDynamicEntry: true, imports: ["_shared.js"], dynamicImports: ["src/nested.ts"], css: [`assets/lazy-${version}.css`] },
    "src/nested.ts": { file: nested, isDynamicEntry: true },
  };
  return new Map([
    ["/studio", `<!doctype html><html lang="ko"><main>배포 ${version}</main><script type="module" src="/${entry}"></script></html>`],
    ["/.vite/manifest.json", JSON.stringify(manifest)],
    ["/.vite/build-meta.json", JSON.stringify({ gitSha: shaFor(version), buildId: buildFor(version) })],
    ["/sw.js", `const manifest = ${JSON.stringify({ buildId: buildFor(version), criticalUrls: [`/${entry}`] })}; self.addEventListener("fetch", () => {});`],
    [`/${entry}`, `import "./shared-${version}.js"; export const build = "${version}";`],
    [`/${shared}`, "export const shared = true;"],
    [`/${lazy}`, `export const lazy = "${version}"; /* ${privateMarker} */`],
    [`/${nested}`, `export const nested = "${version}";`],
    [`/assets/entry-${version}.css`, "body { color: #123; }"],
    [`/assets/lazy-${version}.css`, ".lazy { display: block; }"],
  ]);
}

function contentType(pathname) {
  if (pathname.endsWith(".json")) return "application/json; charset=utf-8";
  if (/\.m?js$/u.test(pathname)) return "application/javascript; charset=utf-8";
  if (pathname.endsWith(".css")) return "text/css; charset=utf-8";
  return "text/html; charset=utf-8";
}

async function createDeployment() {
  const directory = await mkdtemp(join(tmpdir(), "web-release-transition-"));
  const distDirectory = join(directory, "dist");
  const versions = { a: releaseFiles("a"), b: releaseFiles("b") };
  for (const [pathname, body] of versions.b) {
    const filename = join(distDirectory, pathname === "/studio" ? "index.html" : pathname.slice(1));
    await mkdir(dirname(filename), { recursive: true });
    await writeFile(filename, body);
  }
  const state = { version: "a", fault: null };
  const requests = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    requests.push({ pathname: url.pathname, search: url.search, method: request.method });
    if (state.fault?.({ url, request, response })) return;
    const current = versions[state.version];
    let body = current.get(url.pathname);
    if (body === undefined && url.pathname.startsWith("/assets/")) body = versions.a.get(url.pathname);
    if (body === undefined && !url.pathname.startsWith("/assets/") && !/\.[a-z]+$/u.test(url.pathname)) body = current.get("/studio");
    if (body === undefined) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      response.end("검증용 누락 자산");
      return;
    }
    response.writeHead(200, { "content-type": contentType(url.pathname), "cache-control": url.pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache", "cf-cache-status": url.search ? "MISS" : "HIT" });
    response.end(body);
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  return {
    directory, distDirectory, versions, state, requests,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    async close() { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await rm(directory, { recursive: true, force: true }); },
  };
}

async function capturedTransition(fixture) {
  const previous = await captureLiveRelease({ baseUrl: fixture.baseUrl, expectedSha: shaFor("a"), timeoutMs: 1500 });
  const target = buildLocalRelease({ distDirectory: fixture.distDirectory, releaseSha: shaFor("b") });
  fixture.state.version = "b";
  return { previous, target, baseUrl: fixture.baseUrl, timeoutMs: 1500 };
}

test("로컬 증거는 main 진입점뿐 아니라 중첩 lazy JS와 CSS의 실제 바이트를 고정한다", async () => {
  const fixture = await createDeployment();
  try {
    const release = buildLocalRelease({ distDirectory: fixture.distDirectory, releaseSha: shaFor("b") });
    assert.equal(release.schema, schema);
    assert.equal(release.releaseSha, shaFor("b"));
    assert.equal(release.buildId, buildFor("b"));
    assert.equal(release.entryPath, "/assets/entry-b.js");
    assert.equal(release.coverage.scriptCount, 4);
    assert.equal(release.coverage.styleCount, 2);
    assert.ok(release.coverage.lazyCount >= 2);
    assert.deepEqual(new Set(release.files.map(({ path }) => path)), new Set(fixture.versions.b.keys()));
    for (const file of release.files) {
      const body = fixture.versions.b.get(file.path);
      assert.equal(file.bytes, Buffer.byteLength(body));
      assert.equal(file.sha256, digest(body));
    }
    assert.doesNotMatch(JSON.stringify(release), new RegExp(privateMarker, "u"));
    assert.throws(() => buildLocalRelease({ distDirectory: fixture.distDirectory, releaseSha: shaFor("a") }));
  } finally { await fixture.close(); }
});

test("실제 A→B 전환은 이전 lazy 자산과 새 빌드를 일반 URL 및 캐시 우회 요청으로 확인한다", async () => {
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    const requestStart = fixture.requests.length;
    const report = await verifyWebReleaseTransition(options);
    assert.equal(report.ok, true, JSON.stringify(report));
    assert.ok(report.checks.length > 0);
    assert.ok(report.checks.every(({ ok }) => ok === true));
    const requests = fixture.requests.slice(requestStart);
    for (const pathname of ["/assets/lazy-a.js", "/assets/nested-a.js", "/assets/lazy-a.css", "/assets/lazy-b.js", "/sw.js", "/.vite/build-meta.json"]) {
      assert.ok(requests.some((request) => request.pathname === pathname && request.search === ""), `일반 URL 증거: ${pathname}`);
      assert.ok(requests.some((request) => request.pathname === pathname && request.search !== ""), `캐시 우회 증거: ${pathname}`);
    }
    assert.ok(requests.every(({ method }) => method === "GET"));
    assert.doesNotMatch(JSON.stringify(report), new RegExp(privateMarker, "u"));
  } finally { await fixture.close(); }
});

for (const fault of ["html", "disguised-html", "404", "redirect", "byte-drift", "cached-drift", "bypass-drift"]) {
  test(`구 lazy 청크 ${fault} 응답은 정상 SPA와 새 SW가 있어도 운영 전환 실패다`, async () => {
    const fixture = await createDeployment();
    try {
      const options = await capturedTransition(fixture);
      fixture.state.fault = ({ url, response }) => {
        if (url.pathname !== "/assets/lazy-a.js") return false;
        if (fault === "cached-drift" && url.search) return false;
        if (fault === "bypass-drift" && !url.search) return false;
        const status = fault === "404" ? 404 : fault === "redirect" ? 302 : 200;
        const body = fault.endsWith("html") ? "<!doctype html><main>잘못된 SPA 응답</main>" : "export const lazy = 'tampered';";
        response.writeHead(status, { "content-type": fault === "html" ? "text/html" : "application/javascript", "cache-control": "no-store", ...(fault === "redirect" ? { location: "/assets/lazy-b.js" } : {}) });
        response.end(body);
        return true;
      };
      const report = await verifyWebReleaseTransition(options);
      assert.equal(report.ok, false);
      assert.ok(report.checks.some(({ path, ok }) => path === "/assets/lazy-a.js" && ok === false), JSON.stringify(report));
    } finally { await fixture.close(); }
  });
}

test("새 build metadata 뒤에 이전 SW를 제공하면 SHA만 맞아도 통과하지 않는다", async () => {
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    fixture.versions.b.set("/sw.js", fixture.versions.a.get("/sw.js"));
    const report = await verifyWebReleaseTransition(options);
    assert.equal(report.ok, false);
    assert.ok(report.checks.some(({ path, ok }) => path === "/sw.js" && ok === false)
      || /Service Worker.*buildId/u.test(report.error ?? ""), "HTTP 성공과 SW/metadata 계약 불일치를 구분해 기록한다");
  } finally { await fixture.close(); }
});

test("운영 캡처는 manifest/SW buildId와 요구한 SHA를 각각 확인한다", async () => {
  const fixture = await createDeployment();
  try {
    await assert.rejects(() => captureLiveRelease({ baseUrl: fixture.baseUrl, expectedSha: shaFor("b"), timeoutMs: 1500 }));
    fixture.versions.a.set("/sw.js", fixture.versions.b.get("/sw.js"));
    await assert.rejects(() => captureLiveRelease({ baseUrl: fixture.baseUrl, expectedSha: shaFor("a"), timeoutMs: 1500 }));
  } finally { await fixture.close(); }
});

test("누락 JS와 CSS에 대한 HTML·캐시 가능 404를 읽기 전용 감사가 거부한다", async () => {
  const fixture = await createDeployment();
  try {
    assert.equal((await auditLiveRelease({ baseUrl: fixture.baseUrl, timeoutMs: 1500 })).ok, true);
    for (const mode of ["html", "cacheable-404"]) {
      fixture.state.fault = ({ url, response }) => {
        if (!url.pathname.startsWith("/assets/__toonstudio_missing-")) return false;
        response.writeHead(mode === "html" ? 200 : 404, { "content-type": mode === "html" ? "text/html" : "text/plain", "cache-control": mode === "html" ? "no-store" : "public, max-age=86400" });
        response.end(mode === "html" ? "<!doctype html><main>SPA fallback</main>" : "not found");
        return true;
      };
      const report = await auditLiveRelease({ baseUrl: fixture.baseUrl, timeoutMs: 1500 });
      assert.equal(report.ok, false, mode);
    }
  } finally { await fixture.close(); }
});

test("manifest의 외부 URL·경로 이동 및 누락 import는 자산 요청 전에 차단한다", async () => {
  const fixture = await createDeployment();
  try {
    const original = fixture.versions.b.get("/.vite/manifest.json");
    for (const file of ["../secret.js", "assets/../secret.js", "https://example.invalid/escape.js", "//example.invalid/escape.js", "assets/%2e%2e/escape.js"]) {
      const manifest = JSON.parse(original);
      manifest["src/lazy.ts"].file = file;
      await writeFile(join(fixture.distDirectory, ".vite/manifest.json"), JSON.stringify(manifest));
      assert.throws(() => buildLocalRelease({ distDirectory: fixture.distDirectory, releaseSha: shaFor("b") }), file);
    }
    const missing = JSON.parse(original);
    missing["index.html"].dynamicImports.push("missing-entry.ts");
    await writeFile(join(fixture.distDirectory, ".vite/manifest.json"), JSON.stringify(missing));
    assert.throws(() => buildLocalRelease({ distDirectory: fixture.distDirectory, releaseSha: shaFor("b") }));
  } finally { await fixture.close(); }
});

test("전환 증거의 원점·시각·파일 경로 변조를 실제 네트워크 요청 없이 거부한다", async () => {
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    const badSnapshots = [
      { ...options.previous, baseUrl: "https://example.invalid" },
      { ...options.previous, capturedAt: "2000-01-01T00:00:00.000Z" },
      { ...options.previous, files: [...options.previous.files, { path: "/assets/../secret.js", bytes: 1, sha256: "c".repeat(64) }] },
    ];
    for (const previous of badSnapshots) {
      const requestCount = fixture.requests.length;
      await assert.rejects(() => verifyWebReleaseTransition({ ...options, previous }));
      assert.equal(fixture.requests.length, requestCount);
    }
  } finally { await fixture.close(); }
});

test("응답 헤더 뒤에 멈춘 청크 본문도 제한 시간 안에 실패한다", async () => {
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/assets/lazy-a.js") return false;
      response.writeHead(200, { "content-type": "application/javascript" });
      response.write("export const pending = ");
      return true;
    };
    const started = Date.now();
    const report = await verifyWebReleaseTransition({ ...options, timeoutMs: 100 });
    assert.equal(report.ok, false);
    assert.ok(Date.now() - started < 5000, "본문 수신에도 제한 시간을 적용해야 한다");
    assert.ok(report.checks.some(({ path, ok }) => path === "/assets/lazy-a.js" && ok === false));
  } finally { await fixture.close(); }
});

test("과대 청크 응답은 본문을 모두 다운로드하기 전에 거부한다", async () => {
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/assets/lazy-a.js") return false;
      response.writeHead(200, { "content-type": "application/javascript", "content-length": String(25 * 1024 * 1024) });
      response.flushHeaders();
      return true;
    };
    const started = Date.now();
    const report = await verifyWebReleaseTransition({ ...options, timeoutMs: 5000 });
    assert.equal(report.ok, false);
    assert.ok(Date.now() - started < 4000, "본문 타임아웃을 기다리지 않고 선언 크기를 검사한다");
    assert.ok(report.checks.some(({ path, ok, reason }) => path === "/assets/lazy-a.js" && !ok && /크기/u.test(reason ?? "")));
  } finally { await fixture.close(); }
});

test("배포 전 캡처 도중 SHA가 바뀌면 혼합된 A/B 증거를 생성하지 않는다", async () => {
  const fixture = await createDeployment();
  try {
    let metadataReads = 0;
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/.vite/build-meta.json" || ++metadataReads === 1) return false;
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache" });
      response.end(fixture.versions.b.get("/.vite/build-meta.json"));
      return true;
    };
    await assert.rejects(() => captureLiveRelease({ baseUrl: fixture.baseUrl, expectedSha: shaFor("a"), timeoutMs: 1500 }), /수집 중.*변경/u);
  } finally { await fixture.close(); }
});

test("외부 HTTP·자격증명·경로가 있는 검사 주소는 요청 전에 거부한다", async () => {
  let requests = 0;
  const fetchImpl = () => { requests += 1; throw new Error("요청하면 안 됨"); };
  for (const baseUrl of ["http://example.invalid", "https://fixture:password@example.invalid", "https://example.invalid/path", "https://example.invalid?token=fixture"]) {
    await assert.rejects(() => captureLiveRelease({ baseUrl, fetchImpl }));
  }
  assert.equal(requests, 0);
});

test("같은 SHA의 관측을 배포 전후 전환 증거로 재사용하지 않는다", async () => {
  const fixture = await createDeployment();
  try {
    const previous = await captureLiveRelease({ baseUrl: fixture.baseUrl, expectedSha: shaFor("a"), timeoutMs: 1500 });
    const requestStart = fixture.requests.length;
    await assert.rejects(() => verifyWebReleaseTransition({ previous, target: previous, baseUrl: fixture.baseUrl, timeoutMs: 1500 }));
    assert.equal(fixture.requests.length, requestStart, "동일 SHA는 네트워크 검사 전에 거부한다");
    await assert.rejects(() => captureLiveRelease({ baseUrl: fixture.baseUrl, targetSha: shaFor("a"), timeoutMs: 1500 }));
    assert.ok(fixture.requests.slice(requestStart).every(({ pathname }) => !pathname.startsWith("/assets/")), "이미 목표 SHA이면 구 자산을 다운로드하거나 snapshot을 만들지 않는다");
  } finally { await fixture.close(); }
});

test("KAN 경로의 현재 HTML 바이트가 맞아도 immutable 장기 캐시면 전환을 거부한다", async () => {
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/studio/projects") return false;
      response.writeHead(200, { "content-type": "text/html", "cache-control": "public, max-age=31536000, immutable" });
      response.end(fixture.versions.b.get("/studio"));
      return true;
    };
    const report = await verifyWebReleaseTransition(options);
    assert.equal(report.ok, false);
    assert.ok(report.checks.some(({ path, ok, reason }) => path === "/studio/projects" && !ok && /캐시/u.test(reason ?? "")), "현재 배포의 HTML 일치와 다음 배포를 방해하는 캐시 정책을 함께 판정한다");
  } finally { await fixture.close(); }
});


test("배포 전 로컬 후보만 이전 운영 자산과 같은 바이트를 제공하는지 검사할 수 있다", async () => {
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    options.previous = { ...options.previous, baseUrl: "https://www.toonstudio.cloud" };
    await assert.rejects(verifyWebReleaseTransition(options), /origin이 검사 대상과 다릅니다/u);
    await assert.rejects(verifyWebReleaseTransition({ ...options, preview: true, baseUrl: "https://www.toonstudio.cloud" }), /loopback/u);
    const verdict = await verifyWebReleaseTransition({ ...options, preview: true });
    assert.equal(verdict.scope, "local-http-release-preview");
    assert.equal(verdict.ok, true);
    assert.equal(verdict.browserVerified, false);

    // B가 보유해야 하는 이전 lazy 파일을 하나 빼면 운영 변경 없이 실패한다.
    fixture.versions.a.delete("/assets/nested-a.js");
    const missing = await verifyWebReleaseTransition({ ...options, preview: true });
    assert.equal(missing.ok, false);
    assert.ok(missing.checks.some(({ path, ok }) => path === "/assets/nested-a.js" && !ok));
  } finally { await fixture.close(); }
});

test("로컬 보관본에서 이전 코드만 후보에 보존하고 다시 실행해도 덮어쓰지 않는다", async () => {
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    const previousDist = join(fixture.directory, "archive");
    await mkdir(join(previousDist, "assets"), { recursive: true });
    for (const [path, body] of fixture.versions.a) {
      if (path.startsWith("/assets/")) await writeFile(join(previousDist, path.slice(1)), body);
    }
    const input = { ...options, previousDist, distDirectory: fixture.distDirectory };
    const oldAsset = join(fixture.distDirectory, "assets", "entry-a.js");
    const archivedCss = join(previousDist, "assets", "lazy-a.css");
    await writeFile(archivedCss, "tampered bytes");
    assert.throws(() => stageRetainedWebAssets(input), /로컬 보관본이 이전 운영 바이트와 다릅니다/u);
    await assert.rejects(readFile(oldAsset), { code: "ENOENT" });
    await writeFile(archivedCss, fixture.versions.a.get("/assets/lazy-a.css"));

    await writeFile(oldAsset, "unrelated file");
    assert.throws(() => stageRetainedWebAssets(input), /후보에 같은 이름의 다른 파일/u);
    assert.equal(await readFile(oldAsset, "utf8"), "unrelated file");
    await rm(oldAsset);
    await symlink(join(previousDist, "assets", "entry-a.js"), oldAsset);
    assert.throws(() => stageRetainedWebAssets(input), /일반 파일이 아니거나/u);
    await rm(oldAsset);

    const staged = stageRetainedWebAssets(input);
    assert.equal(staged.stagedAssetCount, 6);
    assert.equal(staged.retainedAssetCount, 6);
    for (const [path, body] of fixture.versions.a) {
      if (path.startsWith("/assets/")) assert.equal(await readFile(join(fixture.distDirectory, path.slice(1)), "utf8"), body);
    }
    assert.deepEqual(buildLocalRelease({ distDirectory: fixture.distDirectory, releaseSha: shaFor("b") }), options.target);
    assert.equal(stageRetainedWebAssets(input).stagedAssetCount, 0);
  } finally { await fixture.close(); }
});

test("Cloudflare 프록시의 Web Analytics beacon 스크립트 1건 삽입만 허용하고 다른 HTML 변조는 차단한다", async () => {
  const fixture = await createDeployment();
  const baseHtml = fixture.versions.b.get("/studio").replace("</html>", "  </body>\n</html>");
  fixture.versions.b.set("/studio", baseHtml);
  await writeFile(join(fixture.distDirectory, "index.html"), baseHtml);
  try {
    const options = await capturedTransition(fixture);
    const beacon = `<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/v123abc" integrity="sha512-ABCD==" data-cf-beacon='{"token":"abc"}' crossorigin="anonymous"></script>\n`;
    const withBeacon = baseHtml.replace("  </body>", `  ${beacon}</body>`);
    const tampered = baseHtml.replace("  </body>", `  ${beacon}<script src="https://evil.invalid/x.js"></script>\n</body>`);

    const server = fixture;
    const origGet = server.versions.b.get.bind(server.versions.b);
    server.versions.b.get = (k) => (k === "/studio" ? withBeacon : origGet(k));
    const okVerdict = await verifyWebReleaseTransition({ ...options, preview: false });
    assert.equal(okVerdict.ok, true, okVerdict.error ?? "");

    server.versions.b.get = (k) => (k === "/studio" ? tampered : origGet(k));
    const failVerdict = await verifyWebReleaseTransition({ ...options, preview: false });
    assert.equal(failVerdict.ok, false);
    assert.match(failVerdict.error, /배포 전\/빌드 산출물과 실제 응답 바이트가 다릅니다/u);
  } finally { await fixture.close(); }
});

test("build-meta.json 전파 지연 재시도는 readLiveLayout 및 canonical HIT에서 수렴하고 stale ok:false를 남기지 않는다", async () => {
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    const sleepCalls = [];
    let revalidatedReads = 0;
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/.vite/build-meta.json" || !url.search) return false;
      revalidatedReads += 1;
      if (revalidatedReads > 2) return false;
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache", "cf-cache-status": "MISS" });
      response.end(fixture.versions.a.get("/.vite/build-meta.json"));
      return true;
    };
    const convergedLive = await verifyWebReleaseTransition({
      ...options,
      preview: false,
      buildMetaRetryDelaysMs: [10, 20, 30, 40],
      sleepImpl: async (ms) => { sleepCalls.push(ms); },
    });
    assert.equal(convergedLive.ok, true, convergedLive.error ?? "");
    assert.deepEqual(sleepCalls, [10, 20]);
    assert.ok(convergedLive.checks.every(({ ok }) => ok === true));
    assert.ok(convergedLive.checks.some((c) => c.path === "/.vite/build-meta.json" && c.mode === "revalidated" && c.ok === true && c.propagationRetries === 2));

    sleepCalls.length = 0;
    let canonicalReads = 0;
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/.vite/build-meta.json" || url.search) return false;
      canonicalReads += 1;
      if (canonicalReads > 2) return false;
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache", "cf-cache-status": "HIT" });
      response.end(fixture.versions.a.get("/.vite/build-meta.json"));
      return true;
    };
    const convergedCanonical = await verifyWebReleaseTransition({
      ...options,
      preview: false,
      buildMetaRetryDelaysMs: [15, 25, 35, 45],
      sleepImpl: async (ms) => { sleepCalls.push(ms); },
    });
    assert.equal(convergedCanonical.ok, true, convergedCanonical.error ?? "");
    assert.deepEqual(sleepCalls, [15, 25]);
    assert.ok(convergedCanonical.checks.every(({ ok }) => ok === true));
    assert.ok(convergedCanonical.checks.some((c) => c.path === "/.vite/build-meta.json" && c.mode === "canonical" && c.edgeCache === "HIT" && c.ok === true && c.propagationRetries === 2));
  } finally { await fixture.close(); }
});

test("기본 이전 build-meta 전파 예산만 120초로 확장하고 기존 검증을 유지한다", async () => {
  assert.equal(DEFAULT_STALE_BUILD_META_RETRY_DELAYS_MS.reduce((sum, delay) => sum + delay, 0), 120_000);
  assert.deepEqual(DEFAULT_STALE_BUILD_META_RETRY_DELAYS_MS.slice(0, 4), DEFAULT_BUILD_META_RETRY_DELAYS_MS);
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    for (const canonical of [false, true]) {
      const sleepCalls = [];
      let reads = 0;
      fixture.state.fault = ({ url, response }) => {
        if (url.pathname !== "/.vite/build-meta.json" || Boolean(url.search) === canonical) return false;
        if (++reads > 5) return false;
        response.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache", "cf-cache-status": canonical ? "HIT" : "MISS" });
        response.end(fixture.versions.a.get("/.vite/build-meta.json"));
        return true;
      };
      const result = await verifyWebReleaseTransition({
        ...options,
        preview: false,
        sleepImpl: async (ms) => { sleepCalls.push(ms); },
      });
      assert.equal(result.ok, true, result.error ?? "");
      assert.deepEqual(sleepCalls, DEFAULT_STALE_BUILD_META_RETRY_DELAYS_MS.slice(0, 5));
      assert.ok(result.checks.every(({ ok }) => ok === true));
      assert.ok(result.checks.some((c) => c.path === "/.vite/build-meta.json" && c.mode === (canonical ? "canonical" : "revalidated") && c.propagationRetries === 5));
    }
    const sidecarSleepCalls = [];
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/sw.js" || !url.search) return false;
      response.writeHead(200, { "content-type": "application/javascript", "cache-control": "no-cache" });
      response.end(fixture.versions.a.get("/sw.js"));
      return true;
    };
    const staleSidecar = await verifyWebReleaseTransition({ ...options, preview: false,
      sleepImpl: async (ms) => { sidecarSleepCalls.push(ms); } });
    assert.equal(staleSidecar.ok, false);
    assert.deepEqual(sidecarSleepCalls, DEFAULT_BUILD_META_RETRY_DELAYS_MS);
  } finally { await fixture.close(); }
});

test("build-meta.json 재시도 한도 소진 및 비이전 SHA·비HIT·preview 불일치는 fail-closed로 즉시 또는 한도 후 실패한다", async () => {
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    const sleepCalls = [];
    // 1) readLiveLayout 재시도 소진
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/.vite/build-meta.json" || !url.search) return false;
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache", "cf-cache-status": "MISS" });
      response.end(fixture.versions.a.get("/.vite/build-meta.json"));
      return true;
    };
    const exhaustedLive = await verifyWebReleaseTransition({
      ...options,
      preview: false,
      buildMetaRetryDelaysMs: [5, 5],
      sleepImpl: async (ms) => { sleepCalls.push(ms); },
    });
    assert.equal(exhaustedLive.ok, false);
    assert.deepEqual(sleepCalls, [5, 5]);
    assert.ok(exhaustedLive.checks.some((c) => c.path === "/.vite/build-meta.json" && c.ok === false && c.propagationRetries === 2));

    // 2) canonical HIT 재시도 소진
    sleepCalls.length = 0;
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/.vite/build-meta.json" || url.search) return false;
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache", "cf-cache-status": "HIT" });
      response.end(fixture.versions.a.get("/.vite/build-meta.json"));
      return true;
    };
    const exhaustedCanonical = await verifyWebReleaseTransition({
      ...options,
      preview: false,
      buildMetaRetryDelaysMs: [7, 8],
      sleepImpl: async (ms) => { sleepCalls.push(ms); },
    });
    assert.equal(exhaustedCanonical.ok, false);
    assert.deepEqual(sleepCalls, [7, 8]);
    assert.ok(exhaustedCanonical.checks.some((c) => c.path === "/.vite/build-meta.json" && c.mode === "canonical" && c.ok === false && c.propagationRetries === 2));

    // 3) 제3 SHA 불일치 / canonical MISS / canonical HIT 변조 / preview 모드는 재시도 없이 즉시 실패
    const immediateCases = [
      ({ url, response }) => {
        if (url.pathname !== "/.vite/build-meta.json" || !url.search) return false;
        response.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache" });
        response.end(JSON.stringify({ gitSha: shaFor("c"), buildId: buildFor("b") }));
        return true;
      },
      ({ url, response }) => {
        if (url.pathname !== "/.vite/build-meta.json" || url.search) return false;
        response.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache", "cf-cache-status": "MISS" });
        response.end(fixture.versions.a.get("/.vite/build-meta.json"));
        return true;
      },
      ({ url, response }) => {
        if (url.pathname !== "/.vite/build-meta.json" || url.search) return false;
        response.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache", "cf-cache-status": "HIT" });
        response.end(JSON.stringify({ gitSha: shaFor("c"), buildId: buildFor("b") }));
        return true;
      },
    ];
    for (const fault of immediateCases) {
      sleepCalls.length = 0;
      fixture.state.fault = fault;
      const immediateFail = await verifyWebReleaseTransition({
        ...options,
        preview: false,
        buildMetaRetryDelaysMs: [10, 10],
        sleepImpl: async (ms) => { sleepCalls.push(ms); },
      });
      assert.equal(immediateFail.ok, false);
      assert.deepEqual(sleepCalls, []);
    }

    sleepCalls.length = 0;
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/.vite/build-meta.json" || !url.search) return false;
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache", "cf-cache-status": "HIT" });
      response.end(fixture.versions.a.get("/.vite/build-meta.json"));
      return true;
    };
    const previewFail = await verifyWebReleaseTransition({
      ...options,
      preview: true,
      buildMetaRetryDelaysMs: [10, 10],
      sleepImpl: async (ms) => { sleepCalls.push(ms); },
    });
    assert.equal(previewFail.ok, false);
    assert.deepEqual(sleepCalls, []);
  } finally { await fixture.close(); }
});

test("동시성 기본값(24)·1..64 클램핑 및 병렬 실행 한도를 지킨다", async () => {
  assert.equal(DEFAULT_CONCURRENCY, 24);
  assert.deepEqual(DEFAULT_BUILD_META_RETRY_DELAYS_MS, [2000, 2000, 3000, 4000]);
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    let inFlight = 0;
    let peakInFlight = 0;
    const delayedFetch = async (url, init) => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 15));
      try { return await fetch(url, init); }
      finally { inFlight -= 1; }
    };

    const cappedLow = await verifyWebReleaseTransition({ ...options, concurrency: 2, fetchImpl: delayedFetch });
    assert.equal(cappedLow.ok, true, cappedLow.error ?? "");
    assert.ok(peakInFlight <= 2 && peakInFlight >= 1, `expected peak <= 2, got ${peakInFlight}`);

    peakInFlight = 0;
    const cappedZero = await verifyWebReleaseTransition({ ...options, concurrency: 0, fetchImpl: delayedFetch });
    assert.equal(cappedZero.ok, true, cappedZero.error ?? "");
    assert.equal(peakInFlight, 1, "concurrency=0은 1로 클램핑되어야 한다");

    peakInFlight = 0;
    const clampedHigh = await verifyWebReleaseTransition({ ...options, concurrency: 200, fetchImpl: delayedFetch });
    assert.equal(clampedHigh.ok, true, clampedHigh.error ?? "");
    assert.ok(peakInFlight > 6 && peakInFlight <= 64, `expected 6 < peak <= 64, got ${peakInFlight}`);
  } finally { await fixture.close(); }
});

test("build-meta.json 선전파 뒤 sw.js·사이드카가 일시적으로 이전 배포를 반환하면 재시도 후 수렴하고 제3 buildId는 즉시 실패한다", async () => {
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    const sleepCalls = [];
    let staleSwReads = 0;
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/sw.js" || !url.search) return false;
      staleSwReads += 1;
      if (staleSwReads > 2) return false;
      response.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-cache", "cf-cache-status": "MISS" });
      response.end(fixture.versions.a.get("/sw.js"));
      return true;
    };
    const converged = await verifyWebReleaseTransition({
      ...options,
      preview: false,
      buildMetaRetryDelaysMs: [11, 22, 33],
      sleepImpl: async (ms) => { sleepCalls.push(ms); },
    });
    assert.equal(converged.ok, true, converged.error ?? "");
    assert.deepEqual(sleepCalls, [11, 22]);
    assert.ok(converged.checks.every(({ ok }) => ok === true));
    assert.ok(converged.checks.some((c) => c.path === "/sw.js" && c.mode === "revalidated" && c.ok === true && c.propagationRetries === 2));

    sleepCalls.length = 0;
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/sw.js" || !url.search) return false;
      response.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-cache", "cf-cache-status": "MISS" });
      response.end(`const manifest = ${JSON.stringify({ buildId: buildFor("c"), criticalUrls: ["/assets/entry-c.js"] })};`);
      return true;
    };
    const thirdBuildFail = await verifyWebReleaseTransition({
      ...options,
      preview: false,
      buildMetaRetryDelaysMs: [11, 22],
      sleepImpl: async (ms) => { sleepCalls.push(ms); },
    });
    assert.equal(thirdBuildFail.ok, false);
    assert.deepEqual(sleepCalls, []);
    assert.match(thirdBuildFail.error ?? "", /Service Worker.*buildId/u);
  } finally { await fixture.close(); }
});

test("Cloudflare 비콘이 주입된 이전 /studio·라우트 HTML이 엣지에 일시 잔류하면 재시도 후 수렴한다", async () => {
  const fixture = await createDeployment();
  const beacon = `<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/v123abc" integrity="sha512-ABCD==" data-cf-beacon='{"token":"abc"}' crossorigin="anonymous"></script>\n`;
  const prevBaseHtml = fixture.versions.a.get("/studio").replace("</html>", "  </body>\n</html>");
  const prevWithBeacon = prevBaseHtml.replace("  </body>", `  ${beacon}</body>`);
  const nextBaseHtml = fixture.versions.b.get("/studio").replace("</html>", "  </body>\n</html>");
  const nextWithBeacon = nextBaseHtml.replace("  </body>", `  ${beacon}</body>`);
  fixture.versions.a.set("/studio", prevWithBeacon);
  fixture.versions.b.set("/studio", nextBaseHtml);
  await writeFile(join(fixture.distDirectory, "index.html"), nextBaseHtml);
  try {
    const options = await capturedTransition(fixture);
    const origGet = fixture.versions.b.get.bind(fixture.versions.b);
    fixture.versions.b.get = (k) => (k === "/studio" ? nextWithBeacon : origGet(k));

    const sleepCalls = [];
    let studioRevalidatedHits = 0;
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/studio" || !url.search) return false;
      studioRevalidatedHits += 1;
      // 1회차 readLiveLayout은 새 빌드 응답, 2~3회차 자산 비교에서 이전 비콘 HTML이 엣지 HIT로 섞여 온다.
      if (studioRevalidatedHits === 1 || studioRevalidatedHits > 3) return false;
      response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache", "cf-cache-status": "HIT" });
      response.end(prevWithBeacon);
      return true;
    };

    const report = await verifyWebReleaseTransition({
      ...options,
      preview: false,
      buildMetaRetryDelaysMs: [12, 24, 36],
      sleepImpl: async (ms) => { sleepCalls.push(ms); },
    });
    assert.equal(report.ok, true, report.error ?? "");
    assert.deepEqual(sleepCalls, [12, 24]);
    assert.ok(report.checks.every(({ ok }) => ok === true));
    assert.ok(report.checks.some((c) => c.path === "/studio" && c.mode === "revalidated" && c.ok === true && c.propagationRetries === 2));
  } finally { await fixture.close(); }
});

test("신규 해시 청크의 일시적 no-store 404만 전파 재시도로 수렴하고 한도 초과·캐시 가능/HTML 404·이전 자산 404·preview는 차단한다", async () => {
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    const sleepCalls = [];
    let newChunk404Hits = 0;
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/assets/lazy-b.js" || url.search) return false;
      newChunk404Hits += 1;
      if (newChunk404Hits > 2) return false;
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      response.end("not found on previous isolate");
      return true;
    };
    const converged = await verifyWebReleaseTransition({
      ...options,
      preview: false,
      buildMetaRetryDelaysMs: [13, 26, 39],
      sleepImpl: async (ms) => { sleepCalls.push(ms); },
    });
    assert.equal(converged.ok, true, converged.error ?? "");
    assert.deepEqual(sleepCalls, [13, 26]);
    assert.ok(converged.checks.every(({ ok }) => ok === true));
    assert.ok(converged.checks.some((c) => c.path === "/assets/lazy-b.js" && c.mode === "canonical" && c.ok === true && c.propagationRetries === 2));

    // 재시도 한도 소진 시 fail-closed 및 propagationRetries 기록
    sleepCalls.length = 0;
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/assets/lazy-b.js" || url.search) return false;
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      response.end("permanently missing");
      return true;
    };
    const exhausted = await verifyWebReleaseTransition({
      ...options,
      preview: false,
      buildMetaRetryDelaysMs: [9, 18],
      sleepImpl: async (ms) => { sleepCalls.push(ms); },
    });
    assert.equal(exhausted.ok, false);
    assert.deepEqual(sleepCalls, [9, 18]);
    assert.ok(exhausted.checks.some((c) => c.path === "/assets/lazy-b.js" && c.mode === "canonical" && c.ok === false && c.propagationRetries === 2));

    // 캐시 가능 404, HTML 404, 이전 보존 자산 404, preview 모드 404는 재시도 없이 즉시 실패
    const immediateFaults = [
      {
        preview: false,
        fault: ({ url, response }) => {
          if (url.pathname !== "/assets/lazy-b.js" || url.search) return false;
          response.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=60" });
          response.end("cacheable 404");
          return true;
        },
      },
      {
        preview: false,
        fault: ({ url, response }) => {
          if (url.pathname !== "/assets/lazy-b.js" || url.search) return false;
          response.writeHead(404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
          response.end("<!doctype html><html>404</html>");
          return true;
        },
      },
      {
        preview: false,
        fault: ({ url, response }) => {
          if (url.pathname !== "/assets/lazy-a.js" || url.search) return false;
          response.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
          response.end("missing retained asset");
          return true;
        },
      },
      {
        preview: true,
        fault: ({ url, response }) => {
          if (url.pathname !== "/assets/lazy-b.js" || url.search) return false;
          response.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
          response.end("preview missing");
          return true;
        },
      },
    ];
    for (const item of immediateFaults) {
      sleepCalls.length = 0;
      fixture.state.fault = item.fault;
      const immediate = await verifyWebReleaseTransition({
        ...options,
        preview: item.preview,
        buildMetaRetryDelaysMs: [15, 30],
        sleepImpl: async (ms) => { sleepCalls.push(ms); },
      });
      assert.equal(immediate.ok, false);
      assert.deepEqual(sleepCalls, []);
    }
  } finally { await fixture.close(); }
});

test("build-meta.json 재시도는 매회 새 probe nonce를 사용하고 일시 no-store 404 및 지연된 사이드카 예산을 분리한다", async () => {
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    const sleepCalls = [];
    const seenNonces = [];
    let metaReads = 0;
    let swReads = 0;
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname === "/.vite/build-meta.json" && url.search) {
        const probe = url.searchParams.get("__toonstudio_release_probe");
        seenNonces.push(probe);
        metaReads += 1;
        // 1회차: 일시적 no-store 404, 2~5회차(4회 > DEFAULT_BUILD_META_RETRY_DELAYS_MS.length): 이전 SHA 잔류
        if (metaReads === 1) {
          response.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
          response.end("not yet propagated");
          return true;
        }
        if (metaReads <= 5) {
          response.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache", "cf-cache-status": "MISS" });
          response.end(fixture.versions.a.get("/.vite/build-meta.json"));
          return true;
        }
        return false;
      }
      if (url.pathname === "/sw.js" && url.search) {
        swReads += 1;
        // build-meta.json이 5회 재시도(>= 기본 4회)를 소비한 뒤에도 sw.js가 독립 11초 재시도 예산을 갖는다.
        if (swReads <= 2) {
          response.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-cache", "cf-cache-status": "MISS" });
          response.end(fixture.versions.a.get("/sw.js"));
          return true;
        }
      }
      return false;
    };

    const converged = await verifyWebReleaseTransition({
      ...options,
      preview: false,
      sleepImpl: async (ms) => { sleepCalls.push(ms); },
    });
    assert.equal(converged.ok, true, converged.error ?? "");
    assert.equal(new Set(seenNonces.slice(0, 6)).size, 6, "build-meta 재시도마다 서로 다른 probe nonce가 사용되어야 한다");
    assert.deepEqual(sleepCalls, [
      ...DEFAULT_STALE_BUILD_META_RETRY_DELAYS_MS.slice(0, 5),
      ...DEFAULT_BUILD_META_RETRY_DELAYS_MS.slice(0, 2),
    ]);
    assert.ok(converged.checks.some((c) => c.path === "/.vite/build-meta.json" && c.mode === "revalidated" && c.ok === true && c.propagationRetries === 5));
    assert.ok(converged.checks.some((c) => c.path === "/sw.js" && c.mode === "revalidated" && c.ok === true && c.propagationRetries === 2));

    // 재시도 소진 오류에는 재시도 횟수와 누적 대기 시간이 포함되고, 캐시 가능/HTML/preview 404는 즉시 실패한다.
    sleepCalls.length = 0;
    fixture.state.fault = ({ url, response }) => {
      if (url.pathname !== "/.vite/build-meta.json" || !url.search) return false;
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache", "cf-cache-status": "MISS" });
      response.end(fixture.versions.a.get("/.vite/build-meta.json"));
      return true;
    };
    const exhausted = await verifyWebReleaseTransition({
      ...options,
      preview: false,
      buildMetaRetryDelaysMs: [5, 7],
      sleepImpl: async (ms) => { sleepCalls.push(ms); },
    });
    assert.equal(exhausted.ok, false);
    assert.match(exhausted.error ?? "", /2회, 12ms 대기/u);

    const immediateMeta404Faults = [
      {
        preview: false,
        fault: ({ url, response }) => {
          if (url.pathname !== "/.vite/build-meta.json" || !url.search) return false;
          response.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=60" });
          response.end("cacheable 404");
          return true;
        },
      },
      {
        preview: false,
        fault: ({ url, response }) => {
          if (url.pathname !== "/.vite/build-meta.json" || !url.search) return false;
          response.writeHead(404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
          response.end("<!doctype html><html>404</html>");
          return true;
        },
      },
      {
        preview: true,
        fault: ({ url, response }) => {
          if (url.pathname !== "/.vite/build-meta.json" || !url.search) return false;
          response.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
          response.end("preview 404");
          return true;
        },
      },
    ];
    for (const item of immediateMeta404Faults) {
      sleepCalls.length = 0;
      fixture.state.fault = item.fault;
      const failed = await verifyWebReleaseTransition({
        ...options,
        preview: item.preview,
        buildMetaRetryDelaysMs: [10, 20],
        sleepImpl: async (ms) => { sleepCalls.push(ms); },
      });
      assert.equal(failed.ok, false);
      assert.deepEqual(sleepCalls, []);
    }
  } finally { await fixture.close(); }
});

test("수렴한 build-meta와 사이드카를 다시 검사해도 첫 probe의 오래된 캐시 키를 재사용하지 않는다", async () => {
  const fixture = await createDeployment();
  try {
    const options = await capturedTransition(fixture);
    const probeReads = new Map([
      ["/.vite/build-meta.json", []],
      ["/sw.js", []],
    ]);
    const sleepCalls = [];
    fixture.state.fault = ({ url, response }) => {
      const seen = probeReads.get(url.pathname);
      const probe = url.searchParams.get("__toonstudio_release_probe");
      if (!seen || !probe) return false;
      // 같은 키에는 몇 번 요청하든 이전 배포가 남아 있다. 새 키만 대상 배포를 반환한다.
      const stale = seen.length === 0 || probe === seen[0];
      seen.push(probe);
      if (!stale) return false;
      response.writeHead(200, { "content-type": contentType(url.pathname), "cache-control": "no-cache", "cf-cache-status": "HIT" });
      response.end(fixture.versions.a.get(url.pathname));
      return true;
    };
    const result = await verifyWebReleaseTransition({
      ...options,
      preview: false,
      buildMetaRetryDelaysMs: [10, 20],
      sleepImpl: async (ms) => { sleepCalls.push(ms); },
    });
    assert.equal(result.ok, true, result.error ?? "");
    assert.deepEqual(sleepCalls, [10, 10]);
    assert.ok(result.checks.every(({ ok }) => ok === true));
    assert.equal(probeReads.get("/.vite/build-meta.json").length, 4);
    assert.equal(probeReads.get("/sw.js").length, 3);
    for (const [path, seen] of probeReads) {
      assert.equal(new Set(seen).size, seen.length, path);
      const expected = options.target.files.find(file => file.path === path);
      assert.ok(expected);
      const checks = result.checks.filter(check => check.path === path);
      assert.ok(checks.some(check => check.mode === "canonical" && check.sha256 === expected.sha256));
      assert.ok(checks.some(check => check.mode === "revalidated" && check.propagationRetries === 1));
      assert.ok(checks.every(check => check.sha256 === expected.sha256));
    }
  } finally { await fixture.close(); }
});
