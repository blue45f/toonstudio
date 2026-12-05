import { createServer } from "node:http";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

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

function expectExpansionLimit(api) {
  const pattern = "panel-{1..4}.tsx";
  const limited = new api.Minimatch(pattern, { optimizationLevel: 2, braceExpandMax: 2 });
  const complete = new api.Minimatch(pattern, { optimizationLevel: 2, braceExpandMax: 4 });
  expect(limited.set).toHaveLength(2);
  expect(limited.match("panel-2.tsx")).toBe(true);
  expect(limited.match("panel-4.tsx")).toBe(false);
  expect(complete.set).toHaveLength(4);
  expect(complete.match("panel-4.tsx")).toBe(true);
}

describe("수정 버전 minimatch의 구형 소비자 호환", () => {
  it("jsx-a11y의 callable API와 기존 정규식 API를 유지한다", () => {
    expect(typeof minimatch).toBe("function");
    expect(importXRequire("minimatch/package.json").version).toBe("11.0.10");
    expect(minimatch("Dialog.Close", "{Button,Dialog.*}")).toBe(true);
    expect(minimatch("Image", "{Button,Dialog.*}")).toBe(false);
    expect(minimatch(".hidden", "*")).toBe(false);
    expect(minimatch.defaults({ nocase: true })("BUTTON", "button")).toBe(true);
    expect(new minimatch.Minimatch("**/*.tsx").match("src/Button.tsx")).toBe(true);
    // minimatch 11에서 makeRe 내보내기는 제거됐다. 소비자는 makeRe를 쓰지 않으므로 match()로 대체 검증한다.
    expect(engine.match(["Button.tsx"], "*.tsx")).toEqual(["Button.tsx"]);
  });

  it("CommonJS의 일반 패널 패턴에 설정된 확장 한도를 적용한다", () => {
    expectExpansionLimit(engine);
    const panels = new engine.Minimatch("{draft,*}/panel-{1..3}.tsx", { optimizationLevel: 2 });
    expect(panels.match("approved/panel-3.tsx")).toBe(true);
    expect(panels.match(".hidden/panel-1.tsx")).toBe(false);
    expect(minimatch.braceExpand("panel-{1..3}")).toEqual(["panel-1", "panel-2", "panel-3"]);
    expect(compatRequire("brace-expansion/package.json").version).toBe("5.0.12");
  });

  it("ESM에서도 패널 패턴 확장 한도와 현재 match API를 유지한다", async () => {
    const entry = importXRequire.resolve("minimatch");
    const esm = await import(pathToFileURL(entry.replace("/commonjs/", "/esm/")).href);
    expectExpansionLimit(esm);
    expect(esm.match(["Button.tsx"], "*.tsx")).toEqual(["Button.tsx"]);
  });

  it("glob 7 callback과 glob 14 Promise가 실제 파일을 동일하게 탐색한다", async () => {
    const directory = mkdtempSync(join(tmpdir(), "toon-glob-compat-"));
    try {
      writeFileSync(join(directory, "Button.tsx"), "");
      writeFileSync(join(directory, "skip.txt"), "");
      const legacyRequire = installedRequire("glob", "7.2.3");
      const legacy = legacyRequire("glob");
      expect(legacyRequire("minimatch/package.json").version).toBe("3.1.5");
      const currentRequire = installedRequire("glob", "14.0.7");
      const current = currentRequire("glob");
      // glob 14.0.7이 의존하는 minimatch는 lockfile 기준 11.0.10(11.x 수정 버전)이다.
      expect(currentRequire("minimatch/package.json").version).toBe("11.0.10");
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
