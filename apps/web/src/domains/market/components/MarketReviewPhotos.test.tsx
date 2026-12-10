// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarketReviewPhotos } from "./MarketReviewPhotos";
import { photoResourceId, reviewPhotoFixture, reviewPhotoTestId } from "../test-fixtures/review-photos";

const mocks = vi.hoisted(() => ({ apiBase: "" }));
vi.mock("@/platform/api", () => ({ apiPath: (path: string) => `${mocks.apiBase}${path}` }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
afterEach(cleanup);
beforeEach(() => { mocks.apiBase = ""; });

describe("공개 리뷰 사진", () => {
  it("검증된 내부 첨부 경로를 사진과 큰 이미지 링크로 표시한다", () => {
    const photo = reviewPhotoFixture();
    render(<MarketReviewPhotos resourceId={photoResourceId} attachments={[photo]} />);
    expect(screen.getByRole("img", { name: "리뷰 사진 1" }).getAttribute("src")).toBe(photo.contentUrl);
    const link = screen.getByRole("link", { name: "리뷰 사진 1 크게 보기" });
    expect(link.getAttribute("href")).toBe(photo.contentUrl);
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.className).toContain("min-h-11");
  });

  it.each(["external", "other-resource", "query", "data"] as const)("%s 경로에는 이미지 요청이나 링크를 만들지 않는다", (kind) => {
    const photo = reviewPhotoFixture();
    const invalid = kind === "external" ? "https://untrusted.invalid/image.png"
      : kind === "data" ? "data:image/png;base64,dGVzdA=="
        : kind === "query" ? `${photo.contentUrl}?token=untrusted` : reviewPhotoFixture(photo.id, reviewPhotoTestId(2)).contentUrl;
    render(<MarketReviewPhotos resourceId={photoResourceId} attachments={[{ ...photo, contentUrl: invalid }]} />);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("별도 API 호스트 설정에서도 공유 resolver가 정한 이미지 주소를 사용한다", () => {
    mocks.apiBase = "https://configured-api.invalid";
    const photo = reviewPhotoFixture();
    render(<MarketReviewPhotos resourceId={photoResourceId} attachments={[photo]} />);
    expect(screen.getByRole("img").getAttribute("src")).toBe(`${mocks.apiBase}${photo.contentUrl}`);
    expect(screen.getByRole("link").getAttribute("href")).toBe(`${mocks.apiBase}${photo.contentUrl}`);
  });

  it("이미지 조회 실패는 깨진 이미지 대신 대체 표시를 남긴다", () => {
    render(<MarketReviewPhotos resourceId={photoResourceId} attachments={[reviewPhotoFixture()]} />);
    fireEvent.error(screen.getByRole("img"));
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("리뷰 사진 1")).toBeTruthy();
  });
});
