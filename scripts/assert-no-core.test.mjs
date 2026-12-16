import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { expect, it } from "vitest";

it("폐기된 패키지·깊은 import·빌드 참조를 차단하고 외부 문서 URL은 허용한다", () => {
  const root = mkdtempSync(join(import.meta.dirname, "../.core-guard-"));
  const file = (path, text) => {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  };
  const script = join(root, "scripts/assert-no-core.mts");
  const run = () => spawnSync(process.execPath, [script], { encoding: "utf8" });
  try {
    mkdirSync(dirname(script));
    copyFileSync(new URL("./assert-no-core.mts", import.meta.url), script);
    file("dist/vendor.js", 'const url = "https://github.com/nestjs/nest/blob/main/packages/core/package.json";');
    const clean = run();
    expect(clean.status, clean.stderr).toBe(0);
    const retired = "@toonstudio/core";
    const oldSource = "core/src";
    const paths = {
      "package.json": JSON.stringify({ dependencies: { [retired]: "workspace:*" } }),
      "apps/web/a.ts": `export { value } from '${retired}/production/scope';`,
      "apps/api/b.ts": `import(\`${retired}/catalog\`)`,
      "packages/contracts/c.ts": `require('../${oldSource}/types')`,
      "dist/assets/chunk.js": `require('../../packages/${oldSource}/production')`,
    };
    for (const [path, text] of Object.entries(paths)) file(path, text);
    const result = run();
    expect(result.status).toBe(1);
    for (const path of Object.keys(paths)) expect(result.stderr).toContain(`ASSERT_NO_CORE_FAIL: ${path} `);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
