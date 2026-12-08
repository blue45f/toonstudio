// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { ReviewControls } from "./review-controls";
import { parseReviewRating, parseReviewSort } from "./review-query";

afterEach(cleanup);

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderControls(entry = "/reviews") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <ReviewControls />
      <LocationProbe />
    </MemoryRouter>,
  );
}

describe("ReviewControls", () => {
  it("narrows unknown URL values to the defaults", () => {
    expect(parseReviewSort("likes")).toBe("likes");
    expect(parseReviewSort("toString")).toBe("recent");
    expect(parseReviewSort(null)).toBe("recent");
    expect(parseReviewRating("low")).toBe("low");
    expect(parseReviewRating("5")).toBe("all");
  });

  it("shows one sort choice and keeps optional filters behind a disclosure", () => {
    renderControls("/reviews?sort=high");
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getByRole("combobox", { name: "리뷰 정렬" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "별점 높은순", selected: true })).toBeTruthy();
    const disclosure = screen.getByText("필터·보기").closest("details");
    expect(disclosure?.open).toBe(false);
    if (!disclosure) throw new Error("필터 펼침이 필요합니다.");
    disclosure.open = true;
    fireEvent(disclosure, new Event("toggle"));
    const rating = screen.getByRole("group", { name: "평점 필터" });
    expect(within(rating).getByRole("button", { name: "전체 평점" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("opens the active URL filters and wraps complete controls on narrow screens", () => {
    renderControls("/reviews?rating=high&view=summary");
    expect(screen.getByText("필터·보기").closest("details")?.open).toBe(true);
    expect(screen.getByRole("button", { name: "고평점 4★+" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "반응 요약" }).getAttribute("aria-pressed")).toBe("true");
    for (const button of screen.getAllByRole("button")) {
      expect(button.className).toContain("whitespace-nowrap");
      expect(button.className).toContain("shrink-0");
      expect(button.className).toContain("min-h-11");
    }
    for (const name of ["평점 필터", "보기 방식"]) expect(screen.getByRole("group", { name }).className).toContain("flex-wrap");
  });

  it("updates the URL while keeping the other conditions", () => {
    renderControls("/reviews?rating=high");
    fireEvent.change(screen.getByRole("combobox", { name: "리뷰 정렬" }), { target: { value: "likes" } });
    expect(screen.getByTestId("location").textContent).toBe("/reviews?rating=high&sort=likes");

    const spoiler = screen.getByRole("button", { name: "스포일러 숨기기" });
    expect(spoiler.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(spoiler);
    expect(screen.getByTestId("location").textContent).toBe("/reviews?rating=high&sort=likes&spoiler=hide");
    expect(screen.getByRole("button", { name: "스포일러 숨기기" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.change(screen.getByRole("combobox", { name: "리뷰 정렬" }), { target: { value: "recent" } });
    expect(screen.getByTestId("location").textContent).toBe("/reviews?rating=high&spoiler=hide");
  });

  it("keeps the disclosure and focus when the last active filter is cleared", () => {
    renderControls("/reviews?rating=high");
    const allRatings = screen.getByRole("button", { name: "전체 평점" });
    allRatings.focus();
    fireEvent.click(allRatings);
    expect(screen.getByTestId("location").textContent).toBe("/reviews");
    expect(screen.getByText("필터·보기").closest("details")?.open).toBe(true);
    expect(document.activeElement).toBe(allRatings);
  });
});
