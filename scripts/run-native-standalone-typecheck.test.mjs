import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const resolveRepo = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const manifest = (path) => JSON.parse(readFileSync(resolveRepo(path), "utf8"));

test("독립 검사만 네이티브 컴파일러를 사용하고 배포 빌드와 Compiler API는 기존 도구를 유지한다", () => {
  for (const app of ["api", "admin-web", "brush-lab", "desktop", "desktop-sync", "mobile"]) {
    const { scripts } = manifest(`apps/${app}/package.json`);
    assert.match(scripts.typecheck, /run-native-standalone-typecheck\.mjs/u);
    assert.doesNotMatch(scripts.build ?? "", /run-native-standalone-typecheck\.mjs/u);
  }
  assert.equal(manifest("tools/typescript-native/package.json").devDependencies.typescript, "7.1.2");
  assert.match(manifest("package.json").devDependencies.typescript, /6\.0\.3/u);
});

test("타입 오류는 진단과 실패 상태를 내보내며 캐시가 있어도 출력 파일을 만들지 않는다", (context) => {
  const scratch = mkdtempSync(join(tmpdir(), "toon-native-typecheck-"));
  (context.onTestFinished ?? context.after).call(context, () => rmSync(scratch, { recursive: true, force: true }));
  writeFileSync(join(scratch, "tsconfig.json"), JSON.stringify({
    compilerOptions: { strict: true, types: [] },
    files: ["example.ts"],
  }));
  const source = join(scratch, "example.ts");
  writeFileSync(source, "const sample: number = 42;\n");
  const launch = () => spawnSync(process.execPath, [
    resolveRepo("scripts/run-native-standalone-typecheck.mjs"), "tsconfig.json", "example.tsbuildinfo",
  ], {
    cwd: scratch,
    encoding: "utf8",
    env: { ...process.env, TOONSTUDIO_TSGO_LOCK_DIR: join(scratch, "host-lock") },
  });

  const valid = launch();
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  assert.equal(existsSync(join(scratch, "example.tsbuildinfo")), true);
  assert.equal(existsSync(join(scratch, "example.js")), false);

  writeFileSync(source, 'const sample: number = "incorrect";\n');
  const invalid = launch();
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stdout + invalid.stderr, /error TS2322/u);
  assert.equal(existsSync(join(scratch, "example.js")), false);
});
