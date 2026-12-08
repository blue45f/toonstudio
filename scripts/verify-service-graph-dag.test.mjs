import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const { describe, it } = process.env.VITEST ? await import("vitest") : await import("node:test");

import { verifyServiceGraphDag } from "./verify-service-graph-dag.mjs";

function createTempRepoFixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "service-graph-dag-"));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, "utf8");
  }
  return dir;
}

describe("verify-service-graph-dag", () => {
  it("실제 저장소는 순환 의존·고아 기능·잘못된 라우트 없이 통과한다", async () => {
    const report = await verifyServiceGraphDag({ rootDir: process.cwd() });
    assert.equal(report.ok, true, JSON.stringify(report.violations, null, 2));
    assert.ok(report.scannedRuntimeFiles > 50);
    assert.ok(report.architectureModulesChecked >= 3);
    assert.ok(report.featureGraph);
    assert.equal(report.featureGraph.cycleCount, 0);
    assert.equal(report.featureGraph.orphanNodeIds.length, 0);
    assert.equal(report.featureGraph.reachableCount, report.featureGraph.nodeCount);
  });

  it("shared -> domains 레이어 역전과 모듈 순환 의존을 정확히 차단한다", async () => {
    const dir = createTempRepoFixture({
      "apps/web/src/shared/architecture/alpha.ts":
        'import { beta } from "./beta";\nimport { bad } from "@/domains/creator/evil";\nexport const alpha = () => beta() + bad();\n',
      "apps/web/src/shared/architecture/beta.ts":
        'import { alpha } from "./alpha";\nexport const beta = () => alpha();\n',
      "apps/web/src/domains/creator/evil.ts":
        "export const bad = () => 1;\n",
      "apps/web/src/shared/architecture/studio-feature-graph.ts": `
export const STUDIO_FEATURE_ENTRY_ROOTS = ["root"] as const;
export const STUDIO_FEATURE_NODES = [
  { id: "root", route: "/create", toolIds: [], dependsOn: [], nextSteps: [] },
];
`,
    });

    try {
      const report = await verifyServiceGraphDag({ rootDir: dir });
      assert.equal(report.ok, false);
      const types = new Set(report.violations.map((v) => v.type));
      assert.ok(types.has("layer-shared-to-domains"));
      assert.ok(types.has("architecture-module-cycle"));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("기능 그래프의 순환·고아 노드·레거시 금지 경로를 모두 검출한다", async () => {
    const dir = createTempRepoFixture({
      "apps/web/src/shared/architecture/studio-feature-graph.ts": `
export const STUDIO_FEATURE_ENTRY_ROOTS = ["root"] as const;
export const STUDIO_FEATURE_NODES = [
  { id: "root", route: "/create", toolIds: [], dependsOn: [], nextSteps: ["loopA"] },
  { id: "loopA", route: "/studio/canvas", toolIds: [], dependsOn: ["root"], nextSteps: ["loopB"] },
  { id: "loopB", route: "/shaper", toolIds: [], dependsOn: ["loopA"], nextSteps: ["loopA"] },
  { id: "orphan", route: "/studio/bg3d", toolIds: [], dependsOn: ["orphan"], nextSteps: [] },
];
`,
    });

    try {
      const report = await verifyServiceGraphDag({ rootDir: dir });
      assert.equal(report.ok, false);
      const types = new Set(report.violations.map((v) => v.type));
      assert.ok(types.has("feature-graph-cycle"));
      assert.ok(types.has("feature-depends-cycle"));
      assert.ok(types.has("feature-orphan-node"));
      assert.ok(types.has("feature-legacy-route"));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
