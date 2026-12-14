// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PROMO_CARD_NEWS_VERIFIED_DRAFT } from "./promo-card-news-bridge";
import { PromoCardNewsBridge } from "./PromoCardNewsBridge";
import { emptyPromoProject, type PromoProject } from "./promo-model";
import { StudioPromoPage } from "./StudioPromoPage";

const copyTextMock = vi.hoisted(() => vi.fn(async (_text: string) => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

vi.mock("./promo-draft", async (original) => ({
  ...(await original<typeof import("./promo-draft")>()),
  usePromoDraft: () => ({ ready: true, status: "테스트 초안", dirty: false }),
}));
vi.mock("./PromoPreview", () => ({ PromoPreview: () => null }));
vi.mock("./PromoVoiceDirector", () => ({ PromoVoiceDirector: () => null }));

function makeSampleProject(): PromoProject {
  return {
    ...emptyPromoProject(),
    title: "푸른 창가의 노트",
    synopsis: "사라진 친구의 스케치북에서 시작된 다섯 번째 계절 이야기.",
    cta: "지금 첫 화 보러가기",
    ratio: "16:9",
    style: "romance",
    panels: [
      {
        id: "cut-1",
        src: "data:image/png;base64,aGVsbG8=",
        description: "햇살이 비치는 교실 창가",
        caption: "그날 네가 남긴 스케치북",
        motion: "push-in",
        fit: "cover",
        weight: 1,
      },
      {
        id: "cut-2",
        src: "data:image/png;base64,aGVsbG8=",
        description: "페이지 사이에서 떨어진 낡은 열쇠",
        caption: "열리지 않던 옥상 문의 비밀",
        motion: "pan-up",
        fit: "cover",
        weight: 1,
      },
    ],
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PromoCardNewsBridge", () => {
  it("renders 4-slide strip, atelier cover image with error fallback, ratio switching, verified Canva links, and JSON/brief export", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:card-news-json");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const onStatusMessage = vi.fn();

    render(
      <PromoCardNewsBridge
        project={makeSampleProject()}
        hookArchetype="worldview-lore-reveal"
        onStatusMessage={onStatusMessage}
      />,
    );

    const root = screen.getByTestId("promo-card-news-bridge");
    expect(within(root).getByTestId("card-news-slide-count").textContent).toContain("4장 구성");
    expect(within(root).getByTestId("card-news-dimensions").textContent).toContain("1080×1350");
    expect(within(root).getByTestId("card-news-usage-policy").textContent).toContain("무료·구독 포함만 요청");
    expect(root.textContent).toContain("외부 계정을 확인하거나 결제를 차단하지 않아요");
    expect(root.textContent).not.toMatch(/추가 결제 ₩0 차단|무료 슬롯 실생성/u);

    // 4-card strip renders all 4 roles
    const strip = within(root).getByTestId("card-news-preview-strip");
    expect(within(strip).getAllByRole("listitem")).toHaveLength(4);
    expect(within(strip).getByTestId("card-news-slide-1").textContent).toContain("1장 · 표지 훅");
    expect(within(strip).getByTestId("card-news-slide-2").textContent).toContain("2장 · 갈등·전환");
    expect(within(strip).getByTestId("card-news-slide-3").textContent).toContain("3장 · 인물 매력");
    expect(within(strip).getByTestId("card-news-slide-4").textContent).toContain("4장 · 연재 CTA");

    // Verified Canva draft banner with cover art and secure external links
    const draftCard = within(root).getByTestId("card-news-verified-draft");
    const coverImg = within(draftCard).getByRole("img");
    expect(coverImg.getAttribute("src")).toBe("/images/atelier-flow-launch-card.webp");
    expect(coverImg.getAttribute("width")).toBe("1280");
    expect(coverImg.getAttribute("height")).toBe("720");

    const editLink = within(draftCard).getByRole("link", { name: /Canva 초안 열기/u });
    expect(editLink.getAttribute("href")).toBe(PROMO_CARD_NEWS_VERIFIED_DRAFT.editUrl);
    expect(editLink.getAttribute("target")).toBe("_blank");
    expect(editLink.getAttribute("rel")).toBe("noopener noreferrer");
    expect(editLink.className).toContain("min-h-11");

    const viewLink = within(draftCard).getByRole("link", { name: /초안 미리보기/u });
    expect(viewLink.getAttribute("href")).toBe(PROMO_CARD_NEWS_VERIFIED_DRAFT.viewUrl);
    expect(viewLink.getAttribute("rel")).toBe("noopener noreferrer");

    // Ratio switch updates dimensions to 1080x1920
    const reelsBtn = within(root).getByTestId("card-news-preset-reels-shorts-9x16");
    fireEvent.click(reelsBtn);
    expect(reelsBtn.getAttribute("aria-pressed")).toBe("true");
    expect(within(root).getByTestId("card-news-dimensions").textContent).toContain("1080×1920");

    // Copy JSON payload
    fireEvent.click(within(root).getByRole("button", { name: /카드뉴스 JSON 복사/u }));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(1));
    const jsonCopied = String(copyTextMock.mock.calls[0]?.[0] ?? "");
    expect(jsonCopied).toContain("1920");
    expect(jsonCopied).toContain("DAHc-UHbDnc");
    expect(JSON.parse(jsonCopied)).toMatchObject({
      requestedSpendScope: "free-or-included", billingGuardEnforced: false,
      accountVerified: false, executionMode: "manual-handoff",
    });
    expect(jsonCopied).not.toContain("paidOverageBlocked");
    expect(within(root).getByRole("button", { name: /카드뉴스 JSON 복사됨/u })).toBeTruthy();
    expect(within(root).getByRole("status").textContent).toContain("무료·구독 포함 여부와 비용을 확인하세요");
    expect(within(root).getByRole("status").textContent).not.toContain("추가 결제(₩0)");

    // Copy Google Slides & Docs brief
    fireEvent.click(within(root).getByRole("button", { name: /Slides·Docs 카피 복사/u }));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(2));
    expect(String(copyTextMock.mock.calls[1]?.[0] ?? "")).toContain("GOOGLE SLIDES 4장 슬라이드 아웃라인");
    expect(String(copyTextMock.mock.calls[1]?.[0] ?? "")).toContain("결제 차단은 적용하지 않아요");
    expect(within(root).getByRole("button", { name: /Slides·Docs 카피 복사됨/u })).toBeTruthy();

    // Download JSON
    fireEvent.click(within(root).getByRole("button", { name: /카드뉴스 JSON 저장/u }));
    expect(createObjectUrlSpy).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();
    expect(onStatusMessage).toHaveBeenCalled();

    // Cover image onError hides broken img safely
    fireEvent.error(coverImg);
    expect(within(draftCard).queryByRole("img")).toBeNull();

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});

describe("StudioPromoPage card news bridge mounting", () => {
  it("renders PromoCardNewsBridge right below PromoGoogleFlowBridge inside StudioPromoPage", async () => {
    render(
      <MemoryRouter>
        <StudioPromoPage />
      </MemoryRouter>,
    );

    const flowBridge = await screen.findByTestId("promo-google-flow-bridge");
    const cardNewsBridge = await screen.findByTestId("promo-card-news-bridge");
    expect(flowBridge).toBeTruthy();
    expect(cardNewsBridge).toBeTruthy();
    expect(
      Boolean(flowBridge.compareDocumentPosition(cardNewsBridge) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
  });
});
