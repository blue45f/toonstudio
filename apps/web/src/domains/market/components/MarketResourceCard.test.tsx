// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MarketResourceCard } from "./MarketResourceCard";

import type { CreatorMarketplaceResourceManifest, CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { createCreatorMarketplacePortableDelivery } from "@/platform/creator-marketplace-client";

const wishlist = vi.hoisted(() => ({ toggle: vi.fn(), error: "" }));
const library = vi.hoisted(() => ({ acquired: false }));
const commerce = vi.hoisted((): { isPaidMode: boolean; defaultPriceKrw: number | null; loading?: boolean } => ({ isPaidMode: false, defaultPriceKrw: null }));
vi.mock("../hooks/use-market-library", () => ({
  useMarketLibrary: () => ({
    isAcquired: () => library.acquired,
  }),
}));
vi.mock("../hooks/use-market-wishlist", () => ({
  useMarketWishlist: () => ({
    isWishlisted: () => false,
    toggleWishlist: wishlist.toggle,
    storageError: wishlist.error,
  }),
}));
vi.mock("../hooks/use-commerce-config", () => ({
  useCommerceConfig: () => ({
    config: commerce.defaultPriceKrw === null ? null : { defaultMarketPriceKrw: commerce.defaultPriceKrw },
    isPaidMode: commerce.isPaidMode,
    loading: commerce.loading ?? false,
  }),
}));

afterEach(() => {
  cleanup(); wishlist.toggle.mockClear(); wishlist.error = ""; library.acquired = false;
  commerce.isPaidMode = false; commerce.defaultPriceKrw = null; commerce.loading = false;
});

async function manifest(): Promise<CreatorMarketplaceResourceManifest> {
  const delivery = await createCreatorMarketplacePortableDelivery("palette", {
    colors: ["#1a1a2e", "#e94560"],
  });
  return {
    schemaVersion: 1,
    packageId: "original/palette/noir-blossom",
    name: "느와르 블라썸 팔레트",
    description: "밤의 도시 무드 팔레트",
    kind: "palette",
    resourceVersion: "1.1.0",
    minimumStudioVersion: "0.1.0",
    tags: ["야경", "느와르"],
    license: "cc-by-4.0",
    attributionText: "© 테스트 작가",
    containsAi: false,
    rightsConfirmed: true,
    provenance: { origin: "original", authoredByPublisher: true },
    compatibility: { engines: ["canvas2d"] },
    entries: [{
      id: "palette/noir-blossom",
      kind: "palette",
      name: "느와르 블라썸",
      delivery,
    }],
  };
}

async function resourceRecord(): Promise<CreatorMarketplaceResourceRecord> {
  return {
    ...await manifest(),
    id: "123e4567-e89b-42d3-a456-426614174000",
    manifestHash: "a".repeat(64),
    manifestByteSize: 256,
    publisher: { id: "author-1", name: "테스트 작가", avatar: null },
    createdAt: "2026-07-27T01:00:00.000Z",
    updatedAt: "2026-08-01T01:00:00.000Z",
    isOwner: false,
    access: "free",
  };
}

describe("MarketResourceCard", () => {
  it("그림이 카드를 채우고 글은 이름과 값뿐이며, 이용 조건은 모양 표식과 읽기용 이름으로 남는다", async () => {
    const record = await resourceRecord();

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <MarketResourceCard record={record} />
      </MemoryRouter>
    );

    expect(html).toContain('class="market-card__art"');
    expect(html).toContain("느와르 블라썸 팔레트");
    expect(html).toContain('data-market-price="free"');
    expect(html).toContain("무료");
    // 사용권 이름·No-AI·종류는 화면에선 모양 표식이고 낭독용 이름으로 남는다.
    expect(html).toContain('data-market-license-badge="true"');
    expect(html).toContain("CC BY 4.0");
    expect(html).toContain('data-market-no-ai-disclosed="true"');
    expect(html).toContain("팔레트");
    expect(html).not.toContain("PALETTE");
    expect(html).toContain(`href="/market/resource/${record.id}"`);
    expect(html).toContain("찜하기");
    // 배급자·적합도·장문 설명은 상세가 맡는다(카드 → 상세 한 번).
    expect(html).not.toContain(`href="/market/creator/${record.publisher.id}"`);
    expect(html).not.toContain("적용 전 확인");
    expect(html).not.toContain("#야경");
    expect(html).not.toContain("manifest");
    expect(html).not.toContain("256 B");
    expect(html).not.toContain("Rights BOM");
    expect(html).not.toContain(">자세히<");
    expect(html).not.toContain("text-white");
    expect(html).not.toContain("text-black");

    // 붓이면 표지 위에 그어질 선이 함께 실린다.
    const brushHtml = renderToStaticMarkup(
      <MemoryRouter>
        <MarketResourceCard
          record={{
            ...record,
            kind: "brush",
            entries: record.entries.map((entry) => ({ ...entry, kind: "brush" as const })),
          }}
        />
      </MemoryRouter>,
    );
    expect(brushHtml).toContain('class="market-kind-stroke" data-kind="brush"');
  });

  it("길게 누르면 그 소재가 그려지는 움직임을 켜고, 손을 떼면 끈다", async () => {
    vi.useFakeTimers();
    try {
      const record = await resourceRecord();
      const { container } = render(<MemoryRouter><MarketResourceCard record={record} /></MemoryRouter>);
      const card = container.querySelector("article");
      if (!card) throw new Error("card missing");
      fireEvent.pointerDown(card, { pointerType: "touch" });
      expect(card.getAttribute("data-kind-live")).toBeNull();
      act(() => { vi.advanceTimersByTime(400); });
      expect(card.getAttribute("data-kind-live")).toBe("true");
      fireEvent.pointerUp(card, { pointerType: "touch" });
      expect(card.getAttribute("data-kind-live")).toBeNull();
      // 마우스는 가리키기만으로 움직이므로 누름 타이머를 켜지 않는다.
      fireEvent.pointerDown(card, { pointerType: "mouse" });
      act(() => { vi.advanceTimersByTime(400); });
      expect(card.getAttribute("data-kind-live")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("단일 미리보기와 찜 행동이 원래 리소스를 전달하고 보관 실패를 알린다", async () => {
    const input = await manifest();
    const record = {
      ...input,
      id: "123e4567-e89b-42d3-a456-426614174000",
      manifestHash: "a".repeat(64), manifestByteSize: 256,
      publisher: { id: "author-1", name: "테스트 작가", avatar: null },
      createdAt: "2026-07-27T01:00:00.000Z", updatedAt: "2026-08-01T01:00:00.000Z",
      isOwner: false, access: "free" as const,
    };
    wishlist.error = "이 브라우저에서 찜 목록을 저장하지 못했습니다.";
    const preview = vi.fn();
    render(<MemoryRouter><MarketResourceCard record={record} onQuickPreview={preview} /></MemoryRouter>);
    const previews = screen.getAllByRole("button", { name: `${record.name} 미리보기` });
    expect(previews).toHaveLength(1);
    fireEvent.click(previews[0]); expect(preview).toHaveBeenCalledTimes(1); expect(preview).toHaveBeenCalledWith(record);
    fireEvent.click(screen.getByRole("button", { name: `${record.name} 찜하기` }));
    expect(wishlist.toggle).toHaveBeenCalledTimes(1); expect(wishlist.toggle).toHaveBeenCalledWith(record);
    expect(screen.getByRole("alert").textContent).toBe(wishlist.error);
    expect(screen.getByRole("link", { name: `${record.name} 상세 보기` }).getAttribute("href"))
      .toBe(`/market/resource/${record.id}`);
    expect(screen.queryByRole("link", { name: `${record.name} 자세히 보기` })).toBeNull();
  });

  it("행 카드의 단일 미리보기는 원본을 전달하고 이용 조건으로 직접 이어진다", async () => {
    const record = await resourceRecord();
    const preview = vi.fn();
    wishlist.error = "이 브라우저에서 찜 목록을 저장하지 못했습니다.";
    const { container } = render(<MemoryRouter><MarketResourceCard record={record} presentation="row" onQuickPreview={preview} /></MemoryRouter>);
    expect(container.querySelector("article")?.classList.contains("market-resource-card--row")).toBe(true);
    expect(container.querySelector(".market-resource-card__cover")).not.toBeNull();
    expect(screen.getByRole("heading", { name: record.name }).textContent).toBe(record.name);
    expect(container.querySelector('[data-market-price="free"]')?.textContent).toBe("무료");
    expect(container.querySelector('[data-market-license-badge="true"]')?.textContent).toBe("CC BY 4.0");
    expect(screen.getByText("출처 표기 필요")).toBeTruthy();
    const previewButton = screen.getByRole("button", { name: `${record.name} 미리보기` });
    expect(screen.getAllByRole("button", { name: `${record.name} 미리보기` })).toHaveLength(1);
    fireEvent.click(previewButton);
    expect(preview).toHaveBeenCalledTimes(1);
    expect(preview).toHaveBeenCalledWith(record);
    const terms = screen.getByRole("link", { name: `${record.name} 이용 조건` });
    expect(terms.getAttribute("href")).toBe(`/market/resource/${record.id}#market-trust-guarantee-heading`);
    // 클래스 계약이며 실제 48px 경계·가림은 새 번들 브라우저에서 별도로 검증한다.
    expect(previewButton.classList.contains("min-h-12")).toBe(true);
    expect(terms.classList.contains("min-h-12")).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe(wishlist.error);
    expect(screen.getByRole("link", { name: `${record.name} 상세 보기` }).getAttribute("href")).toBe(`/market/resource/${record.id}`);
  });

  it("운영 설정을 기다리는 동안 가격을 추측하지 않고 개별 공개 가격이 있으면 바로 읽는다", async () => {
    commerce.loading = true;
    const record = await resourceRecord();
    const { container, rerender } = render(<MemoryRouter><MarketResourceCard record={record} /></MemoryRouter>);
    expect(container.querySelector('[data-market-price="pending"]')?.textContent).toBe("가격 확인 중");
    expect(container.querySelector('[data-market-price="free"]')).toBeNull();
    rerender(<MemoryRouter><MarketResourceCard record={{ ...record, catalog: { priceKrw: 3000 } }} /></MemoryRouter>);
    expect(container.querySelector('[data-market-price="paid"]')?.textContent).toBe("3,000원");
  });

  it.each([
    ["cc0-1.0", "CC0 1.0", "공개 이용"],
    ["cc-by-4.0", "CC BY 4.0", "출처 표기 필요"],
    ["cc-by-nc-4.0", "CC BY-NC 4.0", "비상업 · 출처 표기 필요"],
    ["toonspectrum-standard", "ToonStudio 표준 사용권", "리소스 재배포 불가"],
    ["toonstudio-standard", "ToonStudio 표준 사용권", "리소스 재배포 불가"],
  ] as const)("행 카드가 %s의 실제 사용권과 짧은 제한을 보존한다", async (license, label, condition) => {
    const record = { ...await resourceRecord(), license };
    const { container } = render(<MemoryRouter><MarketResourceCard record={record} presentation="row" /></MemoryRouter>);
    expect(container.querySelector('[data-market-license-badge="true"]')?.textContent).toBe(label);
    expect(screen.getByText(condition)).toBeTruthy();
    expect(screen.getByRole("link", { name: `${record.name} 이용 조건` }).getAttribute("href")).toBe(`/market/resource/${record.id}#market-trust-guarantee-heading`);
    expect(screen.queryByRole("button", { name: `${record.name} 미리보기` })).toBeNull();
    expect(container.textContent).not.toContain("Rights BOM");
  });

  it.each(["card", "row"] as const)("%s가 목록의 상품 가격을 우선하고 표준 가격 캡션을 붙이지 않는다", async (presentation) => {
    const record = { ...await resourceRecord(), catalog: { priceKrw: 1200 } };
    commerce.isPaidMode = true;
    commerce.defaultPriceKrw = 4900;
    const { container } = render(<MemoryRouter><MarketResourceCard record={record} presentation={presentation} /></MemoryRouter>);
    expect(container.querySelector('[data-market-price="paid"]')?.textContent).toBe("1,200원");
    expect(screen.queryByText("표준 가격")).toBeNull();
    expect(container.querySelector("[data-market-review-count]")).toBeNull();
  });

  it.each(["card", "row"] as const)("%s가 유료 운영 중에도 목록에서 확인한 무료 상품을 표시한다", async (presentation) => {
    const record = { ...await resourceRecord(), catalog: { priceKrw: 0 } };
    commerce.isPaidMode = true;
    commerce.defaultPriceKrw = 4900;
    const { container } = render(<MemoryRouter><MarketResourceCard record={record} presentation={presentation} /></MemoryRouter>);
    expect(container.querySelector('[data-market-price="free"]')?.textContent).toBe("무료");
    expect(screen.queryByText("표준 가격")).toBeNull();
  });

  it.each(["card", "row"] as const)("%s가 제공된 공개 리뷰 수만 표시하고 0개도 보존한다", async (presentation) => {
    const record = { ...await resourceRecord(), catalog: { reviewCount: 1234 } };
    commerce.isPaidMode = true;
    commerce.defaultPriceKrw = 4900;
    const { container, rerender } = render(<MemoryRouter><MarketResourceCard record={record} presentation={presentation} /></MemoryRouter>);
    expect(screen.getByText("공개 리뷰 1,234개")).toBeTruthy();
    expect(container.querySelector('[data-market-review-count="1234"]')).not.toBeNull();
    expect(container.querySelector('[data-market-price="paid"]')?.textContent).toBe("4,900원표준 가격");

    rerender(<MemoryRouter><MarketResourceCard record={{ ...record, catalog: { reviewCount: 0 } }} presentation={presentation} /></MemoryRouter>);
    expect(screen.getByText("공개 리뷰 0개")).toBeTruthy();
    expect(container.querySelector('[data-market-review-count="0"]')).not.toBeNull();
  });

  it.each(["card", "row"] as const)("%s가 상품 정보가 없으면 기존 표준 가격과 미확정 가격을 구분한다", async (presentation) => {
    const record = await resourceRecord();
    commerce.isPaidMode = true;
    commerce.defaultPriceKrw = 1500;
    const { container, rerender } = render(<MemoryRouter><MarketResourceCard record={record} presentation={presentation} /></MemoryRouter>);
    expect(container.querySelector('[data-market-price="paid"]')?.textContent).toBe("1,500원표준 가격");
    expect(container.querySelector("[data-market-review-count]")).toBeNull();
    commerce.defaultPriceKrw = null;
    rerender(<MemoryRouter><MarketResourceCard record={record} presentation={presentation} /></MemoryRouter>);
    expect(container.querySelector('[data-market-price="paid-unknown"]')?.textContent).toBe("유료");
    expect(container.querySelector('[data-market-price="free"]')).toBeNull();
  });

  it.each(["card", "row"] as const)("%s가 공개 리뷰 도움 반응의 합계와 0개를 표시한다", async (presentation) => {
    const record = { ...await resourceRecord(), catalog: { helpfulCount: 1234 } };
    const { container, rerender } = render(<MemoryRouter><MarketResourceCard record={record} presentation={presentation} /></MemoryRouter>);
    expect(screen.getByText("리뷰 도움 반응 1,234개")).toBeTruthy();
    expect(container.querySelector('[data-market-helpful-count="1234"]')).not.toBeNull();
    expect(container.querySelector("[data-market-review-count]")).toBeNull();

    rerender(<MemoryRouter><MarketResourceCard record={{ ...record, catalog: { helpfulCount: 0 } }} presentation={presentation} /></MemoryRouter>);
    expect(screen.getByText("리뷰 도움 반응 0개")).toBeTruthy();

    rerender(<MemoryRouter><MarketResourceCard record={{ ...record, catalog: {} }} presentation={presentation} /></MemoryRouter>);
    expect(container.querySelector("[data-market-helpful-count]")).toBeNull();
  });

  it.each(["card", "row"] as const)("%s에서 이미 보유한 소재에는 보관됨 배지를 표시한다", async (presentation) => {
    const record = await resourceRecord();
    library.acquired = false;
    const { container, rerender } = render(<MemoryRouter><MarketResourceCard record={record} presentation={presentation} /></MemoryRouter>);
    expect(container.querySelector('[data-market-acquired-badge="true"]')).toBeNull();

    library.acquired = true;
    rerender(<MemoryRouter><MarketResourceCard record={record} presentation={presentation} /></MemoryRouter>);
    const badge = container.querySelector('[data-market-acquired-badge="true"]');
    expect(badge?.textContent).toBe("보관됨");
  });

  it("그리드 카드의 사용권 표식은 12px(text-xs) 단일 행 필과 인라인 스타일 없는 44px 링크 클래스를 사용하고 보이는 라이선스 텍스트를 접근성 이름에 포함한다", async () => {
    const record = { ...await resourceRecord(), license: "toonstudio-standard" as const };
    const { container } = render(<MemoryRouter><MarketResourceCard record={record} /></MemoryRouter>);
    const termsLink = screen.getByRole("link", {
      name: `${record.name} ToonStudio 표준 사용권 이용 조건`,
    });
    expect(termsLink.className).toContain("market-card__mark--terms");
    expect(termsLink.getAttribute("style")).toBeNull();
    const pill = container.querySelector(".market-card__terms-pill");
    expect(pill?.className).toContain("text-xs");
    expect(pill?.className).not.toContain("text-[11px]");
    const visibleLicense = container.querySelector(".market-card__license-label")?.textContent ?? "";
    expect(visibleLicense).toBe("ToonStudio 표준 사용권");
    // WCAG 2.1 Level A SC 2.5.3 (Label in Name): 보이는 텍스트가 aria-label에 그대로 포함되어야 한다.
    expect(termsLink.getAttribute("aria-label")).toContain(visibleLicense);
  });
});
