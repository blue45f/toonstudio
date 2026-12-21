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

  it("studio.skills.route 선택 시 시나리오 프리셋 전환·4단계 실행 DAG·단계별 활성 복사 및 JSON 결과를 표시한다", async () => {
    const routeSpy = vi.spyOn(studioEcosystemClient, "routeSkills").mockResolvedValueOnce({
      engine: "SKR4+ v4.6 Unified-Diff + 14-AST + Defect-Guard + Wave-DAG",
      routeUs: 41.3,
      inputRedacted: false,
      totalMatched: 2,
      collectiveCoveragePct: 100,
      uncoveredFacets: [],
      diagnosticsDetected: ["wgsl-webgpu-validation"],
      codeSignaturesDetected: ["ast-unified-git-diff", "ast-drizzle-orm-schema"],
      negatedTargets: ["prisma"],
      pinnedSkills: ["unslop"],
      inlineFilesDetected: ["crates/brush-engine/src/lib.rs"],
      diffFilesDetected: ["server/db/schema.ts"],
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
        maxConcurrency: 2,
        criticalPathSteps: 2,
        parallelSpeedup: 1.5,
        geminiSkills: ["user:toonstudio-domain-suite", "user:playwright-ux-verification"],
        localPaths: [],
        batchDirective: 'lookup_skills(["user:toonstudio-domain-suite","user:playwright-ux-verification"])',
      },
    });

    render(<StudioMcpCliBridgePanel />);

    fireEvent.click(screen.getByRole("option", { name: /studio\.skills\.route/u }));
    expect(screen.getByTestId("skill-router-presets")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Git Diff 패치·무결점 가드" }));
    expect(screen.getAllByText(/diff --git/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "코드 AST·시점 보류 게이트" }));
    expect(screen.getAllByText(/pgTable/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "슬래시·인라인 경로·범위 부정" }));
    expect(screen.getAllByText(/crates\/brush-engine\/src\/lib\.rs/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "스택트레이스·다중 제외" }));
    expect(screen.getAllByText(/PostgresError: 42P01/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "방향성 전환·이중 오타" }));
    expect(screen.getAllByText(/Prisma 대신 Drizzle/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "초성·창업 약어" }));
    expect(screen.getAllByText(/ㅇㅊㅍ 사계서 재무모델/u).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "한영·자모 복합 오타" }));
    fireEvent.click(screen.getByRole("button", { name: "브라우저 즉시 실행 테스트" }));

    await waitFor(() => {
      expect(routeSpy).toHaveBeenCalledTimes(1);
      const preview = screen.getByTestId("skill-router-dag-preview");
      expect(preview.textContent).toContain("41.3 µs");
      expect(preview.textContent).toContain("팀 커버리지 100%");
      expect(preview.textContent).toContain("2웨이브 · 동시 2 · 가속 1.5x");
      expect(preview.textContent).toContain("W1-A · 병렬");
      expect(preview.textContent).toContain("선행 #1");
      expect(preview.textContent).toContain("핀 /unslop");
      expect(preview.textContent).toContain("Diff 경로 server/db/schema.ts");
      expect(preview.textContent).toContain("경로 crates/brush-engine/src/lib.rs");
      expect(preview.textContent).toContain("Git 변경 src/gpu/brush.wgsl");
      expect(preview.textContent).toContain("코드 AST ast-unified-git-diff");
      expect(preview.textContent).toContain("진단 wgsl-webgpu-validation");
      expect(preview.textContent).toContain("제외됨 prisma");
      expect(preview.textContent).toContain("초성·한영 ㅈ듀헤ㅕ->webgpu");
      expect(preview.textContent).toContain("자모·오타 브러쉬->브러시");
      expect(preview.textContent).toContain("게이트: 코어 데이터 플레인 구현·단위 검증");
      expect(preview.textContent).toContain("02 코어 엔진 · 기능 구현");
      expect(preview.textContent).toContain("04 테스트 · 보안 · 적대적 검증");
    });

    fireEvent.click(screen.getByRole("button", { name: "번들 일괄 복사" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "번들 복사됨" })).toBeTruthy();
    });

    const copyButtons = screen.getAllByRole("button", { name: "활성 복사" });
    const firstCopy = copyButtons[0];
    expect(firstCopy).toBeDefined();
    if (!firstCopy) throw new Error("활성 복사 버튼이 없습니다.");
    fireEvent.click(firstCopy);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "지시문 복사됨" })).toBeTruthy();
    });

    const output = screen.getByRole("status").textContent ?? "";
    const parsed = JSON.parse(output) as {
      ok: boolean;
      tool: string;
      result: {
        engine: string;
        collectiveCoveragePct: number;
        executionPlan: { phaseOrder: number }[];
      };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.tool).toBe("studio.skills.route");
    expect(parsed.result.collectiveCoveragePct).toBe(100);
    expect(parsed.result.executionPlan.map((s) => s.phaseOrder)).toEqual([2, 4]);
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
