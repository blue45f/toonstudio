// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useImperativeHandle } from "react";
import type { Ref } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PRODUCT_TOUR } from "./product-tour-content";
import {
  buildProductTourChaptersCsv,
  filterProductTourChapters,
  parseProductTourVisualParam,
} from "./product-tour-csv";
import { ProductTourPage } from "./ProductTourPage";

const playback = vi.hoisted(() => ({ playFrom: vi.fn() }));

vi.mock("./ProductTourPlayer", () => ({
  ProductTourPlayer: ({ controllerRef }: { controllerRef?: Ref<{ playFrom: (seconds: number) => void }> }) => {
    useImperativeHandle(controllerRef, () => ({ playFrom: playback.playFrom }));
    return (
      <section id="product-tour-video">
        <div className="product-tour-player__screen" data-testid="product-tour-player" tabIndex={-1} />
      </section>
    );
  },
}));

vi.mock("./ProductTourAdditions", () => ({
  ProductTourAdditions: () => <div data-testid="product-tour-additions" />,
}));

vi.mock("./ProductTourMadeNote", () => ({
  ProductTourMadeNote: () => <div data-testid="product-tour-made-note" />,
}));

vi.mock("./ProductTourTechLinks", () => ({
  ProductTourTechLinks: () => null,
}));

vi.mock("@/shared/components/site-contextual-subnav", () => ({
  SiteContextualSubNav: () => null,
}));

vi.mock("@/shared/components/service-story-journey", () => ({
  ServiceStoryJourney: () => null,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useJsonLd: vi.fn(),
  useMetaDescription: vi.fn(),
  usePageSocialMeta: vi.fn(),
}));

describe("ProductTourPage ?visual= deep-link filter & chapters CSV export", () => {
  beforeEach(() => {
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("parses visual params, filters chapters, and escapes formula prefixes in CSV", () => {
    expect(parseProductTourVisualParam("capture")).toBe("capture");
    expect(parseProductTourVisualParam("invalid")).toBe("all");
    expect(filterProductTourChapters(PRODUCT_TOUR.chapters, "concept").length).toBeGreaterThan(0);

    const csv = buildProductTourChaptersCsv(
      [{ ...PRODUCT_TOUR.chapters[0]!, ko: "=개요 챕터" }],
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=개요 챕터");
  });

  it("restores ?visual=concept from URL, copies link, and triggers 44px CSV export", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    const createObjectURL = vi.fn(() => "blob:product-tour");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/product-tour?visual=concept"]}>
        <ProductTourPage />
      </MemoryRouter>,
    );

    const conceptChip = screen.getByTestId("product-tour-visual-concept");
    expect(conceptChip.getAttribute("aria-pressed")).toBe("true");
    expect(conceptChip.className).toContain("min-h-11");

    const openMoreItem = (name: string) => {
      fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
      return screen.getByRole("menuitem", { name });
    };
    fireEvent.click(openMoreItem("주소 복사"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("visual=concept");

    fireEvent.click(openMoreItem("챕터 목록 CSV"));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});

describe("ProductTourPage folded player", () => {
  const open = (entry: string) => render(
    <MemoryRouter initialEntries={[entry]}>
      <ProductTourPage />
    </MemoryRouter>,
  );

  beforeEach(() => {
    playback.playFrom.mockClear();
    Element.prototype.scrollIntoView = vi.fn();
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });
  afterEach(cleanup);

  it("opens the player inside the same click, plays the pressed scene, moves focus, and folds back", () => {
    open("/product-tour");
    expect(screen.queryByTestId("product-tour-player")).toBeNull();
    const scenes = screen.getByRole("list", { name: "제품 투어 챕터" });
    const links = [...scenes.querySelectorAll("a")];
    expect(links).toHaveLength(PRODUCT_TOUR.chapters.length);

    const third = PRODUCT_TOUR.chapters[2];
    expect(links[2]!.getAttribute("href")).toBe(`/product-tour?t=${third.start}#product-tour-video`);
    fireEvent.click(links[2]!);
    expect(playback.playFrom).toHaveBeenCalledTimes(1);
    expect(playback.playFrom.mock.calls[0]?.[0]).toBe(third.start);
    // 누른 입력이 재생기까지 가야 소리가 막히지 않는다.
    expect(playback.playFrom.mock.calls[0]?.[1]).toMatchObject({ type: "click" });
    expect(document.activeElement).toBe(screen.getByTestId("product-tour-player"));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    // 재생기 안에 같은 장면 목록이 있어 그림 목록은 물러난다.
    expect(screen.queryByRole("list", { name: "제품 투어 챕터" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "접기" }));
    expect(screen.queryByTestId("product-tour-player")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("link", { name: "재생" }));
  });

  it("plays from the head button and leaves new-tab clicks to the browser", () => {
    open("/product-tour");
    const play = screen.getByRole("link", { name: "재생" });
    fireEvent.click(play, { metaKey: true });
    expect(screen.queryByTestId("product-tour-player")).toBeNull();
    fireEvent.click(play);
    expect(playback.playFrom.mock.calls[0]?.[0]).toBe(0);
  });

  it.each(["/product-tour?t=228", "/product-tour?player=mp4", "/product-tour#product-tour-video"])("starts open for %s", (entry) => {
    open(entry);
    expect(screen.getByTestId("product-tour-player")).toBeTruthy();
    expect(playback.playFrom).not.toHaveBeenCalled();
  });
});
