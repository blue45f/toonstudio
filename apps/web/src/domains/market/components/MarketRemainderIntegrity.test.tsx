// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { compareStorageKey } from "../hooks/use-market-compare";

import { MarketResourceDetailArticle } from "./MarketResourceDetailArticle";
import { MarketWebtoon3dViewerModal } from "./MarketWebtoon3dViewerModal";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

vi.mock("./MarketResourceReleaseHistory", () => ({ MarketResourceReleaseHistory: () => null }));
vi.mock("./MarketCommentsSection", () => ({ MarketCommentsSection: () => null }));
vi.mock("./MarketReviewsSection", () => ({ MarketReviewsSection: () => null }));
vi.mock("./CreatorMarketplaceCloudLibraryAction", () => ({ CreatorMarketplaceCloudLibraryAction: () => null }));

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  localStorage.clear();
});

function detail(record: CreatorMarketplaceResourceRecord) {
  return render(
    <MemoryRouter>
      <MarketResourceDetailArticle record={record} relatedItems={[]} staleSavedAt={null} onRetry={() => undefined} />
    </MemoryRouter>,
  );
}

describe("recovered marketplace integrity", () => {
  it("does not turn a noncommercial license or AI disclosure into a commercial/NoAI guarantee", () => {
    const record: CreatorMarketplaceResourceRecord = {
      ...CREATOR_MARKETPLACE_STARTER_RECORDS[0]!,
      license: "cc-by-nc-4.0",
      containsAi: false,
    };
    const { container } = detail(record);
    const rights = screen.getByRole("region", { name: "이용 조건과 호환성" });
    expect(rights.textContent).toContain("CC BY-NC");
    expect(rights.textContent).toContain("AI 사용 미포함으로 공개");
    expect(container.textContent).not.toContain("상업용 웹툰 정식 연재 100% 허용");
    expect(container.textContent).not.toContain("저작권 분쟁으로부터 안전");
    expect(container.textContent).not.toContain("NoAI 조건 공개");
    expect(container.textContent).not.toContain("웹툰 최적화");
    expect(container.textContent).not.toContain("순수 창작");
  });

  it("connects the detail comparison action to the real persistent shortlist", () => {
    const record = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    detail(record);
    const button = screen.getByRole("button", { name: `비교하기 · ${record.name} 비교 목록에 추가` });
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: `비교 중 · ${record.name} 비교 목록에서 제거` }).getAttribute("aria-pressed")).toBe("true");
    // 비로그인(게스트) 상태라 비교 목록은 게스트 파티션 키에 저장된다(소유자 스코프).
    expect(localStorage.getItem(compareStorageKey("guest"))).toContain(record.id);
  });

  it("labels the example honestly, omits invented specifications, and links to the real Studio route", () => {
    const id = "123e4567-e89b-42d3-a456-426614174099";
    render(
      <MemoryRouter>
        <MarketWebtoon3dViewerModal open onClose={() => undefined} assetTitle="테스트 3D" studioResourceId={id} />
      </MemoryRouter>,
    );
    const modal = screen.getByRole("dialog");
    expect(modal.textContent).toContain("이 소재의 실제 메시가 아니에요");
    expect(modal.textContent).toContain("메시 통계 미제공");
    expect(modal.textContent).not.toContain("45,000");
    expect(modal.textContent).not.toContain("28,000");
    expect(modal.textContent).not.toContain("GLB");
    expect(modal.textContent).not.toContain("NoAI 조건 공개");
    const modalHref = within(modal).getByRole("link", { name: "Studio에서 실제 소재 확인" }).getAttribute("href") ?? "";
    expect(modalHref).toContain(`installMarketResource=${id}`);
    expect(modalHref).toContain("assetMarket=community");
    expect(modalHref).toContain("intent=apply-market-resource");
    fireEvent.click(within(modal).getByRole("button", { name: "웹툰 은선" }));
    expect(within(modal).getByRole("button", { name: "웹툰 은선" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(modal).getByRole("slider", { name: "렌더 모드 예시 회전각" })).toBeTruthy();
  });

  it("rejects invalid optional mesh statistics rather than printing NaN or negative counts", () => {
    render(<MarketWebtoon3dViewerModal open onClose={() => undefined} assetTitle="잘못된 통계" triangleCount={Number.NaN} vertexCount={-1} />);
    const modal = screen.getByRole("dialog");
    expect(modal.textContent).toContain("메시 통계 미제공");
    expect(modal.textContent).not.toContain("Triangles:");
    expect(modal.textContent).not.toContain("Vertices:");
  });

  it("opens the illustrative dialog from the detail without inventing a GLB format or a completed import", () => {
    const source = CREATOR_MARKETPLACE_STARTER_RECORDS.find((record) => record.kind === "3d-preset");
    expect(source).toBeDefined();
    detail(source!);
    fireEvent.click(screen.getByRole("button", { name: "3D 렌더 모드 예시 보기" }));
    const modal = screen.getByRole("dialog");
    expect(modal.textContent).not.toContain("GLB");
    const detailModalHref = within(modal).getByRole("link", { name: "Studio에서 실제 소재 확인" }).getAttribute("href") ?? "";
    expect(detailModalHref).toContain(`installMarketResource=${source!.id}`);
    expect(detailModalHref).toContain("assetMarket=community");
    expect(detailModalHref).toContain("intent=apply-market-resource");
  });
});
