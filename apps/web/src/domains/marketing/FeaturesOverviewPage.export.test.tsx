// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildFeaturesOverviewCsv,
  filterFeatureCategories,
  parseFeaturesAreaParam,
} from "./features-overview-csv";
import { FEATURE_OVERVIEW_CATEGORIES } from "./features-overview-data";
import { FeaturesOverviewPage } from "./FeaturesOverviewPage";

const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
afterEach(() => {
  if (clipboardDescriptor) Object.defineProperty(navigator, "clipboard", clipboardDescriptor);
  else Reflect.deleteProperty(navigator, "clipboard");
  cleanup();
  vi.restoreAllMocks();
});

async function openMoreItem(name: string | RegExp) {
  const more = screen.getByRole("button", { name: "더보기" });
  fireEvent.pointerDown(more, { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(more);
  return screen.findByRole("menuitem", { name });
}

describe("FeaturesOverviewPage ?area & ?q deep-link filter + CSV export", () => {
  it("parses area params, filters categories, and escapes formulas in CSV", () => {
    const ids = FEATURE_OVERVIEW_CATEGORIES.map((c) => c.id);
    expect(parseFeaturesAreaParam(ids[0]!, ids)).toBe(ids[0]!);
    expect(parseFeaturesAreaParam("invalid", ids)).toBe("all");
    expect(filterFeatureCategories(FEATURE_OVERVIEW_CATEGORIES, ids[0]!, "", true)).toHaveLength(1);

    const csv = buildFeaturesOverviewCsv(
      [
        {
          ...FEATURE_OVERVIEW_CATEGORIES[0]!,
          items: [
            {
              ...FEATURE_OVERVIEW_CATEGORIES[0]!.items[0]!,
              name: { ko: "=드로잉 캔버스", en: "=Drawing Canvas" },
            },
          ],
        },
      ],
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=드로잉 캔버스");
  });

  it("검색어의 공백을 지키고 보이는 결과의 영역만 연결하며 원고 검수로 복귀한다", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined, writable: true });
    const { container } = render(<MemoryRouter initialEntries={["/features?tracking=abc"]}><FeaturesOverviewPage /></MemoryRouter>);
    const field = screen.getByTestId("features-overview-search-input") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "원고 " } });
    expect(field.value).toBe("원고 ");
    const jump = screen.queryByRole("navigation", { name: "영역 바로가기" });
    if (jump) for (const link of jump.querySelectorAll("a")) {
      expect(container.querySelector(link.hash)).toBeTruthy();
    }
    fireEvent.change(field, { target: { value: "원고 검수" } });
    expect(container.querySelector('a[href="/studio/publish"]')).toBeTruthy();
    fireEvent.click(await openMoreItem("검색 주소 복사"));
    const manual = await screen.findByRole("textbox", { name: /직접 복사/u }) as HTMLInputElement;
    const url = new URL(manual.value);
    expect(url.searchParams.get("q")).toBe("원고 검수");
    expect(url.searchParams.has("tracking")).toBe(false);
    fireEvent.change(field, { target: { value: "no-such-tool-1234" } });
    expect(screen.getByText(/일치하는 기능이 없어요/u)).toBeTruthy();
    const csvItem = await openMoreItem("검색 결과 CSV 받기");
    expect(csvItem.hasAttribute("disabled") || csvItem.getAttribute("aria-disabled") === "true" || csvItem.hasAttribute("data-disabled")).toBe(true);
    fireEvent.keyDown(csvItem, { key: "Escape" });
    expect(screen.queryByRole("navigation", { name: "영역 바로가기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "검색 초기화" }));
    expect(field.value).toBe("");
    expect(document.activeElement).toBe(field);
    expect(container.querySelector('a[href="/home"]')).toBeTruthy();
    expect(container.querySelector('a[href="/studio"]')).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "기능 영역 필터" }), { target: { value: "production" } });
    fireEvent.change(field, { target: { value: "제작 관리" } });
    expect(container.querySelector('a[href="/production"]')).toBeTruthy();
    expect(container.querySelector('a[href="/studio/publish"]')).toBeNull();
  });

  it("restores ?area & ?q from URL, copies link, and exports 44px CSV", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const createObjectURL = vi.fn(() => "blob:features-map");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const targetId = FEATURE_OVERVIEW_CATEGORIES[0]!.id;
    render(
      <MemoryRouter initialEntries={[`/features?area=${targetId}`]}>
        <FeaturesOverviewPage />
      </MemoryRouter>,
    );

    const area = screen.getByRole("combobox", { name: "기능 영역 필터" }) as HTMLSelectElement;
    expect(area.value).toBe(targetId);
    expect(area.className).toContain("min-h-11");
    expect(screen.queryByRole("navigation", { name: "영역 바로가기" })).toBeNull();

    fireEvent.click(await openMoreItem("검색 주소 복사"));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain(`area=${targetId}`);

    fireEvent.click(await openMoreItem("검색 결과 CSV 받기"));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
