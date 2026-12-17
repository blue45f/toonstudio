import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * 음성 인식 워커가 기대는 transformers.js 내부 동작을 설치본 문자열로 고정한다(REA 15회차). 버전을 올리면 이 시험이
 * 먼저 깨지므로, 런타임 주입 순서·장치 선택·wasm 경로·캐시·창 반복·로컬 파일 조회를 다시 읽고 바늘을 고친다.
 * transformers를 import하지 않고 파일만 읽는다(무거운 런타임을 시험에서 평가하지 않는다).
 */
const distDir = dirname(createRequire(import.meta.url).resolve("@huggingface/transformers"));
const webBundle = readFileSync(join(distDir, "transformers.web.js"), "utf8");
const packageJson = JSON.parse(readFileSync(join(distDir, "..", "package.json"), "utf8")) as { version?: unknown };

describe("transformers.js 설치본 계약(모션 웹툰 음성 인식)", () => {
  it("검토한 4.3.2 웹 번들을 쓴다", () => {
    expect(distDir.endsWith("dist")).toBe(true);
    expect(packageJson.version).toBe("4.3.2");
  });

  it("주입한 ONNX Runtime을 모듈 평가 때 받아들인다", () => {
    expect(webBundle).toContain('Symbol.for("onnxruntime")');
    expect(webBundle).toContain("if (ORT_SYMBOL in globalThis)");
  });

  it("device auto는 지원 목록을 그대로 돌려주고, 세션 공급자는 우리가 준 값을 덮지 않는다", () => {
    expect(webBundle).toMatch(/case "auto":\s*return supportedDevices;/u);
    expect(webBundle).toContain("session_options.executionProviders ??= executionProviders;");
  });

  it("wasm 경로가 비어 있을 때만 CDN 주소를 채우고, wasm 캐시는 설정으로 끈다", () => {
    expect(webBundle).toContain("!ONNX_ENV.wasm.wasmPaths");
    expect(webBundle).toContain("const shouldUseWasmCache = env.useWasmCache &&");
  });

  it("30초 창을 2×겹침만큼 이동하며 창마다 generate를 부른다", () => {
    expect(webBundle).toMatch(/const jump = \w+ - 2 \* stride;/u);
    expect(webBundle).toContain("await this.model.generate({");
  });

  it("로컬 모델 파일은 env.fetch로 읽고, http(s)가 아닌 경로의 메타데이터 조회(fetch_file_head)는 네트워크로 가지 않는다", () => {
    expect(webBundle).toContain("response = await getFile(localPath);");
    expect(webBundle).toContain('if (!isValidUrl(urlOrPath, ["http:", "https:"])) {');
  });
});
