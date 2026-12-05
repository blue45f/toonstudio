// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { GuidedGenreStarterCards } from "./GuidedGenreStarterCards";

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(cleanup);

describe("GuidedGenreStarterCards 장르 프리셋 입체 도식 및 키보드 탐색", () => {
  it("4종 도메인 안료 스타터 카드와 판형 도식을 렌더링하고 방향키/Home/End 포커스 이동을 지원한다", () => {
    const { container } = render(
      <MemoryRouter>
        <GuidedGenreStarterCards />
      </MemoryRouter>,
    );

    const romance = screen.getByTestId("genre-starter-romance");
    const action = screen.getByTestId("genre-starter-action");
    const daily = screen.getByTestId("genre-starter-daily");
    const mystery = screen.getByTestId("genre-starter-mystery");

    expect(romance.getAttribute("data-starter-id")).toBe("romance");
    expect(action.getAttribute("data-starter-id")).toBe("action");
    expect(daily.getAttribute("data-starter-id")).toBe("daily");
    expect(mystery.getAttribute("data-starter-id")).toBe("mystery");

    expect(container.querySelectorAll("[data-genre-starter-diagram='vertical-webtoon']")).toHaveLength(2);
    expect(container.querySelector("[data-genre-starter-diagram='cuttoon']")).toBeTruthy();
    expect(container.querySelector("[data-genre-starter-diagram='page-comic']")).toBeTruthy();

    romance.focus();
    fireEvent.keyDown(romance, { key: "ArrowRight" });
    expect(document.activeElement).toBe(action);

    fireEvent.keyDown(action, { key: "End" });
    expect(document.activeElement).toBe(mystery);

    fireEvent.keyDown(mystery, { key: "Home" });
    expect(document.activeElement).toBe(romance);
  });
});
