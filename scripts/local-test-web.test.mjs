import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

import { resolveConfig } from "vite";

import { createLocalTestWebConfig } from "./local-test-web.mjs";

test("웹 기동은 루프백만 사용하고 저장소 dotenv 파일을 불러오지 않는다", () => {
  const config = createLocalTestWebConfig({ root: "/tmp/example", port: "5173", cacheDir: "/tmp/qa-vite" });
  assert.equal(config.envDir, false);
  assert.equal(config.cacheDir, "/tmp/qa-vite");
  assert.deepEqual(config.server, { host: "127.0.0.1", port: 5173, strictPort: true });
  assert.throws(() => createLocalTestWebConfig({ root: "/tmp/example", port: "5173junk" }), /포트/u);
});


test("실제 Vite 환경 병합에서도 저장소 dotenv를 읽지 않는다", async () => {
  const root = await mkdtemp(join(tmpdir(), "toon-vite-env-test-"));
  try {
    const configDir = join(root, "apps/web");
    await mkdir(configDir, { recursive: true });
    await writeFile(join(root, ".env"), "VITE_TEST_DOTENV_SENTINEL=do-not-import\n");
    await writeFile(join(configDir, "vite.config.ts"), `export default { root: ${JSON.stringify(root)}, envDir: ${JSON.stringify(root)} };`);
    const normal = await resolveConfig({ configFile: join(configDir, "vite.config.ts") }, "serve");
    assert.equal(normal.env.VITE_TEST_DOTENV_SENTINEL, "do-not-import");
    const isolated = await resolveConfig(createLocalTestWebConfig({ root, port: 5173 }), "serve");
    assert.equal(isolated.env.VITE_TEST_DOTENV_SENTINEL, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
