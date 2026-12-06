// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PromotionPost } from "../../../../../packages/core/src/promotion";
import {
  buildPromotionBoardCsv,
  parsePromotionChannelParam,
  parsePromotionHookWindowParam,
} from "./promotion-board-csv";
import { PromotionBoardPage } from "./PromotionBoardPage";

import { useI18n } from "@/shared/lib/i18n";

const feedItems: PromotionPost[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    kind: "trailer",
    stage: "debut",
    genre: "판타지",
    title: "=수식방어 트레일러",
    seriesTitle: "+별빛 연대기",
    description: "첫 화 공개 기념 오피셜 트레일러와 작업 노트입니다.",
    readingUrl: "",
    videoUrl: "",
    cover: "",
    tags: ["신작", "예고편"],
    contentWarning: "",
    rightsConfirmed: true,
    author: { id: "creator-1", name: "@별빛작가" },
    createdAt: "2026-11-10T00:00:00.000Z",
    updatedAt: "2026-11-10T00:00:00.000Z",
    version: 1,
    hidden: false,
    archived: false,
    saved: false,
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    kind: "series",
    stage: "amateur",
    genre: "드라마",
    title: "비공개 보관 작품",
    seriesTitle: "숨김 시리즈",
    description: "보관된 게시물은 공개 CSV에 절대 포함되면 안 됩니다.",
    readingUrl: "",
    videoUrl: "",
    cover: "",
    tags: ["보관"],
    contentWarning: "",
    rightsConfirmed: true,
    author: { id: "creator-2", name: "작가2" },
    createdAt: "2026-11-11T00:00:00.000Z",
    updatedAt: "2026-11-11T00:00:00.000Z",
    version: 1,
    hidden: false,
    archived: true,
    saved: false,
  },
];

vi.mock("./use-promotion-feed", () => ({
  usePromotionFeed: () => ({
    page: { items: feedItems, hasMore: false, canModerate: false },
    loading: false,
    moreLoading: false,
    error: null,
    refresh: vi.fn(),
    loadMore: vi.fn(),
  }),
}));

function LocationProbe() {
  const loc = useLocation();
  return <output data-testid="promo-board-loc">{loc.pathname}{loc.search}</output>;
}

describe("PromotionBoardPage deep-link simulator sync & public feed CSV export", () => {
  beforeEach(() => {
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("parses channel and hook URL params with safe defaults", () => {
    expect(parsePromotionChannelParam("tapas-ink-earlybird")).toBe("tapas-ink-earlybird");
    expect(parsePromotionChannelParam("unknown")).toBe("canvas-first-ep-hook");
    expect(parsePromotionHookWindowParam("15sec-cliffhanger")).toBe("15sec-cliffhanger");
    expect(parsePromotionHookWindowParam(null)).toBe("3sec-thumb-stop");
  });

  it("builds UTF-8 BOM CSV with formula neutralization while excluding hidden/archived posts", () => {
    const csv = buildPromotionBoardCsv(
      feedItems,
      "tapas-ink-earlybird",
      "15sec-cliffhanger",
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'+별빛 연대기");
    expect(csv).toContain("'=수식방어 트레일러");
    expect(csv).toContain("'@별빛작가");
    expect(csv).not.toContain("숨김 시리즈");
  });

  it("restores ?channel & ?hook from URL, updates URL on toggle, and triggers 44px CSV export", () => {
    const createObjectURL = vi.fn(() => "blob:promo-board");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/community/promote?channel=tapas-ink-earlybird&hook=15sec-cliffhanger"]}>
        <PromotionBoardPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(
      screen.getByTestId("promotion-rea-channel-tapas-ink-earlybird").getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen.getByTestId("promotion-rea-hook-15sec-cliffhanger").getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.click(screen.getByTestId("promotion-rea-channel-pixiv-comic-pv-reel"));
    expect(screen.getByTestId("promo-board-loc").textContent).toContain(
      "channel=pixiv-comic-pv-reel",
    );

    const exportBtn = screen.getByTestId("promotion-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
