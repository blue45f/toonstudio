// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import type { ProductionProjectAggregate, RevisionRef } from "@toonstudio/contracts/production";

import { resolveStudioRoute } from "../studio-router/studio-route-manifest";

import { ProductionEpisodeQcChecklist } from "./ProductionEpisodeQcChecklist";
import EpisodeReviewHandoff from "./EpisodeReviewHandoff";
import { parseEpisodePublishQcSnapshot } from "./production-publish-qc-link";
import { createProductionDemoProject } from "./production-demo";
import { buildEpisodePipelinePlan } from "./production-episode-operations";

afterEach(cleanup);

const visualRef: RevisionRef = {
  id: "visual-episode-13-final",
  lineage: "visual",
  revision: 5,
  digest: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  createdAt: "2026-09-16T00:00:00.000Z",
};
const integratedRef: RevisionRef = {
  id: "integrated-episode-13-final",
  lineage: "integrated",
  revision: 2,
  digest: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  createdAt: "2026-09-16T01:00:00.000Z",
};

function mount(aggregate: ProductionProjectAggregate, episodeId: string) {
  return render(
    <MemoryRouter>
      <ProductionEpisodeQcChecklist aggregate={aggregate} episodeId={episodeId} />
    </MemoryRouter>,
  );
}

function readyAggregate(): ProductionProjectAggregate {
  const base = createProductionDemoProject();
  const episode = base.episodes.find((entry) => entry.episodeId === "episode-13");
  if (!episode) throw new Error("데모 13화가 없습니다.");
  const plan = buildEpisodePipelinePlan({
    aggregate: base,
    episode,
    releaseAt: "2026-10-02T09:00:00.000Z",
    rebaselineExisting: true,
  });
  const approvedTasks = plan.tasks.map((task) => ({ ...task, status: "approved" as const }));
  const episodes = base.episodes.map((entry) => entry.episodeId === "episode-13"
    ? {
        ...entry,
        state: "publish-ready" as const,
        storyLockApproved: true,
        thumbnailLockApproved: true,
        jointProofApproved: true,
        creditPreflightPassed: true,
        publicationPreflightPassed: true,
        openBlockerCount: 0,
        visualRevisionRef: visualRef,
        integratedRevisionRef: integratedRef,
        plannedReleaseAt: "2026-10-02T09:00:00.000Z",
      }
    : entry);
  return { ...base, episodes, tasks: [...base.tasks.filter((task) => !(task.scope.kind === "episode" && task.scope.id === "episode-13")), ...approvedTasks] };
}

describe("게시 전 QC 체크리스트 컴포넌트", () => {
  it("남은 점검에서 이 회차의 담당 화면으로 이동하고 마감과 공개일을 구분한다", () => {
    mount(createProductionDemoProject(), "episode-13");
    expect(screen.getByText("공개 전 점검")).toBeTruthy();
    expect(screen.getByText(/막힌 항목 \d+개/)).toBeTruthy();
    const fixes = within(screen.getByRole("list", { name: "남은 점검" }));
    const base = "/production/projects/sample-project";
    expect(fixes.getByRole("link", { name: "일정 보기 · 공개일 설정" }).getAttribute("href")).toBe(base + "/schedule");
    expect(fixes.getByRole("link", { name: "제작 보드 · 스토리 확정" }).getAttribute("href")).toBe(base + "/production?boardEpisode=episode-13");
    expect(fixes.getByRole("link", { name: "원고 보기 · 최종 원고 고정" }).getAttribute("href")).toBe(base + "/manuscripts?episode=episode-13");
    expect(fixes.getByRole("link", { name: "검수하기 · 통합 교정 승인" }).getAttribute("href")).toBe(base + "/review?episode=episode-13");
    const more = screen.getByText(/통과 \d+개 · 해당 없음/u);
    expect(more.closest("details")?.open).toBe(false);
    fireEvent.click(more);
    expect(more.closest("details")?.open).toBe(true);
    expect(more.closest("details")?.textContent).toContain("단계 합의 확인");
    // 준비가 안 됐으면 발행 동선 박스는 나오지 않는다.
    expect(screen.queryByText("제작·검수 기준은 모두 통과했어요.")).toBeNull();
  });

  it("단계 합의 게이트가 막고 있으면 준비 완료로 표시하지 않는다", () => {
    render(
      <MemoryRouter>
        <ProductionEpisodeQcChecklist
          aggregate={readyAggregate()}
          episodeId="episode-13"
          stageGateSummary={{ publishBlockedBy: ["plan"] }}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByText("게시 준비 완료")).toBeNull();
    expect(screen.getByText(/막힌 항목 \d+개/)).toBeTruthy();
    const fixes = within(screen.getByRole("list", { name: "남은 점검" }));
    expect(fixes.getByText("단계 합의 확인")).toBeTruthy();
  });

  it("전부 통과한 회차는 준비 완료와 납품·게시 동선을 보여 준다", () => {
    const view = mount(readyAggregate(), "episode-13");
    expect(screen.getByText("게시 준비 완료")).toBeTruthy();
    expect(screen.getByText("제작·검수 기준은 모두 통과했어요.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /납품 파일 준비/ }).getAttribute("href"))
      .toContain("manuscripts?manuscriptView=delivery&episode=episode-13");
    // 게시 센터 링크는 회차 맥락과 QC 통과 스냅샷을 쿼리로 들고 간다 (F-5).
    const publishHref = screen.getByRole("link", { name: /회차 게시 설정/ }).getAttribute("href") ?? "";
    expect(publishHref.startsWith("/studio/publish?")).toBe(true);
    const publishParams = new URLSearchParams(publishHref.split("?")[1] ?? "");
    expect(publishParams.get("projectId")).toBe("sample-project");
    expect(publishParams.has("id")).toBe(false);
    expect(resolveStudioRoute({ pathname: "/studio/publish", search: publishParams })).toMatchObject({
      kind: "publish", workId: null,
    });
    expect(publishParams.get("episodeId")).toBe("episode-13");
    expect(publishParams.get("qcBlocked")).toBeNull();
    expect(publishParams.get("qcPassed")).toContain("story-lock");
    // 13화는 검수 정책이 없어 게이트는 skipped로 실린다.
    expect(publishParams.get("qcSkipped")).toContain("review-gate");
    expect(screen.queryByRole("list", { name: "남은 점검" })).toBeNull();
    expect(parseEpisodePublishQcSnapshot(publishParams)?.skippedIds).toContain("stage-consensus-gate");
    view.unmount();
    render(<MemoryRouter><EpisodeReviewHandoff params={publishParams} /></MemoryRouter>);
    const record = within(screen.getByRole("complementary", { name: "연재 관리에서 가져온 점검 내역" }));
    expect(record.getByText("예시 작품")).toBeTruthy();
    expect(record.getByText("13화 점검 기록")).toBeTruthy();
    expect(record.getByRole("link", { name: "13화로 돌아가기" }).getAttribute("href"))
      .toBe("/production/projects/sample-project/episodes/episode-13");
  });

  it("실제 프로젝트는 연결된 작품과 회차의 맥락을 유지한다", () => {
    const aggregate = { ...readyAggregate(), projectId: "project-team", workId: "work-team" };
    const view = mount(aggregate, "episode-13");
    const href = screen.getByRole("link", { name: /회차 게시 설정/ }).getAttribute("href") ?? "";
    const params = new URLSearchParams(href.split("?")[1] ?? "");
    expect(params.get("id")).toBe("work-team");
    expect(resolveStudioRoute({ pathname: "/studio/publish", search: params })).toMatchObject({
      kind: "publish", workId: "work-team",
    });
    expect(parseEpisodePublishQcSnapshot(params)).toMatchObject({
      projectId: "project-team", workId: "work-team", episodeId: "episode-13", ready: true,
    });
    view.unmount();
    render(<MemoryRouter><EpisodeReviewHandoff params={params} /></MemoryRouter>);
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("원고에서 돌아온 점검 기록은 참고용으로만 보이고 다른 작품이나 게시 결과와 섞이지 않는다", () => {
    const params = new URLSearchParams("projectId=project-a&episodeId=episode-7&qcPassed=story-lock&qcBlocked=stage-consensus-gate");
    const view = render(<MemoryRouter><EpisodeReviewHandoff params={params} /></MemoryRouter>);
    expect(screen.getByText("7화 점검 기록")).toBeTruthy();
    expect(screen.getByText("남음").parentElement?.textContent).toContain("1");
    expect(screen.queryByText("게시 준비 완료")).toBeNull();
    for (const key of ["id", "handoff", "seriesId", "result", "titleId", "challengeId", "episodeId", "qcBlocked"]) {
      const other = new URLSearchParams(params);
      other.append(key, "other");
      view.rerender(<MemoryRouter><EpisodeReviewHandoff params={other} /></MemoryRouter>);
      expect(screen.queryByRole("complementary")).toBeNull();
    }
  });

  it("없는 회차는 아무것도 그리지 않는다", () => {
    const { container } = mount(createProductionDemoProject(), "episode-999");
    expect(container.textContent).toBe("");
  });
});
