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

test("extractModuleImportSpecifiers: 정적·동적 import를 추출하고 타입 전용 참조를 제외한다", () => {
  const source = [
    `import { a } from "./static-a";`,
    `import type { OnlyType } from "./type-only";`,
    `export { b } from "./reexport-b";`,
    `export type { ExportedType } from "./export-type-only";`,
    `export type LazyType = typeof import("./typeof-type-only");`,
    `const dyn = () => import(/* @vite-ignore */ "./dynamic-c");`,
    `// import("./commented-out");`,
  ].join("\n");

  const result = extractModuleImportSpecifiers(source);
  assert.deepEqual(result.specifiers.sort(), ["./dynamic-c", "./reexport-b", "./static-a"]);
  assert.equal(result.typeOnlySkippedCount, 3);
});

test("auditWaveLiveWiring + main: Tier A/B/C 분류 및 --min-tier-a 종료 코드를 검증한다", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "wave-live-wiring-node-test-"));
  try {
    const write = (rel, content) => {
      const abs = path.join(tmpRoot, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content, "utf8");
    };

    write(
      "apps/web/src/app/main.tsx",
      [
        `import { bootStudio } from "@/domains/creator/studio-entry";`,
        `import { openHub } from "@/domains/creator/studio-supergap-runtime-hub";`,
        `bootStudio(); openHub();`,
      ].join("\n"),
    );
    write(
      "apps/web/src/domains/creator/studio-entry.ts",
      `export const bootStudio = () => import("./wasm64-wave10-live");\n`,
    );
    write(
      "apps/web/src/domains/creator/studio-supergap-runtime-hub/index.ts",
      `export const openHub = () => import("../wasm64-wave20-hub");\n`,
    );
    write("apps/web/src/domains/creator/wasm64-wave10-live/index.ts", "export const live = true;\n");
    write("apps/web/src/domains/creator/wasm64-wave20-hub/index.ts", "export const hub = true;\n");
    write("apps/web/src/domains/creator/wasm64-wave30-orphan/index.ts", "export const orphan = true;\n");

    const report = auditWaveLiveWiring({ root: tmpRoot });
    assert.deepEqual(report.summary, { totalWaves: 3, tierA: 1, tierB: 1, tierC: 1 });
    assert.deepEqual(report.tiers.tierA, ["wasm64-wave10-live"]);
    assert.deepEqual(report.tiers.tierB, ["wasm64-wave20-hub"]);
    assert.deepEqual(report.tiers.tierC, ["wasm64-wave30-orphan"]);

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
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
