// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { LearningRecordsPage } from "./LearningRecordsPage";

afterEach(cleanup);

describe("LearningRecordsPage", () => {
  it("renders the progress summary and an empty-state guide when no records exist", () => {
    window.localStorage.clear();
    render(
      <MemoryRouter initialEntries={["/learn/records"]}>
        <LearningRecordsPage />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "학습 기록" }),
    ).toBeTruthy();
    const stats = within(screen.getByRole("group", { name: "학습 지표 보기 필터" }));
    expect(stats.getAllByRole("button").map((button) => button.textContent)).toEqual(["0끝냄", "0하는 중", "0메모", "0북마크"]);
    expect(screen.getByText("아직 기록된 학습이 없어요")).toBeTruthy();
    expect(screen.getByRole("link", { name: "강좌 보기" }).getAttribute("href")).toBe("/learn");
  });
});
