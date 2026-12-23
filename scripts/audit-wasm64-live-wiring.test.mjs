import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  auditWaveLiveWiring,
  extractModuleImportSpecifiers,
  main,
  parseArguments,
} from "./audit-wasm64-live-wiring.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

test("parseArguments: 정상 옵션과 잘못된 인자를 정확히 파싱·차단한다", () => {
  const parsed = parseArguments(["--json", "--min-tier-a", "5", "--verbose"]);
  assert.equal(parsed.json, true);
  assert.equal(parsed.minTierA, 5);
  assert.equal(parsed.verbose, true);

  assert.throws(() => parseArguments(["--min-tier-a", "-1"]), /0 이상의 정수/);
  assert.throws(() => parseArguments(["--unknown-flag"]), /알 수 없는 인자/);
});

test("extractModuleImportSpecifiers: 정적·동적 import와 Worker 모듈을 추출하고 타입 전용 참조를 제외한다", () => {
  const source = [
    `import { a } from "./static-a";`,
    `import type { OnlyType } from "./type-only";`,
    `export { b } from "./reexport-b";`,
    `export type { ExportedType } from "./export-type-only";`,
    `export type LazyType = typeof import("./typeof-type-only");`,
    `const dyn = () => import(/* @vite-ignore */ "./dynamic-c");`,
    `// import("./commented-out");`,
    `const worker = () => new Worker(new URL("./bake.worker.ts", import.meta.url), { type: "module" });`,
    `// new Worker(new URL("./commented-out.worker.ts", import.meta.url));`,
    `const page = new URL("./not-a-module", location.href);`,
    `const sourceAsset = new URL("./source-only.ts", import.meta.url);`,
    `const globalWorker = new globalThis.Worker(new URL("./global.worker.ts", import.meta.url), { type: "module" });`,
    `const shared = new SharedWorker(new URL("./shared.worker.ts", import.meta.url), { type: "module" });`,
  ].join("\n");

  const result = extractModuleImportSpecifiers(source);
  assert.deepEqual(result.specifiers.sort(), ["./bake.worker.ts", "./dynamic-c", "./global.worker.ts", "./reexport-b", "./shared.worker.ts", "./static-a"]);
  assert.equal(result.typeOnlySkippedCount, 3);
});

/** 파일들을 담은 임시 저장소를 만들어 넘기고, 끝나면 지운다. */
function withRepository(files, run) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "wasm-live-wiring-node-test-"));
  try {
    const write = (rel, content) => {
      const abs = path.join(tmpRoot, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content, "utf8");
    };
    for (const [rel, content] of Object.entries(files)) write(rel, content);
    run(tmpRoot, write);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

test("auditWaveLiveWiring + main: Tier A/B/C 분류 및 --min-tier-a 종료 코드를 검증한다", () => {
  withRepository({}, (tmpRoot, write) => {
    write(
      "apps/web/src/app/main.tsx",
      [
        `import { bootStudio } from "@/domains/creator/studio-entry";`,
        `import { openHub } from "@/domains/creator/runtime-loopback-extensions";`,
        `bootStudio(); openHub();`,
      ].join("\n"),
    );
    write(
      "apps/web/src/domains/creator/studio-entry.ts",
      `export const bootStudio = () => import("./wasm64/live");\n`,
    );
    write(
      "apps/web/src/domains/creator/runtime-loopback-extensions/index.ts",
      `export const openHub = () => import("../wasm64/hub");\n`,
    );
    write("apps/web/src/domains/creator/wasm64/live/index.ts", "export const live = true;\n");
    write("apps/web/src/domains/creator/wasm64/hub/index.ts", "export const hub = true;\n");
    write("apps/web/src/domains/creator/wasm64/orphan/index.ts", "export const orphan = true;\n");
    write("apps/web/src/domains/creator/wasm64/loose-file.ts", "export const loose = true;\n");

    const report = auditWaveLiveWiring({ root: tmpRoot });
    assert.deepEqual(report.summary, { totalWaves: 3, tierA: 1, tierB: 1, tierC: 1 });
    assert.deepEqual(report.tiers.tierA, ["live"]);
    assert.deepEqual(report.tiers.tierB, ["hub"]);
    assert.deepEqual(report.tiers.tierC, ["orphan"]);
    assert.ok(report.waves.every((wave) => wave.waveNumber === null));

    const outPass = [];
    const errPass = [];
    const codePass = main(["--root", tmpRoot, "--json", "--min-tier-a", "1"], {
      log: (msg) => outPass.push(msg),
      error: (msg) => errPass.push(msg),
    });
    assert.equal(codePass, 0);
    assert.equal(errPass.length, 0);
    assert.equal(JSON.parse(outPass.join("\n")).gate.passed, true);

    const outFail = [];
    const errFail = [];
    const codeFail = main(["--root", tmpRoot, "--min-tier-a", "2"], {
      log: (msg) => outFail.push(msg),
      error: (msg) => errFail.push(msg),
    });
    assert.equal(codeFail, 1);
    assert.match(errFail.join("\n"), /회귀 게이트 실패/);
  });
});

test("auditWaveLiveWiring: Worker로만 부르는 묶음도 직접 연결로 센다", () => {
  withRepository({
    "apps/web/src/app/main.tsx": `new Worker(new URL("../domains/creator/bake.worker.ts", import.meta.url), { type: "module" });\nimport("@/domains/creator/runtime-loopback-extensions");\n`,
    "apps/web/src/domains/creator/bake.worker.ts": `import { bake } from "./wasm64/baker";\nbake();\n`,
    "apps/web/src/domains/creator/runtime-loopback-extensions/index.ts": `export { bake } from "../wasm64/baker";\n`,
    "apps/web/src/domains/creator/wasm64/baker/index.ts": "export const bake = () => undefined;\n",
  }, (root) => {
    const report = auditWaveLiveWiring({ root });
    assert.deepEqual(report.summary, { totalWaves: 1, tierA: 1, tierB: 0, tierC: 0 });
    assert.deepEqual(report.waves[0].directImporters, ["apps/web/src/domains/creator/bake.worker.ts"]);
  });
});

test("main: 묶음이나 허브 폴더를 찾지 못하면 0개로 세지 않고 실패한다", () => {
  const entry = { "apps/web/src/app/main.tsx": "export {};\n" };
  const hub = { "apps/web/src/domains/creator/runtime-loopback-extensions/index.ts": "export {};\n" };
  const bundle = { "apps/web/src/domains/creator/wasm64/kernel/index.ts": "export {};\n" };
  const run = (files) => {
    const errors = [];
    let code = -1;
    withRepository(files, (root) => {
      code = main(["--root", root, "--json", "--min-tier-a", "0"], { log: () => undefined, error: (msg) => errors.push(msg) });
    });
    return { code, message: errors.join("\n") };
  };

  // 폴더 이름이 바뀌면 묶음이 0개가 되고, 허브 이름이 바뀌면 모두 직접 연결로 보인다. 둘 다 통과로 넘어가면 안 된다.
  const withoutBundles = run({ ...entry, ...hub, "apps/web/src/domains/creator/wasm64/loose-file.ts": "export {};\n" });
  assert.equal(withoutBundles.code, 2);
  assert.match(withoutBundles.message, /묶음 폴더를 하나도 찾지 못했어요.*domains\/creator\/wasm64/);

  const withoutHub = run({ ...entry, ...bundle });
  assert.equal(withoutHub.code, 2);
  assert.match(withoutHub.message, /허브 폴더를 찾을 수 없어요.*runtime-loopback-extensions/);

  assert.equal(run({ ...entry, ...hub, ...bundle }).code, 0);
});
