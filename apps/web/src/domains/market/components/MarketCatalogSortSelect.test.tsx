// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MarketCatalogSortSelect } from "./MarketCatalogSortSelect";

afterEach(cleanup);

describe("마켓 서버 정렬 선택", () => {
  it.each([
    ["priceAsc", "낮은 가격순"],
    ["priceDesc", "높은 가격순"],
    ["reviewCount", "공개 리뷰 많은순"],
    ["helpfulCount", "리뷰 도움 반응순"],
  ] as const)("검색어 없이도 %s 선택을 공통 계약 값으로 전달한다", (sort, label) => {
    const onChange = vi.fn();
    render(<MarketCatalogSortSelect sort="newest" hasSearch={false} onChange={onChange} />);
    const select = screen.getByRole<HTMLSelectElement>("combobox", { name: "정렬 기준" });
    expect(within(select).getByRole<HTMLOptionElement>("option", { name: label }).disabled).toBe(false);
    expect(within(select).getByRole<HTMLOptionElement>("option", { name: "관련도순" }).disabled).toBe(true);
    fireEvent.change(select, { target: { value: sort } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(sort);
  });
});
