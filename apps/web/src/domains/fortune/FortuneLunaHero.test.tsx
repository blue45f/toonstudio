// @vitest-environment jsdom
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { FortuneLunaHero } from "./FortuneLunaHero";
import { useFortuneTodayCards } from "./use-fortune-today-cards";
import { useFortuneStore } from "./fortune-store";
import { drawFortuneTodayCards } from "./fortune-today-cards";
import { fortuneKstDate } from "@toonstudio/contracts/fortune";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="pathname">{location.pathname}</output>;
}

/** 관측소 머리의 더보기와 같은 묶음으로 띄운다. */
function LandingHero({ onSaveTodayCards }: { onSaveTodayCards: (text: string) => void }) {
  const { cards, actions } = useFortuneTodayCards(onSaveTodayCards);
  return (
    <>
      <MoreMenu label="더보기" items={actions} />
      <FortuneLunaHero cards={cards} />
    </>
  );
}

function HeroHarness({ onSaveTodayCards = () => undefined }: { onSaveTodayCards?: (text: string) => void }) {
  return (
    <MemoryRouter initialEntries={["/fortune"]}>
      <Routes>
        <Route path="/fortune" element={<LandingHero onSaveTodayCards={onSaveTodayCards} />} />
        <Route path="/fortune/:tab" element={<p>도구 화면</p>} />
      </Routes>
      <LocationProbe />
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  useFortuneStore.setState({ birthDate: "", birthTime: "", gender: "none", partnerBirthDate: "", partnerBirthTime: "" });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("FortuneLunaHero", () => {
  it("루나 패널과 오늘의 카드 4장을 첫 화면 구도로 렌더링한다", () => {
    render(<HeroHarness />);
    expect(screen.getByRole("heading", { name: "루나 · 오늘의 운세" })).not.toBeNull();
    expect([...screen.getByRole("combobox", { name: "운세 종류" }).querySelectorAll("option")].map((option) => option.textContent))
      .toEqual(["사주", "별자리", "타로", "궁합"]);
    expect(screen.getByRole("heading", { name: "오늘의 카드" })).not.toBeNull();
    const expected = drawFortuneTodayCards(fortuneKstDate());
    const deck = screen.getByRole("button", { name: /^오늘의 카드 .*타로 열기$/ });
    expect(expected).toHaveLength(4);
    expect(deck.children).toHaveLength(4);
    expected.forEach((card, index) => {
      expect(deck.getAttribute("aria-label")).toContain(card.name);
      expect(deck.children[index].textContent).toContain(card.name);
    });
    expect(screen.getByText(/이 기기에만 저장돼요/)).not.toBeNull();
  });

  it("기본 종류는 사주이고, 생년월일을 기기 전용 프로필에 실어 도구로 이동한다", () => {
    render(<HeroHarness />);
    expect((screen.getByRole("combobox", { name: "운세 종류" }) as HTMLSelectElement).value).toBe("saju");
    fireEvent.change(screen.getByLabelText("생년월일"), { target: { value: "1995-04-12" } });
    fireEvent.click(screen.getByRole("button", { name: /오늘의 운세 보기/ }));
    expect(screen.getByTestId("pathname").textContent).toBe("/fortune/saju");
    expect(useFortuneStore.getState().birthDate).toBe("1995-04-12");
  });

  it("종류를 바꾸면 이동할 도구도 바뀐다", () => {
    render(<HeroHarness />);
    const mode = screen.getByRole("combobox", { name: "운세 종류" }) as HTMLSelectElement;
    fireEvent.change(mode, { target: { value: "zodiac" } });
    expect(mode.selectedOptions[0].textContent).toBe("별자리");
    fireEvent.click(screen.getByRole("button", { name: /오늘의 운세 보기/ }));
    expect(screen.getByTestId("pathname").textContent).toBe("/fortune/zodiac");
  });

  it("오늘의 카드를 누르면 타로 리딩으로 이동한다", () => {
    render(<HeroHarness />);
    fireEvent.click(screen.getByRole("button", { name: /^오늘의 카드 .*타로 열기$/ }));
    expect(screen.getByTestId("pathname").textContent).toBe("/fortune/tarot");
  });

  it("결과 저장은 오늘의 카드 요약을 콜백으로 넘긴다", () => {
    const onSaveTodayCards = vi.fn();
    render(<HeroHarness onSaveTodayCards={onSaveTodayCards} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "카드 저장" }));
    expect(onSaveTodayCards).toHaveBeenCalledTimes(1);
    const text = onSaveTodayCards.mock.calls[0][0] as string;
    expect(text).toContain("오늘의 카드");
    drawFortuneTodayCards(fortuneKstDate()).forEach((card) => expect(text).toContain(card.name));
  });

  it("저장된 생년월일이 있으면 입력 초기값으로 채운다", () => {
    useFortuneStore.setState({ birthDate: "1990-01-02" });
    render(<HeroHarness />);
    expect((screen.getByLabelText("생년월일") as HTMLInputElement).value).toBe("1990-01-02");
  });
});
