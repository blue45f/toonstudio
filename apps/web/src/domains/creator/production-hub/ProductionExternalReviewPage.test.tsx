// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProductionExternalReviewPage } from "./ProductionExternalReviewPage";

import { useI18n } from "@/shared/lib/i18n";
import { AppApiError } from "@/platform/api";

import type { ProductionExternalReviewView } from "./production-api";

const getProductionExternalReview = vi.fn();
const submitProductionExternalReview = vi.fn();

vi.mock("./production-api", () => ({
  getProductionExternalReview: (...args: unknown[]) => getProductionExternalReview(...args),
  submitProductionExternalReview: (...args: unknown[]) => submitProductionExternalReview(...args),
}));

const reviewView: ProductionExternalReviewView = {
  projectId: "project-1",
  projectTitle: "밤의 우편배달부",
  review: {
    id: "review-1",
    label: "편집부 최종 검수",
    watermark: true,
    permissions: ["view", "comment", "approve", "download"],
    expiresAt: "2027-09-17T00:00:00.000Z",
    responses: [],
  },
  submissions: [{
    id: "submission-1",
    status: "approved",
    submittedAt: "2026-09-17T00:00:00.000Z",
    revisionRef: {
      id: "revision-1",
      lineage: "integrated",
      revision: 4,
      digest: `sha256:${"1".repeat(64)}`,
      createdAt: "2026-09-17T00:00:00.000Z",
    },
    evidenceRefs: ["https://example.test/review.png"],
    protectedEvidenceCount: 0,
    deliverable: {
      id: "deliverable-1",
      type: "통합 웹툰 원고",
      expectedFormat: "PNG sequence",
      completionCriteria: ["오탈자 없음", "플랫폼 규격 통과"],
    },
  }],
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  getProductionExternalReview.mockReset();
  submitProductionExternalReview.mockReset();
  window.localStorage.clear();
});

function ReviewLinkNavigator({ next }: { readonly next: string }) {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(next)}>다른 검수 링크 열기</button>;
}

function renderPage(next?: string) {
  render(
    <MemoryRouter initialEntries={["/production/review/project-1/review-1?token=" + "a".repeat(64)]}>
      {next ? <ReviewLinkNavigator next={next} /> : null}
      <Routes>
        <Route path="/production/review/:projectId/:reviewId" element={<ProductionExternalReviewPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

/** 자세한 내용은 '더보기'에서 고른다. */
async function openMore(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
  await screen.findByRole("dialog", { name });
}

function openVerdict() {
  fireEvent.click(screen.getByRole("button", { name: /^(검수 남기기|이어서 검수하기)$/u }));
}
async function openResponses() {
  fireEvent.click(await screen.findByRole("button", { name: /^응답 \d+건 보기$/u }));
}
function closeSheet() {
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "닫기" }));
}

describe("ProductionExternalReviewPage", () => {
  it("loads only the shared review package and records an approval", async () => {
    getProductionExternalReview.mockResolvedValue(reviewView);
    submitProductionExternalReview.mockResolvedValue({
      ...reviewView,
      review: {
        ...reviewView.review,
        responses: [{
          id: "response-1",
          reviewerName: "외부 편집자",
          decision: "approve",
          note: "최종 확인했습니다.",
          createdAt: "2026-09-17T01:00:00.000Z",
        }],
      },
    });

    renderPage();
    expect(await screen.findByRole("heading", { name: "편집부 최종 검수" })).toBeTruthy();
    expect(screen.getByText("밤의 우편배달부")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "통합 웹툰 원고" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /검수 자료 이미지 1 원본 열기/u }).getAttribute("href")).toBe("https://example.test/review.png");
    expect(screen.getByAltText("검수 자료 이미지 1")).toBeTruthy();

    // 원고 화면의 채운 단추는 판정 하나뿐이고, 폼은 눌러야 열린다.
    expect(screen.queryByLabelText("검수자 이름")).toBeNull();
    openVerdict();
    fireEvent.change(screen.getByLabelText("검수자 이름"), { target: { value: "외부 편집자" } });
    fireEvent.click(screen.getByLabelText("승인"));
    fireEvent.change(screen.getByLabelText("의견"), { target: { value: "최종 확인했습니다." } });
    fireEvent.click(screen.getByRole("button", { name: "승인 기록" }));

    await waitFor(() => expect(submitProductionExternalReview).toHaveBeenCalledWith(
      "project-1",
      "review-1",
      expect.objectContaining({
        reviewerName: "외부 편집자",
        decision: "approve",
        note: "최종 확인했습니다.",
      }),
    ));
    expect(await screen.findByText("승인 의견을 안전하게 기록했어요.")).toBeTruthy();
    await openResponses();
    expect(screen.getByText("외부 편집자")).toBeTruthy();
  });

  it("깨진 검수 이미지는 빈 상자 대신 실패 안내를 그 자리에 보여준다", async () => {
    getProductionExternalReview.mockResolvedValue(reviewView);
    renderPage();
    const image = await screen.findByRole("img", { name: "검수 자료 이미지 1" });
    fireEvent.error(image);
    expect(await screen.findByText(/이미지 1을 불러오지 못했어요/)).toBeTruthy();
  });

  it("shows a neutral invalid-link screen without leaking project data", async () => {
    getProductionExternalReview.mockRejectedValue(new Error("not found"));
    renderPage();
    expect(await screen.findByRole("heading", { name: "검수 링크를 열 수 없어요" })).toBeTruthy();
    expect(screen.queryByText("밤의 우편배달부")).toBeNull();
  });

  it("retries loading from the error screen and recovers when the link works again", async () => {
    getProductionExternalReview
      .mockRejectedValueOnce(new Error("temporary network failure"))
      .mockResolvedValue(reviewView);
    renderPage();
    expect(await screen.findByRole("heading", { name: "검수 링크를 열 수 없어요" })).toBeTruthy();
    // 공용 ErrorState의 재시도 라벨(사이트 표준 "재시도")을 누른다.
    fireEvent.click(screen.getByRole("button", { name: "재시도" }));
    expect(await screen.findByRole("heading", { name: "편집부 최종 검수" })).toBeTruthy();
    expect(getProductionExternalReview).toHaveBeenCalledTimes(2);
  });

  it("다른 검수 링크 확인에 실패하면 이전 링크의 제목·자료·초안을 표시하거나 옮기지 않는다", async () => {
    getProductionExternalReview.mockResolvedValueOnce(reviewView).mockRejectedValueOnce(new Error("검수 링크 없음"));
    renderPage("/production/review/project-2/review-2?token=" + "b".repeat(64));
    expect(await screen.findByRole("heading", { name: "편집부 최종 검수" })).toBeTruthy();
    openVerdict();
    fireEvent.change(screen.getByLabelText("검수자 이름"), { target: { value: "첫 검수자" } });
    fireEvent.change(screen.getByLabelText("의견"), { target: { value: "첫 검수 내용" } });
    closeSheet();
    fireEvent.click(screen.getByRole("button", { name: "다른 검수 링크 열기" }));

    expect(await screen.findByRole("heading", { name: "검수 링크를 열 수 없어요" })).toBeTruthy();
    expect(screen.queryByText("밤의 우편배달부")).toBeNull();
    expect(screen.queryByAltText("검수 자료 이미지 1")).toBeNull();
    expect(screen.queryByDisplayValue("첫 검수 내용")).toBeNull();
    expect(window.localStorage.getItem("toonstudio.external-review-draft.review-2")).toBeNull();
    expect(window.localStorage.getItem("toonstudio.external-review-draft.review-1")).toContain("첫 검수 내용");
  });

  it("의견 저장 때 이미 회수된 링크라면 자료를 닫고 보낸 것으로 표시하지 않는다", async () => {
    getProductionExternalReview.mockResolvedValue(reviewView);
    submitProductionExternalReview.mockRejectedValue(new AppApiError("검수 링크 회수", { kind: "not_found", status: 404 }));
    renderPage();
    expect(await screen.findByRole("heading", { name: "편집부 최종 검수" })).toBeTruthy();
    openVerdict();
    fireEvent.change(screen.getByLabelText("검수자 이름"), { target: { value: "검수자" } });
    fireEvent.change(screen.getByLabelText("의견"), { target: { value: "아직 저장되지 않은 의견" } });
    fireEvent.click(screen.getByRole("button", { name: "댓글 기록" }));

    expect(await screen.findByRole("heading", { name: "검수 링크를 열 수 없어요" })).toBeTruthy();
    expect(screen.queryByText("밤의 우편배달부")).toBeNull();
    expect(window.localStorage.getItem("toonstudio.external-review-draft.review-1")).toContain("아직 저장되지 않은 의견");
    expect(submitProductionExternalReview).toHaveBeenCalledTimes(1);
  });

  it("열린 링크가 만료되는 즉시 자료·응답·의견 폼을 내리고 늦은 기록 응답으로 다시 열지 않는다", async () => {
    vi.useFakeTimers();
    const expiresAt = Date.parse("2027-09-17T00:00:00.000Z");
    vi.setSystemTime(expiresAt - 1000);
    const response = { id: "review-response-1", reviewerName: "이전 검수자", decision: "comment" as const,
      note: "비공개 검수 의견", createdAt: "2027-09-16T00:00:00.000Z" };
    getProductionExternalReview.mockResolvedValue({ ...reviewView, review: { ...reviewView.review, responses: [response] } });
    let completeSave: ((result: ProductionExternalReviewView) => void) | undefined;
    submitProductionExternalReview.mockImplementation(() => new Promise<ProductionExternalReviewView>((resolve) => {
      completeSave = resolve;
    }));
    await act(async () => { renderPage(); });
    fireEvent.click(screen.getByRole("button", { name: "응답 1건 보기" }));
    expect(screen.getByText("비공개 검수 의견")).toBeTruthy();
    closeSheet();
    expect(screen.getByAltText("검수 자료 이미지 1")).toBeTruthy();
    openVerdict();
    fireEvent.change(screen.getByLabelText("검수자 이름"), { target: { value: "검수자" } });
    fireEvent.change(screen.getByLabelText("의견"), { target: { value: "저장 확인 전 의견" } });
    fireEvent.click(screen.getByRole("button", { name: "댓글 기록" }));
    expect(submitProductionExternalReview).toHaveBeenCalledTimes(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(999); });
    expect(screen.getByRole("heading", { name: "편집부 최종 검수", hidden: true })).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(screen.getByRole("heading", { name: "검수 링크를 열 수 없어요" })).toBeTruthy();
    expect(screen.queryByText("밤의 우편배달부")).toBeNull();
    expect(screen.queryByText("비공개 검수 의견")).toBeNull();
    expect(screen.queryByAltText("검수 자료 이미지 1")).toBeNull();
    expect(screen.queryByLabelText("의견")).toBeNull();

    await act(async () => {
      completeSave?.({ ...reviewView, review: { ...reviewView.review, expiresAt: "2027-09-18T00:00:00.000Z",
        responses: [{ ...response, note: "늦게 도착한 기록" }] } });
    });
    expect(screen.queryByText("늦게 도착한 기록")).toBeNull();
    expect(screen.queryByText(/안전하게 기록했습니다/u)).toBeNull();
    expect(window.localStorage.getItem("toonstudio.external-review-draft.review-1")).toContain("저장 확인 전 의견");
    expect(submitProductionExternalReview).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["다른 프로젝트", { projectId: "different", review: reviewView.review }],
    ["다른 검수", { projectId: reviewView.projectId, review: { ...reviewView.review, id: "different" } }],
    ["보기 권한 없음", { projectId: reviewView.projectId, review: { ...reviewView.review, permissions: ["comment"] } }],
    ["만료 확인 불가", { projectId: reviewView.projectId, review: { ...reviewView.review, expiresAt: "unknown" } }],
  ] satisfies [string, Partial<ProductionExternalReviewView>][] )("확인 응답이 %s이면 제목과 자료를 표시하지 않는다", async (_label, result) => {
    getProductionExternalReview.mockResolvedValue({ ...reviewView, ...result });
    renderPage();
    expect(await screen.findByRole("heading", { name: "검수 링크를 열 수 없어요" })).toBeTruthy();
    expect(screen.queryByText("밤의 우편배달부")).toBeNull();
    expect(screen.queryByAltText("검수 자료 이미지 1")).toBeNull();
    expect(screen.queryByLabelText("의견")).toBeNull();
  });

  it("does not expose original evidence links without download permission", async () => {
    getProductionExternalReview.mockResolvedValue({
      ...reviewView,
      review: {
        ...reviewView.review,
        permissions: ["view", "comment", "approve"],
      },
      submissions: reviewView.submissions.map((submission) => ({
        ...submission,
        evidenceRefs: [],
        protectedEvidenceCount: 1,
      })),
    });

    renderPage();
    expect(await screen.findByRole("heading", { name: "편집부 최종 검수" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /자료 열기/u })).toBeNull();
    expect(screen.getByText(/원본 검수 자료 1개는 다운로드 권한이 없어/u)).toBeTruthy();
  });

  it("summarizes the link permission granted to the external reviewer", async () => {
    getProductionExternalReview.mockResolvedValue(reviewView);
    renderPage();
    expect(await screen.findByRole("heading", { name: "편집부 최종 검수" })).toBeTruthy();
    await openMore("이 링크 안내");
    expect(screen.getByText(/권한 보기, 댓글, 승인/u)).toBeTruthy();

    cleanup();
    getProductionExternalReview.mockReset();
    getProductionExternalReview.mockResolvedValue({
      ...reviewView,
      review: { ...reviewView.review, permissions: ["view"] },
    });
    renderPage();
    expect(await screen.findByRole("heading", { name: "편집부 최종 검수" })).toBeTruthy();
    await openMore("이 링크 안내");
    expect(screen.getByText(/권한 보기 전용/u)).toBeTruthy();
  });

  it("shows a view-only notice instead of the feedback form for view permission links", async () => {
    getProductionExternalReview.mockResolvedValue({
      ...reviewView,
      review: { ...reviewView.review, permissions: ["view"] },
    });
    renderPage();
    expect(await screen.findByRole("heading", { name: "보기 전용 링크" })).toBeTruthy();
    expect(screen.queryByLabelText("검수자 이름")).toBeNull();
    expect(screen.queryByRole("button", { name: /기록/u })).toBeNull();
  });

  it("링크 진입 안내와 권한 범위를 항목별로 표시한다", async () => {
    getProductionExternalReview.mockResolvedValue(reviewView);
    renderPage();
    expect(await screen.findByRole("heading", { name: "편집부 최종 검수" })).toBeTruthy();
    await openMore("이 링크 안내");
    expect(screen.getByText(/계정 가입이나 프로젝트 합류 없이/u)).toBeTruthy();
    expect(screen.getByText("이 링크의 권한 범위")).toBeTruthy();
    expect(screen.getByText("제출본 보기")).toBeTruthy();
    expect(screen.getByText("댓글 남기기")).toBeTruthy();
    expect(screen.getByText("승인·수정 요청")).toBeTruthy();
    expect(screen.getByText("원본 다운로드")).toBeTruthy();
    expect(screen.getAllByText("허용")).toHaveLength(4);
  });

  it("이전 응답을 #태그와 이름으로 검색할 수 있다", async () => {
    getProductionExternalReview.mockResolvedValue({
      ...reviewView,
      review: {
        ...reviewView.review,
        responses: [
          { id: "r1", reviewerName: "김검수", decision: "comment", note: "말풍선 위치 #레이아웃 확인", createdAt: "2026-09-17T01:00:00.000Z" },
          { id: "r2", reviewerName: "Lee", decision: "approve", note: "좋습니다", createdAt: "2026-09-17T02:00:00.000Z" },
        ],
      },
    });
    renderPage();
    await openResponses();
    expect(await screen.findByText("김검수")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: /태그로 거르기$/u }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "#레이아웃" }));
    expect(screen.getByText("응답 1건 표시 중")).toBeTruthy();
    expect(screen.queryByText("Lee")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("이름, 내용, #태그로 검색"), { target: { value: "없는검색어" } });
    expect(screen.getByText(/검색과 일치하는 응답이 없어요/u)).toBeTruthy();
  });

  it("작성 중인 의견은 이 기기에 임시 저장되고 다시 열면 복원된다", async () => {
    window.localStorage.clear();
    getProductionExternalReview.mockResolvedValue(reviewView);
    renderPage();
    expect(await screen.findByRole("heading", { name: "편집부 최종 검수" })).toBeTruthy();
    openVerdict();
    fireEvent.change(screen.getByLabelText("검수자 이름"), { target: { value: "임시 검수자" } });
    fireEvent.change(screen.getByLabelText("의견"), { target: { value: "중간 의견" } });
    await waitFor(() => expect(window.localStorage.getItem("toonstudio.external-review-draft.review-1")).toBeTruthy());
    cleanup();
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "이어서 검수하기" }));
    expect(await screen.findByDisplayValue("임시 검수자")).toBeTruthy();
    expect(screen.getByDisplayValue("중간 의견")).toBeTruthy();
    window.localStorage.clear();
  });

  it("영어 로케일에서는 검수 화면 문구가 영어로 렌더된다", async () => {
    useI18n.setState({ lang: "en" });
    try {
      getProductionExternalReview.mockResolvedValue(reviewView);
      renderPage();
      expect(await screen.findByText("Approved")).toBeTruthy();
      fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
      fireEvent.click(screen.getByRole("menuitem", { name: "About this link" }));
      expect(await screen.findByText(/Permissions View · Comment · Approve/u)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      fireEvent.click(screen.getByRole("button", { name: "Leave review" }));
      expect(screen.getByRole("heading", { name: "Leave your review" })).toBeTruthy();
      expect(screen.getByLabelText("Your name")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Record Comment" })).toBeTruthy();
    } finally {
      useI18n.setState({ lang: "ko" });
    }
  });

  it("워터마크 활성화 시 입력한 검수자 이름이 동적 추적 워터마크에 반영된다", async () => {
    getProductionExternalReview.mockResolvedValue(reviewView);
    renderPage();
    expect(await screen.findByRole("heading", { name: "편집부 최종 검수" })).toBeTruthy();
    const watermark = screen.getByTestId("extreview-dynamic-watermark");
    expect(watermark.textContent).toContain("REVIEW");
    openVerdict();
    fireEvent.change(screen.getByLabelText("검수자 이름"), { target: { value: "외부PD_지민" } });
    expect(screen.getByTestId("extreview-dynamic-watermark").textContent).toContain("외부PD_지민");
  });

  it("무좌석 게스트 배지와 유료 팀 좌석 분리 안내, 이미지 좌표 핀 코멘트 제출을 지원한다", async () => {
    getProductionExternalReview.mockResolvedValue(reviewView);
    submitProductionExternalReview.mockResolvedValue({
      ...reviewView,
      review: {
        ...reviewView.review,
        responses: [{
          id: "pin-resp-1",
          reviewerName: "게스트 편집자",
          decision: "comment",
          note: "[pin: 70%, 40%] 말풍선 간격을 넓혀 주세요",
          createdAt: "2026-09-17T01:00:00.000Z",
        }],
      },
    });

    renderPage();
    expect(await screen.findByRole("heading", { name: "편집부 최종 검수" })).toBeTruthy();
    await openMore("이 링크 안내");
    expect(screen.getByText("무좌석 게스트 검수 · 0석")).toBeTruthy();
    expect(screen.getByText(/팀 유료 좌석 0석 차감/u)).toBeTruthy();
    closeSheet();

    fireEvent.click(screen.getByRole("button", { name: "이미지 1 핀 찍기" }));
    const pinSurface = screen.getByRole("button", { name: "이미지 1 핀 위치 선택. 방향키로 옮기고 Enter로 확정해요" });
    vi.spyOn(pinSurface, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      right: 200,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    fireEvent.click(pinSurface, { clientX: 140, clientY: 40 });
    expect(screen.getByText("이미지 1 선택된 핀 좌표: X 70% · Y 40%")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("검수자 이름"), { target: { value: "게스트 편집자" } });
    fireEvent.change(screen.getByLabelText("의견"), { target: { value: "말풍선 간격을 넓혀 주세요" } });
    fireEvent.click(screen.getByRole("button", { name: "댓글 기록" }));

    await waitFor(() => expect(submitProductionExternalReview).toHaveBeenCalledWith(
      "project-1",
      "review-1",
      expect.objectContaining({
        reviewerName: "게스트 편집자",
        decision: "comment",
        note: "[pin: img1 70%, 40%] 말풍선 간격을 넓혀 주세요",
      }),
    ));
    await screen.findByText("댓글 의견을 안전하게 기록했어요.");
    await openResponses();
    expect(await screen.findByText("X 70% · Y 40%")).toBeTruthy();
    expect(screen.getByText("말풍선 간격을 넓혀 주세요")).toBeTruthy();
  });

  it("mode=pin-comment 쿼리 시 핀 코멘트 전용 무좌석 게스트 배지를 표시한다", async () => {
    getProductionExternalReview.mockResolvedValue(reviewView);
    render(
      <MemoryRouter initialEntries={["/production/review/project-1/review-1?token=" + "a".repeat(64) + "&mode=pin-comment&seat=guest-zero"]}>
        <Routes>
          <Route path="/production/review/:projectId/:reviewId" element={<ProductionExternalReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByRole("heading", { name: "편집부 최종 검수" });
    await openMore("이 링크 안내");
    expect(await screen.findByText("핀 코멘트 전용 · 무좌석 게스트 (0석)")).toBeTruthy();
  });

  it("여러 장이면 한 장씩 넘겨 보고, 핀은 지금 보이는 장에 찍는다", async () => {
    getProductionExternalReview.mockResolvedValue({
      ...reviewView,
      submissions: [{ ...reviewView.submissions[0]!, evidenceRefs: ["https://example.test/1.png", "https://example.test/2.png"] }],
    });
    renderPage();
    expect(await screen.findByAltText("검수 자료 이미지 1")).toBeTruthy();
    expect(screen.queryByAltText("검수 자료 이미지 2")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "다음 장" }));
    expect(screen.getByAltText("검수 자료 이미지 2")).toBeTruthy();
    expect(screen.getByRole("button", { name: "이미지 2 핀 찍기" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "다음 장" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
