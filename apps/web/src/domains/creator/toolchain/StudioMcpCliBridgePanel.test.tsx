// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { studioEcosystemClient } from "@/platform/studio-ecosystem-client";

import { StudioMcpCliBridgePanel } from "./StudioMcpCliBridgePanel";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StudioMcpCliBridgePanel", () => {
  it("툴을 선택하면 해당 CLI 실행 명령과 Zero-Bill 가드 포함 MCP 설정을 갱신한다", () => {
    render(<StudioMcpCliBridgePanel />);

    fireEvent.click(screen.getByRole("option", { name: /studio\.canvas\.apply_scene_fx/u }));

    expect(screen.getByText(/pnpm run studio:cli -- call studio\.canvas\.apply_scene_fx/u)).toBeTruthy();
    expect(screen.getByText(/"toonstudio"/u)).toBeTruthy();
    expect(screen.getByText(/"TOONSTUDIO_ZERO_BILL_GUARD": "1"/u)).toBeTruthy();
  });

  it("studio.skills.route 선택 시 v6.3 29종 봉투·실측 절감초·유휴 슬롯초·LPT 실행 DAG를 표시한다", async () => {
    const routeSpy = vi.spyOn(studioEcosystemClient, "routeSkills").mockResolvedValueOnce({
      engine: "SKR4+ v6.3 29-Format-Envelopes + 80-AST/54-Diag/60-CLI + Realized-Save Idle-Slot LPT CPM WorkPackets",
      routeUs: 36.4,
      inputRedacted: false,
      totalMatched: 2,
      collectiveCoveragePct: 100,
      uncoveredFacets: [],
      envelopeFormatDetected: "kubernetes-kubectl-events-log",
      diagnosticsDetected: ["webgpu-device-lost-recovery-diag"],
      codeSignaturesDetected: ["ast-unified-git-diff", "ast-semgrep-sast-rule"],
      cliUrlSignalsDetected: ["cli-playwright-test"],
      fencedLangsDetected: ["mermaid"],
      completedTasksDetected: ["Prisma client smoke"],
      transcriptTurnsDetected: 2,
      negatedTargets: ["prisma"],
      pinnedSkills: ["unslop"],
      dedupedLoadedSkills: ["postgres-drizzle-migrations"],
      prunedByBudgetSkills: ["hallmark-taste-anti-slop"],
      sessionCarryoverUsed: true,
      phaseLock: "readonly-audit",
      inlineFilesDetected: ["apps/web/src/gpu/brush-pipeline.ts"],
      diffFilesDetected: ["server/src/db/schema.ts"],
      gitFilesDetected: ["src/gpu/brush.wgsl"],
      skills: [
        {
          name: "toonstudio-domain-suite",
          folder: "toonstudio-domain-suite",
          score: 98.4,
          mmrScore: 98.4,
          confidence: 96,
          facetCoveragePct: 75,
          activation: 'lookup_skills("user:toonstudio-domain-suite")',
          description: "ToonStudio 2D WGSL brush engine",
          matchedFacets: ["웹툰", "webgpu", "브러시"],
          imeRecovered: ["ㅈ듀헤ㅕ->webgpu", "ㅍㄹㅇㄹㅇㅌ->플레이라이트"],
          fuzzyRecovered: ["브러쉬->브러시", "쉐이더->셰이더"],
          virtual: true,
        },
        {
          name: "playwright-ux-verification",
          folder: "playwright-ux-verification",
          score: 82.1,
          mmrScore: 68.5,
          confidence: 92,
          facetCoveragePct: 50,
          activation: 'lookup_skills("user:playwright-ux-verification")',
          description: "Playwright E2E accessibility verification",
          matchedFacets: ["플레이라이트", "접근성"],
          fuzzyRecovered: ["플래이라이트->플레이라이트"],
        },
      ],
      executionPlan: [
        {
          step: 1,
          wave: 1,
          laneId: "W1-A",
          executionMode: "parallel",
          dependsOnSteps: [],
          phaseOrder: 2,
          phaseId: "core-implementation",
          phaseKo: "02 코어 엔진 · 기능 구현",
          gateCheckKo: "코어 데이터 플레인 구현·단위 검증",
          skill: "toonstudio-domain-suite",
          folder: "toonstudio-domain-suite",
          confidence: 96,
          activation: 'lookup_skills("user:toonstudio-domain-suite")',
          targetFacets: ["웹툰", "webgpu", "브러시"],
        },
        {
          step: 2,
          wave: 2,
          laneId: "W2",
          executionMode: "sequential",
          dependsOnSteps: [1],
          phaseOrder: 4,
          phaseId: "verification-audit",
          phaseKo: "04 테스트 · 보안 · 적대적 검증",
          gateCheckKo: "종단간 회귀·접근성·적대적 게이트 통과",
          skill: "playwright-ux-verification",
          folder: "playwright-ux-verification",
          confidence: 92,
          activation: 'lookup_skills("user:playwright-ux-verification")',
          targetFacets: ["플레이라이트", "접근성"],
        },
      ],
      activationBundle: {
        parallelWaves: 2,
        handoffBarrierCount: 1,
        maxConcurrency: 2,
        recommendedParallelAgents: 4,
        marginalAgentGainSec: 35,
        ceilingGapSec: 45,
        concurrencyCapApplied: 2,
        workerUtilizationPct: 88,
        workerLoadSkewPct: 24,
        serialFractionPct: 48,
        criticalPathWorkSharePct: 67,
        bottleneckLaneId: "W2",
        bottleneckSharePct: 39,
        bottleneckReliefSec: 32,
        criticalPathSteps: 2,
        parallelSpeedup: 1.5,
        realizedSpeedup: 1.39,
        dagMaxSpeedup: 1.77,
        dagSaturationPct: 79,
        totalEstimatedContextTokens: 1240,
        criticalPathTokens: 980,
        maxSlotTokens: 720,
        contextBudgetTokens: 1600,
        budgetUtilizationPct: 78,
        estimatedSequentialSec: 230,
        estimatedWallClockSec: 165,
        realizedSaveSec: 65,
        idleWorkerSlotSec: 100,
        totalSlackSec: 15,
        criticalPathLanes: ["W1-A", "W2"],
        readyLanes: ["W1-A", "W1-B"],
        geminiSkills: ["user:toonstudio-domain-suite", "user:playwright-ux-verification"],
        localPaths: [],
        batchDirective: 'lookup_skills(["user:toonstudio-domain-suite","user:playwright-ux-verification"])',
        workPackets: [
          {
            laneId: "W1-A",
            wave: 1,
            assignedWorkerSlot: 2,
            executionMode: "parallel",
            isolationMode: "cow-worktree",
            conflictRisk: "high",
            mergeGate: "three-way-ast-merge",
            rollbackStrategy: "git-worktree-drop",
            escalationPolicy: "retry-in-isolated-worktree",
            recommendedRole: "core-implementer",
            verifyCommand: "npx tsc --noEmit",
            producesArtifacts: ["gpu-render-pipeline-diff"],
            consumesArtifacts: [],
            dependsOnLanes: [],
            phaseId: "core-implementation",
            readOnlyAudit: false,
            skill: "toonstudio-domain-suite",
            activation: 'lookup_skills("user:toonstudio-domain-suite")',
            estimatedContextTokens: 520,
            estimatedDurationSec: 85,
            startOffsetSec: 0,
            endOffsetSec: 85,
            slackSec: 15,
            onCriticalPath: false,
            scopedFacets: ["웹툰", "webgpu", "브러시"],
            scopedFiles: ["apps/web/src/gpu/brush.wgsl"],
            gateCheckKo: "코어 데이터 플레인 구현·단위 검증",
          },
          {
            laneId: "W2",
            wave: 2,
            assignedWorkerSlot: 1,
            executionMode: "sequential",
            isolationMode: "readonly-shared",
            conflictRisk: "none",
            mergeGate: "no-merge-needed",
            rollbackStrategy: "none",
            escalationPolicy: "report-blocker-only",
            recommendedRole: "readonly-verifier",
            verifyCommand: "npx playwright test",
            producesArtifacts: ["e2e-a11y-trace-verdict"],
            consumesArtifacts: ["gpu-render-pipeline-diff"],
            dependsOnLanes: ["W1-A"],
            phaseId: "verification-audit",
            readOnlyAudit: true,
            skill: "playwright-ux-verification",
            activation: 'lookup_skills("user:playwright-ux-verification")',
            estimatedContextTokens: 720,
            estimatedDurationSec: 65,
            startOffsetSec: 100,
            endOffsetSec: 165,
            slackSec: 0,
            onCriticalPath: true,
            scopedFacets: ["플레이라이트", "접근성"],
            scopedFiles: ["e2e/studio.spec.ts"],
            gateCheckKo: "종단간 회귀·접근성·적대적 게이트 통과",
          },
        ],
      },
    });

    render(<StudioMcpCliBridgePanel />);

    fireEvent.click(screen.getByRole("option", { name: /studio\.skills\.route/u }));
    expect(screen.getByTestId("skill-router-presets")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "K8s·Terraform·절감슬롯" }));
    expect(screen.getAllByText(/opfs-sync\.ts/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "Docker·Sentry·상한격차" }));
    expect(screen.getAllByText(/brush-pipeline\.ts/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "Xcode·Lighthouse·한계이득" }));
    expect(screen.getAllByText(/FeedCardView\.swift/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "Gradle·감사·최적 워커" }));
    expect(screen.getAllByText(/ReaderComposeScreen\.kt/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "Go·iOS 크래시·이론 상한" }));
    expect(screen.getAllByText(/msg_server\.go/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "Pytest·Pyright·실측 가속" }));
    expect(screen.getAllByText(/scrna_qc\.py/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "ESLint·TSC·부하 불균형" }));
    expect(screen.getAllByText(/StudioToolbar\.tsx/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "Vitest·Cargo JSON·병목 레인" }));
    expect(screen.getAllByText(/StudioPanel\.test\.tsx/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "Playwright JSON·GitLab·LPT 워커" }));
    expect(screen.getAllByText(/mobile-cut\.spec\.ts/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "GitHub Actions·OTel·에이전트 상한" }));
    expect(screen.getAllByText(/maxParallelAgents/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "SARIF 보안·아티팩트·예산 캡" }));
    expect(screen.getAllByText(/maxContextTokens/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "브라우저 즉시 실행 테스트" }));

    await waitFor(() => {
      expect(routeSpy).toHaveBeenCalledTimes(1);
      const preview = screen.getByTestId("skill-router-dag-preview");
      expect(preview.textContent).toContain("36.4 µs");
      expect(preview.textContent).toContain("봉투 Kubernetes");
      expect(preview.textContent).toContain("워커 활용 88% (불균형 24%) · 유휴슬롯 100s");
      expect(preview.textContent).toContain("병목 W2 (점유 39% · 직렬 48% · 임계작업 67% · 완화 -32s)");
      expect(preview.textContent).toContain("슬롯최대 ~720");
      expect(preview.textContent).toContain("슬롯 #2");
      expect(preview.textContent).toContain("슬롯 #1");
      expect(preview.textContent).toContain("예상 ~165s (직렬 ~230s · 절감 -65s) · 총여유 15s");
      expect(preview.textContent).toContain("임계 경로");
      expect(preview.textContent).toContain("여유 15s");
      expect(preview.textContent).toContain("0s→85s");
      expect(preview.textContent).toContain("100s→165s");
      expect(preview.textContent).toContain("즉시 W1-A·W1-B");
      expect(preview.textContent).toContain("예산 78%");
      expect(preview.textContent).toContain("2웨이브 (배리어 1) · 동시 2 (상한 2에이전트) · 권장 4에이전트 (+1워커 -35s · 상한격차 -45s) · 가속 1.5x (실측 1.39x · 상한 1.77x · 포화 79%)");
      expect(preview.textContent).toContain("산출 gpu-render-pipeline-diff");
      expect(preview.textContent).toContain("소비 gpu-render-pipeline-diff");
      expect(preview.textContent).toContain("에스컬레이션 retry-in-isolated-worktree");
    });

    fireEvent.click(screen.getByRole("button", { name: "번들 일괄 복사" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "번들 복사됨" })).toBeTruthy();
    });
  });

  it("API 호출 실패 시 ok: true로 거짓 성공하지 않고 ok: false와 정직한 오프라인 안내를 표시한다", async () => {
    vi.spyOn(studioEcosystemClient, "triageSupport").mockRejectedValueOnce(new Error("network offline"));
    render(<StudioMcpCliBridgePanel />);

    fireEvent.click(screen.getByRole("option", { name: /studio\.support\.triage/u }));
    fireEvent.click(screen.getByRole("button", { name: "브라우저 즉시 실행 테스트" }));

    await waitFor(() => {
      const output = screen.getByRole("status").textContent ?? "";
      const parsed = JSON.parse(output) as { ok: boolean; mode: string; error: string; note: string };
      expect(parsed.ok).toBe(false);
      expect(parsed.mode).toBe("offline-preview");
      expect(parsed.error).toContain("network offline");
      expect(parsed.note).toContain("오프라인");
    });
  });
});
