import { suiteSource } from "./ci-suite-source.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "vitest";

import { loadStudioChemyBrowserToolchain } from "./studio-chemy-toolchain.mjs";

const manifest = JSON.parse(readFileSync(new URL("../fixtures/studio-chemy-v1-pressure/original-source-manifest.json", import.meta.url), "utf8"));

const runtime = JSON.parse(readFileSync(new URL("../../.github/ci-tools/studio-chemy-toolchain/package.json", import.meta.url), "utf8"));
const lock = JSON.parse(readFileSync(new URL("../../.github/ci-tools/studio-chemy-toolchain/package-lock.json", import.meta.url), "utf8"));

const directories = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function fixture(playwrightVersion = manifest.dependencies.playwright.version) {
  const directory = mkdtempSync(join(tmpdir(), "toon-chemy-toolchain-test-"));
  directories.push(directory);
  for (const [name, version, source] of [
    ["playwright", playwrightVersion, 'export const chromium = { marker: "isolated-frozen-browser", launch() {} };'],
    ["vite", runtime.dependencies.vite, 'export function createServer() { return "isolated-frozen-server"; }'],
  ]) {
    const moduleDirectory = join(directory, "node_modules", name);
    mkdirSync(moduleDirectory, { recursive: true });
    writeFileSync(join(moduleDirectory, "package.json"), JSON.stringify({ name, version, type: "module", exports: { ".": "./index.mjs", "./package.json": "./package.json" } }));
    writeFileSync(join(moduleDirectory, "index.mjs"), source);
  }
  return directory;
}

test("제품 설치와 구분한 별도 경로의 고정 Playwright·Vite를 함께 선택한다", async () => {
  const selected = await loadStudioChemyBrowserToolchain(fixture());
  assert.equal(selected.chromium.marker, "isolated-frozen-browser");
  assert.equal(selected.createServer(), "isolated-frozen-server");
});

test("일반 브라우저 패키지로 올라가면 고정 골든 실행 전에 거부한다", async () => {
  await assert.rejects(loadStudioChemyBrowserToolchain(fixture("1.65.0")), /playwright 1\.64\.1.*실제 1\.65\.0/u);
});

test("CommonJS Playwright의 기본 export에서도 Chromium API를 고른다", async () => {
  const directory = fixture();
  const moduleDirectory = join(directory, "node_modules/playwright");
  const metadata = JSON.parse(readFileSync(join(moduleDirectory, "package.json"), "utf8"));
  writeFileSync(join(moduleDirectory, "package.json"), JSON.stringify({ ...metadata, exports: { ".": "./index.cjs", "./package.json": "./package.json" } }));
  writeFileSync(join(moduleDirectory, "index.cjs"), 'module.exports = { chromium: { marker: "commonjs-frozen-browser", launch() {} } };');
  assert.equal((await loadStudioChemyBrowserToolchain(directory)).chromium.marker, "commonjs-frozen-browser");
});

test("고정 Vite 버전도 브라우저와 별도로 검증한다", async () => {
  const directory = fixture();
  const packageFile = join(directory, "node_modules/vite/package.json");
  const metadata = JSON.parse(readFileSync(packageFile, "utf8"));
  writeFileSync(packageFile, JSON.stringify({ ...metadata, version: manifest.dependencies.vite.version }));
  await assert.rejects(loadStudioChemyBrowserToolchain(directory), /vite 8\.3\.7.*실제 8\.3\.4/u);
});

test("CI는 원본 골든 이력과 별개로 패치된 Vite를 잠그고 다른 도구를 유지한다", () => {
  const workflow = suiteSource("studio-material-morphology");
  for (const name of ["playwright", "spectral.js", "colormix"]) {
    assert.equal(runtime.dependencies[name], manifest.dependencies[name].version);
  }
  assert.equal(manifest.dependencies.vite.version, "8.3.4");
  assert.equal(runtime.dependencies.vite, "8.3.7");
  assert.deepEqual(lock.packages[""].dependencies, runtime.dependencies);
  assert.equal(lock.packages["node_modules/vite"].version, runtime.dependencies.vite);
  assert.match(workflow, /npm ci --ignore-scripts --no-audit --no-fund/u);
  assert.ok(workflow.includes('echo "TOONSPECTRUM_CHEMY_TOOLCHAIN_DIR=$RUNNER_TEMP/studio-chemy-toolchain" >> "$GITHUB_ENV"'));
  assert.doesNotMatch(workflow, /TOONSPECTRUM_CHEMY_TOOLCHAIN_DIR: \$\{\{ runner\.temp \}\}/u);
  assert.ok(workflow.includes('node "$TOONSPECTRUM_CHEMY_TOOLCHAIN_DIR/node_modules/playwright/cli.js" install --with-deps chromium'));
});
