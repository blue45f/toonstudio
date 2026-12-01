import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

function runCli(root, args = [], scriptPath = SCRIPT) {
  const result = spawnSync(process.execPath, [scriptPath, "--root", root, ...args], {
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

function makeBaseline(overrides = {}, updatedAt = "2026-12-01") {
  const counts = Object.fromEntries(ANTI_AI_SLOP_RULES.map((rule) => [rule.id, 0]));
  return {
    schema: BASELINE_SCHEMA,
    updatedAt,
    counts: { ...counts, ...overrides },
  };
}

test("7개 AI-슬롭 패턴(Tailwind·CSS·NFD 한글·줄바꿈 포함)을 정확히 탐지하고 오탐을 제외한다", () => {
  const nfdHype = "차세대".normalize("NFD");
  const dirty = [
    'import { Sparkles, Sparkle, LucideSparkles, WandSparkles, SparklesIcon } from "lucide-react";',
    'const badge = "✨";',
    '<h1 className="bg-gradient-to-r bg-clip-text text-transparent tracking-widest">제목</h1>',
    '<span className="tracking-[0.12em] tracking-[0.4em] tracking-[1em] tracking-[.2em] tracking-[4px]">kicker</span>',
    '<button className="transition-all transition-[all] backdrop-blur-md animate-pulse animate-[ping_1s]">실행</button>',
    '.hero { background-clip: text; transition: all 0.2s; transition-property: all; backdrop-filter: blur(12px); letter-spacing: 0.2em; letter-spacing: 6px; animation: pulse 2s infinite; animation-name: ping; }',
    `const copy = "${nfdHype} 속도로 원활한\n  워크플로우를 가능하게\n 합니다.";`,
  ].join("\n");

  const counts = countSlopInText(dirty);
  assert.equal(counts.sparklesIconOrEmoji, 6);
  assert.equal(counts.bgClipTextGradient, 2);
  assert.equal(counts.transitionAll, 4);
  assert.equal(counts.aiHypeKorean, 3);
  assert.equal(counts.decorativePulsePing, 4);
  assert.equal(counts.trackingWidestKicker, 8);
  assert.equal(counts.backdropBlurGlass, 2);

  // 단독 text-transparent, backdrop-blur-none, 정상 자간/음수 자간, 지정 transition 은 오탐 0건
  const clean = [
    'import { PenTool, SlidersHorizontal } from "lucide-react";',
    '<input type="checkbox" className="text-transparent border-line" />',
    '<div className="backdrop-blur-none tracking-[0.06em] tracking-[0.1em] tracking-[3px]">',
    '.ok { letter-spacing: 0.08em; letter-spacing: -0.2em; letter-spacing: 2px; transition: color 150ms; }',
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
    excludedFilesCount: 2,
    counts: { ...makeBaseline().counts, sparklesIconOrEmoji: 1, transitionAll: 3 },
    matchedFiles: { ...makeBaseline().counts, sparklesIconOrEmoji: 1, transitionAll: 2 },
    topFiles: Object.fromEntries(ANTI_AI_SLOP_RULES.map((rule) => [rule.id, []])),
  };

  const passResult = evaluateAntiAiSlop({ scan, baseline });
  assert.equal(passResult.violations.length, 0);
  assert.equal(passResult.improvements.length, 1);
  assert.equal(passResult.improvements[0].rule, "sparklesIconOrEmoji");
  assert.equal(passResult.summary.totalDelta, -1);
  assert.equal(passResult.summary.excludedFilesCount, 2);

  const failResult = evaluateAntiAiSlop({
    scan: { ...scan, counts: { ...scan.counts, transitionAll: 4 } },
    baseline,
  });
  assert.equal(failResult.violations.length, 1);
  assert.equal(failResult.violations[0].rule, "transitionAll");
  assert.equal(failResult.violations[0].delta, 1);
});

test("기준선 형식 검증은 스키마·날짜·안전하지 않은 정수·카테고리 누락·음수를 거부한다", () => {
  assert.doesNotThrow(() => validateBaseline(makeBaseline()));
  const missingCategory = makeBaseline();
  delete missingCategory.counts.transitionAll;

  for (const broken of [
    null,
    [],
    { ...makeBaseline(), schema: "wrong/1" },
    { ...makeBaseline(), updatedAt: undefined },
    { ...makeBaseline(), updatedAt: "2026-02-31" },
    { ...makeBaseline(), updatedAt: "not-a-date" },
    { ...makeBaseline(), counts: null },
    missingCategory,
    makeBaseline({ transitionAll: -1 }),
    makeBaseline({ transitionAll: 1.5 }),
    makeBaseline({ transitionAll: Number.MAX_SAFE_INTEGER + 1 }),
    { ...makeBaseline(), counts: { ...makeBaseline().counts, extraUnknown: 0 } },
  ]) {
    assert.throws(() => validateBaseline(broken), BaselineError);
  }
});

test("CLI: 심링크 경로로 스크립트를 호출해도 엔트리포인트 가드를 우회하지 않고 실행된다", (t) => {
  const root = createTempWorkspace(t, {
    "apps/web/src/shared/Clean.tsx": "export const ok = true;\n",
    [BASELINE_FILE]: `${JSON.stringify(makeBaseline(), null, 2)}\n`,
  });
  const linkPath = path.join(root, "check-slop-link.mjs");
  symlinkSync(SCRIPT, linkPath);

  const run = runCli(root, ["--json"], linkPath);
  assert.equal(run.status, 0, run.output);
  const report = JSON.parse(run.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.scannedFiles, 1);
});

test("CLI: 빈 스캔 루트·대상 0개 파일은 fail-closed(exit 2)로 실패해 기준선 0 덮어쓰기를 막는다", (t) => {
  const missingSrcRoot = createTempWorkspace(t, {
    [BASELINE_FILE]: `${JSON.stringify(makeBaseline({ transitionAll: 5 }), null, 2)}\n`,
  });
  const missingRun = runCli(missingSrcRoot, ["--json"]);
  assert.equal(missingRun.status, 2);
  const missingJson = JSON.parse(missingRun.stdout);
  assert.equal(missingJson.ok, false);
  assert.equal(missingJson.code, 2);

  const onlyTestFilesRoot = createTempWorkspace(t, {
    "apps/web/src/shared/Card.test.tsx": "export const x = 1;\n",
    [BASELINE_FILE]: `${JSON.stringify(makeBaseline({ transitionAll: 5 }), null, 2)}\n`,
  });
  const before = readFileSync(path.join(onlyTestFilesRoot, BASELINE_FILE), "utf8");
  const zeroTighten = runCli(onlyTestFilesRoot, ["--tighten", "--json"]);
  assert.equal(zeroTighten.status, 2);
  assert.equal(JSON.parse(zeroTighten.stdout).ok, false);
  assert.equal(readFileSync(path.join(onlyTestFilesRoot, BASELINE_FILE), "utf8"), before);
});

test("CLI: 심링크 소스·내부 순환 심링크·루트 탈출 심링크·--baseline 탈출을 안전하게 처리한다", (t) => {
  const outsideDir = createTempWorkspace(t, {
    "secret.tsx": 'const x = "차세대";\n',
    "outside-baseline.json": `${JSON.stringify(makeBaseline(), null, 2)}\n`,
  });
  const root = createTempWorkspace(t, {
    "apps/web/src/shared/Real.tsx": "export const ok = true;\n",
    "extra/InternalTarget.tsx": '<div className="transition-all" />\n',
    [BASELINE_FILE]: `${JSON.stringify(makeBaseline({ transitionAll: 1 }), null, 2)}\n`,
  });

  // 내부 심링크 파일 추적 + 내부 디렉터리 순환 방지
  symlinkSync(path.join(root, "extra/InternalTarget.tsx"), path.join(root, "apps/web/src/shared/Linked.tsx"));
  symlinkSync(path.join(root, "apps/web/src"), path.join(root, "apps/web/src/shared/loop"));

  const okRun = runCli(root, ["--json"]);
  assert.equal(okRun.status, 0, okRun.output);
  const report = JSON.parse(okRun.stdout);
  assert.equal(report.scannedFiles, 2);
  assert.equal(report.counts.transitionAll, 1);

  // --baseline 루트 탈출 차단
  const escapeBaseline = runCli(root, ["--baseline", path.relative(root, path.join(outsideDir, "outside-baseline.json")), "--json"]);
  assert.equal(escapeBaseline.status, 2);
  assert.equal(JSON.parse(escapeBaseline.stdout).ok, false);

  // 심링크 소스 루트 탈출 차단
  symlinkSync(path.join(outsideDir, "secret.tsx"), path.join(root, "apps/web/src/shared/Escape.tsx"));
  const escapeSource = runCli(root, ["--json"]);
  assert.equal(escapeSource.status, 2);
  assert.equal(JSON.parse(escapeSource.stdout).ok, false);
});

test("CLI: 상한 이하 통과, 초과 실패, --strict 미잠금 실패, --json 확장 필드 검증", (t) => {
  const root = createTempWorkspace(t, {
    "apps/web/src/shared/Card.tsx": '<div className="transition-all"><Sparkles /></div>\n',
    "apps/web/src/shared/Card.test.tsx": '<div className="transition-all animate-pulse">✨ 차세대</div>\n',
    [BASELINE_FILE]: `${JSON.stringify(makeBaseline({ sparklesIconOrEmoji: 1, transitionAll: 1 }), null, 2)}\n`,
  });

  const okRun = runCli(root, ["--json", "--strict"]);
  assert.equal(okRun.status, 0, okRun.output);
  const report = JSON.parse(okRun.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.dryRun, false);
  assert.equal(report.strict, true);
  assert.equal(report.scannedFiles, 1);
  assert.equal(report.excludedFilesCount, 1);
  assert.deepEqual(report.strictFailures, []);

  // 개선되면 기본 모드는 통과(0), --strict 는 미잠금 실패(1)
  writeFileSync(
    path.join(root, "apps/web/src/shared/Card.tsx"),
    '<div className="transition-[color] duration-150"><PenTool /></div>\n',
    "utf8",
  );
  assert.equal(runCli(root).status, 0);
  const strictFail = runCli(root, ["--strict", "--json"]);
  assert.equal(strictFail.status, 1, strictFail.output);
  const strictReport = JSON.parse(strictFail.stdout);
  assert.equal(strictReport.ok, false);
  assert.equal(strictReport.strictFailures.length, 2);

  // 상한을 넘기면 실패(1)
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

test("CLI: --tighten 위반 시 쓰기 거부·변경 없을 시 파일 미수정·원자적 쓰기·wx 배타 생성 검증", (t) => {
  const root = createTempWorkspace(t, {
    "apps/web/src/domains/marketing/Hero.tsx": '<div className="transition-all">혁신적</div>\n',
    [BASELINE_FILE]: `${JSON.stringify(makeBaseline({ sparklesIconOrEmoji: 2, transitionAll: 1, aiHypeKorean: 0 }, "2026-10-01"), null, 2)}\n`,
  });

  const before = readFileSync(path.join(root, BASELINE_FILE), "utf8");
  // 위반(aiHypeKorean > 0)이 있으면 --tighten 쓰기를 거부하고 파일은 그대로 유지
  const refusedTighten = runCli(root, ["--tighten", "--json"]);
  assert.equal(refusedTighten.status, 1);
  assert.equal(JSON.parse(refusedTighten.stdout).ok, false);
  assert.equal(readFileSync(path.join(root, BASELINE_FILE), "utf8"), before);

  // 위반 해소 후 --tighten: 원자적 교체 + tmp 잔여 파일 없음
  writeFileSync(
    path.join(root, "apps/web/src/domains/marketing/Hero.tsx"),
    '<div className="transition-all">단정한 화면</div>\n',
    "utf8",
  );
  const dryTighten = runCli(root, ["--tighten", "--dry-run", "--json"]);
  assert.equal(dryTighten.status, 0);
  assert.equal(JSON.parse(dryTighten.stdout).dryRun, true);
  assert.equal(readFileSync(path.join(root, BASELINE_FILE), "utf8"), before);

  const tightened = runCli(root, ["--tighten"]);
  assert.equal(tightened.status, 0, tightened.output);
  const nextBaseline = JSON.parse(readFileSync(path.join(root, BASELINE_FILE), "utf8"));
  assert.equal(nextBaseline.counts.sparklesIconOrEmoji, 0);
  assert.equal(nextBaseline.counts.transitionAll, 1);
  const configEntries = readdirSync(path.join(root, "config"));
  assert.deepEqual(configEntries, ["anti-ai-slop-ratchet.json"]);

  // 이미 최저치일 때 --tighten 을 다시 돌려도 파일을 건드리지 않는다(updatedAt 유지)
  writeFileSync(
    path.join(root, BASELINE_FILE),
    `${JSON.stringify({ ...nextBaseline, updatedAt: "2026-01-01" }, null, 2)}\n`,
    "utf8",
  );
  const noopTighten = runCli(root, ["--tighten"]);
  assert.equal(noopTighten.status, 0, noopTighten.output);
  assert.equal(JSON.parse(readFileSync(path.join(root, BASELINE_FILE), "utf8")).updatedAt, "2026-01-01");

  // --init-baseline 배타 생성(wx) 검증
  const freshRoot = createTempWorkspace(t, { "apps/web/src/shared/Item.tsx": "export const ok = true;\n" });
  assert.equal(runCli(freshRoot, ["--init-baseline"]).status, 0);
  const dupInit = runCli(freshRoot, ["--init-baseline", "--json"]);
  assert.equal(dupInit.status, 1);
  assert.equal(JSON.parse(dupInit.stdout).ok, false);
  assert.equal(JSON.parse(dupInit.stdout).code, 1);

  const pureTighten = tightenBaseline({
    baseline: makeBaseline({ transitionAll: 5 }),
    scan: { counts: { ...makeBaseline().counts, transitionAll: 2 } },
    now: new Date("2026-12-01T00:00:00Z"),
  });
  assert.equal(pureTighten.baseline.counts.transitionAll, 2);
  assert.equal(pureTighten.lowered.length, 1);
});

test("CLI: --json 오류 모드에서도 구조화 JSON 을 출력하고 오류 종료 코드를 지킨다", (t) => {
  const root = createTempWorkspace(t, { "apps/web/src/shared/Item.tsx": "export const ok = true;\n" });

  for (const args of [[], ["--tighten"], ["--dry-run"], ["--unknown-flag"]]) {
    const res = runCli(root, [...args, "--json"]);
    assert.equal(res.status, 2, args.join(" "));
    const payload = JSON.parse(res.stdout);
    assert.equal(payload.ok, false);
    assert.equal(payload.code, 2);
    assert.equal(typeof payload.error, "string");
  }
});

test("저장소 커밋 기준선(config/anti-ai-slop-ratchet.json) 형식이 유효하다", () => {
  const raw = JSON.parse(readFileSync(path.join(REPO_ROOT, BASELINE_FILE), "utf8"));
  assert.doesNotThrow(() => validateBaseline(raw));
});
