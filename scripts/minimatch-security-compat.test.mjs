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
    expect(importXRequire("minimatch/package.json").version).toBe("11.0.31");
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

  it("glob 15 Promise API와 asar가 쓰는 sync 탐색이 실제 파일을 찾는다", async () => {
    const directory = mkdtempSync(join(tmpdir(), "toon-glob-compat-"));
    try {
      writeFileSync(join(directory, "Button.tsx"), "");
      writeFileSync(join(directory, "skip.txt"), "");
      const currentRequire = installedRequire("glob", "15.0.14");
      const current = currentRequire("glob");
      // GHSA-c6wh-w8c3-cv3g · #187 · #188 · #191 · GHSA-w4g8-mp59-hhc3(#195): glob 7 경로는 asar 4·
      // chrome-launcher 1·temp 패치로 제거했고 lockfile의 glob 15.0.14 + minimatch 11.0.31만 남긴다.
      expect(currentRequire("glob/package.json").version).toBe("15.0.14");
      expect(currentRequire("minimatch/package.json").version).toBe("11.0.31");
      expect(current.globSync("*.tsx", { cwd: directory })).toEqual(["Button.tsx"]);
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

describe("css-what 8.1.0 및 protobufjs 7.6.6 보안 패치 소비자 호환", () => {
  it("@capacitor/assets -> node-html-parser -> css-select 경로에서 css-what 8.1.0을 로드하고 구조 구분자·심층 중첩 공격을 방어한다", () => {
    const mobileRequire = createRequire(join(process.cwd(), "apps", "mobile", "package.json"));
    const capacitorAssetsRequire = createRequire(mobileRequire.resolve("@capacitor/assets/package.json"));
    const htmlParserRequire = createRequire(capacitorAssetsRequire.resolve("node-html-parser/package.json"));
    const cssSelectRequire = createRequire(htmlParserRequire.resolve("css-select/package.json"));

    expect(cssSelectRequire("css-what/package.json").version).toBe("8.1.0");
    const cssWhat = cssSelectRequire("css-what");
    const { parse: parseHtml } = capacitorAssetsRequire("node-html-parser");

    const doc = parseHtml(
      '<!doctype html><html><head><link rel="icon" href="/favicon.png"><meta name="theme-color" content="#10182d"></head><body><div class="panel active"><span>컷 1</span></div></body></html>',
    );
    expect(doc.querySelector('link[rel="icon"]')?.getAttribute("href")).toBe("/favicon.png");
    expect(doc.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#10182d");
    expect(doc.querySelectorAll("body > div.panel.active:not(.hidden) span").map((node) => node.text)).toEqual(["컷 1"]);

    // GHSA-4x64-245j-54h4: 원시 CSS 블록 구분자를 선택자로 허용하지 않는다.
    expect(() => cssWhat.parse("a { color: red }")).toThrow();

    // GHSA-2xp8-p559-r942 · GHSA-9j36-46c5-8qff: 깊은 중첩 선택자 파싱·직렬화가 콜스택을 소진하지 않는다.
    const deepSelector = `${":is(".repeat(3000)}a.panel${")".repeat(3000)}`;
    const parsedAst = cssWhat.parse(deepSelector);
    expect(cssWhat.stringify(parsedAst)).toBe(deepSelector);
  });

  it("onnxruntime-web 경로에서 protobufjs 7.6.6을 로드하고 Any.fromObject 재귀 한도와 경계 초과 디코딩을 방어한다", () => {
    const ortRequire = createRequire(realpathSync(join(
      process.cwd(), "node_modules", "onnxruntime-web", "package.json",
    )));
    expect(ortRequire("protobufjs/package.json").version).toBe("7.6.6");
    const protobuf = ortRequire("protobufjs");

    const root = new protobuf.Root();
    root.define("google.protobuf").add(
      new protobuf.Type("Any")
        .add(new protobuf.Field("type_url", 1, "string"))
        .add(new protobuf.Field("value", 2, "bytes")),
    );
    root.add(new protobuf.Type("CutLeaf").add(new protobuf.Field("title", 1, "string")));
    root.add(
      new protobuf.Type("CutEnvelope")
        .add(new protobuf.Field("leaf", 1, "CutLeaf"))
        .add(new protobuf.Field("index", 2, "uint32")),
    );
    root.add(
      new protobuf.Type("AnyBox").add(new protobuf.Field("inner", 1, "google.protobuf.Any")),
    );
    root.resolveAll();

    const AnyType = root.lookupType("google.protobuf.Any");
    const CutEnvelope = root.lookupType("CutEnvelope");

    const encoded = CutEnvelope.encode(
      CutEnvelope.create({ leaf: { title: "1화" }, index: 7 }),
    ).finish();
    expect(CutEnvelope.decode(encoded).toJSON()).toEqual({
      leaf: { title: "1화" },
      index: 7,
    });

    // GHSA-vr58-973w-rrxh: 중첩 Any.fromObject 무제한 재귀를 깊이 제한으로 차단한다.
    let nestedAny = { "@type": "/CutLeaf", title: "leaf" };
    for (let depth = 0; depth < 120; depth += 1) {
      nestedAny = { "@type": "/AnyBox", inner: nestedAny };
    }
    expect(() => AnyType.fromObject(nestedAny)).toThrow(/depth exceeded/iu);

    // GHSA-85hq-9rm8-3w8q: 하위 메시지 길이 선언이 상위 경계를 넘어가면 디코딩을 거부한다.
    const malformedBytes = Uint8Array.from([0x0a, 0x02, 0x0a, 0x0a, 0x41, 0x42, 0x10, 0x07]);
    expect(() => CutEnvelope.decode(malformedBytes)).toThrow();
  });
});
