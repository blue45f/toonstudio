import assert from "node:assert/strict";
import test from "node:test";

import { createToonStudioMcpEngine } from "./server.mjs";

function callRoute(engine, id, args = {}) {
  const res = engine.handleJsonRpcRequest({
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name: "studio.skills.route", arguments: args },
  });
  assert.equal(res.error, undefined, `unexpected error: ${JSON.stringify(res.error)}`);
  return res.result.structuredContent;
}

test("studio.skills.route v4.7 멀티턴 priorQuery 문맥 계승·채터 기권·시크릿 마스킹을 검증한다", () => {
  const engine = createToonStudioMcpEngine();
  const fakeSecret = ["ghp", "NeverLeakPriorQuerySecret987654321"].join("_");

  const follow = callRoute(engine, 1, {
    query: "방금 짠 거 렌더링 병목 점검하고 최적화해줘",
    priorQuery: `웹툰 WebGPU WGSL 브러시 컴퓨트 셰이더 파이프라인 구현 ${fakeSecret}`,
    topK: 3,
    includePlan: true,
  });
  assert.equal(follow.ok, true);
  assert.equal(follow.inputRedacted, true);
  assert.equal(follow.sessionCarryoverUsed, true);
  assert.equal(follow.skills[0].name, "webgpu-impl-performance");
  assert.equal(JSON.stringify(follow).includes(fakeSecret), false);
  assert.equal(JSON.stringify(follow).includes("/Users/"), false);

  const chatter = callRoute(engine, 2, {
    query: "방금 점심 먹었는데 오늘 저녁 메뉴로 치킨 먹을까 피자 먹을까",
    priorQuery: "웹툰 WebGPU WGSL 브러시 컴퓨트 셰이더 파이프라인 구현",
    topK: 3,
  });
  assert.equal(chatter.ok, true);
  assert.equal(chatter.totalMatched, 0);
  assert.equal(chatter.sessionCarryoverUsed, false);
});

test("studio.skills.route v4.7 alreadyLoadedSkills 중복 제외·코드 펜스·서브에이전트 workPackets·연쇄 배치를 검증한다", () => {
  const engine = createToonStudioMcpEngine();

  const dedup = callRoute(engine, 10, {
    query: '```mermaid\nC4Container\nContainer(api, "Studio API", "NestJS")\n```\n수파베이스 드리즐 스키마에 아키텍처 다이어그램이랑 플레이라이트 접근성 검증 붙여줘',
    alreadyLoadedSkills: ["user:postgres-drizzle-migrations", "drizzle-orm-patterns", "supabase-postgres-best-practices"],
    topK: 3,
    includePlan: true,
  });
  assert.equal(dedup.ok, true);
  assert.ok(dedup.dedupedLoadedSkills.includes("postgres-drizzle-migrations"));
  assert.ok(dedup.fencedLangsDetected.includes("mermaid"));
  assert.ok(dedup.codeSignaturesDetected.includes("ast-mermaid-c4-diagram"));
  assert.equal(
    dedup.skills.some((s) => s.name === "postgres-drizzle-migrations" || s.name === "drizzle-orm-patterns"),
    false,
  );
  assert.ok(dedup.skills.some((s) => s.name === "c4-architecture"));
  assert.ok(dedup.skills.some((s) => s.name === "playwright-ux-verification"));
  assert.ok(dedup.activationBundle.workPackets.length >= 2);

  const readOnly = callRoute(engine, 11, {
    query: "코드는 수정하지 말고 현재 변경분에 대해 레드팀 적대적 검증이랑 서비스 완성도 전수 감사만 해줘",
    topK: 2,
    includePlan: true,
  });
  assert.equal(readOnly.phaseLock, "readonly-audit");
  assert.ok(readOnly.activationBundle.workPackets.every((p) => p.readOnlyAudit === true));

  const batched = callRoute(engine, 12, {
    query: "스프린트 3단계 티켓 일괄 라우팅",
    batchQueries: [
      "수파베이스 드리즐 스키마 설계",
      "거기에 웹툰 WebGPU 브러시 셰이더 구현",
      "방금 만든 거 플레이라이트 접근성 검증",
    ],
    chainSession: true,
    topK: 2,
    includePlan: true,
  });
  assert.equal(batched.ok, true);
  assert.equal(batched.batchCount, 3);
  const seen = new Set();
  for (const step of batched.batchResults) {
    assert.ok(step.skills.length >= 1);
    for (const sk of step.skills) {
      assert.equal(seen.has(sk.name), false, `duplicate skill across chained batch: ${sk.name}`);
      seen.add(sk.name);
    }
  }
});

test("studio.skills.route v4.8 대조 보존 범위 게이트·CLI 시그니처·파일 친화도 workPackets 격리 모드를 검증한다", () => {
  const engine = createToonStudioMcpEngine();

  const retentionCli = callRoute(engine, 20, {
    query: "DB 스키마 마이그레이션은 그대로 두고 npx playwright test --project=chromium 접근성 검증돌려줘",
    topK: 2,
    includePlan: true,
  });
  assert.equal(retentionCli.ok, true);
  assert.ok(retentionCli.engine.includes("SKR4+"));
  assert.ok(retentionCli.cliUrlSignalsDetected.includes("cli-playwright-test"));
  assert.ok(retentionCli.negatedTargets.includes("스키마"));
  assert.equal(retentionCli.skills[0].name, "playwright-ux-verification");
  assert.equal(
    retentionCli.skills.some((s) => s.name === "postgres-drizzle-migrations"),
    false,
  );

  const disjoint = callRoute(engine, 21, {
    query: "WebGPU WGSL 컴퓨트 셰이더 구현하고 오프라인 PWA 동기화 구현해줘",
    files: "apps/web/src/gpu/brush.wgsl,apps/web/src/storage/opfs-sync.ts",
    topK: 2,
    includePlan: true,
  });
  assert.equal(disjoint.ok, true);
  const pkts = disjoint.activationBundle.workPackets;
  assert.equal(pkts.length, 2);
  assert.ok(pkts.every((p) => p.isolationMode === "disjoint-files"));
  assert.ok(pkts.some((p) => p.scopedFiles.includes("apps/web/src/gpu/brush.wgsl")));
  assert.ok(pkts.some((p) => p.scopedFiles.includes("apps/web/src/storage/opfs-sync.ts")));
});

test("studio.skills.route v4.9 체크리스트 상태 양극성·멀티턴 대화록 자동 분할·병합 게이트와 토큰 예산을 검증한다", () => {
  const engine = createToonStudioMcpEngine();

  const checklist = callRoute(engine, 30, {
    query: "- [x] PostgreSQL Drizzle 스키마 마이그레이션 완료\n- [ ] 바이브코딩 UI 슬롭 정돈\n- [ ] 플레이라이트 접근성 검증",
    topK: 2,
    includePlan: true,
  });
  assert.equal(checklist.ok, true);
  assert.ok(checklist.engine.includes("SKR4+ v6.3"));
  assert.equal(checklist.envelopeFormatDetected, "markdown-checklist");
  assert.equal(checklist.completedTasksDetected.length, 1);
  assert.equal(
    checklist.skills.some((s) => s.name === "postgres-drizzle-migrations"),
    false,
  );
  assert.ok(checklist.activationBundle.totalEstimatedContextTokens > 0);
  assert.ok(checklist.activationBundle.workPackets.some((p) => p.recommendedRole === "ux-prose-polisher"));
  assert.ok(checklist.activationBundle.workPackets.some((p) => p.recommendedRole === "readonly-verifier"));

  const transcript = callRoute(engine, 31, {
    query: "User: 웹툰 WebGPU WGSL 브러시 컴퓨트 셰이더 파이프라인 구현\nAssistant: 기본 구현을 마쳤어요.\nUser: 방금 짠 거 렌더링 병목 점검하고 최적화해줘",
    topK: 2,
    includePlan: true,
  });
  assert.equal(transcript.envelopeFormatDetected, "chat-transcript");
  assert.equal(transcript.transcriptTurnsDetected, 2);
  assert.equal(transcript.sessionCarryoverUsed, true);
  assert.equal(transcript.skills[0].name, "webgpu-impl-performance");
});

test("studio.skills.route v5.5 13종 봉투(Playwright JSON/GitLab CI/GitHub Actions), LPT 워커 슬롯·활용률, maxParallelAgents를 검증한다", () => {
  const engine = createToonStudioMcpEngine();

  const pwEnv = callRoute(engine, 40, {
    query: JSON.stringify({
      config: { version: "1.50.0" },
      suites: [{
        title: "Studio E2E",
        specs: [
          { title: "Prisma smoke", ok: true, tests: [{ status: "expected", results: [{ status: "passed" }] }] },
          {
            title: "Mobile WCAG audit",
            ok: false,
            file: "e2e/mobile.spec.ts",
            tests: [{ status: "unexpected", results: [{ status: "failed", error: { message: "Playwright axe-core WCAG accessibility color-contrast violation" } }] }],
          },
        ],
      }],
    }),
    topK: 2,
    includePlan: true,
  });
  assert.equal(pwEnv.ok, true);
  assert.equal(pwEnv.envelopeFormatDetected, "playwright-report-json");
  assert.ok(pwEnv.inlineFilesDetected.includes("e2e/mobile.spec.ts"));
  assert.equal(pwEnv.skills.some((s) => s.name === "prisma-cli"), false);

  const gitlabEnv = callRoute(engine, 41, {
    query:
      "section_start:1700000001:prepare_executor\nUsing Docker executor\nsection_end:1700000002:prepare_executor\nsection_start:1700000003:step_script\n$ npx playwright test e2e/studio-cut.spec.ts\nError: AxeAccessibilityError: Playwright axe-core WCAG accessibility color-contrast violation\nsection_end:1700000005:step_script\nERROR: Job failed: exit code 1",
    topK: 2,
    includePlan: true,
  });
  assert.equal(gitlabEnv.envelopeFormatDetected, "gitlab-ci-log");
  assert.ok(gitlabEnv.inlineFilesDetected.includes("e2e/studio-cut.spec.ts"));

  const ghaCapped = callRoute(engine, 45, {
    query: "::notice::Prisma smoke pass\n::error file=e2e/studio-cut.spec.ts,line=42::Playwright axe-core WCAG accessibility color-contrast violation",
    topK: 2,
    maxParallelAgents: 1,
    includePlan: true,
  });
  assert.equal(ghaCapped.envelopeFormatDetected, "github-actions-log");
  assert.equal(ghaCapped.activationBundle.concurrencyCapApplied, 1);
  assert.equal(ghaCapped.activationBundle.workerUtilizationPct, 100);
  assert.equal(ghaCapped.activationBundle.serialFractionPct, 100);
  assert.ok(ghaCapped.activationBundle.workPackets.every((p) => p.assignedWorkerSlot === 1));

  const vitestEnv = callRoute(engine, 46, {
    query: JSON.stringify({
      numTotalTests: 2,
      numFailedTests: 1,
      success: false,
      testResults: [
        {
          name: "/workspace/apps/web/src/StudioPanel.test.tsx",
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
    maxParallelAgents: 2,
    includePlan: true,
  });
  assert.equal(vitestEnv.envelopeFormatDetected, "vitest-jest-json");
  assert.ok(vitestEnv.inlineFilesDetected.includes("apps/web/src/StudioPanel.test.tsx"));
  assert.ok(typeof vitestEnv.activationBundle.bottleneckLaneId === "string");
  assert.ok(vitestEnv.activationBundle.maxSlotTokens > 0);

  const cargoEnv = callRoute(engine, 47, {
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
  });
  assert.equal(cargoEnv.envelopeFormatDetected, "cargo-rustc-json");
  assert.ok(cargoEnv.inlineFilesDetected.includes("crates/brush-wasm/src/lib.rs"));

  const eslintEnv = callRoute(engine, 48, {
    query: JSON.stringify([
      { filePath: "/workspace/packages/db/prisma-helper.ts", messages: [], errorCount: 0, warningCount: 0 },
      {
        filePath: "/workspace/apps/web/src/StudioToolbar.tsx",
        messages: [{ ruleId: "jsx-a11y/aria-props", severity: 2, message: "Playwright axe-core WCAG accessibility color-contrast violation" }],
        errorCount: 1,
        warningCount: 0,
      },
    ]),
    topK: 2,
    maxParallelAgents: 2,
    includePlan: true,
  });
  assert.equal(eslintEnv.envelopeFormatDetected, "eslint-biome-json");
  assert.ok(eslintEnv.inlineFilesDetected.includes("apps/web/src/StudioToolbar.tsx"));
  assert.equal(typeof eslintEnv.activationBundle.handoffBarrierCount, "number");
  assert.equal(typeof eslintEnv.activationBundle.workerLoadSkewPct, "number");
  assert.equal(typeof eslintEnv.activationBundle.realizedSpeedup, "number");
  assert.equal(typeof eslintEnv.activationBundle.criticalPathWorkSharePct, "number");

  const tscEnv = callRoute(engine, 49, {
    query: "apps/web/src/StudioHeader.tsx(42,9): error TS2322: Type 'string | undefined' is not assignable to type 'string' in React props.",
    topK: 2,
    includePlan: true,
  });
  assert.equal(tscEnv.envelopeFormatDetected, "tsc-compiler-log");
  assert.ok(tscEnv.inlineFilesDetected.includes("apps/web/src/StudioHeader.tsx"));

  const pytestEnv = callRoute(engine, 50, {
    query: [
      "============================= test session starts ==============================",
      "PASSED tests/test_prisma_legacy.py::test_ok",
      "FAILED pipelines/scrna_qc.py::test_scrna - ValueError: sc.pp.calculate_qc_metrics(adata) pct_counts_mt failed on ad.read_h5ad('pbmc.h5ad')",
      "========================= 1 failed, 1 passed in 0.91s ==========================",
    ].join("\n"),
    topK: 2,
    includePlan: true,
  });
  assert.equal(pytestEnv.envelopeFormatDetected, "pytest-console-log");
  assert.ok(pytestEnv.inlineFilesDetected.includes("pipelines/scrna_qc.py"));

  const pyrightEnv = callRoute(engine, 51, {
    query: JSON.stringify({
      version: "1.1.390",
      summary: { filesAnalyzed: 2, errorCount: 1, warningCount: 1 },
      generalDiagnostics: [
        { file: "/workspace/packages/db/prisma_sync.py", severity: "warning", rule: "reportUnusedImport", message: "Prisma unused import" },
        { file: "/workspace/scripts/escrow_contract.py", severity: "error", rule: "reportAttributeAccessIssue", message: "Assert(Txn.rekey_to() == Global.zero_address()) Algorand PyTEAL rekey vulnerability" },
      ],
    }),
    topK: 2,
    includePlan: true,
  });
  assert.equal(pyrightEnv.envelopeFormatDetected, "ruff-mypy-pyright-log");
  assert.ok(pyrightEnv.inlineFilesDetected.includes("scripts/escrow_contract.py"));

  const goTestEnv = callRoute(engine, 52, {
    query: [
      '{"Time":"2026-12-21T12:00:00Z","Action":"run","Package":"chain/x/staking/keeper","Test":"TestKeeperConsensusIBC"}',
      '{"Time":"2026-12-21T12:00:01Z","Action":"output","Package":"chain/x/staking/keeper","Test":"TestKeeperConsensusIBC","Output":"    x/staking/keeper/msg_server.go:88: sdk.UnwrapSDKContext(goCtx) keeper.Keeper sdk.Context Cosmos SDK consensus halt IBC\\n"}',
      '{"Time":"2026-12-21T12:00:01Z","Action":"fail","Package":"chain/x/staking/keeper","Test":"TestKeeperConsensusIBC"}',
    ].join("\n"),
    topK: 2,
    maxParallelAgents: 2,
    includePlan: true,
  });
  assert.equal(goTestEnv.envelopeFormatDetected, "go-test-golangci-log");
  assert.ok(goTestEnv.inlineFilesDetected.includes("x/staking/keeper/msg_server.go"));
  assert.equal(typeof goTestEnv.activationBundle.dagMaxSpeedup, "number");
  assert.equal(typeof goTestEnv.activationBundle.bottleneckReliefSec, "number");

  const appleIpsEnv = callRoute(engine, 53, {
    query: [
      JSON.stringify({ app_name: "StudioMobile", bug_type: "309", os_version: "iPhone OS 18.2" }),
      JSON.stringify({
        procName: "StudioMobile",
        exception: { type: "EXC_BAD_ACCESS", signal: "SIGSEGV", subtype: "KERN_INVALID_ADDRESS" },
        asi: { libswiftCore: ["retain cycle detected in memgraph leaks debugger"] },
        threads: [{ triggered: true, frames: [{ symbol: "FeedViewModel.load()", sourceFile: "/Users/dev/App/Sources/FeedViewModel.swift" }] }],
      }),
    ].join("\n"),
    topK: 2,
    includePlan: true,
  });
  assert.equal(appleIpsEnv.envelopeFormatDetected, "apple-crash-ips-log");
  assert.ok(appleIpsEnv.inlineFilesDetected.includes("Sources/FeedViewModel.swift"));

  const gradleEnv = callRoute(engine, 54, {
    query: [
      "> Task :core:prisma-sync:compileKotlin UP-TO-DATE",
      "> Task :app:compileReleaseKotlin FAILED",
      "e: /workspace/android/app/src/main/kotlin/studio/ReaderComposeScreen.kt:42:9 Unresolved reference: rememberSaveable in Jetpack Compose recomposition scope",
      "FAILURE: Build failed with an exception.",
    ].join("\n"),
    topK: 2,
    includePlan: true,
  });
  assert.equal(gradleEnv.envelopeFormatDetected, "gradle-maven-build-log");
  assert.ok(gradleEnv.inlineFilesDetected.includes("android/app/src/main/kotlin/studio/ReaderComposeScreen.kt"));
  assert.equal(gradleEnv.skills.some((s) => s.name === "prisma-cli"), false);

  const depAuditEnv = callRoute(engine, 55, {
    query: JSON.stringify({
      dependencies: [
        { name: "prisma", version: "6.1.0", vulns: [] },
        {
          name: "requests",
          version: "2.25.0",
          vulns: [{ id: "GHSA-9wx4-h78v-vm56", fix_versions: ["2.32.0"], description: "pip-audit dependency vulnerability remediation" }],
        },
      ],
    }),
    topK: 2,
    includePlan: true,
  });
  assert.equal(depAuditEnv.envelopeFormatDetected, "dependency-vuln-audit-json");
  assert.equal(depAuditEnv.skills.some((s) => s.name === "prisma-cli"), false);

  const optimalAgents = callRoute(engine, 56, {
    query: "코드는 수정하지 말고 레드팀 적대적 검증, 서비스 완성도 게이트, 플레이라이트 접근성 감사만 수행해줘",
    topK: 3,
    maxParallelAgents: 2,
    includePlan: true,
  });
  assert.equal(optimalAgents.activationBundle.recommendedParallelAgents, 3);
  assert.ok(optimalAgents.activationBundle.marginalAgentGainSec > 0);
  assert.ok(optimalAgents.activationBundle.ceilingGapSec >= optimalAgents.activationBundle.marginalAgentGainSec);
  assert.ok(optimalAgents.activationBundle.bottleneckSharePct > 0 && optimalAgents.activationBundle.bottleneckSharePct <= 100);
  assert.ok(optimalAgents.activationBundle.dagSaturationPct > 0 && optimalAgents.activationBundle.dagSaturationPct < 100);
  assert.ok(optimalAgents.activationBundle.totalSlackSec > 0);
  assert.ok(optimalAgents.activationBundle.realizedSaveSec > 0);
  assert.ok(optimalAgents.activationBundle.idleWorkerSlotSec > 0);
  assert.equal(
    optimalAgents.activationBundle.estimatedWallClockSec + optimalAgents.activationBundle.realizedSaveSec,
    optimalAgents.activationBundle.estimatedSequentialSec,
  );
  assert.equal(
    optimalAgents.activationBundle.estimatedSequentialSec + optimalAgents.activationBundle.idleWorkerSlotSec,
    optimalAgents.activationBundle.maxConcurrency * optimalAgents.activationBundle.estimatedWallClockSec,
  );

  const xcodeEnv = callRoute(engine, 57, {
    query: [
      "Test Case '-[PrismaLegacyBridgeTests testPrismaSmoke]' passed (0.011 seconds).",
      "/Users/dev/StudioApp/Sources/FeedCardView.swift:48:17: error: @Observable NavigationStack .glassEffect() matchedGeometryEffect invalid SwiftUI modifier chain",
      "** BUILD FAILED **",
    ].join("\n"),
    topK: 2,
    includePlan: true,
  });
  assert.equal(xcodeEnv.envelopeFormatDetected, "xcodebuild-swift-diag-log");
  assert.ok(xcodeEnv.inlineFilesDetected.includes("Sources/FeedCardView.swift"));
  assert.equal(xcodeEnv.skills.some((s) => s.name === "prisma-cli"), false);

  const lighthouseEnv = callRoute(engine, 58, {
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
          details: { items: [{ phase: "elementRenderDelay", sourceLocation: { url: "apps/web/src/HeroBanner.tsx" } }] },
        },
      },
    }),
    topK: 2,
    includePlan: true,
  });
  assert.equal(lighthouseEnv.envelopeFormatDetected, "lighthouse-webvitals-json");
  assert.ok(lighthouseEnv.inlineFilesDetected.includes("apps/web/src/HeroBanner.tsx"));

  const dockerEnv = callRoute(engine, 59, {
    query: [
      "#4 [prisma-check 1/1] RUN npx prisma --version",
      "#4 CACHED",
      "#7 [web-builder 3/4] RUN pnpm --filter web build",
      "#7 1.18s apps/web/src/gpu/brush-pipeline.ts:19:5 - error: GPUDeviceLostInfo device.lost recovery handler missing in WebGPU pipeline",
      "#7 ERROR: process \"/bin/sh -c pnpm --filter web build\" did not complete successfully: exit code: 1",
      "ERROR: failed to solve: process \"/bin/sh -c pnpm --filter web build\" did not complete successfully: exit code: 1",
    ].join("\n"),
    topK: 2,
    includePlan: true,
  });
  assert.equal(dockerEnv.envelopeFormatDetected, "docker-buildkit-compose-log");
  assert.ok(dockerEnv.inlineFilesDetected.includes("apps/web/src/gpu/brush-pipeline.ts"));
  assert.equal(dockerEnv.skills.some((s) => s.name === "prisma-cli"), false);

  const sentryEnv = callRoute(engine, 60, {
    query: JSON.stringify({
      event_id: "9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d",
      platform: "javascript",
      level: "error",
      status: "unresolved",
      exception: {
        values: [{
          type: "GPUDeviceLostError",
          value: "WebGPU device.lost GPUDeviceLostInfo GPU process crashed during stroke dispatch",
          stacktrace: {
            frames: [
              { filename: "node_modules/@prisma/client/runtime/library.js", function: "prismaQuery", in_app: false },
              { filename: "app:///apps/web/src/gpu/device-recovery.ts", function: "recoverGpuDevice", in_app: true },
            ],
          },
        }],
      },
    }),
    topK: 2,
    includePlan: true,
  });
  assert.equal(sentryEnv.envelopeFormatDetected, "sentry-crashlytics-event-json");
  assert.ok(sentryEnv.inlineFilesDetected.includes("apps/web/src/gpu/device-recovery.ts"));
  assert.equal(sentryEnv.skills.some((s) => s.name === "prisma-cli"), false);

  const k8sEnv = callRoute(engine, 61, {
    query: [
      "NAME                          READY   STATUS             RESTARTS   AGE",
      "studio-prisma-0               1/1     Running            0          3d",
      "studio-sync-worker-7c9f8d-2k  0/1     CrashLoopBackOff   4          8m",
      "Events:",
      "  Warning  BackOff  10s  kubelet  SQLite WASM OPFS offline lock failure in apps/web/src/storage/opfs-sync.ts",
    ].join("\n"),
    topK: 2,
    includePlan: true,
  });
  assert.equal(k8sEnv.envelopeFormatDetected, "kubernetes-kubectl-events-log");
  assert.ok(k8sEnv.inlineFilesDetected.includes("apps/web/src/storage/opfs-sync.ts"));

  const tfEnv = callRoute(engine, 62, {
    query: [
      "│ Error: Invalid PostgreSQL Row-Level Security policy expression in Drizzle schema",
      "│   on infra/postgres_rls.tf line 28, in resource \"postgresql_policy\" \"tenant_isolation\":",
    ].join("\n"),
    topK: 2,
    includePlan: true,
  });
  assert.equal(tfEnv.envelopeFormatDetected, "terraform-iac-plan-log");
  assert.ok(tfEnv.inlineFilesDetected.includes("infra/postgres_rls.tf"));
});
