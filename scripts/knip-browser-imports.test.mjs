import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
const root = fileURLToPath(new URL("../", import.meta.url));
const knip = fileURLToPath(new URL("../bin/knip.js", import.meta.resolve("knip")));

test("Knip은 브라우저 helper의 실제 Vite import를 해석하고 없는 파일은 계속 거부한다", async () => {
  const config = JSON.parse(await fs.readFile(path.join(root, "knip.json"), "utf8"));
  const sources = await Promise.all(["creative-workspace-feature-browser.mjs", "creative-workspace-storage-browser.mjs"]
    .map((file) => fs.readFile(path.join(root, "scripts/lib", file), "utf8")));
  const specifiers = [...new Set(sources.flatMap((source) => [...source.matchAll(/import\(\s*["'](\/src\/[^"']+)["']\s*\)/gu)]
    .map((match) => match[1])))];
  assert.equal(specifiers.length, 11, "두 helper의 검증 대상 import를 문자열 변수나 예외로 숨기지 않습니다.");
  const fixture = await fs.mkdtemp(path.join(os.tmpdir(), "knip-browser-imports-"));
  try {
    for (const specifier of specifiers) {
      const target = "apps/web" + specifier;
      assert((await fs.stat(path.join(root, target))).isFile(), `${specifier}: 실제 제품 파일이 있어야 합니다.`);
      const file = path.join(fixture, target);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, "export const browserImportFixture = true;\n");
    }
    await fs.mkdir(path.join(fixture, "scripts"), { recursive: true });
    await fs.writeFile(path.join(fixture, "package.json"), JSON.stringify({ name: "browser-import-fixture", private: true, type: "module" }));
    await fs.writeFile(path.join(fixture, "knip.json"), JSON.stringify({ ...config,
      entry: ["scripts/probe.mjs"], project: ["scripts/probe.mjs", "apps/web/src/**/*.ts"],
    }));
    const entry = path.join(fixture, "scripts/probe.mjs");
    await fs.writeFile(entry, specifiers.map((specifier) => `await import(${JSON.stringify(specifier)});`).join("\n"));
    const run = () => spawnSync(process.execPath, [knip, "--directory", fixture, "--include", "unlisted,unresolved", "--no-progress"],
      { encoding: "utf8", timeout: 30000 });
    const resolved = run();
    assert.ifError(resolved.error);
    assert.equal(resolved.status, 0, resolved.stdout + resolved.stderr);

    const missing = "/src/domains/creator/generative/creative-tools/missing-browser-import-fixture.ts";
    await fs.appendFile(entry, `\nawait import(${JSON.stringify(missing)});\n`);
    const rejected = run();
    assert.ifError(rejected.error);
    assert.equal(rejected.status, 1, "존재하지 않는 Vite 대상은 unresolved 오류로 검사에 실패해야 합니다.");
    assert.match(rejected.stdout + rejected.stderr, /Unresolved imports \(1\)/u);
    assert.match(rejected.stdout + rejected.stderr, /missing-browser-import-fixture/u);
  } finally { await fs.rm(fixture, { recursive: true, force: true }); }
});
