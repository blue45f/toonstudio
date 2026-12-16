// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioCharacterIdentityAnchorPanel } from "./StudioCharacterIdentityAnchorPanel";
import { StudioCharacterIdentityAnchorSection } from "./StudioCharacterIdentityAnchorSection";
import { createIdentityAnchor } from "./character-identity-anchor";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const anchor = createIdentityAnchor({
  characterId: "seoa",
  name: "윤서아",
  handle: "seoa",
  outfitVersions: ["교복", "사복"],
  fixed: {
    hairStyle: "긴 생머리",
    hairColor: "흑청",
    eyes: "앰버 골드 눈동자",
    marks: ["왼쪽 눈썹 바깥쪽 흉터"],
    outfitCore: "네이비 블레이저",
    palette: [{ part: "리본", code: "#7A1F2B" }],
    build: "166cm",
  },
});

describe("StudioCharacterIdentityAnchorPanel", () => {
  it("고정 특징과 팔레트를 보여주고 가변 속성만 바꿔 지시문을 조립한다", () => {
    const onVariableChange = vi.fn();
    render(
      <StudioCharacterIdentityAnchorPanel anchor={anchor} onVariableChange={onVariableChange} />,
    );
    expect(screen.getByText(/고정 특징 7\/7/)).toBeTruthy();
    expect(screen.getAllByText(/왼쪽 눈썹 바깥쪽 흉터/).length).toBeGreaterThan(0);
    const prompt = screen.getByTestId("identity-anchor-prompt");
    expect(prompt.textContent).toContain("[고정 특징]");
    expect(prompt.textContent).not.toContain("[이번 컷]");

    fireEvent.click(screen.getByRole("button", { name: "뒷모습" }));
    fireEvent.click(screen.getByRole("button", { name: "사복" }));
    expect(prompt.textContent).toContain("뒷모습 각도");
    expect(prompt.textContent).toContain("의상: 사복");
    expect(prompt.textContent).toContain("왼쪽 눈썹 바깥쪽 흉터");
    expect(onVariableChange).toHaveBeenCalledTimes(2);
  });

  it("컷 설명 점검 결과를 보여준다", () => {
    render(<StudioCharacterIdentityAnchorPanel anchor={anchor} />);
    fireEvent.change(screen.getByLabelText("컷 설명 점검"), {
      target: { value: "금발 머리" },
    });
    expect(screen.getByText(/충돌 · 머리 색/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("컷 설명 점검"), {
      target: { value: "검은 머리, 왼쪽 눈썹 흉터 보임" },
    });
    expect(screen.getByText(/부딪히는 말이 없어요/)).toBeTruthy();
  });

  it("선택 버튼은 모바일 터치 높이 44px 이상이다", () => {
    render(<StudioCharacterIdentityAnchorPanel anchor={anchor} />);
    for (const button of screen.getAllByRole("button")) {
      expect(button.className).toContain("min-h-11");
    }
  });
});

describe("StudioCharacterIdentityAnchorSection", () => {
  it("이야기 바이블 카드에서 앵커를 만들어 붙인다", () => {
    render(
      <StudioCharacterIdentityAnchorSection
        character={{
          id: "char-1",
          name: "서하진",
          aliases: [],
          defaultCostumeId: "동복 교복",
          defaultAppearanceId: null,
        }}
        profile={null}
      />,
    );
    expect(screen.getByTestId("character-identity-anchor-panel")).toBeTruthy();
    expect(screen.getByText(/아직 비어 있는 칸/)).toBeTruthy();
    expect(screen.getByTestId("identity-anchor-prompt").textContent).toContain("동복 교복");
  });
});
