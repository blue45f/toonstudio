import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import brushLabConfig, { BRUSH_LAB_SERIAL_TEST_FILES } from "../apps/brush-lab/vitest.config";
import brushLabSerialConfig from "../apps/brush-lab/vitest.perf.config";
import rootConfig from "../vitest.config";
import { PERF_BUDGET_TEST_FILES } from "../vitest.perf-budget-files.mjs";
import serialConfig from "../vitest.perf.config";
import { CPU_REFERENCE_TEST_FILES, SERIAL_TEST_FILES } from "../vitest.serial-test-files.mjs";

const root = path.resolve(import.meta.dirname, "..");
const CATALOGUE_TIMING_TEST = "scripts/studio-brush-catalogue-perf-matrix.test.ts";
const CATALOGUE_TIMING_HELPER = "scripts/studio-brush-catalogue-perf-matrix.ts";
const CATALOGUE_TIMING_CALL = /\bevaluateStudioBrushCataloguePaint(?:PerfMatrix|PerfRow|Soak)\s*\(/u;
const LONG_STROKE_AUDIT = "scripts/audit-all-brushes-long-stroke-and-mix.mjs";
// 같은 테스트에서 제품 호출의 반환값에 시간 상한을 적용한 경우만 인정한다.
const BRUSH_TILE_BUDGET = /\bconst\s+(\w+)\s*=\s*auditBrushTextureQuality\s*\([\s\S]*?\bexpect\(\1\.p95TileMs\)\.toBeLessThanOrEqual\(/u;
const CROWD_GENERATION_BUDGET = /\bconst\s+(\w+)\s*=\s*generateProceduralCrowd\s*\([\s\S]*?\bexpect\(\1\.metrics\.generationTimeMs\)\.toBeLessThan\(/u;

const WAVE_KERNEL_BUDGETS = [
  /\b(?:const|let)\s+(\w+)\s*=\s*sculptBalloonClusterContours\([\s\S]*?expect\(\1\.computeTimeMs\)\.toBeLessThan\(/u,
  /\bconst\s+(\w+)\s*=\s*generateRadialSpeedlines\([\s\S]*?expect\(\1\.elapsedMs\)\.toBeLessThan\(/u,
  /\blet\s+(\w+)\s*=\s*generateKajiyaMarschnerHairHighlight\([\s\S]*?timings\.push\(\1\.elapsedMs\)[\s\S]*?expect\(medianElapsedMs\)\.toBeLessThan\(/u,
];

function measuresExecutionTime(source: string): boolean {
  const testBodies = source.split(/^\s*(?:it|test)\s*\(/mu);
  return source.includes("performance.now(")
    || testBodies.some((body) => WAVE_KERNEL_BUDGETS.some((budget) => budget.test(body)))
    || source.includes("process.cpuUsage(")
    || source.includes("process.threadCpuUsage(")
    || source.includes("evaluateStudioCalibrated")
    || (source.includes('from "./audit-all-brushes-long-stroke-and-mix.mjs"')
      && /\brunLongStrokeAndMixAudit\s*\(/u.test(source))
    || (source.includes('from "./studio-brush-catalogue-perf-matrix"')
      && CATALOGUE_TIMING_CALL.test(source))
    || (source.includes('from "./brush-texture-quality-oracle"')
      && testBodies.some((body) => BRUSH_TILE_BUDGET.test(body)))
    || (source.includes('from "./index"')
      && testBodies.some((body) => CROWD_GENERATION_BUDGET.test(body)));
}

/**
 * The perf-budget partition is a list of file paths, and a list of paths drifts the moment a
 * file is renamed or a budget assertion is dropped. This pins the two facts the partition
 * depends on: every entry is a real test file, and every entry actually times something —
 * otherwise a deterministic test would be quietly moved out of the parallel run for no reason,
 * or a renamed budget test would fall back into the main run and start flaking again.
 */
describe("execution-time budget partition", () => {
  it("lists only files that exist", () => {
    const missing = PERF_BUDGET_TEST_FILES.filter((file) => !existsSync(path.join(root, file)));
    expect(missing, "renamed or deleted — update vitest.perf-budget-files.mjs").toEqual([]);
  });

  it("lists only files that measure execution time", () => {
    // The clock can be owned by a shared helper. Both calibrated budgets and the catalogue
    // matrix are live measurements even though the test does not call performance.now itself.
    // CPU-time ratios also measure execution cost and must avoid coverage instrumentation.
    const notTimed = PERF_BUDGET_TEST_FILES.filter((file) =>
      !measuresExecutionTime(readFileSync(path.join(root, file), "utf8")));
    expect(
      notTimed,
      "neither a direct clock nor a known timing helper — this belongs in the main run",
    ).toEqual([]);
  });

  it("does not leave a calibrated-budget file behind in the parallel run", () => {
    // The partition is a hand-maintained list, and the failure mode is silent: a new calibrated
    // budget lands in the main run, passes on a quiet machine, and reddens main weeks later.
    const brushDir = path.join(root, "apps/web/src/domains/creator/brush");
    const stragglers = readdirSync(brushDir)
      .filter((name) => name.endsWith(".test.ts"))
      .filter((name) =>
        readFileSync(path.join(brushDir, name), "utf8").includes("evaluateStudioCalibrated"))
      .map((name) => `apps/web/src/domains/creator/brush/${name}`)
      .filter((file) => !PERF_BUDGET_TEST_FILES.includes(file));

    expect(stragglers, "add these to vitest.perf-budget-files.mjs").toEqual([]);
  });

  it("장획·혼합 감사의 실제 시간 예산을 필수 직렬 단계에서 실행한다", () => {
    const testFile = LONG_STROKE_AUDIT.replace(".mjs", ".test.mjs");
    expect(PERF_BUDGET_TEST_FILES).toContain(testFile);
    expect(measuresExecutionTime(readFileSync(path.join(root, testFile), "utf8"))).toBe(true);
    expect(measuresExecutionTime(readFileSync(path.join(root, LONG_STROKE_AUDIT), "utf8"))).toBe(true);
    const parserOnly = 'import { parseCliArgs } from "./audit-all-brushes-long-stroke-and-mix.mjs"; parseCliArgs([]);';
    expect(measuresExecutionTime(parserOnly)).toBe(false);
  });

  it("runs the helper-owned catalogue soak in the required quiet pass", () => {
    expect(PERF_BUDGET_TEST_FILES).toContain(CATALOGUE_TIMING_TEST);
    const source = readFileSync(path.join(root, CATALOGUE_TIMING_TEST), "utf8");
    const helper = readFileSync(path.join(root, CATALOGUE_TIMING_HELPER), "utf8");
    expect(measuresExecutionTime(source)).toBe(true);
    expect(helper).toContain("performance.now(");
    expect(source).toMatch(/evaluateStudioBrushCataloguePaintSoak\s*\(/u);
  });

  it("does not mistake deterministic catalogue helpers for elapsed-time measurements", () => {
    const deterministicOnly = [
      'import { detectStudioBrushSoakMonotonicDegradation } from "./studio-brush-catalogue-perf-matrix";',
      "detectStudioBrushSoakMonotonicDegradation([10, 10, 10]);",
    ].join("\n");
    expect(measuresExecutionTime(deterministicOnly)).toBe(false);
    expect(measuresExecutionTime("expect(geometry.length).toBe(42);")).toBe(false);
  });

  it("브러시와 군중 생성의 실제 소요 시간을 검사하는 파일을 등록한다", () => {
    expect(PERF_BUDGET_TEST_FILES).toContain("apps/web/src/domains/creator/brush/paper-wet-physics/brush-physics.test.tsx");
    expect(PERF_BUDGET_TEST_FILES).toContain("apps/web/src/domains/creator/webgpu-crowd-director/webgpu-crowd-director.test.ts");
    const fixedMetrics = [
      'import { auditBrushTextureQuality } from "./brush-texture-quality-oracle";',
      'import { generateProceduralCrowd } from "./index";',
      "const brush = auditBrushTextureQuality({});",
      "const crowd = generateProceduralCrowd({});",
      "const fixture = { p95TileMs: 0, metrics: { generationTimeMs: 0 } };",
      "expect(fixture.p95TileMs).toBeLessThanOrEqual(4.0);",
      "expect(fixture.metrics.generationTimeMs).toBeLessThan(5);",
    ].join("\n");
    expect(measuresExecutionTime(fixedMetrics)).toBe(false);
  });

  it("포인터 리플레이 예산만 필수 직렬 레인에 두고 결정적 포인터 계약은 루트에 유지한다", () => {
    const budgetFile = "apps/brush-lab/src/platform/pointer-replay-budget.test.ts";
    const contractFile = "apps/brush-lab/src/platform/pointer-capture.test.ts";
    expect(PERF_BUDGET_TEST_FILES).toContain(budgetFile);
    expect(serialConfig.test?.include).toContain(budgetFile);
    expect(rootConfig.test?.exclude).toContain(budgetFile);
    expect(SERIAL_TEST_FILES).not.toContain(contractFile);
    expect(rootConfig.test?.exclude).not.toContain(contractFile);
    expect(serialConfig.test?.include).not.toContain(contractFile);
  });

  it("Collaboration Sync의 Architecture 앱 로컬 명령도 동일한 직렬 파일을 병렬 검사 후 정확히 한 번 실행한다", () => {
    const packageJson = JSON.parse(readFileSync(path.join(root, "apps/brush-lab/package.json"), "utf8"));
    expect(packageJson.scripts.test).toBe("vitest run src && vitest run --config vitest.perf.config.ts");
    const prefix = "apps/brush-lab/";
    expect(BRUSH_LAB_SERIAL_TEST_FILES).toEqual(
      SERIAL_TEST_FILES.filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length)),
    );
    expect(brushLabSerialConfig.test?.include).toEqual(BRUSH_LAB_SERIAL_TEST_FILES);
    expect(brushLabSerialConfig.test?.fileParallelism).toBe(false);
    expect(brushLabSerialConfig.test?.maxWorkers).toBe(1);
    // jsdom 31 보정 파일은 병렬·직렬 검사가 같은 목록을 써야 한다.
    const setupFiles = ["./vitest.blob-url-setup.ts", "./src/app/testing/jsdom-pointer-setup.ts"];
    expect(brushLabConfig.test?.setupFiles).toEqual(setupFiles);
    expect(brushLabSerialConfig.test?.setupFiles).toEqual(setupFiles);
    for (const file of setupFiles) {
      expect(existsSync(path.join(root, "apps/brush-lab", file)), file).toBe(true);
    }
    for (const file of BRUSH_LAB_SERIAL_TEST_FILES) {
      expect(brushLabConfig.test?.exclude, file).toContain(file);
      expect(brushLabSerialConfig.test?.exclude, file).not.toContain(file);
    }
    expect(brushLabConfig.test?.exclude).not.toContain("src/platform/pointer-capture.test.ts");
    const workflow = readFileSync(path.join(root, ".github/workflows/studio-collaboration-sync.yml"), "utf8");
    expect(workflow).toContain("pnpm --filter @toonstudio/brush-lab test");
  });

  it("keeps the list sorted so additions diff cleanly", () => {
    expect([...PERF_BUDGET_TEST_FILES]).toEqual([...PERF_BUDGET_TEST_FILES].sort());
  });

  it.each([
    "tests/vitest-perf-budget-partition.test.ts",
    "scripts/integration-test-runner-ci-policy.test.mjs",
  ])("keeps partition bookkeeping %s in the covered root lane", (file) => {
    // Visual quality tests can measure real time; exclude the bookkeeping files,
    // not their directories, from the mandatory serial lane.
    expect(SERIAL_TEST_FILES).not.toContain(file);
    expect(rootConfig.test?.exclude).not.toContain(file);
    expect(serialConfig.test?.include).not.toContain(file);
  });
});

describe("mandatory serial test partition", () => {
  it("collects every moved test exactly once in the serial lane", () => {
    expect(new Set(SERIAL_TEST_FILES).size).toBe(SERIAL_TEST_FILES.length);
    expect(serialConfig.test?.include).toEqual([...SERIAL_TEST_FILES]);
    for (const file of SERIAL_TEST_FILES) {
      expect(existsSync(path.join(root, file)), file).toBe(true);
      expect(rootConfig.test?.exclude, file).toContain(file);
      expect(serialConfig.test?.exclude, file).not.toContain(file);
    }
  });

  it("keeps exhaustive output references separate from elapsed-time budgets", () => {
    expect([...CPU_REFERENCE_TEST_FILES]).toEqual([...CPU_REFERENCE_TEST_FILES].sort());
    for (const file of CPU_REFERENCE_TEST_FILES) {
      expect(PERF_BUDGET_TEST_FILES, file).not.toContain(file);
    }
  });
});
