import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ANTI_AI_SLOP_RULES,
  BASELINE_SCHEMA,
  BaselineError,
  countSlopInText,
  evaluateAntiAiSlop,
  isTargetSourceFile,
  tightenBaseline,
  validateBaseline,
} from "./check-anti-ai-slop.mjs";

const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");

const SCRIPT = fileURLToPath(new URL("./check-anti-ai-slop.mjs", import.meta.url));
const BASELINE_FILE = "config/anti-ai-slop-ratchet.json";
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function createTempWorkspace(t, files) {
  const root = mkdtempSync(path.join(tmpdir(), "toonstudio-anti-ai-slop-"));
  (t.onTestFinished ?? t.after.bind(t))(() => rmSync(root, { force: true, recursive: true }));
  for (const [relativePath, contents] of Object.entries(files)) {
    const target = path.join(root, relativePath);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, contents, "utf8");
  }
  return root;
}

function runCli(root, args = []) {
  const result = spawnSync(process.execPath, [SCRIPT, "--root", root, ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 30_000,
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    output: `${result.stdout}${result.stderr}`,
  };
}

function makeBaseline(overrides = {}) {
  const counts = Object.fromEntries(ANTI_AI_SLOP_RULES.map((rule) => [rule.id, 0]));
  return {
    schema: BASELINE_SCHEMA,
    updatedAt: "2026-12-01",
    counts: { ...counts, ...overrides },
  };
}

test("7개 AI-슬롭 패턴을 정확히 탐지하고 정상 코드는 0건으로 판정한다", () => {
  const dirty = [
    'import { Sparkles } from "lucide-react";',
    'const badge = "✨";',
    '<h1 className="bg-gradient-to-r bg-clip-text text-transparent tracking-widest">제목</h1>',
    '<button className="transition-all backdrop-blur-md animate-pulse">실행</button>',
    '<span className="animate-ping animate-bounce tracking-[0.22em]">상태</span>',
    'const copy = "압도적 속도로 작업 효율을 극대화하고 차세대 원활한 워크플로우를 가능하게 합니다.";',
  ].join("\n");

  const counts = countSlopInText(dirty);
  assert.equal(counts.sparklesIconOrEmoji, 2);
  assert.equal(counts.bgClipTextGradient, 2);
  assert.equal(counts.transitionAll, 1);
  assert.equal(counts.aiHypeKorean, 5);
  assert.equal(counts.decorativePulsePing, 3);
  assert.equal(counts.trackingWidestKicker, 2);
  assert.equal(counts.backdropBlurGlass, 1);

  const clean = [
    'import { PenTool, SlidersHorizontal } from "lucide-react";',
    '<h1 className="text-foreground tracking-tight">작업실 시작</h1>',
    '<button className="transition-[background-color,border-color,color,transform] duration-150 motion-reduce:transition-none">저장</button>',
    'const copy = "원고 작업에 바로 쓰는 브러시와 배경을 한곳에 모았습니다.";',
  ].join("\n");

  const cleanCounts = countSlopInText(clean);
  for (const rule of ANTI_AI_SLOP_RULES) {
    assert.equal(cleanCounts[rule.id], 0, `${rule.id} 는 0이어야 합니다`);
  }
});

test("스캔 대상은 apps/web/src 의 비테스트 .ts/.tsx/.css 만 포함한다", () => {
  const included = [
    "apps/web/src/shared/components/Button.tsx",
    "apps/web/src/domains/marketing/Page.ts",
    "apps/web/src/domains/marketing/styles.css",
  ];
  const excluded = [
    "apps/web/src/shared/components/Button.test.tsx",
    "apps/web/src/shared/components/Button.spec.ts",
    "apps/web/src/shared/components/Button.stories.tsx",
    "apps/web/src/shared/catalog.generated.ts",
    "apps/web/src/types/global.d.ts",
    "apps/web/src/__tests__/helper.ts",
    "apps/web/src/__fixtures__/sample.tsx",
    "apps/web/src/vendor/third.ts",
    "apps/api/src/index.ts",
    "scripts/check-anti-ai-slop.mjs",
  ];
  for (const file of included) assert.equal(isTargetSourceFile(file), true, file);
  for (const file of excluded) assert.equal(isTargetSourceFile(file), false, file);
});

test("평가 함수는 상한 이하(동일·개선)를 통과시키고 초과 시 위반을 반환한다", () => {
  const baseline = makeBaseline({ sparklesIconOrEmoji: 2, transitionAll: 3 });
  const scan = {
    scannedFiles: 4,
    counts: { ...makeBaseline().counts, sparklesIconOrEmoji: 1, transitionAll: 3 },
    matchedFiles: { ...makeBaseline().counts, sparklesIconOrEmoji: 1, transitionAll: 2 },
    topFiles: Object.fromEntries(ANTI_AI_SLOP_RULES.map((rule) => [rule.id, []])),
  };

  const passResult = evaluateAntiAiSlop({ scan, baseline });
  assert.equal(passResult.violations.length, 0);
  assert.equal(passResult.improvements.length, 1);
  assert.equal(passResult.improvements[0].rule, "sparklesIconOrEmoji");
  assert.equal(passResult.summary.totalDelta, -1);

  const failScan = {
    ...scan,
    counts: { ...scan.counts, transitionAll: 4 },
  };
  const failResult = evaluateAntiAiSlop({ scan: failScan, baseline });
  assert.equal(failResult.violations.length, 1);
  assert.equal(failResult.violations[0].rule, "transitionAll");
  assert.equal(failResult.violations[0].delta, 1);
});

test("기준선 형식 검증은 스키마·카테고리 누락·음수를 거부한다", () => {
  assert.doesNotThrow(() => validateBaseline(makeBaseline()));
  const missingCategory = makeBaseline();
  delete missingCategory.counts.transitionAll;

  for (const broken of [
    null,
    [],
    { ...makeBaseline(), schema: "wrong/1" },
    { ...makeBaseline(), counts: null },
    missingCategory,
    makeBaseline({ transitionAll: -1 }),
    makeBaseline({ transitionAll: 1.5 }),
    { ...makeBaseline(), counts: { ...makeBaseline().counts, extraUnknown: 0 } },
  ]) {
    assert.throws(() => validateBaseline(broken), BaselineError);
  }
});

test("CLI: 상한 이하면 통과(0), 상한 초과면 실패(1), --json 스키마를 준수한다", (t) => {
  const root = createTempWorkspace(t, {
    "apps/web/src/shared/Card.tsx": '<div className="transition-all"><Sparkles /></div>\n',
    "apps/web/src/shared/Card.test.tsx": '<div className="transition-all animate-pulse">✨ 차세대</div>\n',
    [BASELINE_FILE]: `${JSON.stringify(makeBaseline({ sparklesIconOrEmoji: 1, transitionAll: 1 }), null, 2)}\n`,
  });

  const okRun = runCli(root, ["--json"]);
  assert.equal(okRun.status, 0, okRun.output);
  const report = JSON.parse(okRun.stdout);
  assert.equal(report.ok, true);
  assert.equal(typeof report.elapsedMs, "number");
  assert.equal(report.baselinePath, BASELINE_FILE);
  assert.equal(report.scannedFiles, 1);
  assert.equal(report.counts.sparklesIconOrEmoji, 1);
  assert.equal(report.counts.transitionAll, 1);
  assert.equal(report.counts.aiHypeKorean, 0);
  assert.equal(report.ceilings.sparklesIconOrEmoji, 1);
  assert.deepEqual(report.violations, []);
  assert.equal(report.categories.length, ANTI_AI_SLOP_RULES.length);
  assert.equal(report.summary.exceededCount, 0);

  // 상한보다 줄어든 경우에도 통과(0)하고 개선으로 집계한다
  writeFileSync(
    path.join(root, "apps/web/src/shared/Card.tsx"),
    '<div className="transition-[color] duration-150"><PenTool /></div>\n',
    "utf8",
  );
  const improvedRun = runCli(root, ["--json"]);
  assert.equal(improvedRun.status, 0, improvedRun.output);
  const improvedReport = JSON.parse(improvedRun.stdout);
  assert.equal(improvedReport.ok, true);
  assert.equal(improvedReport.improvements.length, 2);

  // 상한을 넘기면 실패(1)한다
  writeFileSync(
    path.join(root, "apps/web/src/shared/Card.tsx"),
    '<div className="transition-all backdrop-blur"><Sparkles /><Sparkles /></div>\n',
    "utf8",
  );
  const failedRun = runCli(root, ["--json"]);
  assert.equal(failedRun.status, 1, failedRun.output);
  const failedReport = JSON.parse(failedRun.stdout);
  assert.equal(failedReport.ok, false);
  assert.deepEqual(
    failedReport.violations.map((item) => item.rule),
    ["sparklesIconOrEmoji", "backdropBlurGlass"],
  );
});

test("CLI: --tighten 은 줄어든 값만 잠그고 증가 항목은 올리지 않으며 --dry-run 을 지원한다", (t) => {
  const root = createTempWorkspace(t, {
    "apps/web/src/domains/marketing/Hero.tsx": '<div className="transition-all">혁신적</div>\n',
    [BASELINE_FILE]: `${JSON.stringify(makeBaseline({ sparklesIconOrEmoji: 2, transitionAll: 1, aiHypeKorean: 0 }), null, 2)}\n`,
  });

  const before = readFileSync(path.join(root, BASELINE_FILE), "utf8");
  const dryTighten = runCli(root, ["--tighten", "--dry-run"]);
  assert.equal(dryTighten.status, 1, "aiHypeKorean 이 상한(0)을 초과했으므로 실패해야 합니다");
  assert.equal(readFileSync(path.join(root, BASELINE_FILE), "utf8"), before);

  // aiHypeKorean 을 제거하고 sparklesIconOrEmoji 개선분만 잠근다
  writeFileSync(
    path.join(root, "apps/web/src/domains/marketing/Hero.tsx"),
    '<div className="transition-all">단정한 화면</div>\n',
    "utf8",
  );
  const tightened = runCli(root, ["--tighten"]);
  assert.equal(tightened.status, 0, tightened.output);
  const nextBaseline = JSON.parse(readFileSync(path.join(root, BASELINE_FILE), "utf8"));
  assert.equal(nextBaseline.counts.sparklesIconOrEmoji, 0);
  assert.equal(nextBaseline.counts.transitionAll, 1);
  assert.equal(nextBaseline.counts.aiHypeKorean, 0);

  // 잠근 뒤 이전 상태로 되돌리면 실패(1)한다
  writeFileSync(
    path.join(root, "apps/web/src/domains/marketing/Hero.tsx"),
    '<div className="transition-all"><Sparkles /></div>\n',
    "utf8",
  );
  assert.equal(runCli(root).status, 1);
});

test("CLI: --init-baseline 과 오류 종료 코드(1/2)를 일관되게 처리한다", (t) => {
  const root = createTempWorkspace(t, {
    "apps/web/src/shared/Item.tsx": "export const ok = true;\n",
  });

  assert.equal(runCli(root).status, 2);
  assert.equal(runCli(root, ["--tighten"]).status, 2);
  assert.equal(runCli(root, ["--dry-run"]).status, 2);
  assert.equal(runCli(root, ["--unknown-flag"]).status, 2);

  const created = runCli(root, ["--init-baseline"]);
  assert.equal(created.status, 0, created.output);
  assert.equal(runCli(root, ["--init-baseline"]).status, 1, "이미 기준선이 있으면 덮어쓰지 않는다");

  const tightened = tightenBaseline({
    baseline: makeBaseline({ transitionAll: 5 }),
    scan: { counts: { ...makeBaseline().counts, transitionAll: 2 } },
    now: new Date("2026-12-01T00:00:00Z"),
  });
  assert.equal(tightened.baseline.counts.transitionAll, 2);
  assert.equal(tightened.lowered.length, 1);
});

test("저장소 커밋 기준선(config/anti-ai-slop-ratchet.json) 형식이 유효하다", () => {
  const raw = JSON.parse(readFileSync(path.join(REPO_ROOT, BASELINE_FILE), "utf8"));
  assert.doesNotThrow(() => validateBaseline(raw));
});
