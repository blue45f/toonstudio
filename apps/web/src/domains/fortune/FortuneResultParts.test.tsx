// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { calculateSaju, getCharacters } from "@toonstudio/contracts/fortune";

import { FortunePlaybackBar } from "./FortunePlaybackBar";
import { FortuneTodayResult } from "./FortuneTodayResult";

const tx = (source: string) => source;
const cast = getCharacters();
const step = (panel: number) => ({ panel, line: 0, text: `${panel + 1}컷`, characterId: null });

function bar(overrides: Record<string, unknown> = {}, characterId = "ara") {
  const calls = { toggle: vi.fn(), prev: vi.fn(), next: vi.fn(), stop: vi.fn(), setSpeed: vi.fn() };
  const selectedChar = cast.find((character) => character.id === characterId)!;
  render(
    <FortunePlaybackBar
      selectedChar={selectedChar}
      onTogglePlay={calls.toggle}
      tx={tx}
      playback={{
        supported: true, status: "idle", activeStep: 0, steps: [step(0), step(1)], speed: 1,
        setSpeed: calls.setSpeed, prev: calls.prev, next: calls.next, stop: calls.stop, ...overrides,
      }}
    />
  );
  return calls;
}

afterEach(cleanup);

describe("FortunePlaybackBar", () => {
  it("재생 단추 하나가 음성 안내를 설명으로 품는다", () => {
    const calls = bar();
    const play = screen.getByRole("button", { name: /웹툰 재생/ });
    expect(play.title).toContain("유나 보이스");
    fireEvent.click(play);
    expect(calls.toggle).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "이전 컷" }).hasAttribute("disabled")).toBe(true);
  });

  it("음성이 없는 캐릭터는 자막 재생이라고 알린다", () => {
    bar({}, "danwoo");
    expect(screen.getByRole("button", { name: /웹툰 재생/ }).title).toContain("자막으로 재생");
  });

  it("재생 중에는 몇 번째 컷인지 보여 주고 이전·다음·정지·속도가 움직인다", () => {
    const calls = bar({ status: "playing", activeStep: 1 });
    expect(screen.getByRole("button", { name: /일시정지/ }).textContent).toContain("2/2");
    fireEvent.click(screen.getByRole("button", { name: "이전 컷" }));
    fireEvent.click(screen.getByRole("button", { name: "다음 컷" }));
    fireEvent.click(screen.getByRole("button", { name: "정지" }));
    fireEvent.click(screen.getByRole("button", { name: "1.3×" }));
    expect(calls.prev).toHaveBeenCalledTimes(1);
    expect(calls.next).toHaveBeenCalledTimes(1);
    expect(calls.stop).toHaveBeenCalledTimes(1);
    expect(calls.setSpeed).toHaveBeenCalledWith(1.3);
    expect(screen.getByRole("button", { name: "1×" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("음성을 지원하지 않는 브라우저에는 단추 대신 까닭을 적는다", () => {
    bar({ supported: false });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/음성을 지원하지 않아요/)).toBeTruthy();
  });
});

describe("FortuneTodayResult", () => {
  it("점수 이름은 한 번만, 행운 네 가지와 네 갈래 운, 사주 이름표를 모두 보여 준다", () => {
    render(
      <FortuneTodayResult
        headline="무난하고 조심스러운 하루"
        actions={<button type="button">공유·저장</button>}
        tx={tx}
        result={{
          interpretation: "",
          recommendations: [],
          today: { score: 66, color: "황금색", direction: "남서쪽", time: "오후 07시 ~ 09시", luckyNumber: 0 },
          categories: { love: 64, money: 62, work: 78, health: 65 },
          luckyElement: "earth",
          saju: calculateSaju("1995-05-14"),
        }}
      />
    );
    expect(screen.getAllByText(/오늘의 (점수|지수)/)).toHaveLength(1);
    const lucky = screen.getByRole("list", { name: "오늘의 행운" });
    expect([...lucky.children].map((item) => item.textContent)).toEqual([
      "행운 색황금색", "행운 방향남서쪽", "행운 시간오후 7–9시", "0행운 숫자",
    ]);
    for (const [label, value] of [["애정운", "64"], ["금전운", "62"], ["직장운", "78"], ["건강운", "65"]]) {
      expect(screen.getByText(label).closest("li")?.textContent).toBe(`${label}${value}`);
    }
    expect(screen.getByText("토(土)")).toBeTruthy();
    expect(screen.getByText(/행운 색과 방향을 여기에 맞췄어요/).closest("details")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});
