import assert from "node:assert/strict";

import {
  DEFAULT_ROUTES,
  DEFAULT_WASM_PATH,
  evaluateSmokeReport,
  parseSmokeArgs,
} from "./verify-production-browser-smoke.mjs";

const { describe, it } = process.env.VITEST ? await import("vitest") : await import("node:test");

function makeCleanCheck(overrides = {}) {
  return {
    viewport: "desktop",
    route: "/studio/bg3d",
    crossOriginIsolated: true,
    scrollWidth: 1440,
    innerWidth: 1440,
    brokenImages: [],
    consoleErrors: [],
    pageErrors: [],
    httpErrors: [],
    ...overrides,
  };
}

describe("parseSmokeArgs", () => {
  it("기본 라우트·WASM 경로와 정수 인자를 파싱한다", () => {
    const parsed = parseSmokeArgs(["--url", "https://www.toonstudio.cloud/"]);
    assert.deepEqual(parsed, {
      help: false,
      url: "https://www.toonstudio.cloud",
      routes: [...DEFAULT_ROUTES],
      expectWasmExports: 0,
      wasmPath: DEFAULT_WASM_PATH,
      json: false,
    });
  });

  it("사용자 지정 옵션과 = 형식을 모두 파싱한다", () => {
    const parsed = parseSmokeArgs([
      "--url=http://127.0.0.1:4173",
      "--routes",
      " /studio/bg3d , /studio/character , /library ",
      "--expect-wasm-exports=12",
      "--wasm-path=/wasm/custom.wasm",
      "--json",
    ]);
    assert.equal(parsed.url, "http://127.0.0.1:4173");
    assert.deepEqual(parsed.routes, ["/studio/bg3d", "/studio/character", "/library"]);
    assert.equal(parsed.expectWasmExports, 12);
    assert.equal(parsed.wasmPath, "/wasm/custom.wasm");
    assert.equal(parsed.json, true);
  });

  it("누락·잘못된 URL·잘못된 경로·음수 export 수·알 수 없는 옵션을 거부한다", () => {
    assert.throws(() => parseSmokeArgs([]), /--url/);
    assert.throws(() => parseSmokeArgs(["--url", "ftp://example.com"]), /http\/https/);
    assert.throws(() => parseSmokeArgs(["--url", "not-a-url"]), /유효하지 않은 URL/);
    assert.throws(() => parseSmokeArgs(["--url", "http://127.0.0.1:4173", "--routes", "studio/bg3d"]), /'\/'/);
    assert.throws(() => parseSmokeArgs(["--url", "http://127.0.0.1:4173", "--expect-wasm-exports", "-1"]), /정수/);
    assert.throws(() => parseSmokeArgs(["--url", "http://127.0.0.1:4173", "--wasm-path", "wasm/a.wasm"]), /'\/'/);
    assert.throws(() => parseSmokeArgs(["--url", "http://127.0.0.1:4173", "--unknown"]), /알 수 없는 옵션/);
    assert.throws(() => parseSmokeArgs(["--url"]), /값이 필요/);
  });

  it("--help는 --url 없이도 도움말 플래그를 반환한다", () => {
    assert.equal(parseSmokeArgs(["--help"]).help, true);
  });
});

describe("evaluateSmokeReport", () => {
  it("모든 지표가 정상이면 통과한다", () => {
    const verdict = evaluateSmokeReport({
      expectWasmExports: 0,
      checks: [
        makeCleanCheck({ viewport: "desktop", route: "/studio/bg3d" }),
        makeCleanCheck({ viewport: "mobile", route: "/studio/character", scrollWidth: 375, innerWidth: 375 }),
      ],
    });
    assert.equal(verdict.ok, true);
    assert.deepEqual(verdict.failures, []);
    assert.deepEqual(verdict.summary, { totalChecks: 2, failedChecks: 0, wasmChecked: false });
  });

  it("빈 점검 결과와 각 런타임 결함을 개별적으로 실패 처리한다", () => {
    assert.equal(evaluateSmokeReport({ checks: [] }).ok, false);
    const verdict = evaluateSmokeReport({
      expectWasmExports: 0,
      checks: [
        makeCleanCheck({
          crossOriginIsolated: false,
          scrollWidth: 1480,
          brokenImages: ["/missing.png"],
          consoleErrors: ["boom"],
          pageErrors: ["ReferenceError"],
          httpErrors: ["404 https://example.com/a.js"],
          navigationError: "net::ERR_FAILED",
        }),
      ],
    });
    assert.equal(verdict.ok, false);
    assert.equal(verdict.failures.length, 7);
    assert.match(verdict.failures.join("\n"), /crossOriginIsolated/);
    assert.match(verdict.failures.join("\n"), /가로 오버플로/);
    assert.match(verdict.failures.join("\n"), /깨진 이미지/);
    assert.match(verdict.failures.join("\n"), /console\.error/);
    assert.match(verdict.failures.join("\n"), /pageerror/);
    assert.match(verdict.failures.join("\n"), /HTTP >= 400/);
    assert.match(verdict.failures.join("\n"), /이동 실패/);
  });

  it("WASM export·포인터 폭·ABI 버전을 검증한다", () => {
    const pass = evaluateSmokeReport({
      expectWasmExports: 10,
      checks: [makeCleanCheck()],
      wasm: { ok: true, pointerWidthBits: 64, abiVersion: 1, exportCount: 12 },
    });
    assert.equal(pass.ok, true);
    assert.equal(pass.summary.wasmChecked, true);

    assert.equal(
      evaluateSmokeReport({
        expectWasmExports: 10,
        checks: [makeCleanCheck()],
        wasm: { ok: false, error: "HTTP 404" },
      }).ok,
      false,
    );
    assert.equal(
      evaluateSmokeReport({
        expectWasmExports: 10,
        checks: [makeCleanCheck()],
        wasm: { ok: true, pointerWidthBits: 32, abiVersion: 1, exportCount: 12 },
      }).ok,
      false,
    );
    assert.equal(
      evaluateSmokeReport({
        expectWasmExports: 10,
        checks: [makeCleanCheck()],
        wasm: { ok: true, pointerWidthBits: 64, abiVersion: 2, exportCount: 12 },
      }).ok,
      false,
    );
    assert.equal(
      evaluateSmokeReport({
        expectWasmExports: 10,
        checks: [makeCleanCheck()],
        wasm: { ok: true, pointerWidthBits: 64, abiVersion: 1, exportCount: 9 },
      }).ok,
      false,
    );
  });
});
