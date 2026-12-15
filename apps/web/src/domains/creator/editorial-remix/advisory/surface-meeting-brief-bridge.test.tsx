// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import { loadFreshIdeasBridgeEnvelope, resetFreshIdeasBridgeEnvelope } from "../pacing/spark-pace-motion-bridge";
import { StudioStoryLivingSpecWorkbench } from "../../planning/StudioStoryLivingSpecWorkbench";
import { ensureStudioProjectPlanning, saveStudioEpisodePlan } from "../../planning/studio-planning-store";
import { createInitialStudioProjectDiagnosticSource } from "../../project/project-diagnostic-source-defaults";
import type { StudioProjectWorkspaceState } from "../../project/project-workspace-store";
import { StudioReviewPanel } from "../../studio-shell/StudioReviewPanel";
import { useStudioProjectWorkspace } from "../../studio-shell/useStudioProjectWorkspace";

vi.mock("@/platform/use-api-resource", () => ({
  useApiResource: () => ({ data: null, loading: false, error: null }),
}));

vi.mock("../../studio-shell/useStudioProjectWorkspace", () => ({
  useStudioProjectWorkspace: vi.fn(),
}));

const workspaceHookMock = vi.mocked(useStudioProjectWorkspace);

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetFreshIdeasBridgeEnvelope();
  workspaceHookMock.mockReset();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
});

describe("Living Spec & Review/Proofing 30-Second Meeting Brief Integration", () => {
  it("generates Living Spec 30s brief, guards Korean IME 229, converts decisions to Proposal Diff Gate, and sends seed to Fresh Ideas", () => {
    const projectId = "proj-living-brief";
    const initial = ensureStudioProjectPlanning(window.localStorage, projectId, "2026-12-05T09:00:00.000Z");
    const planning = saveStudioEpisodePlan(window.localStorage, projectId, {
      ...initial.plans[0]!,
      title: "옥상 추격전",
      logline: "서연이 옥상 난간에서 진실을 마주한다.",
    });

    render(<StudioStoryLivingSpecWorkbench projectId={projectId} planning={planning} />);

    // Simulate a canvas drift so the brief detects stale cuts
    fireEvent.click(screen.getByTestId("manyfast-simulate-canvas-drift-btn"));

    // Open the 30s Meeting Brief tab
    fireEvent.click(screen.getByTestId("living-spec-tab-meeting-brief"));
    const panel = screen.getByTestId("living-spec-meeting-brief-panel");
    expect(within(panel).getByTestId("living-spec-brief-must-do").textContent).toContain("드리프트 감지 컷");

    // Korean IME composition guard (keyCode 229) must not commit
    const commitInput = within(panel).getByTestId("living-spec-brief-commitment-input");
    fireEvent.change(commitInput, { target: { value: "알파고객사 1,500,000원 협찬 소품 컷 확정" } });
    fireEvent.keyDown(commitInput, { key: "Enter", keyCode: 229, isComposing: true });
    expect(within(panel).getByTestId("living-spec-brief-must-do").textContent).not.toContain("협찬 소품 컷 확정");

    // Clean Enter commits obligation + privacy mask de-identifies client & currency + 15m walk-in compresses to 1 item
    fireEvent.keyDown(commitInput, { key: "Enter", keyCode: 13, isComposing: false });
    fireEvent.click(within(panel).getByTestId("living-spec-brief-privacy-toggle"));
    fireEvent.click(within(panel).getByTestId("living-spec-brief-walkin-toggle"));

    const mustDoText = within(panel).getByTestId("living-spec-brief-must-do").textContent ?? "";
    expect(mustDoText).toContain("입실 직전 구두 핵심 1건");
    expect(mustDoText).toContain("국내 중견 파트너사");
    expect(mustDoText).not.toContain("1,500,000원");

    // Send seed to Fresh Ideas bridge
    fireEvent.click(within(panel).getByTestId("living-spec-brief-send-fresh-ideas-btn"));
    expect(loadFreshIdeasBridgeEnvelope().paceHandoff?.sourceTitleKo).toContain("회의 브리프 리믹스");

    // Convert confirmed meeting decision straight into AI Proposal Diff Gate
    fireEvent.click(within(panel).getByTestId("living-spec-brief-send-proposal-btn"));
    expect(screen.getByTestId("living-spec-status-notice").textContent).toBe("30초 회의 브리프 확정 안건을 AI 변경점 승인함에 등록했어요.");
    const proposals = screen.getByTestId("studio-ai-proposal-diff-gate");
    expect(proposals.textContent).toContain("협찬 소품 컷 확정");
    expect(within(proposals).getAllByRole("button", { name: "승인" }).length).toBeGreaterThan(0);
  });

  it("wires 30s Review Sync Brief in StudioReviewPanel with Latest-Reply-Wins resolution and zero Hangul in English locale", () => {
    function buildReviewWorkspace(): StudioProjectWorkspaceState {
      const base = createInitialStudioProjectDiagnosticSource("proj-rev-brief", "2026-12-05T09:00:00.000Z");
      return {
        ...base,
        reviewSession: {
          ...base.reviewSession,
          documentId: "doc-1",
          versionId: "ep12-r2",
          status: "changes-requested",
          requiredReviewerIds: ["project-owner", "demo-reviewer-pd"],
          threads: [
            {
              id: "th-open",
              kind: "change-request",
              targetId: "cut-02 @ (40%, 60%)",
              status: "open",
              pinCoordinate: { cutId: "cut-02", xPercent: 40, yPercent: 60 },
              messages: [
                {
                  id: "m1",
                  authorId: "demo-reviewer-pd",
                  body: "Balloon tail overlaps face",
                  createdAt: "2026-12-05T09:10:00.000Z",
                },
              ],
              resolvedBy: null,
              resolvedAt: null,
            },
            {
              id: "th-resolved",
              kind: "comment",
              targetId: "cut-01 @ (20%, 30%)",
              status: "resolved",
              messages: [
                {
                  id: "m2",
                  authorId: "demo-reviewer-pd",
                  body: "Lighting fixed",
                  createdAt: "2026-12-05T08:00:00.000Z",
                },
              ],
              resolvedBy: "project-owner",
              resolvedAt: "2026-12-05T08:30:00.000Z",
            },
          ],
          decisions: [],
          updatedAt: "2026-12-05T09:10:00.000Z",
        },
      };
    }

    function ReviewHarness({ locale }: { readonly locale: "ko" | "en" }) {
      const [ws, setWs] = useState<StudioProjectWorkspaceState>(() => buildReviewWorkspace());
      workspaceHookMock.mockReturnValue({
        state: ws,
        error: null,
        update: (updater) => {
          let next: StudioProjectWorkspaceState | null = null;
          setWs((prev) => {
            next = updater(prev, { projectId: "proj-rev-brief", updatedAt: "2026-12-05T09:30:00.000Z" });
            return next;
          });
          return next;
        },
        reload: vi.fn(),
      });
      return <StudioReviewPanel projectId="proj-rev-brief" locale={locale} />;
    }

    const view = render(<ReviewHarness locale="ko" />);
    const briefCard = screen.getByTestId("studio-review-thirty-sec-brief");
    fireEvent.click(within(briefCard).getByTestId("review-thirty-sec-brief-toggle"));

    // Open thread is in [01 Must Do], resolved thread is in [02 Must Know] ("Latest reply wins")
    expect(within(briefCard).getByTestId("review-thirty-sec-must-do").textContent).toContain("Balloon tail overlaps face");
    expect(within(briefCard).getByTestId("review-thirty-sec-must-know").textContent).toContain("종결된 스레드 1건");

    // Click cut jump chip inside [01 Must Do]
    fireEvent.click(within(briefCard).getByTestId("review-brief-focus-cut-cut-02"));

    // Resolve the open thread -> moves out of [01 Must Do] and increments settled count to 2!
    fireEvent.click(screen.getByRole("button", { name: "해결 완료" }));
    expect(within(briefCard).getByTestId("review-thirty-sec-must-do").textContent).not.toContain(
      "Balloon tail overlaps face",
    );
    expect(within(briefCard).getByTestId("review-thirty-sec-must-know").textContent).toContain("종결된 스레드 2건");

    view.unmount();

    // Verify strict English locale has zero Hangul inside the 30s Review Sync Brief card
    useI18n.setState({ lang: "en" });
    render(<ReviewHarness locale="en" />);
    const enCard = screen.getByTestId("studio-review-thirty-sec-brief");
    fireEvent.click(within(enCard).getByTestId("review-thirty-sec-walkin-toggle"));
    expect(enCard.textContent ?? "").not.toMatch(/[가-힣]/u);
    expect(within(enCard).getByTestId("review-thirty-sec-must-do").textContent).toContain("Walk-in spoken priority");
  });
});
