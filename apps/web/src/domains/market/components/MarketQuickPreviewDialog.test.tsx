// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketQuickPreviewDialog } from "./MarketQuickPreviewDialog";
import { MarketResourceCard } from "./MarketResourceCard";
import { MARKET_RECENTLY_VIEWED_STORAGE_KEY } from "../hooks/use-market-recently-viewed";
import { DELIVERY_LABELS, ENGINE_LABELS, marketLicenseMeta } from "../models/market-kind";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

const acquiredIds = vi.hoisted(() => new Set<string>());
const commerce = vi.hoisted(() => ({
  loading: false,
  isPaidMode: true,
  defaultPriceKrw: 4900,
}));

vi.mock("../hooks/use-commerce-config", () => ({
  useCommerceConfig: () => ({
    config: { defaultMarketPriceKrw: commerce.defaultPriceKrw },
    isPaidMode: commerce.isPaidMode,
    loading: commerce.loading,
  }),
}));

vi.mock("../hooks/use-market-library", () => ({
  useMarketLibrary: () => ({
    items: [],
    activeItems: [],
    archivedItems: [],
    totalCount: acquiredIds.size,
    loading: false,
    hydrated: true,
    isAcquired: (resourceId: string) => acquiredIds.has(resourceId),
    acquireResource: vi.fn(),
    acquireResourceWithOutcome: vi.fn(),
    verifyResourceAcquisition: vi.fn(),
    archiveItem: vi.fn(),
    removeItem: vi.fn(),
  }),
}));

function ResultLocation() {
  const { pathname, search, state } = useLocation();
  return <output data-testid="preview-destination">{pathname}{search} · {state?.marketReturnTo}</output>;
}

beforeEach(() => {
  localStorage.clear();
  acquiredIds.clear();
  commerce.loading = false;
  commerce.isPaidMode = true;
  commerce.defaultPriceKrw = 4900;
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  acquiredIds.clear();
  vi.restoreAllMocks();
});

describe("MarketQuickPreviewDialog", () => {
  it("미리보기를 다시 열지 않고 목록 순서와 가격을 함께 바꾸고 필터를 목록 기록으로만 넘긴다", () => {
    const sample = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    const items: CreatorMarketplaceResourceRecord[] = [
      { ...sample, id: "first", name: "첫 소재", catalog: { priceKrw: 0 } },
      { ...sample, id: "second", name: "둘째 소재", catalog: { priceKrw: 2200 } },
    ];
    function Gallery() {
      const [record, setRecord] = useState<CreatorMarketplaceResourceRecord | null>(items[0]!);
      return <MarketQuickPreviewDialog items={items} onPreview={setRecord} record={record}
        returnTo="/market/browse?q=ink&layout=list" onClose={() => setRecord(null)} />;
    }
    render(<MemoryRouter><Gallery /><ResultLocation /></MemoryRouter>);
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector("[data-market-price]")?.textContent).toBe("무료");
    const next = screen.getByRole("button", { name: "다음 소재" });
    next.focus();
    fireEvent.click(next);
    expect(dialog.querySelector("[data-market-price]")?.textContent).toBe("2,200원");
    expect(document.activeElement).toBe(next);
    fireEvent.keyDown(next, { key: "ArrowLeft" });
    expect(screen.getByRole("heading", { name: "첫 소재" })).toBeTruthy();
    fireEvent.keyDown(next, { key: "ArrowRight" });
    expect(screen.getByRole("heading", { name: "둘째 소재" })).toBeTruthy();
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("link", { name: "상세 페이지 보기" }));
    expect(screen.getByTestId("preview-destination").textContent).toBe("/market/resource/second · /market/browse?q=ink&layout=list");
  });

  it.each(["row", "card"] as const)("%s에서 사용권 링크로 가도 공개 상세 주소와 탐색 조건이 분리된다", (presentation) => {
    const record = { ...CREATOR_MARKETPLACE_STARTER_RECORDS[0]!, id: "tone", name: "그림자 톤" };
    const licenseLabel = marketLicenseMeta(record.license).label;
    render(<MemoryRouter>
      <MarketResourceCard record={record} presentation={presentation} returnTo="/market?preset=tone-sfx" />
      <ResultLocation />
    </MemoryRouter>);
    const expectedName = presentation === "card"
      ? `그림자 톤 ${licenseLabel} 이용 조건`
      : "그림자 톤 이용 조건";
    const terms = screen.getByRole("link", { name: expectedName });
    expect(terms.getAttribute("href")).toBe("/market/resource/tone#market-trust-guarantee-heading");
    fireEvent.click(terms);
    expect(screen.getByTestId("preview-destination").textContent).toBe("/market/resource/tone · /market?preset=tone-sfx");
  });

  it("closedby='any' 표준 모달을 열고 Safari 좌표 경계 밖 backdrop 클릭 시 닫는다", () => {
    const onClose = vi.fn();
    const sample: CreatorMarketplaceResourceRecord = {
      ...CREATOR_MARKETPLACE_STARTER_RECORDS[0]!,
      catalog: { priceKrw: 0 },
    };

    render(
      <MemoryRouter>
        <MarketQuickPreviewDialog record={sample} onClose={onClose} />
      </MemoryRouter>,
    );

    const dialog = screen.getByTestId("market-quick-preview-dialog") as HTMLDialogElement;
    expect(dialog.getAttribute("closedby")).toBe("any");
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(screen.getByRole("heading", { name: sample.name })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: sample.publisher.name }).getAttribute("href"),
    ).toBe(`/market/creator/${encodeURIComponent(sample.publisher.id)}`);
    expect(
      screen.getByRole("link", { name: /Studio에서 열기/ }).getAttribute("href"),
    ).toContain(`installMarketResource=${encodeURIComponent(sample.id)}`);
    expect(
      screen.getByRole("link", { name: /원고 위 시험/ }).getAttribute("href"),
    ).toBe(`/market/fit-lab?slug=${encodeURIComponent(sample.id)}`);

    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({
      top: 100,
      left: 100,
      width: 400,
      height: 300,
      right: 500,
      bottom: 400,
      x: 100,
      y: 100,
      toJSON: () => ({}),
    });

    // 모달 내부 좌표 클릭 시 닫히지 않음
    fireEvent.click(dialog, { clientX: 220, clientY: 200 });
    expect(onClose).not.toHaveBeenCalled();

    // 모달 경계 밖 backdrop 클릭 시 닫힘 (Safari light-dismiss 폴백)
    fireEvent.click(dialog, { clientX: 20, clientY: 20 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("오픈 시 닫기 버튼으로 초점이 진입하고 Tab/Shift+Tab 순환 트랩 및 Escape·닫기 후 트리거로 초점을 복귀한다 (GAP-R4-05)", () => {
    const onClose = vi.fn();
    const sample = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;

    const { rerender } = render(
      <MemoryRouter>
        <div>
          <button type="button" data-testid="preview-trigger">
            빠른 미리보기 열기
          </button>
          <MarketQuickPreviewDialog record={null} onClose={onClose} />
        </div>
      </MemoryRouter>,
    );

    const trigger = screen.getByTestId("preview-trigger");
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    rerender(
      <MemoryRouter>
        <div>
          <button type="button" data-testid="preview-trigger">
            빠른 미리보기 열기
          </button>
          <MarketQuickPreviewDialog record={sample} onClose={onClose} />
        </div>
      </MemoryRouter>,
    );

    const dialog = screen.getByTestId("market-quick-preview-dialog");
    const closeButton = screen.getByRole("button", { name: /빠른 미리보기 닫기/ });
    const detailLink = screen.getByRole("link", { name: /상세 페이지 보기/ });

    // 1) 초기 초점 진입 확인
    expect(document.activeElement).toBe(closeButton);

    // 2) 첫 포커스 요소에서 Shift+Tab 입력 시 마지막 요소로 순환
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(detailLink);

    // 3) 마지막 포커스 요소에서 Tab 입력 시 첫 요소로 순환
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: false });
    expect(document.activeElement).toBe(closeButton);

    // 4) Escape 입력 시 모달을 닫고 트리거 버튼으로 초점 복귀
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(trigger);
  });

  it("미리보기 모달 내부 모든 버튼·태그·액션 링크에 44px(min-h-11/size-11) 터치 타깃과 모바일 안전 간격을 적용한다 (GAP-R4-05)", () => {
    const sample: CreatorMarketplaceResourceRecord = {
      ...CREATOR_MARKETPLACE_STARTER_RECORDS[0]!,
      catalog: { priceKrw: 0 },
    };
    render(
      <MemoryRouter>
        <MarketQuickPreviewDialog record={sample} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    const closeButton = screen.getByRole("button", { name: /빠른 미리보기 닫기/ });
    expect(closeButton.className).toContain("size-11");
    expect(closeButton.className).toContain("min-h-11");
    expect(closeButton.className).toContain("min-w-11");

    const wishlistButton = screen.getByRole("button", { name: /찜하기|찜함/ });
    expect(wishlistButton.className).toContain("min-h-11");
    expect(wishlistButton.className).toContain("min-w-11");
    expect(wishlistButton.parentElement?.className).toContain("[&_button]:min-h-11");

    const publisherLink = screen.getByRole("link", { name: sample.publisher.name });
    expect(publisherLink.className).toContain("min-h-11");

    for (const tag of sample.tags) {
      const tagLink = screen.getByRole("link", { name: `#${tag}` });
      expect(tagLink.className).toContain("min-h-11");
      expect(tagLink.className).toContain("min-w-11");
    }

    for (const name of [/원고 위 시험/, /Studio에서 열기/, /상세 페이지 보기/]) {
      const cta = screen.getByRole("link", { name });
      expect(cta.className).toContain("min-h-11");
      expect(cta.className).toContain("min-w-11");
    }

    const footerClose = screen.getByTestId("market-quick-preview-footer-close");
    expect(footerClose.className).toContain("min-h-11");
    expect(footerClose.className).toContain("min-w-11");
  });

  it("이전 트리거가 DOM에서 제거됐을 때 안전한 본문 대체 요소로 초점을 복원하고, 배경 스크롤 잠금·복원 및 깨진 썸네일 폴백을 처리한다 (Round 6)", () => {
    const onClose = vi.fn();
    const scrollToSpy = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    Object.defineProperty(window, "scrollY", { value: 240, configurable: true, writable: true });
    const sample = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;

    const { rerender } = render(
      <MemoryRouter>
        <main id="main-content">
          <button type="button" data-testid="ephemeral-trigger">
            임시 미리보기 열기
          </button>
          <button type="button" data-testid="fallback-main-control">
            마켓 필터 초기화
          </button>
          <MarketQuickPreviewDialog record={null} onClose={onClose} />
        </main>
      </MemoryRouter>,
    );

    const trigger = screen.getByTestId("ephemeral-trigger");
    const fallbackControl = screen.getByTestId("fallback-main-control");
    trigger.focus();

    rerender(
      <MemoryRouter>
        <main id="main-content">
          <button type="button" data-testid="ephemeral-trigger">
            임시 미리보기 열기
          </button>
          <button type="button" data-testid="fallback-main-control">
            마켓 필터 초기화
          </button>
          <MarketQuickPreviewDialog record={sample} onClose={onClose} />
        </main>
      </MemoryRouter>,
    );

    // 1) 모달 오픈 시 배경 스크롤 잠금 확인
    expect(document.body.style.overflow).toBe("hidden");

    // 2) 커버 내 이미지 로드 실패 시 폴백 배지 표시 확인
    const coverBox = screen.getByTestId("market-quick-preview-cover");
    const brokenImg = document.createElement("img");
    coverBox.appendChild(brokenImg);
    fireEvent.error(brokenImg);
    expect(brokenImg.style.display).toBe("none");
    expect(screen.getByTestId("market-cover-fallback")).toBeTruthy();

    // 3) 모달이 열린 상태에서 이전 트리거가 DOM에서 제거된 경우
    trigger.remove();
    expect(trigger.isConnected).toBe(false);

    // 4) 하단 닫기 버튼 클릭 시 배경 스크롤 복원 및 본문 내 안전한 대체 컨트롤로 초점 복원
    fireEvent.click(screen.getByTestId("market-quick-preview-footer-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.body.style.overflow).toBe("");
    expect(scrollToSpy).toHaveBeenCalledWith(0, 240);
    expect(document.activeElement).toBe(fallbackControl);
  });

  it("엔진 및 전달 방식 기술 코드를 일상 한국어 레이블로 표시한다", () => {
    const sample = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
    render(
      <MemoryRouter>
        <MarketQuickPreviewDialog record={sample} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    const dialog = screen.getByTestId("market-quick-preview-dialog");
    for (const engine of sample.compatibility.engines) {
      expect(dialog.textContent).toContain(ENGINE_LABELS[engine] ?? engine);
      expect(dialog.textContent).not.toContain(engine);
    }
    for (const entry of sample.entries.slice(0, 3)) {
      expect(dialog.textContent).toContain(DELIVERY_LABELS[entry.delivery.mode] ?? entry.delivery.mode);
      expect(dialog.textContent).not.toContain(entry.delivery.mode);
    }
  });

  it("유료 미보유 소재는 Studio 우회 링크 대신 구매·이용 조건 보기 링크를, 보유 유료 소재는 Studio 링크를 표시한다", () => {
    const paidRecord: CreatorMarketplaceResourceRecord = {
      ...CREATOR_MARKETPLACE_STARTER_RECORDS[0]!,
      id: "11111111-1111-4111-8111-111111111111",
      packageId: "studio/paid-pack-non-uuid",
      catalog: { priceKrw: 3500 },
    };

    const { rerender } = render(
      <MemoryRouter>
        <MarketQuickPreviewDialog record={paidRecord} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.queryByRole("link", { name: /Studio에서 열기/ })).toBeNull();
    const purchaseLink = screen.getByRole("link", { name: "구매·이용 조건 보기" });
    expect(purchaseLink.getAttribute("href")).toBe(`/market/resource/${encodeURIComponent(paidRecord.id)}`);
    expect(purchaseLink.className).toContain("min-h-11");
    expect(purchaseLink.className).toContain("min-w-11");

    // Fit Lab 링크는 packageId가 아니라 항상 UUID(record.id)를 넘긴다.
    expect(
      screen.getByRole("link", { name: /원고 위 시험/ }).getAttribute("href"),
    ).toBe(`/market/fit-lab?slug=${encodeURIComponent(paidRecord.id)}`);

    // 이미 보유한 유료 소재는 기존 Studio 바로 열기 링크를 유지한다.
    acquiredIds.add(paidRecord.id);
    rerender(
      <MemoryRouter>
        <MarketQuickPreviewDialog record={{ ...paidRecord }} onClose={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("link", { name: "구매·이용 조건 보기" })).toBeNull();
    expect(
      screen.getByRole("link", { name: /Studio에서 열기/ }).getAttribute("href"),
    ).toContain(`installMarketResource=${encodeURIComponent(paidRecord.id)}`);
  });

  it("가격 확인 중(pending) 상태에서는 Studio 링크를 열지 않고 비활성 버튼을 표시한다", () => {
    commerce.loading = true;
    const pendingRecord: CreatorMarketplaceResourceRecord = {
      ...CREATOR_MARKETPLACE_STARTER_RECORDS[0]!,
      catalog: undefined,
    };
    render(
      <MemoryRouter>
        <MarketQuickPreviewDialog record={pendingRecord} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.queryByRole("link", { name: /Studio에서 열기/ })).toBeNull();
    const pendingBtn = screen.getByTestId("market-quick-preview-price-pending");
    expect(pendingBtn).toHaveProperty("disabled", true);
    expect(pendingBtn.textContent).toContain("가격 확인 중…");
  });

  it("다중 팔레트 항목 선택 시 Studio 열기와 스와치 링크에 선택한 entryId와 색상을 전달한다", () => {
    commerce.isPaidMode = false;
    const multiPalette: CreatorMarketplaceResourceRecord = {
      ...CREATOR_MARKETPLACE_STARTER_RECORDS[0]!,
      id: "22222222-2222-4222-8222-222222222222",
      kind: "palette",
      catalog: { priceKrw: 0 },
      entries: [
        {
          id: "palette/day",
          kind: "palette",
          name: "낮 팔레트",
          delivery: {
            mode: "portable-json",
            mediaType: "application/vnd.toonstudio.palette+json",
            payload: { schemaVersion: 1, resourceKind: "palette", runtime: "studio-palette-v1", definition: { colors: ["#112233"] } },
            byteSize: 64,
            sha256: "a".repeat(64),
          },
        },
        {
          id: "palette/night",
          kind: "palette",
          name: "밤 팔레트",
          delivery: {
            mode: "portable-json",
            mediaType: "application/vnd.toonstudio.palette+json",
            payload: { schemaVersion: 1, resourceKind: "palette", runtime: "studio-palette-v1", definition: { colors: ["#abcdef"] } },
            byteSize: 64,
            sha256: "b".repeat(64),
          },
        },
      ],
    };
    render(
      <MemoryRouter>
        <MarketQuickPreviewDialog record={multiPalette} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "색상 체험" }));
    fireEvent.click(screen.getByRole("button", { name: "밤 팔레트" }));

    const studioHref = screen.getByRole("link", { name: /Studio에서 열기/ }).getAttribute("href") ?? "";
    expect(studioHref).toContain(`installMarketEntry=${encodeURIComponent("palette/night")}`);
    const swatchLinks = screen.getAllByRole("link", { name: /Studio/u });
    expect(swatchLinks.some((link) => (link.getAttribute("href") ?? "").includes(`installMarketColor=${encodeURIComponent("#abcdef")}`))).toBe(true);
  });

  it("allowPublicActions=false일 때 공개 상세·Studio·찜·비교 버튼을 숨기고 최근 본 목록에도 기록하지 않는다", () => {
    const sample: CreatorMarketplaceResourceRecord = {
      ...CREATOR_MARKETPLACE_STARTER_RECORDS[0]!,
      id: "unlisted-release-999",
      catalog: { priceKrw: 0 },
    };
    render(
      <MemoryRouter>
        <MarketQuickPreviewDialog record={sample} allowPublicActions={false} onClose={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.queryByRole("link", { name: /Studio에서 열기/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /상세 페이지 보기/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /원고 위 시험/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /찜하기|찜함/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /비교/ })).toBeNull();
    expect(screen.getByTestId("market-quick-preview-unlisted-notice").textContent).toContain(
      "내림 또는 숨김 상태인 릴리스예요",
    );
    expect(screen.getByTestId("market-quick-preview-footer-close")).toBeTruthy();

    // 비공개/숨김 릴리스는 localStorage 최근 본 목록에 오염되지 않아야 한다.
    const storedKeys = Object.keys(localStorage).filter((key) =>
      key.startsWith(MARKET_RECENTLY_VIEWED_STORAGE_KEY),
    );
    for (const key of storedKeys) {
      expect(localStorage.getItem(key) ?? "").not.toContain(sample.id);
    }
  });
});
