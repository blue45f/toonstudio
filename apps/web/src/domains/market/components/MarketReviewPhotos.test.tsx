// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarketReviewPhotos } from "./MarketReviewPhotos";
import { photoResourceId, reviewPhotoFixture, reviewPhotoTestId } from "../test-fixtures/review-photos";

const mocks = vi.hoisted(() => ({ apiBase: "" }));
vi.mock("@/platform/api", () => ({ apiPath: (path: string) => `${mocks.apiBase}${path}` }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
afterEach(cleanup);
beforeEach(() => { mocks.apiBase = ""; });

describe("공개 리뷰 사진", () => {
  it("검증된 내부 첨부 경로를 썸네일 버튼으로 표시하고 클릭 시 라이트박스 모달과 원본 새 탭 링크를 연다", async () => {
    const first = reviewPhotoFixture(reviewPhotoTestId(10));
    const second = reviewPhotoFixture(reviewPhotoTestId(11));
    render(<MarketReviewPhotos resourceId={photoResourceId} attachments={[first, second]} />);

    expect(screen.getByRole("img", { name: "리뷰 사진 1" }).getAttribute("src")).toBe(first.contentUrl);
    const thumbBtn = screen.getByRole("button", { name: "리뷰 사진 1 크게 보기" });
    expect(thumbBtn.className).toContain("min-h-11");
    expect(thumbBtn.className).toContain("min-w-11");

    fireEvent.click(thumbBtn);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(within(dialog).getByText("1 / 2")).toBeTruthy();
    const originalLink = within(dialog).getByRole("link", { name: "원본 새 탭에서 열기" });
    expect(originalLink.getAttribute("href")).toBe(first.contentUrl);
    expect(originalLink.getAttribute("target")).toBe("_blank");
    expect(originalLink.getAttribute("rel")).toBe("noopener noreferrer");

    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(within(dialog).getByText("2 / 2")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "원본 새 탭에서 열기" }).getAttribute("href")).toBe(second.contentUrl);

    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(within(dialog).getByText("1 / 2")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "사진 크게 보기 닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it.each(["external", "other-resource", "query", "data"] as const)("%s 경로에는 이미지 요청이나 버튼을 만들지 않는다", (kind) => {
    const photo = reviewPhotoFixture();
    const invalid = kind === "external" ? "https://untrusted.invalid/image.png"
      : kind === "data" ? "data:image/png;base64,dGVzdA=="
        : kind === "query" ? `${photo.contentUrl}?token=untrusted` : reviewPhotoFixture(photo.id, reviewPhotoTestId(2)).contentUrl;
    render(<MarketReviewPhotos resourceId={photoResourceId} attachments={[{ ...photo, contentUrl: invalid }]} />);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("별도 API 호스트 설정에서도 공유 resolver가 정한 이미지 주소를 사용한다", async () => {
    mocks.apiBase = "https://configured-api.invalid";
    const photo = reviewPhotoFixture();
    render(<MarketReviewPhotos resourceId={photoResourceId} attachments={[photo]} />);
    expect(screen.getByRole("img").getAttribute("src")).toBe(`${mocks.apiBase}${photo.contentUrl}`);
    fireEvent.click(screen.getByRole("button", { name: "리뷰 사진 1 크게 보기" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("link", { name: "원본 새 탭에서 열기" }).getAttribute("href"))
      .toBe(`${mocks.apiBase}${photo.contentUrl}`);
  });

  it("이미지 조회 실패는 깨진 이미지 대신 대체 표시를 남긴다", () => {
    render(<MarketReviewPhotos resourceId={photoResourceId} attachments={[reviewPhotoFixture()]} />);
    fireEvent.error(screen.getByRole("img"));
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("리뷰 사진 1")).toBeTruthy();
  });
});
