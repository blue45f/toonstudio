// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreatorMarketplaceSocialReview, UpsertCreatorMarketplaceSocialReview } from "@/shared/lib/creator-marketplace-social-contract";
import type { CreatorMarketplacePhotoReviewPage, CreatorMarketplaceReviewAttachment } from "@/shared/lib/creator-marketplace-review-photo-contract";
import { MarketReviewsSection } from "./MarketReviewsSection";
import { deferredReviewPhoto, photoAttachmentId, photoResourceId, photoReviewFixture, photoReviewPageFixture, reviewPhotoFixture, reviewPhotoTestId } from "../test-fixtures/review-photos";

const mocks = vi.hoisted(() => ({
  owner: "buyer", capable: true as boolean | undefined, mine: false, review: null as CreatorMarketplaceSocialReview | null,
  acquired: false,
  save: vi.fn<(input: UpsertCreatorMarketplaceSocialReview) => Promise<void>>(),
  removeReview: vi.fn(), refresh: vi.fn(), helpful: vi.fn(), intent: vi.fn(), upload: vi.fn(), removePhoto: vi.fn(), getPage: vi.fn(), revoke: vi.fn(),
}));
vi.mock("../hooks/use-market-library", () => ({
  useMarketLibrary: () => ({ isAcquired: () => mocks.acquired }),
}));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  getAuthUserId: () => mocks.owner,
  useSession: () => ({ ready: true, status: "authenticated", data: { user: { id: mocks.owner } } }),
}));
vi.mock("@/platform/api", () => ({ apiPath: (path: string) => path, isAppApiError: (error: unknown) => error instanceof Error && "code" in error }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("@/platform/creator-marketplace-review-photo-client", () => ({
  createMarketplaceReviewPhotoIntent: mocks.intent, uploadMarketplaceReviewPhoto: mocks.upload,
  deleteMarketplaceReviewPhotoDraft: mocks.removePhoto, getMarketplacePhotoReviewPage: mocks.getPage,
}));
vi.mock("../hooks/use-market-social", () => ({ useMarketSocial: () => ({
  status: "ready", error: null, pendingAction: null,
  saveReview: mocks.save, deleteReview: mocks.removeReview, refresh: mocks.refresh, toggleReviewHelpful: mocks.helpful,
  data: {
    reviews: mocks.review ? [mocks.review] : [],
    ...(mocks.capable === undefined ? {} : { reviewPhotos: { enabled: mocks.capable } }),
    stats: { average: 5, totalCount: 1, recommendPercentage: 100, distribution: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 1 } },
    viewer: { canReview: true, reviewQualification: "library", reviewRequirement: "none", myReviewId: mocks.mine ? mocks.review?.id : null },
  },
}) }));

function openNewReview() {
  fireEvent.click(screen.getByRole("button", { name: "리뷰 작성" }));
  fireEvent.change(screen.getByLabelText("리뷰 제목"), { target: { value: "사진으로 남기는 실제 사용 후기" } });
  fireEvent.change(screen.getByLabelText("실제 적용 경험"), { target: { value: "배경에 직접 적용한 결과를 사진과 함께 남깁니다." } });
}
function selectPhoto() {
  fireEvent.change(screen.getByLabelText("리뷰 사진 파일 선택"), { target: { files: [new File(["test image"], "review.png", { type: "image/png" })] } });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.owner = "buyer"; mocks.capable = true; mocks.mine = false; mocks.acquired = false;
  mocks.review = photoReviewFixture({ title: "사진 없는 현재 표본 후기", verifiedPurchase: false });
  mocks.intent.mockResolvedValue({ attachmentId: photoAttachmentId, expiresAt: "2026-12-10T01:00:00.000Z" });
  mocks.upload.mockResolvedValue(reviewPhotoFixture());
  mocks.removePhoto.mockResolvedValue(undefined);
  mocks.getPage.mockResolvedValue(photoReviewPageFixture());
  mocks.refresh.mockResolvedValue(undefined);
  mocks.removeReview.mockResolvedValue(undefined);
  mocks.helpful.mockResolvedValue(undefined);
  mocks.save.mockImplementation(async (input) => {
    mocks.mine = true;
    mocks.review = photoReviewFixture({
      title: input.title, content: input.content, isMine: true, canDelete: true,
      attachments: input.attachmentIds?.map((id) => reviewPhotoFixture(id)) ?? mocks.review?.attachments,
    });
  });
  const OriginalURL = URL;
  vi.stubGlobal("URL", class extends OriginalURL { static createObjectURL = () => "blob:photo-draft"; static revokeObjectURL = mocks.revoke; });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("소재 상세의 포토 후기 연결", () => {
  it("파일 선택·업로드·서버 첨부 ID 저장 뒤 공개 리뷰 이미지를 표시한다", async () => {
    render(<MarketReviewsSection resourceId={photoResourceId} />);
    expect(mocks.intent).not.toHaveBeenCalled();
    openNewReview();
    selectPhoto();
    expect(screen.getByRole("button", { name: "리뷰 등록" })).toHaveProperty("disabled", true);
    await screen.findByText("첨부 준비 완료");
    expect(screen.getByRole("img", { name: "선택한 사진 1" }).getAttribute("src")).toBe("blob:photo-draft");
    expect(mocks.getPage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "리뷰 등록" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ attachmentIds: [photoAttachmentId] })));
    expect((await screen.findByRole("img", { name: "리뷰 사진 1" })).getAttribute("src")).toBe(reviewPhotoFixture().contentUrl);
    expect(screen.queryByLabelText("리뷰 사진 파일 선택")).toBeNull();
    expect(mocks.revoke).toHaveBeenCalledWith("blob:photo-draft");
  });

  it("기존 사진을 초안에서 뺀 뒤 취소하면 원래 공개 사진을 보존한다", () => {
    mocks.mine = true;
    mocks.review = photoReviewFixture({ isMine: true, canDelete: true, attachments: [reviewPhotoFixture()] });
    render(<MarketReviewsSection resourceId={photoResourceId} />);
    fireEvent.click(screen.getByRole("button", { name: "내 리뷰 수정" }));
    fireEvent.click(screen.getByRole("button", { name: "사진 1 제외" }));
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.getByRole("img", { name: "리뷰 사진 1" })).toBeTruthy();
    expect(mocks.removePhoto).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("모든 기존 사진을 명시적으로 빼고 저장하면 빈 ID 목록을 보낸다", async () => {
    mocks.mine = true;
    mocks.review = photoReviewFixture({ isMine: true, canDelete: true, attachments: [reviewPhotoFixture()] });
    render(<MarketReviewsSection resourceId={photoResourceId} />);
    fireEvent.click(screen.getByRole("button", { name: "내 리뷰 수정" }));
    fireEvent.click(screen.getByRole("button", { name: "사진 1 제외" }));
    fireEvent.click(screen.getByRole("button", { name: "리뷰 수정" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ attachmentIds: [] })));
    expect(mocks.removePhoto).not.toHaveBeenCalled();
    expect(screen.queryByRole("img", { name: "리뷰 사진 1" })).toBeNull();
  });

  it("포토 필터는 현재 표본 대신 서버 전체 페이지를 읽고 구매 인증도 유지한다", async () => {
    mocks.getPage.mockResolvedValueOnce(photoReviewPageFixture({ nextCursor: "photo-page-2", totalCount: 157 }));
    render(<MarketReviewsSection resourceId={photoResourceId} />);
    fireEvent.click(screen.getByRole("button", { name: "포토 리뷰" }));
    expect(await screen.findByText("배경에 적용한 사진 후기")).toBeTruthy();
    expect(screen.queryByText("사진 없는 현재 표본 후기")).toBeNull();
    expect(screen.getByText("유료 구매 인증")).toBeTruthy();
    expect(screen.getByLabelText("작업 역할 필터")).toHaveProperty("disabled", true);
    expect(screen.getByLabelText("리뷰 정렬")).toHaveProperty("value", "newest");
    mocks.getPage.mockResolvedValueOnce(photoReviewPageFixture({ items: [{ review: photoReviewFixture({ id: reviewPhotoTestId(32), title: "그다음 공개 사진 후기" }), attachments: [reviewPhotoFixture()] }], totalCount: 157 }));
    fireEvent.click(screen.getByRole("button", { name: "포토 리뷰 더 보기" }));
    expect(await screen.findByText("그다음 공개 사진 후기")).toBeTruthy();
    expect(mocks.getPage).toHaveBeenLastCalledWith(photoResourceId, "photo-page-2", expect.any(AbortSignal));
  });

  it("구형 서버에서는 사진 ID를 보내지 않고 기존 텍스트 리뷰 작성을 유지한다", async () => {
    mocks.capable = undefined;
    render(<MarketReviewsSection resourceId={photoResourceId} />);
    expect(screen.queryByRole("button", { name: "포토 리뷰" })).toBeNull();
    openNewReview();
    expect(screen.queryByLabelText("리뷰 사진 파일 선택")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "리뷰 등록" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls.at(0)?.[0]).not.toHaveProperty("attachmentIds");
  });

  it("첫 포토 조회 중 기능이 중단되면 빈 성공 대신 이용 불가와 복귀 동선을 표시한다", async () => {
    const page = deferredReviewPhoto<CreatorMarketplacePhotoReviewPage>();
    mocks.getPage.mockReturnValueOnce(page.promise);
    const view = render(<MarketReviewsSection resourceId={photoResourceId} />);
    fireEvent.click(screen.getByRole("button", { name: "포토 리뷰" }));
    expect(mocks.getPage).toHaveBeenCalledTimes(1);
    mocks.capable = false;
    view.rerender(<MarketReviewsSection resourceId={photoResourceId} />);
    expect(screen.getByRole("alert").textContent).toContain("지금 포토 리뷰를 불러올 수 없어요.");
    expect(screen.queryByText("아직 공개된 포토 리뷰가 없어요.")).toBeNull();
    expect(screen.queryByText("리뷰를 불러오는 중…")).toBeNull();
    await act(async () => page.resolve(photoReviewPageFixture({ items: [], totalCount: 0 })));
    expect(screen.queryByText("아직 공개된 포토 리뷰가 없어요.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "포토 리뷰 다시 확인" }));
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(mocks.getPage).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "일반 리뷰로 돌아가기" }));
    expect(screen.getByText("사진 없는 현재 표본 후기")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "포토 리뷰" })).toBeNull();
  });

  it("이미 읽은 공개 사진은 기능 중단 안내와 함께 보존하고 복구 뒤 다시 조회한다", async () => {
    mocks.getPage.mockResolvedValueOnce(photoReviewPageFixture({ nextCursor: "later", totalCount: 20 }));
    const view = render(<MarketReviewsSection resourceId={photoResourceId} />);
    fireEvent.click(screen.getByRole("button", { name: "포토 리뷰" }));
    await screen.findByText("배경에 적용한 사진 후기");
    mocks.capable = false;
    view.rerender(<MarketReviewsSection resourceId={photoResourceId} />);
    expect(screen.getByRole("alert").textContent).toContain("최신 상태를 확인하지 못했어요.");
    expect(screen.getByRole("img", { name: "리뷰 사진 1" })).toBeTruthy();
    expect(screen.queryByText(/전체 20개/)).toBeNull();
    expect(screen.queryByRole("button", { name: "포토 리뷰 더 보기" })).toBeNull();
    mocks.getPage.mockResolvedValueOnce(photoReviewPageFixture({ items: [], totalCount: 0 }));
    mocks.capable = true;
    view.rerender(<MarketReviewsSection resourceId={photoResourceId} />);
    expect(await screen.findByText("아직 공개된 포토 리뷰가 없어요.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mocks.getPage).toHaveBeenCalledTimes(2);
  });

  it("계정 소장 상태가 false에서 true로 바뀌면 자동으로 social.refresh를 호출한다", () => {
    mocks.acquired = false;
    const view = render(<MarketReviewsSection resourceId={photoResourceId} />);
    expect(mocks.refresh).not.toHaveBeenCalled();
    mocks.acquired = true;
    view.rerender(<MarketReviewsSection resourceId={photoResourceId} />);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("작성 폼이 열린 상태에서 photoSupported가 false에서 true로 전환되면 기존 첨부를 안전하게 동기화한다", () => {
    mocks.capable = false;
    mocks.mine = true;
    mocks.review = photoReviewFixture({ isMine: true, canDelete: true, attachments: [reviewPhotoFixture()] });
    const view = render(<MarketReviewsSection resourceId={photoResourceId} />);
    fireEvent.click(screen.getByRole("button", { name: "내 리뷰 수정" }));
    expect(screen.queryByLabelText("리뷰 사진 파일 선택")).toBeNull();

    mocks.capable = true;
    view.rerender(<MarketReviewsSection resourceId={photoResourceId} />);
    expect(screen.getByLabelText("리뷰 사진 파일 선택")).toBeTruthy();
    expect(screen.getByRole("img", { name: "선택한 사진 1" })).toBeTruthy();
  });

  it("사진 선택 뒤 서버 지원을 확인하지 못하면 사진을 빠뜨린 채 저장하지 않는다", async () => {
    const view = render(<MarketReviewsSection resourceId={photoResourceId} />);
    openNewReview(); selectPhoto();
    await screen.findByText("첨부 준비 완료");
    mocks.capable = false;
    view.rerender(<MarketReviewsSection resourceId={photoResourceId} />);
    expect(screen.getByRole("button", { name: "리뷰 등록" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("alert").textContent).toContain("사진 첨부 가능 상태");
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("계정 전환은 작성문과 사진 초안을 즉시 비우고 늦은 업로드를 표시하지 않는다", async () => {
    const upload = deferredReviewPhoto<CreatorMarketplaceReviewAttachment>();
    mocks.upload.mockReturnValueOnce(upload.promise);
    const view = render(<MarketReviewsSection resourceId={photoResourceId} />);
    openNewReview(); selectPhoto();
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    mocks.owner = "another-buyer";
    view.rerender(<MarketReviewsSection resourceId={photoResourceId} />);
    expect(screen.queryByLabelText("실제 적용 경험")).toBeNull();
    expect(screen.queryByLabelText("리뷰 사진 파일 선택")).toBeNull();
    await act(async () => upload.resolve(reviewPhotoFixture()));
    expect(screen.queryByRole("img", { name: "선택한 사진 1" })).toBeNull();
    expect(mocks.removePhoto).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
  });
});
