// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioWebtoonPosePresetGrid } from "./StudioWebtoonPosePresetGrid";
import { ADVANCED_WEBTOON_POSES } from "./studio-3d-advanced-poses-library";
import { silhouetteRaisesHandToFace } from "./studio-webtoon-pose-silhouette.test-fixture";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("StudioWebtoonPosePresetGrid (Shaper식 클릭 적용 UX)", () => {
  it(
    "기본적으로 전체 프리셋 카드를 보여준다",
    () => {
    render(<StudioWebtoonPosePresetGrid onApplyPreset={() => {}} />);
    expect(
      screen.getByRole("heading", { name: "웹툰 포즈 프리셋" }),
    ).toBeTruthy();
    for (const preset of ADVANCED_WEBTOON_POSES) {
      expect(
        screen.getByRole("button", { name: `${preset.name} 포즈 적용` }),
      ).toBeTruthy();
    }
    // 느린 CI/샌드박스에서 첫 렌더가 5초를 넘길 수 있어 타임아웃을 명시한다.
    },
    15000,
  );

  it("손을 얼굴 높이로 드는 포즈는 카드 그림에서도 손이 얼굴 높이에 있다", () => {
    render(<StudioWebtoonPosePresetGrid onApplyPreset={() => {}} />);
    for (const name of ["스마트폰 통화하며 걷기", "경악하며 뒷걸음질"]) {
      expect(silhouetteRaisesHandToFace(screen.getByRole("img", { name: `${name} 포즈 실루엣` })), name).toBe(true);
    }
    expect(silhouetteRaisesHandToFace(screen.getByRole("img", { name: "주머니 손 넣고 대기 포즈 실루엣" }))).toBe(false);
  });

  it("카드 클릭 한 번으로 포즈가 적용되고 최근 사용에 기록된다", () => {
    const onApplyPreset = vi.fn();
    render(<StudioWebtoonPosePresetGrid onApplyPreset={onApplyPreset} />);

    fireEvent.click(
      screen.getByRole("button", { name: "히어로 3점 착지 (Superhero Landing) 포즈 적용" }),
    );
    expect(onApplyPreset).toHaveBeenCalledTimes(1);
    expect(onApplyPreset).toHaveBeenCalledWith("action-hero-landing");

    expect(screen.getByRole("region", { name: "최근 사용한 포즈" })).toBeTruthy();
  });

  it("카테고리 필터로 그리드가 좁혀진다", () => {
    render(<StudioWebtoonPosePresetGrid onApplyPreset={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "액션" }));
    expect(
      screen.getByRole("button", { name: "히어로 3점 착지 (Superhero Landing) 포즈 적용" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "머그잔 마시기 (Coffee Sip) 포즈 적용" }),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "일상" }));
    expect(
      screen.getByRole("button", { name: "머그잔 마시기 (Coffee Sip) 포즈 적용" }),
    ).toBeTruthy();
  });

  it("검색어로 포즈를 찾을 수 있다", () => {
    render(<StudioWebtoonPosePresetGrid onApplyPreset={() => {}} />);

    fireEvent.change(screen.getByRole("textbox", { name: "포즈 프리셋 검색" }), {
      target: { value: "포옹" },
    });
    expect(
      screen.getByRole("button", { name: "로맨스 포옹 (Romantic Embrace) 포즈 적용" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "히어로 3점 착지 (Superhero Landing) 포즈 적용" }),
    ).toBeNull();
  });

  it("핀 버튼으로 즐겨찾기를 고정하고 localStorage에 유지된다", () => {
    const { unmount } = render(<StudioWebtoonPosePresetGrid onApplyPreset={() => {}} />);

    fireEvent.click(
      screen.getByRole("button", { name: "머그잔 마시기 즐겨찾기 고정" }),
    );
    expect(screen.getByRole("region", { name: "즐겨찾기 포즈" })).toBeTruthy();
    const stored = window.localStorage.getItem(
      "toonstudio.webtoon-pose-preset.favorites.v1",
    );
    expect(stored).toContain("daily-coffee-sip");

    unmount();
    render(<StudioWebtoonPosePresetGrid onApplyPreset={() => {}} />);
    // 다시 마운트해도 즐겨찾기가 복원된다.
    expect(screen.getByRole("region", { name: "즐겨찾기 포즈" })).toBeTruthy();
  });

  it("조건에 맞는 포즈가 없으면 빈 상태를 보여준다", () => {
    render(<StudioWebtoonPosePresetGrid onApplyPreset={() => {}} />);
    fireEvent.change(screen.getByRole("textbox", { name: "포즈 프리셋 검색" }), {
      target: { value: "존재하지않는검색어" },
    });
    expect(screen.getByText("조건에 맞는 포즈가 없어요. 필터나 검색어를 바꿔 보세요.")).toBeTruthy();
  });

  it("한 줄 목적 설명을 한국어로만 보여준다 (영문 병기 없음, B-09)", () => {
    const { container } = render(<StudioWebtoonPosePresetGrid onApplyPreset={() => {}} />);
    expect(
      screen.getByText("포즈 카드를 클릭하면 3D 캐릭터에 바로 적용돼요."),
    ).toBeTruthy();
    expect(screen.queryByText(/Click a pose card/)).toBeNull();
    expect(container.querySelector('[lang="en"]')).toBeNull();
  });

  it("검색어는 통합 포즈 라이브러리와 같은 기준을 따른다 (B-10)", () => {
    render(<StudioWebtoonPosePresetGrid onApplyPreset={() => {}} />);
    const search = screen.getByRole("textbox", { name: "포즈 프리셋 검색" });

    // 한 글자 '검'은 칼 포즈만 찾는다(검지 같은 접두 오탐 없음).
    fireEvent.change(search, { target: { value: "검" } });
    const swordCards = screen
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label") ?? "")
      .filter((label) => label.endsWith("포즈 적용"));
    expect(swordCards).toEqual([
      "일도양단 발도세 (Sword Draw Slash) 포즈 적용",
      "기사의 맹세 (Knight Oath) 포즈 적용",
    ]);

    // 동의어: '칼'로도 같은 포즈를 찾는다.
    fireEvent.change(search, { target: { value: "칼" } });
    expect(
      screen.getByRole("button", { name: "일도양단 발도세 (Sword Draw Slash) 포즈 적용" }),
    ).toBeTruthy();

    // 웹툰 프리셋에는 주먹 포즈가 없으므로 빈 상태가 정확하다.
    fireEvent.change(search, { target: { value: "주먹" } });
    expect(screen.getByText("조건에 맞는 포즈가 없어요. 필터나 검색어를 바꿔 보세요.")).toBeTruthy();
  });

  it("좁은 화면에서는 2열 그리드로 카드가 좁아지지 않는다", () => {
    const { container } = render(<StudioWebtoonPosePresetGrid onApplyPreset={() => {}} />);
    const grid = container.querySelector('[aria-label="포즈 프리셋"]');
    expect(grid?.className).toContain("grid-cols-2");
    expect(grid?.className).toContain("min-[420px]:grid-cols-3");
  });
});
