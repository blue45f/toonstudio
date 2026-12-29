// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MotionWebtoonPlayer } from "./MotionWebtoonPlayer";
import type { MotionEpisode } from "./motion-webtoon-model";

function makeEpisode(): MotionEpisode {
  return {
    id: "ep-1",
    titleKo: "테스트 회차",
    titleEn: "Test episode",
    characters: [{ id: "char-1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }],
    cuts: [
      {
        id: "cut-1",
        imageUrl: "https://example.com/1.png",
        altKo: "컷 1",
        altEn: "Cut 1",
        direction: { cameraMove: "zoom-in", durationSeconds: 6, intensity: 0.5 },
        transitionIn: "fade",
        bgm: { sceneMood: "battle", crossfadeSeconds: 2 },
        dialogues: [{ id: "dlg-1", text: "가자!", characterId: "char-1", startOffsetSeconds: 1 }],
      },
      {
        id: "cut-2",
        imageUrl: "https://example.com/2.png",
        altKo: "컷 2",
        altEn: "Cut 2",
        direction: { cameraMove: "static", durationSeconds: 4, intensity: 0.5 },
        transitionIn: "cut",
        bgm: { sceneMood: "daily", crossfadeSeconds: 2 },
        dialogues: [],
      },
    ],
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("MotionWebtoonPlayer", () => {
  it("빈 회차에서는 빈 상태 안내를 보여준다", () => {
    const empty: MotionEpisode = { ...makeEpisode(), cuts: [] };
    render(<MotionWebtoonPlayer episode={empty} />);
    expect(screen.queryByText("컷을 추가해 모션 웹툰을 만들어 보세요.")).toBeTruthy();
  });

  it("재생 전 원고 그림은 정지해 있고 그 위에 재생 버튼을 표시한다", () => {
    render(<MotionWebtoonPlayer episode={makeEpisode()} />);
    expect(screen.queryByText("테스트 회차")).toBeTruthy();
    expect(screen.getByRole("button", { name: "지금 재생하기" })).toBeTruthy();
    expect(screen.getByTestId("mw-player-cutwrap").classList.contains("mw-cam-static")).toBe(true);
    expect(screen.getByTestId("mw-player-stage").querySelector("img")?.getAttribute("src")).toBe(makeEpisode().cuts[0]!.imageUrl);
    expect(screen.queryByText(/컷 2개/)).toBeTruthy();
  });

  it("재생 버튼 클릭 후에도 크래시 없이 렌더된다", () => {
    const { container } = render(<MotionWebtoonPlayer episode={makeEpisode()} />);
    const splashPlay = container.querySelector(".mw-play-big") as HTMLButtonElement;
    expect(splashPlay).toBeTruthy();
    fireEvent.click(splashPlay);
    expect(container.querySelector(".mw-stage")).toBeTruthy();
  });

  it("BGM·음성 토글과 공유 버튼이 노출된다", () => {
    const onBgm = vi.fn();
    const onVoice = vi.fn();
    render(
      <MotionWebtoonPlayer episode={makeEpisode()} onBgmEnabledChange={onBgm} onVoiceEnabledChange={onVoice} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /BGM 끄기/ }));
    expect(onBgm).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole("button", { name: /음성 끄기/ }));
    expect(onVoice).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("button", { name: "공유 링크 복사" })).toBeTruthy();
  });

  it("컷 번호를 누르면 그 컷이 선택된다", () => {
    render(<MotionWebtoonPlayer episode={makeEpisode()} />);
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    const numbers = screen.getAllByRole("button", { name: /컷 \d/ });
    expect(numbers).toHaveLength(2);
    fireEvent.click(numbers[1]!);
    expect(numbers[1]!.getAttribute("aria-current")).toBe("true");
  });

  it("긴 회차에서는 선택 메뉴 한 곳에서 마지막 컷까지 이동한다", () => {
    const base = makeEpisode();
    const cuts = Array.from({ length: 30 }, (_, index) => ({ ...base.cuts[0]!, id: String(index) }));
    render(<MotionWebtoonPlayer episode={{ ...base, cuts }} />);
    const jump = screen.getByRole("combobox", { name: "재생할 컷 선택" });
    expect(screen.getAllByRole("option")).toHaveLength(30);
    expect(screen.queryByRole("button", { name: "컷 30" })).toBeNull();
    fireEvent.change(jump, { target: { value: "29" } });
    expect(screen.getByRole("button", { name: "다음 컷" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "이전 컷" }).hasAttribute("disabled")).toBe(false);
  });

  it("reduced-motion에서는 카메라 애니메이션 클래스가 static이다", () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) =>
        ({
          matches: query === "(prefers-reduced-motion: reduce)",
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    });
    const { container } = render(<MotionWebtoonPlayer episode={makeEpisode()} />);
    const splashPlay = container.querySelector(".mw-play-big") as HTMLButtonElement;
    fireEvent.click(splashPlay);
    expect(container.querySelector(".mw-cam-static")).toBeTruthy();
  });
});
