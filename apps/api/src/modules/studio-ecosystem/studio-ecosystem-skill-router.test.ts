import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BadRequestException } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { StudioEcosystemService } from "./studio-ecosystem.service";

/**
 * 라우터는 기본으로 실행한 사람의 홈 폴더(~/.agents/skills)를 색인한다. 그 폴더가 없는 CI에서는
 * 추천 순서가 달라지므로, 이 테스트가 이름을 확인하는 스킬만 임시 폴더에 만들어 색인하게 한다.
 */
const FIXTURE_SKILLS: Readonly<Record<string, string>> = {
  "webgpu-impl-performance": "WebGPU WGSL compute shader rendering bottleneck profiling and optimization. 웹GPU 셰이더 브러시 렌더링 병목 점검과 성능 최적화 구현",
  "postgres-drizzle-migrations": "Drizzle ORM schema design and migrations for PostgreSQL and Supabase. 수파베이스 드리즐 스키마 설계와 마이그레이션 점검",
  "drizzle-orm-patterns": "Drizzle ORM query and relation patterns. 드리즐 쿼리 패턴",
  "supabase-postgres-best-practices": "Supabase Postgres performance and row level security. 수파베이스 포스트그레스 모범 사례",
  "prisma-cli": "Prisma CLI commands for schema, migrate and generate. 프리즈마 스키마 명령",
  "firebase-auth-basics": "Firebase authentication setup. 파이어베이스 인증 설정",
  "playwright-ux-verification": "Playwright browser end-to-end accessibility and UX verification. 플레이라이트 접근성 검증",
  "c4-architecture": "C4 architecture diagrams with Mermaid containers. 아키텍처 다이어그램",
  "korean-typography": "Korean typography, Pretendard font subsetting and line breaking. 한글 프리텐다드 타이포그래피",
  "unslop": "Remove generic AI slop from UI spacing and copy. 바이브코딩 UI 슬롭 정돈과 간격 다듬기",
  "pwa-offline-sync": "Offline PWA storage with OPFS and background sync. 오프라인 동기화 구현",
  "production-readiness-gate": "Service completeness gate and production readiness audit. 서비스 완성도 게이트와 프로덕션 준비도 감사",
  "adversarial-verification": "Red team adversarial verification of the current change. 레드팀 적대적 검증",
};

const FILLER_SKILL_COUNT = 24;

let fixtureHome = "";

beforeAll(() => {
  fixtureHome = realpathSync(mkdtempSync(join(tmpdir(), "studio-skill-router-")));
  const skillsDir = join(fixtureHome, "skills");
  // 스킬 수가 적으면 단어의 희소도가 점수에 반영되지 않으므로, 관련 없는 스킬로 채운다.
  const fillers = Array.from({ length: FILLER_SKILL_COUNT }, (_, index) =>
    [`unrelated-${index}`, `Unrelated caption ${index}`] as const);
  for (const [name, description] of [...Object.entries(FIXTURE_SKILLS), ...fillers]) {
    mkdirSync(join(skillsDir, name), { recursive: true, mode: 0o700 });
    writeFileSync(
      join(skillsDir, name, "SKILL.md"),
      `---\nname: ${name}\ndescription: ${description}\n---\n# ${name}\n`,
      { mode: 0o600 },
    );
  }
  vi.stubEnv("SKILL_ROUTER_SKILLS_DIR", skillsDir);
});

afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(fixtureHome, { recursive: true, force: true });
});

describe("StudioEcosystemService skill router (SKR4+ v6.3)", () => {
  const actor = "user-router-tester";

  it("자모·초성·한영 연쇄 오타 복구, 방향성 전환 부정, 병렬 웨이브 실행 DAG를 합성한다", () => {
    const service = new StudioEcosystemService();

    const jamoDag = service.routeStudioSkills(
      {
        query: "수파배이스 드리쥴 스키마 설계하고 웹툰 브러쉬 쉐이더 구현하고 플래이라이트 접근성 검증",
        topK: 3,
        includePlan: true,
      },
      actor,
    );
    expect(jamoDag.collectiveCoveragePct).toBeGreaterThanOrEqual(60);
    expect(jamoDag.skills[0]?.fuzzyRecovered).toContain("브러쉬->브러시");
    expect(jamoDag.skills[0]?.fuzzyRecovered).toContain("쉐이더->셰이더");
    const phaseOrders = (jamoDag.executionPlan ?? []).map((s) => s.phaseOrder);
    expect(phaseOrders.length).toBeGreaterThanOrEqual(2);
    expect(phaseOrders).toEqual([...phaseOrders].sort((a, b) => a - b));

    const migrationWave = service.routeStudioSkills(
      {
        query:
          "Prisma 대신 Drizzle 스키마 설계하고 ㅈ듀혀 브러시와 오프라인 OPFS 구현하고 tkdjqrpghlrtj 재무모델과 ㅍㄹㅇㄹㅇㅌ 접근성 검증",
        topK: 4,
        includePlan: true,
      },
      actor,
    );
    expect(migrationWave.skills.some((s) => s.name === "prisma-cli")).toBe(false);
    expect(
      migrationWave.skills.some((s) => s.imeRecovered?.includes("ㅈ듀혀->webgpu")),
    ).toBe(true);
    expect(migrationWave.activationBundle?.parallelWaves).toBeGreaterThanOrEqual(2);
    expect(migrationWave.activationBundle?.batchDirective.length).toBeGreaterThan(0);
    expect(migrationWave.activationBundle?.workPackets.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(migrationWave).includes("/Users/")).toBe(false);
  });

  it("스택트레이스 진단, 슬래시 핀, 인라인 경로, Unified Git Diff(+/-) 양극성 및 증상 방지 가드를 처리한다", () => {
    const service = new StudioEcosystemService();

    const stackDiag = service.routeStudioSkills(
      {
        query:
          "PostgresError: 42P01 relation does not exist 해결하고 drop Prisma and Firebase in favor of Drizzle이랑 PostgreSQL로 스키마 설계",
        topK: 3,
        includePlan: true,
      },
      actor,
    );
    expect(stackDiag.diagnosticsDetected).toContain("postgres-drizzle-sqlstate");
    expect(stackDiag.negatedTargets).toContain("prisma");
    expect(stackDiag.negatedTargets).toContain("firebase");
    expect(
      stackDiag.skills.some((s) => s.name === "prisma-cli" || s.name.includes("firebase")),
    ).toBe(false);

    const slashInlineScoped = service.routeStudioSkills(
      {
        query:
          "/unslop 대시보드 간격 다듬고 3D 블렌더 모델링 말고 crates/brush-engine/src/lib.rs 메모리 레이아웃 최적화",
        topK: 3,
        includePlan: true,
      },
      actor,
    );
    expect(slashInlineScoped.pinnedSkills).toContain("unslop");
    expect(slashInlineScoped.inlineFilesDetected).toContain("crates/brush-engine/src/lib.rs");
    expect(slashInlineScoped.negatedTargets).toContain("블렌더");
    expect(slashInlineScoped.skills.some((s) => s.name === "unslop")).toBe(true);

    const diffAndDefect = service.routeStudioSkills(
      {
        query: [
          "diff --git a/apps/api/src/db/schema.ts b/apps/api/src/db/schema.ts",
          "--- a/apps/api/src/db/schema.ts",
          "+++ b/apps/api/src/db/schema.ts",
          "@@ -1,2 +1,2 @@",
          "-import { PrismaClient } from '@prisma/client';",
          "+export const episodes = pgTable('episodes', { id: uuid('id').defaultRandom().primaryKey() });",
          "메모리 누수나 데드락 없이 마이그레이션 점검",
        ].join("\n"),
        topK: 3,
        includePlan: true,
      },
      actor,
    );
    expect(diffAndDefect.diffFilesDetected).toContain("apps/api/src/db/schema.ts");
    expect(diffAndDefect.codeSignaturesDetected).toContain("ast-unified-git-diff");
    expect(diffAndDefect.codeSignaturesDetected).toContain("ast-drizzle-orm-schema");
    expect(diffAndDefect.negatedTargets).toEqual(["prisma"]);
    expect(diffAndDefect.skills[0]?.name).toBe("postgres-drizzle-migrations");
    expect(typeof diffAndDefect.executionPlan?.[0]?.gateCheckKo).toBe("string");
  });

  it("v4.7 멀티턴 priorQuery 문맥 계승, alreadyLoadedSkills 중복 제외, 코드 펜스 및 읽기전용 workPackets를 검증한다", () => {
    const service = new StudioEcosystemService();
    const fakeToken = ["ghp", "NeverLeakPriorTurnApiToken999999"].join("_");

    const followUp = service.routeStudioSkills(
      {
        query: "방금 짠 거 렌더링 병목 점검하고 최적화해줘",
        priorQuery: `웹툰 WebGPU WGSL 브러시 컴퓨트 셰이더 구현 ${fakeToken}`,
        topK: 3,
        includePlan: true,
      },
      actor,
    );
    expect(followUp.inputRedacted).toBe(true);
    expect(followUp.sessionCarryoverUsed).toBe(true);
    expect(followUp.skills[0]?.name).toBe("webgpu-impl-performance");
    expect(JSON.stringify(followUp).includes(fakeToken)).toBe(false);

    const dedupFence = service.routeStudioSkills(
      {
        query:
          '```mermaid\nC4Container\nContainer(api, "Studio API", "NestJS")\n```\n수파베이스 드리즐 스키마에 아키텍처 다이어그램이랑 플레이라이트 접근성 검증 붙여줘',
        alreadyLoadedSkills: [
          "user:postgres-drizzle-migrations",
          "drizzle-orm-patterns",
          "supabase-postgres-best-practices",
        ],
        topK: 3,
        includePlan: true,
      },
      actor,
    );
    expect(dedupFence.dedupedLoadedSkills).toContain("postgres-drizzle-migrations");
    expect(dedupFence.fencedLangsDetected).toContain("mermaid");
    expect(dedupFence.codeSignaturesDetected).toContain("ast-mermaid-c4-diagram");
    expect(
      dedupFence.skills.some(
        (s) => s.name === "postgres-drizzle-migrations" || s.name === "drizzle-orm-patterns",
      ),
    ).toBe(false);
    expect(dedupFence.skills.some((s) => s.name === "c4-architecture")).toBe(true);
    expect(dedupFence.skills.some((s) => s.name === "playwright-ux-verification")).toBe(true);
    expect(dedupFence.activationBundle?.workPackets.length).toBeGreaterThanOrEqual(2);

    const readOnlyAudit = service.routeStudioSkills(
      {
        query: "코드는 수정하지 말고 현재 변경분에 대해 레드팀 적대적 검증이랑 프로덕션 준비도 감사만 해줘",
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(readOnlyAudit.phaseLock).toBe("readonly-audit");
    expect(
      readOnlyAudit.activationBundle?.workPackets.every((pkt) => pkt.readOnlyAudit === true),
    ).toBe(true);

    const emailRedacted = service.routeStudioSkills(
      {
        query: "웹툰 브러시 셰이더 문의 creator.lead@example.co.kr",
        files: "../../../../etc/passwd.ts",
        topK: 3,
      },
      actor,
    );
    expect(emailRedacted.inputRedacted).toBe(true);
    expect(JSON.stringify(emailRedacted).includes("creator.lead@example.co.kr")).toBe(false);

    expect(() =>
      service.routeStudioSkills(
        { query: "웹툰 브러시", alreadyLoadedSkills: [123] as never },
        actor,
      ),
    ).toThrow(BadRequestException);
    expect(() =>
      service.routeStudioSkills(
        {
          query: "웹툰 브러시",
          alreadyLoadedSkills: Array.from({ length: 25 }, (_, i) => `skill-${i}`),
        },
        actor,
      ),
    ).toThrow(BadRequestException);
  });

  it("v4.8 대조 보존 범위 게이트, CLI 시그니처 디코더, 파일 친화도 workPackets 격리 전략을 검증한다", () => {
    const service = new StudioEcosystemService();

    const retentionCli = service.routeStudioSkills(
      {
        query:
          "파이어베이스 인증은 유지하고 pyftsubset Pretendard.ttf --unicodes=U+AC00-D7A3 --flavor=woff2 한글 프리텐다드 타이포그래피만 다듬어줘",
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(retentionCli.engine).toContain("SKR4+");
    expect(retentionCli.cliUrlSignalsDetected).toContain("cli-pyftsubset-font");
    expect(retentionCli.negatedTargets).toContain("파이어베이스");
    expect(retentionCli.skills[0]?.name).toBe("korean-typography");
    expect(
      retentionCli.skills.some((s) => s.name.includes("firebase")),
    ).toBe(false);

    const disjoint = service.routeStudioSkills(
      {
        query: "WebGPU WGSL 컴퓨트 셰이더 구현하고 오프라인 PWA 동기화 구현해줘",
        files: "client/src/gpu/brush.wgsl,client/src/storage/opfs-sync.ts",
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    const pkts = disjoint.activationBundle?.workPackets ?? [];
    expect(pkts.length).toBe(2);
    expect(pkts.every((p) => p.isolationMode === "disjoint-files")).toBe(true);
    expect(pkts.some((p) => p.scopedFiles.includes("client/src/gpu/brush.wgsl"))).toBe(true);
    expect(pkts.some((p) => p.scopedFiles.includes("client/src/storage/opfs-sync.ts"))).toBe(true);

    const sharedCow = service.routeStudioSkills(
      {
        query: "웹툰 WebGPU 브러시 엔진과 오프라인 OPFS 동기화 구현해줘",
        files: "client/src/core/runtime-bridge.ts",
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(
      sharedCow.activationBundle?.workPackets.some((p) => p.isolationMode === "cow-worktree"),
    ).toBe(true);
    expect(
      sharedCow.activationBundle?.workPackets.some((p) => p.mergeGate === "three-way-ast-merge"),
    ).toBe(true);
  });

  it("v4.9 마크다운 체크리스트 완료 항목 제외, 멀티턴 대화록 자동 분할, 24-AST/12-진단 및 토큰 예산을 검증한다", () => {
    const service = new StudioEcosystemService();

    const checklist = service.routeStudioSkills(
      {
        query: [
          "- [x] PostgreSQL Drizzle 스키마 마이그레이션 완료",
          "- [ ] 바이브코딩 UI 슬롭 정돈",
          "- [ ] 플레이라이트 접근성 검증",
        ].join("\n"),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(checklist.engine).toContain("SKR4+ v6.3");
    expect(checklist.envelopeFormatDetected).toBe("markdown-checklist");
    expect(checklist.completedTasksDetected.length).toBe(1);
    expect(checklist.skills.some((s) => s.name === "postgres-drizzle-migrations")).toBe(false);
    expect(checklist.activationBundle?.totalEstimatedContextTokens).toBeGreaterThan(0);

    const transcript = service.routeStudioSkills(
      {
        query: [
          "User: 웹툰 WebGPU WGSL 브러시 컴퓨트 셰이더 파이프라인 구현해줘",
          "Assistant: 기본 구현을 마쳤어요.",
          "User: 방금 짠 거 렌더링 병목 점검하고 최적화해줘",
        ].join("\n"),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(transcript.envelopeFormatDetected).toBe("chat-transcript");
    expect(transcript.transcriptTurnsDetected).toBe(2);
    expect(transcript.sessionCarryoverUsed).toBe(true);
    expect(transcript.skills[0]?.name).toBe("webgpu-impl-performance");

    const sabDiag = service.routeStudioSkills(
      {
        query:
          "ReferenceError: SharedArrayBuffer is not defined (missing Cross-Origin-Opener-Policy header) 제로카피 링 워커 오류 해결",
        topK: 2,
      },
      actor,
    );
    expect(sabDiag.diagnosticsDetected).toContain("wasm-sharedarraybuffer-coop");
  });

  it("v5.5 13종 봉투(Playwright JSON·GitLab CI·GitHub Actions), LPT 워커 슬롯·활용률 및 maxParallelAgents를 처리한다", () => {
    const service = new StudioEcosystemService();

    const pwReport = service.routeStudioSkills(
      {
        query: JSON.stringify({
          config: { version: "1.50.0" },
          suites: [
            {
              title: "Studio E2E",
              specs: [
                {
                  title: "Prisma client smoke",
                  ok: true,
                  tests: [{ status: "expected", results: [{ status: "passed" }] }],
                },
                {
                  title: "Studio mobile accessibility",
                  ok: false,
                  file: "e2e/mobile-a11y.spec.ts",
                  tests: [
                    {
                      status: "unexpected",
                      results: [
                        {
                          status: "failed",
                          error: {
                            message:
                              "Playwright axe-core WCAG accessibility color-contrast violation",
                          },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        }),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(pwReport.envelopeFormatDetected).toBe("playwright-report-json");
    expect(pwReport.inlineFilesDetected).toContain("e2e/mobile-a11y.spec.ts");
    expect(pwReport.skills.some((s) => s.name === "prisma-cli")).toBe(false);

    const gitlabLog = service.routeStudioSkills(
      {
        query: [
          "section_start:1700000001:prepare_executor",
          "Using Docker executor ...",
          "section_end:1700000002:prepare_executor",
          "section_start:1700000003:step_script",
          "$ npx playwright test e2e/studio-cut.spec.ts",
          "Error: AxeAccessibilityError: Playwright axe-core WCAG accessibility color-contrast violation",
          "section_end:1700000005:step_script",
          "ERROR: Job failed: exit code 1",
        ].join("\n"),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(gitlabLog.envelopeFormatDetected).toBe("gitlab-ci-log");

    const lptCap = service.routeStudioSkills(
      {
        query: "코드는 수정하지 말고 레드팀 적대적 검증, 서비스 완성도 게이트, 플레이라이트 접근성 감사만 수행해줘",
        topK: 3,
        maxParallelAgents: 2,
        includePlan: true,
      },
      actor,
    );
    expect(lptCap.activationBundle?.concurrencyCapApplied).toBe(2);
    expect(lptCap.activationBundle?.recommendedParallelAgents).toBe(3);
    expect(lptCap.activationBundle?.marginalAgentGainSec).toBeGreaterThan(0);
    expect(lptCap.activationBundle?.ceilingGapSec).toBeGreaterThanOrEqual(
      lptCap.activationBundle?.marginalAgentGainSec ?? 0,
    );
    expect(lptCap.activationBundle?.bottleneckSharePct).toBeGreaterThan(0);
    expect(lptCap.activationBundle?.bottleneckSharePct).toBeLessThanOrEqual(100);
    expect(lptCap.activationBundle?.dagSaturationPct).toBeLessThan(100);
    expect(lptCap.activationBundle?.totalSlackSec).toBeGreaterThan(0);
    expect(lptCap.activationBundle?.handoffBarrierCount).toBe(0);
    expect(lptCap.activationBundle?.realizedSpeedup).toBeGreaterThan(1);
    expect(lptCap.activationBundle?.realizedSpeedup).toBeLessThanOrEqual(2);
    expect(lptCap.activationBundle?.dagMaxSpeedup).toBeGreaterThan(
      lptCap.activationBundle?.realizedSpeedup ?? 0,
    );
    expect(lptCap.activationBundle?.bottleneckReliefSec).toBeGreaterThan(0);
    expect(lptCap.activationBundle?.criticalPathWorkSharePct).toBeGreaterThan(0);
    expect(lptCap.activationBundle?.criticalPathWorkSharePct).toBeLessThan(100);
    expect(lptCap.activationBundle?.workerLoadSkewPct).toBeGreaterThan(0);
    expect(lptCap.activationBundle?.workerUtilizationPct).toBeGreaterThanOrEqual(60);
    expect(typeof lptCap.activationBundle?.bottleneckLaneId).toBe("string");
    expect(lptCap.activationBundle?.maxSlotTokens).toBeGreaterThan(0);
    expect(
      lptCap.activationBundle?.workPackets.every(
        (p) => p.assignedWorkerSlot === 1 || p.assignedWorkerSlot === 2,
      ),
    ).toBe(true);

    const vitestJson = service.routeStudioSkills(
      {
        query: JSON.stringify({
          numTotalTests: 2,
          numFailedTests: 1,
          success: false,
          testResults: [
            {
              name: "/workspace/client/src/StudioPanel.test.tsx",
              status: "failed",
              assertionResults: [
                { title: "Prisma smoke", status: "passed", failureMessages: [] },
                {
                  title: "Hydration SSR",
                  status: "failed",
                  failureMessages: [
                    "Hydration failed because the server rendered HTML didn't match the client",
                  ],
                },
              ],
            },
          ],
        }),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(vitestJson.envelopeFormatDetected).toBe("vitest-jest-json");
    expect(vitestJson.inlineFilesDetected).toContain("client/src/StudioPanel.test.tsx");

    const cargoJson = service.routeStudioSkills(
      {
        query: [
          JSON.stringify({ reason: "compiler-artifact", target: { name: "prisma_helper" } }),
          JSON.stringify({
            reason: "compiler-message",
            message: {
              level: "error",
              code: { code: "E0502" },
              message: "cannot borrow `buf` as mutable because it is also borrowed as immutable",
              spans: [{ file_name: "crates/brush-wasm/src/lib.rs", is_primary: true }],
            },
          }),
          JSON.stringify({ reason: "build-finished", success: false }),
        ].join("\n"),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(cargoJson.envelopeFormatDetected).toBe("cargo-rustc-json");
    expect(cargoJson.inlineFilesDetected).toContain("crates/brush-wasm/src/lib.rs");

    const eslintJson = service.routeStudioSkills(
      {
        query: JSON.stringify([
          {
            filePath: "/workspace/packages/db/prisma-helper.ts",
            messages: [],
            errorCount: 0,
            warningCount: 0,
          },
          {
            filePath: "/workspace/client/src/StudioToolbar.tsx",
            messages: [
              {
                ruleId: "jsx-a11y/aria-props",
                severity: 2,
                message:
                  "Playwright axe-core WCAG accessibility color-contrast violation",
              },
            ],
            errorCount: 1,
            warningCount: 0,
          },
        ]),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(eslintJson.envelopeFormatDetected).toBe("eslint-biome-json");
    expect(eslintJson.inlineFilesDetected).toContain("client/src/StudioToolbar.tsx");

    const tscLog = service.routeStudioSkills(
      {
        query:
          "client/src/StudioHeader.tsx(42,9): error TS2322: Type 'string | undefined' is not assignable to type 'string' in React props.",
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(tscLog.envelopeFormatDetected).toBe("tsc-compiler-log");
    expect(tscLog.inlineFilesDetected).toContain("client/src/StudioHeader.tsx");

    const pytestLog = service.routeStudioSkills(
      {
        query: [
          "============================= test session starts ==============================",
          "PASSED tests/test_prisma_legacy.py::test_ok",
          "FAILED pipelines/scrna_qc.py::test_scrna - ValueError: sc.pp.calculate_qc_metrics(adata) pct_counts_mt failed on ad.read_h5ad('pbmc.h5ad')",
          "========================= 1 failed, 1 passed in 0.91s ==========================",
        ].join("\n"),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(pytestLog.envelopeFormatDetected).toBe("pytest-console-log");
    expect(pytestLog.inlineFilesDetected).toContain("pipelines/scrna_qc.py");

    const pyrightJson = service.routeStudioSkills(
      {
        query: JSON.stringify({
          version: "1.1.390",
          summary: { filesAnalyzed: 2, errorCount: 1, warningCount: 1 },
          generalDiagnostics: [
            {
              file: "/workspace/packages/db/prisma_sync.py",
              severity: "warning",
              rule: "reportUnusedImport",
              message: "Prisma unused import",
            },
            {
              file: "/workspace/scripts/escrow_contract.py",
              severity: "error",
              rule: "reportAttributeAccessIssue",
              message:
                "Assert(Txn.rekey_to() == Global.zero_address()) Algorand PyTEAL rekey vulnerability",
            },
          ],
        }),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(pyrightJson.envelopeFormatDetected).toBe("ruff-mypy-pyright-log");
    expect(pyrightJson.inlineFilesDetected).toContain("scripts/escrow_contract.py");

    const goTestLog = service.routeStudioSkills(
      {
        query: [
          '{"Time":"2026-12-21T12:00:00Z","Action":"run","Package":"chain/x/staking/keeper","Test":"TestKeeperConsensusIBC"}',
          '{"Time":"2026-12-21T12:00:01Z","Action":"output","Package":"chain/x/staking/keeper","Test":"TestKeeperConsensusIBC","Output":"    x/staking/keeper/msg_server.go:88: sdk.UnwrapSDKContext(goCtx) keeper.Keeper sdk.Context Cosmos SDK consensus halt IBC\\n"}',
          '{"Time":"2026-12-21T12:00:01Z","Action":"fail","Package":"chain/x/staking/keeper","Test":"TestKeeperConsensusIBC"}',
        ].join("\n"),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(goTestLog.envelopeFormatDetected).toBe("go-test-golangci-log");
    expect(goTestLog.inlineFilesDetected).toContain("x/staking/keeper/msg_server.go");

    const appleIpsLog = service.routeStudioSkills(
      {
        query: [
          JSON.stringify({ app_name: "StudioMobile", bug_type: "309" }),
          JSON.stringify({
            procName: "StudioMobile",
            exception: { type: "EXC_BAD_ACCESS", signal: "SIGSEGV" },
            asi: { libswiftCore: ["retain cycle detected in memgraph leaks debugger"] },
            threads: [
              {
                triggered: true,
                frames: [
                  {
                    symbol: "FeedViewModel.load()",
                    sourceFile: "/Users/dev/App/Sources/FeedViewModel.swift",
                  },
                ],
              },
            ],
          }),
        ].join("\n"),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(appleIpsLog.envelopeFormatDetected).toBe("apple-crash-ips-log");
    expect(appleIpsLog.inlineFilesDetected).toContain("Sources/FeedViewModel.swift");

    const gradleMavenLog = service.routeStudioSkills(
      {
        query: [
          "> Task :core:prisma-sync:compileKotlin UP-TO-DATE",
          "> Task :app:compileReleaseKotlin FAILED",
          "e: /workspace/android/app/src/main/kotlin/studio/ReaderComposeScreen.kt:42:9 Unresolved reference: rememberSaveable in Jetpack Compose recomposition scope",
          "FAILURE: Build failed with an exception.",
        ].join("\n"),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(gradleMavenLog.envelopeFormatDetected).toBe("gradle-maven-build-log");
    expect(gradleMavenLog.inlineFilesDetected).toContain(
      "android/app/src/main/kotlin/studio/ReaderComposeScreen.kt",
    );
    expect(gradleMavenLog.skills.some((s) => s.name === "prisma-cli")).toBe(false);

    const depAuditJson = service.routeStudioSkills(
      {
        query: JSON.stringify({
          dependencies: [
            { name: "prisma", version: "6.1.0", vulns: [] },
            {
              name: "requests",
              version: "2.25.0",
              vulns: [
                {
                  id: "GHSA-9wx4-h78v-vm56",
                  fix_versions: ["2.32.0"],
                  description: "pip-audit dependency vulnerability remediation",
                },
              ],
            },
          ],
        }),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(depAuditJson.envelopeFormatDetected).toBe("dependency-vuln-audit-json");
    expect(depAuditJson.skills.some((s) => s.name === "prisma-cli")).toBe(false);

    const xcodeLog = service.routeStudioSkills(
      {
        query: [
          "Test Case '-[PrismaLegacyBridgeTests testPrismaSmoke]' passed (0.011 seconds).",
          "/Users/dev/StudioApp/Sources/FeedCardView.swift:48:17: error: @Observable NavigationStack .glassEffect() matchedGeometryEffect invalid SwiftUI modifier chain",
          "** BUILD FAILED **",
        ].join("\n"),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(xcodeLog.envelopeFormatDetected).toBe("xcodebuild-swift-diag-log");
    expect(xcodeLog.inlineFilesDetected).toContain("Sources/FeedCardView.swift");

    const lighthouseJson = service.routeStudioSkills(
      {
        query: JSON.stringify({
          lighthouseVersion: "12.4.0",
          audits: {
            "prisma-header": { id: "prisma-header", title: "Prisma header ok", score: 1, scoreDisplayMode: "binary" },
            "largest-contentful-paint": {
              id: "largest-contentful-paint",
              title: "Largest Contentful Paint",
              score: 0.21,
              scoreDisplayMode: "numeric",
              displayValue: "5.6 s",
              details: { items: [{ phase: "elementRenderDelay", sourceLocation: { url: "client/src/HeroBanner.tsx" } }] },
            },
          },
        }),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(lighthouseJson.envelopeFormatDetected).toBe("lighthouse-webvitals-json");
    expect(lighthouseJson.inlineFilesDetected).toContain("client/src/HeroBanner.tsx");

    const dockerBuildkitLog = service.routeStudioSkills(
      {
        query: [
          "#4 [prisma-check 1/1] RUN npx prisma --version",
          "#4 CACHED",
          "#7 [web-builder 3/4] RUN pnpm --filter web build",
          "#7 1.18s client/src/gpu/brush-pipeline.ts:19:5 - error: GPUDeviceLostInfo device.lost recovery handler missing in WebGPU pipeline",
          "#7 ERROR: process \"/bin/sh -c pnpm --filter web build\" did not complete successfully: exit code: 1",
          "ERROR: failed to solve: process \"/bin/sh -c pnpm --filter web build\" did not complete successfully: exit code: 1",
        ].join("\n"),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(dockerBuildkitLog.envelopeFormatDetected).toBe("docker-buildkit-compose-log");
    expect(dockerBuildkitLog.inlineFilesDetected).toContain("client/src/gpu/brush-pipeline.ts");

    const sentryEventJson = service.routeStudioSkills(
      {
        query: JSON.stringify({
          event_id: "9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d",
          platform: "javascript",
          level: "error",
          status: "unresolved",
          exception: {
            values: [
              {
                type: "GPUDeviceLostError",
                value: "WebGPU device.lost GPUDeviceLostInfo GPU process crashed",
                stacktrace: {
                  frames: [
                    {
                      filename: "node_modules/@prisma/client/runtime/library.js",
                      function: "prismaQuery",
                      in_app: false,
                    },
                    {
                      filename: "app:///client/src/gpu/device-recovery.ts",
                      function: "recoverGpuDevice",
                      in_app: true,
                    },
                  ],
                },
              },
            ],
          },
        }),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(sentryEventJson.envelopeFormatDetected).toBe("sentry-crashlytics-event-json");
    expect(sentryEventJson.inlineFilesDetected).toContain("client/src/gpu/device-recovery.ts");

    const k8sEventsLog = service.routeStudioSkills(
      {
        query: [
          "NAME                          READY   STATUS             RESTARTS   AGE",
          "studio-sync-worker-7c9f8d-2k  0/1     CrashLoopBackOff   5          9m",
          "Events:",
          "  Warning  BackOff  12s  kubelet  SQLite WASM OPFS offline durability lock failure in client/src/storage/opfs-sync.ts",
        ].join("\n"),
        topK: 2,
        includePlan: true,
      },
      actor,
    );
    expect(k8sEventsLog.envelopeFormatDetected).toBe("kubernetes-kubectl-events-log");
    expect(k8sEventsLog.inlineFilesDetected).toContain("client/src/storage/opfs-sync.ts");

    const terraformIacLog = service.routeStudioSkills(
      {
        query: [
          "│ Error: Invalid PostgreSQL Row-Level Security policy expression in Drizzle migration",
          "│   on infra/postgres_rls.tf line 28, in resource \"postgresql_policy\" \"tenant_isolation\":",
        ].join("\n"),
        topK: 3,
        maxParallelAgents: 2,
        includePlan: true,
      },
      actor,
    );
    expect(terraformIacLog.envelopeFormatDetected).toBe("terraform-iac-plan-log");
    expect(terraformIacLog.inlineFilesDetected).toContain("infra/postgres_rls.tf");

    const cappedAudit = service.routeStudioSkills(
      {
        query: "코드는 수정하지 말고 레드팀 적대적 검증, 서비스 완성도 게이트, 플레이라이트 접근성 감사만 수행해줘",
        topK: 3,
        maxParallelAgents: 2,
        includePlan: true,
      },
      actor,
    );
    expect(cappedAudit.activationBundle?.realizedSaveSec).toBeGreaterThan(0);
    expect(cappedAudit.activationBundle?.idleWorkerSlotSec).toBeGreaterThan(0);
    expect(
      (cappedAudit.activationBundle?.estimatedWallClockSec ?? 0) +
        (cappedAudit.activationBundle?.realizedSaveSec ?? 0),
    ).toBe(cappedAudit.activationBundle?.estimatedSequentialSec);
    expect(
      (cappedAudit.activationBundle?.estimatedSequentialSec ?? 0) +
        (cappedAudit.activationBundle?.idleWorkerSlotSec ?? 0),
    ).toBe(
      (cappedAudit.activationBundle?.maxConcurrency ?? 0) *
        (cappedAudit.activationBundle?.estimatedWallClockSec ?? 0),
    );
  });
});
