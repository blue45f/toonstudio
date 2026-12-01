import { createServer } from "node:http";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { parse } from "yaml";
import { describe, expect, it } from "vitest";

// 2026-12-01: minimatch는 레지스트리 수정판(3.x는 3.1.5, 4~10.x는 10.2.6)으로 해결하고,
// 업스트림에 수정이 없는 GHSA-g3hv-75wg-m249 백포트만 patches/minimatch@*.patch로 얹는다.
// 이전 file: 포크는 스캐너가 버전을 읽지 못해 5건의 ReDoS 권고를 오탐했다(Scorecard #805).
// 10.2.6은 GHSA-g3hv의 수정판이 11.0.1뿐이라 스캐너에는 여전히 취약하게 보이지만,
// 백포트가 설치본에 적용돼 있음은 아래 증폭 제한 테스트가 지킨다.

const eslintConfigRequire = createRequire(realpathSync(join(
  process.cwd(), "node_modules", "@heejun", "eslint-config", "package.json",
)));
const jsxA11yRequire = createRequire(eslintConfigRequire.resolve("eslint-plugin-jsx-a11y"));
const minimatch = jsxA11yRequire("minimatch");
const compatRequire = createRequire(jsxA11yRequire.resolve("minimatch"));
const importXRequire = createRequire(eslintConfigRequire.resolve("eslint-plugin-import-x"));
const engine = importXRequire("minimatch");

function installedRequire(name, version) {
  const store = join(process.cwd(), "node_modules", ".pnpm");
  return createRequire(join(store, `${name}@${version}`, "node_modules", name, "package.json"));
}

describe("수정판 minimatch의 구형 소비자 호환", () => {
  it("레지스트리 수정판에 백포트 패치를 얹는다", () => {
    const root = process.cwd();
    const workspace = parse(readFileSync(join(root, "pnpm-workspace.yaml"), "utf8"));
    const lock = parse(readFileSync(join(root, "pnpm-lock.yaml"), "utf8"));
    expect(workspace.overrides?.["minimatch@<4"]).toBe("3.1.5");
    expect(workspace.overrides?.["minimatch@>=4 <11"]).toBe("10.2.6");
    expect(workspace.patchedDependencies?.["minimatch@3.1.5"]).toBe("patches/minimatch@3.1.5.patch");
    expect(workspace.patchedDependencies?.["minimatch@10.2.6"]).toBe("patches/minimatch@10.2.6.patch");
    expect(lock.patchedDependencies?.["minimatch@10.2.6"]).toMatch(/^[0-9a-f]{64}$/u);
    expect(lock.patchedDependencies?.["minimatch@3.1.5"]).toMatch(/^[0-9a-f]{64}$/u);
    expect(lock.packages?.["minimatch@10.2.6"]?.resolution?.integrity).toMatch(/^sha512-/u);
    expect(lock.packages?.["minimatch@3.1.5"]?.resolution?.integrity).toMatch(/^sha512-/u);
    expect(Object.keys(lock.packages ?? {}).filter((key) => key.includes("file:patches/minimatch"))).toEqual([]);
    expect(readFileSync(join(root, "patches", "minimatch@10.2.6.patch"), "utf8")).toContain("braceExpandMax");
  });

  it("jsx-a11y의 callable API와 기존 정규식 API를 유지한다", () => {
    expect(typeof minimatch).toBe("function");
    expect(importXRequire("minimatch/package.json").version).toBe("10.2.6");
    expect(minimatch("Dialog.Close", "{Button,Dialog.*}")).toBe(true);
    expect(minimatch("Image", "{Button,Dialog.*}")).toBe(false);
    expect(minimatch(".hidden", "*")).toBe(false);
    expect(minimatch.defaults({ nocase: true })("BUTTON", "button")).toBe(true);
    expect(new minimatch.Minimatch("**/*.tsx").match("src/Button.tsx")).toBe(true);
    expect(typeof engine.makeRe).toBe("function");
    expect(engine.makeRe("*.tsx").test("Button.tsx")).toBe(true);
  });

  it("확장된 패턴이 공식 수정판과 같은 제한을 적용받는다", () => {
    const pattern = Array(30).fill("**/../a/b").join("/");
    expect(new engine.Minimatch(pattern, { optimizationLevel: 2, braceExpandMax: 64 }).set).toHaveLength(64);
    const large = new engine.Minimatch("{x,*}/{0..999}", { optimizationLevel: 2 });
    expect(large.set).toHaveLength(2000);
    expect(large.match("y/999")).toBe(true);
    expect(large.match(".y/5")).toBe(false);
    expect(minimatch.braceExpand("panel-{1..3}")).toEqual(["panel-1", "panel-2", "panel-3"]);
    expect(compatRequire("brace-expansion/package.json").version).toBe("5.0.12");
  });

  it("ESM 백포트에도 동일한 증폭 제한과 기존 makeRe API를 적용한다", async () => {
    const entry = importXRequire.resolve("minimatch");
    const esm = await import(pathToFileURL(entry.replace("/commonjs/", "/esm/")).href);
    const pattern = Array(30).fill("**/../a/b").join("/");
    expect(new esm.Minimatch(pattern, { optimizationLevel: 2, braceExpandMax: 64 }).set).toHaveLength(64);
    expect(esm.makeRe("*.tsx").test("Button.tsx")).toBe(true);
  });

  it("glob 7 callback과 glob 14 Promise가 실제 파일을 동일하게 탐색한다", async () => {
    const directory = mkdtempSync(join(tmpdir(), "toon-glob-compat-"));
    try {
      writeFileSync(join(directory, "Button.tsx"), "");
      writeFileSync(join(directory, "skip.txt"), "");
      const legacyRequire = installedRequire("glob", "7.2.3");
      const legacy = legacyRequire("glob");
      const currentRequire = installedRequire("glob", "14.0.2");
      const current = currentRequire("glob");
      expect(currentRequire("minimatch/package.json").version).toBe("11.0.1");
      expect(legacy.sync("*.tsx", { cwd: directory })).toEqual(["Button.tsx"]);
      expect(await new Promise((resolve, reject) => legacy("*.tsx", { cwd: directory },
        (error, matches) => error ? reject(error) : resolve(matches)))).toEqual(["Button.tsx"]);
      expect(await current.glob("*.tsx", { cwd: directory })).toEqual(["Button.tsx"]);
      const controller = new AbortController();
      controller.abort();
      await expect(current.glob("**/*", { cwd: directory, signal: controller.signal })).rejects.toThrow();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});


describe("follow-redirects 민감 헤더 회귀", () => {
  it("다른 realm의 sensitiveHeaders 목록도 다른 호스트로 전달하지 않는다", async () => {
    let received;
    const destination = createServer((request, response) => {
      received = request.headers["x-compat-credential"];
      response.end("ok");
    });
    const source = createServer((_request, response) => {
      response.writeHead(302, { location: `http://localhost:${destination.address().port}/` });
      response.end();
    });
    try {
      await new Promise((resolve) => destination.listen(0, resolve));
      await new Promise((resolve) => source.listen(0, resolve));
      const redirects = installedRequire("follow-redirects", "1.16.2")("follow-redirects");
      await new Promise((resolve, reject) => {
        const request = redirects.http.get(`http://127.0.0.1:${source.address().port}/`, {
          headers: { "x-compat-credential": "synthetic-test-value" },
          sensitiveHeaders: runInNewContext('["x-compat-credential"]'),
        }, (response) => {
          response.resume();
          response.on("end", resolve);
          response.on("error", reject);
        });
        request.on("error", reject);
      });
      expect(received).toBeUndefined();
    } finally {
      await Promise.all([source, destination].map((server) => new Promise((resolve) => server.close(resolve))));
    }
  });
});
