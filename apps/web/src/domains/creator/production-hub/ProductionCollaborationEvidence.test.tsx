// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createProductionProjectAggregate, type ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { ProductionCollaborationEvidence } from "./ProductionCollaborationEvidence";
import { createProductionDemoProject } from "./production-demo";

const originalLanguage = useI18n.getState().lang;

beforeEach(() => useI18n.setState({ lang: "ko" }));
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: originalLanguage });
});

function emptyProject() {
  return createProductionProjectAggregate({ projectId: "live-project", workId: "live-work", title: "우리 팀의 원고",
    collaborationModel: "studio-production", ownerPartyId: "owner-party", ownerUserId: "private-owner-account",
    ownerDisplayName: "담당자", at: "2026-12-14T01:00:00.000Z" });
}

async function renderPanel(aggregate: ProductionProjectAggregate, options: { readonly isDemo?: boolean; readonly hasUnconfirmedCommand?: boolean } = {}) {
  await act(async () => {
    render(<MemoryRouter><ProductionCollaborationEvidence aggregate={aggregate} isDemo={options.isDemo ?? false}
      hasUnconfirmedCommand={options.hasUnconfirmedCommand} /></MemoryRouter>);
  });
}

describe("협업 진행과 확인 기록 화면", () => {
  it("실제 빈 프로젝트의 연결 인원과 미측정을 보여주고 첫 작업 경로를 제공한다", async () => {
    await renderPanel(emptyProject());
    const region = screen.getByRole("region", { name: "팀 협업 진행" });
    expect(region.id).toBe("production-collaboration-evidence");
    expect(screen.getByTestId("production-collaboration-evidence")).toBe(region);
    expect(region.getAttribute("data-evidence-source")).toBe("project");
    expect(within(region).getByText("1명")).toBeTruthy();
    expect(within(region).getByText("0회차")).toBeTruthy();
    expect(within(region).getByText("전달 0건, 수락 0건")).toBeTruthy();
    expect(within(region).getByText("확인 필요", { exact: true })).toBeTruthy();
    expect(within(region).getByText("측정 0건 · 결정 대기 0건 · 시각 확인 필요 0건")).toBeTruthy();
    expect(screen.queryByText("중앙값 0분")).toBeNull();
    expect(screen.getByRole("link", { name: "회차 준비하기" }).getAttribute("href")).toBe("/production/projects/live-project/episodes");
    expect(screen.getByRole("link", { name: "팀원·역할 확인" }).getAttribute("href")).toBe("/production/projects/live-project/settings");
    expect(screen.queryByRole("link", { name: "AI 도구와 협업·승인 비교" })).toBeNull();
    expect(region.textContent).not.toContain("private-owner-account");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each([false, true])("샘플은 실제 인원·성과 표본에 합치지 않는다 (isDemo=%s)", async (isDemo) => {
    await renderPanel(createProductionDemoProject(), { isDemo });
    expect(screen.getByTestId("production-collaboration-evidence").getAttribute("data-evidence-source")).toBe("sample");
    expect(screen.getByText("예시 · 실제 사용 집계 제외")).toBeTruthy();
    expect(screen.getAllByText("예시", { exact: true })).toHaveLength(3);
    expect(screen.getByText("예시 집계 제외")).toBeTruthy();
    expect(screen.queryByText(/^측정 \d+건/)).toBeNull();
    expect(screen.queryByText(/^중앙값 /)).toBeNull();
    expect(screen.getByRole("link", { name: "인계 질문 확인" }).getAttribute("href"))
      .toBe("/production/projects/sample-project/handoff?episode=episode-12");
    expect(screen.getByRole("link", { name: "AI 도구와 협업·승인 비교" }).getAttribute("href"))
      .toBe("/compare/studio#ai-collab-compare");
  });

  it("샘플 플래그가 붙은 다른 프로젝트도 실제 집계로 표시하지 않는다", async () => {
    await renderPanel(emptyProject(), { isDemo: true });
    expect(screen.getByText("예시 · 실제 사용 집계 제외")).toBeTruthy();
    expect(screen.queryByText("1명")).toBeNull();
  });

  it("우선 해결할 질문을 바로 보여주고 나머지 회차는 펼쳐서 이어갈 수 있다", async () => {
    await renderPanel(createProductionDemoProject());
    expect(screen.getByRole("heading", { name: "진행을 막는 인계 질문이 있어요" })).toBeTruthy();
    expect(screen.getByText("답변·해결을 확인할 질문 1개")).toBeTruthy();
    const summary = screen.getByText("다른 회차 2개 · 집계 기준");
    const disclosure = summary.closest("details");
    expect(disclosure?.open).toBe(false);
    fireEvent.click(summary);
    expect(disclosure?.open).toBe(true);
    expect(screen.getByRole("link", { name: "회차 작업 열기" }).getAttribute("href"))
      .toBe("/production/projects/sample-project/episodes/episode-13");
    expect(screen.getByText(/시간 절감률은 아직 확인할 수 없어요/)).toBeTruthy();
  });

  it("저장 결과 미확인 중에는 최신 기록으로 오해하지 않도록 마지막 확인 상태를 알린다", async () => {
    await renderPanel(emptyProject(), { hasUnconfirmedCommand: true });
    expect(screen.getByTestId("production-collaboration-evidence").getAttribute("data-evidence-source")).toBe("last-confirmed");
    expect(screen.getByText("마지막 확인 기록 · 저장 결과 확인 필요")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("마지막 확인 기록을 표시");
    expect(screen.queryByText("프로젝트 저장 기록")).toBeNull();
  });

  it("언어를 바꾸면 상태·측정 설명·다음 행동의 영어 이름도 함께 바뀐다", async () => {
    await renderPanel(createProductionDemoProject());
    await act(async () => useI18n.setState({ lang: "en" }));
    expect(screen.getByRole("region", { name: "Team collaboration progress" })).toBeTruthy();
    expect(screen.getByText("Example · excluded from real usage")).toBeTruthy();
    expect(screen.getByText("Connected members")).toBeTruthy();
    expect(screen.getByText("Example excluded")).toBeTruthy();
    expect(screen.getByRole("link", { name: "View handoff questions" }).getAttribute("href"))
      .toBe("/production/projects/sample-project/handoff?episode=episode-12");
    expect(screen.getByRole("link", { name: "Compare with AI tools" }).getAttribute("href"))
      .toBe("/compare/studio#ai-collab-compare");
    expect(screen.queryByText("연결된 팀원")).toBeNull();
  });
});
