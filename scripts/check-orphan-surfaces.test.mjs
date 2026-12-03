import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  evaluateOrphanSurfaces,
  formatKoreanSummary,
  main,
  parseCliArgs,
  scanOrphanSurfaces,
  stripCommentsPreservingStrings,
} from "./check-orphan-surfaces.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

function createFixture(files) {
  const root = mkdtempSync(join(tmpdir(), "toonstudio-orphan-surfaces-"));
  for (const [relPath, content] of Object.entries(files)) {
    const abs = join(root, relPath);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
  }
  return {
    root,
    dispose: () => rmSync(root, { recursive: true, force: true }),
  };
}

test("정적·동적 import와 별칭(@/)로 연결된 서피스는 통과시키고 비테스트 참조 0건 고아 서피스만 정확히 탐지한다", () => {
  const fixture = createFixture({
    "apps/web/src/app/routes/HomeRoute.tsx": `
      import { ConnectedPage } from "@/domains/home/ConnectedPage";
      const LazyDialog = () => import("../../domains/creator/LazyWiredDialog");
      export { ConnectedPage, LazyDialog };
    `,
    "apps/web/src/domains/home/ConnectedPage.tsx": "export function ConnectedPage() { return null; }",
    "apps/web/src/domains/creator/LazyWiredDialog.tsx": "export function LazyWiredDialog() { return null; }",
    "apps/web/src/domains/creator/OrphanPanel.tsx": "export function OrphanPanel() { return null; }",
    "apps/web/src/domains/creator/TestOnlyWorkspace.tsx": "export function TestOnlyWorkspace() { return null; }",
    "apps/web/src/domains/creator/TestOnlyWorkspace.test.tsx": `
      import { TestOnlyWorkspace } from "./TestOnlyWorkspace";
      console.log(TestOnlyWorkspace);
    `,
    "apps/web/src/domains/creator/CommentedOutHub.tsx": "export function CommentedOutHub() { return null; }",
    "apps/web/src/domains/creator/Holder.tsx": `
      // import { CommentedOutHub } from "./CommentedOutHub";
      /* import("./CommentedOutHub"); */
      export const x = "https://example.com/not-a-comment";
    `,
    "apps/web/src/domains/creator/helper-util.ts": "export const value = 1;",
  });

  try {
    const scan = scanOrphanSurfaces({ root: fixture.root });
    assert.equal(scan.scannedSurfaces, 5);
    assert.equal(scan.orphanCount, 3);
    assert.deepEqual(
      scan.orphans.map((item) => [item.path, item.kind, item.status]),
      [
        ["apps/web/src/domains/creator/CommentedOutHub.tsx", "Hub", "unreferenced"],
        ["apps/web/src/domains/creator/OrphanPanel.tsx", "Panel", "unreferenced"],
        ["apps/web/src/domains/creator/TestOnlyWorkspace.tsx", "Workspace", "test-only"],
      ],
    );
    assert.equal(scan.byKind.Hub, 1);
    assert.equal(scan.byKind.Panel, 1);
    assert.equal(scan.byKind.Workspace, 1);
    assert.equal(scan.byKind.Page, 0);
    assert.equal(scan.byKind.Dialog, 0);
  } finally {
    fixture.dispose();
  }
});

test("기준선/허용목록(--write-baseline / --check)은 기존 항목은 허용하고 신규 고아 서피스만 즉시 차단한다", () => {
  const fixture = createFixture({
    "apps/web/src/domains/creator/ExistingDeck.tsx": "export function ExistingDeck() { return null; }",
  });

  try {
    const logs = [];
    const errors = [];
    const writeCode = main(
      ["--root", fixture.root, "--write-baseline"],
      { log: (msg) => logs.push(msg), error: (msg) => errors.push(msg) },
    );
    assert.equal(writeCode, 0);
    const baseline = JSON.parse(readFileSync(join(fixture.root, "scripts/orphan-surfaces-baseline.json"), "utf8"));
    assert.deepEqual(baseline.entries, ["apps/web/src/domains/creator/ExistingDeck.tsx"]);

    // 변경 없으면 --check 통과
    assert.equal(
      main(["--root", fixture.root, "--check"], { log: () => {}, error: () => {} }),
      0,
    );

    // 신규 고아 Dialog 추가 시 --check 실패(exit 1)
    writeFileSync(
      join(fixture.root, "apps/web/src/domains/creator/BrandNewOrphanDialog.tsx"),
      "export function BrandNewOrphanDialog() { return null; }",
      "utf8",
    );
    const jsonOut = [];
    const failErrors = [];
    const failCode = main(
      ["--root", fixture.root, "--check", "--json"],
      { log: (msg) => jsonOut.push(msg), error: (msg) => failErrors.push(msg) },
    );
    assert.equal(failCode, 1);
    const parsed = JSON.parse(jsonOut.join("\n"));
    assert.equal(parsed.ok, false);
    assert.equal(parsed.newOrphanCount, 1);
    assert.equal(parsed.newOrphans[0].path, "apps/web/src/domains/creator/BrandNewOrphanDialog.tsx");
    assert.match(failErrors.join("\n"), /신규 고아 UI 서피스 1건/u);
  } finally {
    fixture.dispose();
  }
});

test("CLI 옵션 검증, 주석 제거, 한국어 요약 포맷이 올바르게 동작한다", () => {
  assert.throws(() => parseCliArgs(["--check", "--write-baseline"]), /함께 사용할 수 없습니다/u);
  assert.throws(() => parseCliArgs(["--unknown-flag"]), /알 수 없는 옵션/u);
  assert.equal(parseCliArgs(["--allowlist", "custom.json", "--check"]).baseline, "custom.json");

  const stripped = stripCommentsPreservingStrings('const u = "http://a//b"; // comment\n/* block */ const y = 1;');
  assert.ok(stripped.includes('"http://a//b"'));
  assert.ok(!stripped.includes("comment"));
  assert.ok(!stripped.includes("block"));

  const evaluated = evaluateOrphanSurfaces({
    scan: {
      tool: "check-orphan-surfaces",
      elapsedMs: 42,
      scannedSourceFiles: 100,
      scannedSurfaces: 10,
      orphanCount: 1,
      byKind: { Panel: 1, Page: 0, Workspace: 0, Hub: 0, Deck: 0, Dialog: 0 },
      orphans: [{ path: "apps/web/src/domains/creator/NewOrphanPanel.tsx", kind: "Panel", status: "unreferenced", testImporterCount: 0 }],
    },
    baselineEntries: ["apps/web/src/domains/creator/FixedPage.tsx"],
  });
  const summary = formatKoreanSummary(evaluated);
  assert.match(summary, /신규 고아: 1개/u);
  assert.match(summary, /정리 완료 항목: 1개/u);
  assert.match(summary, /NewOrphanPanel\.tsx/u);
});
