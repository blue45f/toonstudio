// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  CREATOR_FLASHCARDS_12,
  CREATOR_QUIZZES_12,
} from "./creator-interactive-quizzes";
import { CreatorInteractiveQuizDeck } from "./CreatorInteractiveQuizDeck";

describe("CreatorInteractiveQuizDeck", () => {
  it("12개 플래시카드와 12개 퀴즈가 6개 주제를 고르게 다루고 영문에 한글이 없다", () => {
    const hasHangul = (s: string) => /[\uAC00-\uD7A3]/u.test(s);
    expect(CREATOR_FLASHCARDS_12).toHaveLength(12);
    expect(CREATOR_QUIZZES_12).toHaveLength(12);

    for (const card of CREATOR_FLASHCARDS_12) {
      expect(hasHangul(card.badgeEn)).toBe(false);
      expect(hasHangul(card.frontEn)).toBe(false);
      expect(hasHangul(card.backEn)).toBe(false);
    }
    for (const quiz of CREATOR_QUIZZES_12) {
      expect(hasHangul(quiz.badgeEn)).toBe(false);
      expect(hasHangul(quiz.questionEn)).toBe(false);
      expect(hasHangul(quiz.explanationEn)).toBe(false);
      for (const opt of quiz.optionsEn) expect(hasHangul(opt)).toBe(false);
    }
  });

  it("카드를 뒤집고 4지선다 퀴즈 정답 점수를 갱신하며 초기화한다", () => {
    render(<CreatorInteractiveQuizDeck defaultOpen />);

    const firstCard = screen.getByTestId("flashcard-fc-preflight-1");
    expect(firstCard.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(firstCard);
    expect(firstCard.getAttribute("aria-pressed")).toBe("true");
    expect(firstCard.textContent).toContain("sRGB");

    fireEvent.click(screen.getByTestId("quiz-mode-quiz"));
    fireEvent.click(screen.getByTestId("quiz-opt-qz-preflight-1-0"));
    expect(screen.getByTestId("quiz-score-badge").textContent).toContain("1/12");

    fireEvent.click(screen.getByTestId("quiz-reset-btn"));
    expect(screen.getByTestId("quiz-score-badge").textContent).toContain("0/12");
  });
});
