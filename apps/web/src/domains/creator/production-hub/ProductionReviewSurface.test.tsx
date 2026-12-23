// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductionReviewSurface } from "./ProductionReviewSurface";
import { ProductionHandoffSurface } from "./ProductionHandoffSurface";
import { createProductionDemoProject } from "./production-demo";

import { productionSubmissionReviewFixture } from "./production-review-submission.test-fixture";

afterEach(cleanup);

function openTool(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: "도구" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

describe("작업 검수 링크와 운영·체험 경계", () => {
  it("주소의 작업·회차를 읽어 해당 작업의 현재 제출본을 검수 작업대에 연다", () => {
    const { aggregate, task, submission } = productionSubmissionReviewFixture("episode-13");
    render(<MemoryRouter initialEntries={[`/review?task=${task.id}&episode=episode-13`]}><ProductionReviewSurface aggregate={aggregate} canEdit roleLens="art" execute={vi.fn(async () => undefined)} /></MemoryRouter>);
    const workspace = document.querySelector("[data-production-review-workspace]");
    if (!(workspace instanceof HTMLElement)) throw new Error("검수 작업대가 없습니다.");
    expect((within(workspace).getByRole("combobox", { name: "검수 회차" }) as HTMLSelectElement).value).toBe("episode-13");
    expect((within(workspace).getByRole("combobox", { name: "검수 제출본" }) as HTMLSelectElement).value).toBe(submission.id);
    expect(screen.queryByText("기능 체험 · 서버에 적용되지 않음")).toBeNull();
    expect(screen.queryByText(/크리에이티브 합의/)).toBeNull();
  });
  it("중복된 작업 파라미터는 다른 제출본으로 조용히 대체하지 않는다", () => {
    const { aggregate, task } = productionSubmissionReviewFixture();
    render(<MemoryRouter initialEntries={[`/review?task=${task.id}&task=another`]}><ProductionReviewSurface aggregate={aggregate} canEdit roleLens="art" execute={vi.fn(async () => undefined)} /></MemoryRouter>);
    expect(screen.getByText("선택한 작업을 찾을 수 없어요.")).toBeTruthy();
    expect((screen.getByRole("combobox", { name: "검수 제출본" }) as HTMLSelectElement).value).toBe("");
  });
  it("명시적인 샘플에서만 기능 체험 입구를 제공하고 처음에는 예시 도구를 실행하지 않는다", () => {
    const { aggregate } = productionSubmissionReviewFixture();
    render(<MemoryRouter><ProductionReviewSurface aggregate={aggregate} isDemo canEdit roleLens="art" execute={vi.fn(async () => undefined)} /></MemoryRouter>);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "도구" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "기능 체험" })).toBeTruthy();
    expect(screen.queryByText(/크리에이티브 합의/)).toBeNull();
  });
});

describe("회차 검수와 인계의 다음 행동", () => {
  function reviewCard() {
    if (!screen.queryByRole("dialog")) fireEvent.click(screen.getByRole("button", { name: /^12화 ·/u }));
    return within(screen.getByRole("article", { name: /^12화 ·/u }));
  }

  it("필수 승인 대기인 검수 담당에게 비교 검수를 우선하고 회차 링크는 한 번만 표시한다", () => {
    const { aggregate } = productionSubmissionReviewFixture();
    const execute = vi.fn(async () => undefined);
    render(<MemoryRouter><ProductionReviewSurface aggregate={aggregate} canEdit={false} canReview roleLens="art" execute={execute} /></MemoryRouter>);
    const card = reviewCard();
    expect(card.getByText("필수 승인 대기")).toBeTruthy();
    expect(card.getByRole("link", { name: "비교 검수 열기" }).getAttribute("href")).toMatch(/episode-12\?roomView=compare$/u);
    expect(card.getAllByRole("link", { name: "회차 룸 보기" })).toHaveLength(1);
    expect(card.queryByRole("link", { name: "이 회차 인계 확인" })).toBeNull();
    expect(execute).not.toHaveBeenCalled();
  });

  it("검수 권한이 없는 사람에게 승인이나 비교 실행 대신 회차 읽기 경로를 제공한다", () => {
    const { aggregate } = productionSubmissionReviewFixture();
    render(<MemoryRouter><ProductionReviewSurface aggregate={aggregate} canEdit canReview={false} roleLens="art" execute={vi.fn(async () => undefined)} /></MemoryRouter>);
    const card = reviewCard();
    expect(card.getByRole("link", { name: "회차 검수 현황 보기" }).getAttribute("href")).toMatch(/episode-12$/u);
    expect(card.getAllByRole("link")).toHaveLength(1);
  });

  it("수정 요청과 현재 인계에 있는 질문만 보여주고, 승인 후에는 같은 회차 인계로 연결한다", () => {
    const { aggregate, decision } = productionSubmissionReviewFixture();
    const current = aggregate.handoffs[0]!;
    const original = createProductionDemoProject().clarifications[0]!;
    const withQuestions = { ...aggregate, handoffs: [current, { ...current, id: "old-package", status: "superseded" as const }],
      clarifications: [{ ...original, handoffId: current.id }, { ...original, id: "old-open", handoffId: "old-package" }] };
    const execute = vi.fn(async () => undefined);
    const { rerender } = render(<MemoryRouter><ProductionReviewSurface aggregate={{
      ...withQuestions, reviewDecisions: [{ ...decision, value: "request-changes", reasonCode: "needs-revision" }],
    }} canEdit roleLens="art" execute={execute} /></MemoryRouter>);
    expect(reviewCard().getByRole("link", { name: "수정 요청 확인" })).toBeTruthy();
    expect(reviewCard().getByText("현재 인계에 답변할 질문 1개")).toBeTruthy();
    expect(reviewCard().queryByRole("link", { name: "이 회차 인계 확인" })).toBeNull();
    rerender(<MemoryRouter><ProductionReviewSurface aggregate={{ ...withQuestions, reviewDecisions: [decision] }}
      canEdit roleLens="art" execute={execute} /></MemoryRouter>);
    expect(reviewCard().getByText("필수 검수 충족")).toBeTruthy();
    expect(reviewCard().getByRole("link", { name: "이 회차 인계 확인" }).getAttribute("href"))
      .toBe(`/production/projects/${withQuestions.projectId}/handoff?episode=episode-12`);
    expect(execute).not.toHaveBeenCalled();
  });

  it("인계 링크를 눌러 실제 인계 화면의 같은 회차로 이동한다", () => {
    const { aggregate, decision } = productionSubmissionReviewFixture();
    const approved = { ...aggregate, reviewDecisions: [decision] };
    const execute = vi.fn(async () => undefined);
    render(<MemoryRouter initialEntries={[`/production/projects/${aggregate.projectId}/review`]}><Routes>
      <Route path="/production/projects/:projectId/review" element={<ProductionReviewSurface aggregate={approved} canEdit roleLens="art" execute={execute} />} />
      <Route path="/production/projects/:projectId/handoff" element={<ProductionHandoffSurface aggregate={approved} canEdit roleLens="art" execute={execute} isDemo={false} />} />
    </Routes></MemoryRouter>);
    fireEvent.click(reviewCard().getByRole("link", { name: "이 회차 인계 확인" }));
    fireEvent.click(screen.getByRole("button", { name: /^인계 준비도/u }));
    expect(screen.getByRole("heading", { name: "인계 준비도" })).toBeTruthy();
    expect(screen.queryByText("주소에 지정된 회차를 열 수 없어요")).toBeNull();
    expect(execute).not.toHaveBeenCalled();
  });

  it("승인과 인계 패키지를 별개로 표시하며 누락된 패키지를 준비 완료로 표현하지 않는다", () => {
    const { aggregate, decision } = productionSubmissionReviewFixture();
    render(<MemoryRouter><ProductionReviewSurface aggregate={{ ...aggregate, handoffs: [], reviewDecisions: [decision] }}
      canEdit roleLens="art" execute={vi.fn(async () => undefined)} /></MemoryRouter>);
    expect(reviewCard().getByText("필수 검수 충족")).toBeTruthy();
    expect(reviewCard().getByText("현재 인계 패키지 확인 안 됨")).toBeTruthy();
    expect(reviewCard().queryByText(/인계 완료/u)).toBeNull();
  });
});

describe("검수 기준이 없는 빈 상태와 품질 도구 연결", () => {
  it("관리자에게는 검수 기준 편집 자리로, 비관리자에게는 팀 설정으로 가는 경로를 준다", () => {
    const { aggregate } = productionSubmissionReviewFixture();
    const empty = { ...aggregate, reviewPolicies: [] };
    const execute = vi.fn(async () => undefined);
    const { rerender } = render(<MemoryRouter><ProductionReviewSurface aggregate={empty} canEdit canManage roleLens="art" execute={execute} /></MemoryRouter>);
    expect(screen.getByText("검수 기준이 있는 회차가 없어요")).toBeTruthy();
    // 판을 닫은 뒤에도 같은 단추로 다시 열린다.
    for (let round = 0; round < 2; round += 1) {
      fireEvent.click(screen.getByRole("button", { name: "검수 기준 정하러 가기" }));
      const sheet = screen.getByRole("dialog", { name: "검수 기준" });
      fireEvent.keyDown(sheet, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "검수 기준" })).toBeNull();
    }
    window.location.hash = "#production-review-policy";
    fireEvent(window, new HashChangeEvent("hashchange"));
    expect(screen.getByRole("dialog", { name: "검수 기준" })).toBeTruthy();
    window.location.hash = "";
    expect(document.getElementById("production-review-policy")).toBeTruthy();
    rerender(<MemoryRouter><ProductionReviewSurface aggregate={empty} canEdit roleLens="art" execute={execute} /></MemoryRouter>);
    expect(screen.getByText(/검수 기준은 프로젝트 관리자가 정해요/u)).toBeTruthy();
    expect(screen.getByRole("link", { name: "팀 설정에서 참여자 확인" }).getAttribute("href"))
      .toBe(`/production/projects/${aggregate.projectId}/settings`);
    expect(screen.queryByRole("button", { name: "검수 기준 정하러 가기" })).toBeNull();
  });

  it("검수 화면에서 댓글 트리아지와 컷 대체텍스트로 갈 수 있다", async () => {
    const { aggregate } = productionSubmissionReviewFixture();
    render(<MemoryRouter><ProductionReviewSurface aggregate={aggregate} canEdit roleLens="art" execute={vi.fn(async () => undefined)} /></MemoryRouter>);
    openTool("댓글·대체텍스트 도구");
    await screen.findByRole("dialog", { name: "댓글·대체텍스트 도구" });
    expect(screen.getByRole("link", { name: /댓글 트리아지/u }).getAttribute("href"))
      .toBe("/production#quality-comment-triage");
    expect(screen.getByRole("link", { name: /컷 대체텍스트/u }).getAttribute("href"))
      .toBe("/production#quality-cut-alt-text");
  });
});
