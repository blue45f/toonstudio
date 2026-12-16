import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { selectChangedUnitTestTargets } from "./run-changed-unit-tests.mjs";

const { describe, it } = process.env.VITEST ? await import("vitest") : await import("node:test");

describe("selectChangedUnitTestTargets", () => {
  it("수정된 소스 파일의 인접 단위 테스트와 스크립트 테스트를 정확히 매핑한다", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "changed-tests-"));
    try {
      fs.mkdirSync(path.join(tmp, "apps/web/src/domains/catalog"), { recursive: true });
      fs.mkdirSync(path.join(tmp, "scripts"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "apps/web/src/domains/catalog/Sample.tsx"), "export {};");
      fs.writeFileSync(path.join(tmp, "apps/web/src/domains/catalog/Sample.test.tsx"), "export {};");
      fs.writeFileSync(path.join(tmp, "scripts/verify-ui-ux-contracts.test.mjs"), "export {};");
      fs.mkdirSync(path.join(tmp, "scripts/__tests__"), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, "scripts/__tests__/vitest-based-contract.test.mjs"),
        "import { describe, it } from \"vitest\";\ndescribe(\"x\", () => { it(\"y\", () => {}); });\n",
      );

      const plan = selectChangedUnitTestTargets(
        [
          "apps/web/src/domains/catalog/Sample.tsx",
          "scripts/verify-ui-ux-contracts.test.mjs",
          "scripts/__tests__/vitest-based-contract.test.mjs",
        ],
        tmp,
      );
      assert.deepEqual(plan.vitestTargets, [
        "apps/web/src/domains/catalog/Sample.test.tsx",
        "scripts/__tests__/vitest-based-contract.test.mjs",
      ]);
      assert.deepEqual(plan.nodeTestTargets, ["scripts/verify-ui-ux-contracts.test.mjs"]);
      assert.equal(plan.truncatedVitestCount, 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("scripts·deploy의 .mts/.test.mts 및 __tests__ 대응 테스트도 탐지한다", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "changed-mts-tests-"));
    try {
      fs.mkdirSync(path.join(tmp, "scripts"), { recursive: true });
      fs.mkdirSync(path.join(tmp, "deploy/cloudflare-static/src"), { recursive: true });
      fs.mkdirSync(path.join(tmp, "apps/web/src/shared/lib/__tests__"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "scripts/sync-assets.mts"), "export {};");
      fs.writeFileSync(path.join(tmp, "scripts/sync-assets.test.ts"), "export {};");
      fs.writeFileSync(path.join(tmp, "scripts/prep.test.mts"), "export {};");
      fs.writeFileSync(path.join(tmp, "deploy/cloudflare-static/src/nav.ts"), "export {};");
      fs.writeFileSync(path.join(tmp, "deploy/cloudflare-static/src/nav.test.ts"), "export {};");
      fs.writeFileSync(path.join(tmp, "apps/web/src/shared/lib/helper.ts"), "export {};");
      fs.writeFileSync(path.join(tmp, "apps/web/src/shared/lib/__tests__/helper.test.ts"), "export {};");

      const plan = selectChangedUnitTestTargets(
        [
          "scripts/sync-assets.mts",
          "scripts/prep.test.mts",
          "deploy/cloudflare-static/src/nav.ts",
          "apps/web/src/shared/lib/helper.ts",
        ],
        tmp,
      );
      assert.deepEqual(plan.vitestTargets, [
        "apps/web/src/shared/lib/__tests__/helper.test.ts",
        "deploy/cloudflare-static/src/nav.test.ts",
        "scripts/prep.test.mts",
        "scripts/sync-assets.test.ts",
      ]);
      assert.deepEqual(plan.nodeTestTargets, []);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
