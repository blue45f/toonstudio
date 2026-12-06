// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildCharacterShaperSpecCsv,
  parseShaperLandingSectionParam,
} from "./character-shaper-landing-csv";
import { CharacterShaperLandingPage } from "./CharacterShaperLandingPage";

vi.mock("./character-shaper/landing/use-character-shaper-editor-entry", () => ({
  useCharacterShaperEditorEntry: () => ({
    editorOpen: false,
    webglBlocked: false,
    open: vi.fn(),
    close: vi.fn(),
  }),
}));

vi.mock("./character-shaper/landing/CharacterShaperLandingHero", () => ({
  CharacterShaperLandingHero: () => <div data-testid="mock-shaper-hero" />,
}));

vi.mock("./character-shaper/landing/CharacterShaperLandingSteps", () => ({
  CharacterShaperLandingSteps: () => <div data-testid="mock-shaper-steps" />,
}));

vi.mock("./character-shaper/landing/CharacterShaperLandingGuide", () => ({
  CharacterShaperLandingGuide: () => <div data-testid="mock-shaper-guide" />,
}));

vi.mock("./character-shaper/landing/CharacterShaperLandingFaq", () => ({
  CharacterShaperLandingFaq: () => <div data-testid="mock-shaper-faq" />,
}));

vi.mock("./character-shaper/landing/CharacterShaperLandingClosing", () => ({
  CharacterShaperLandingClosing: () => <div data-testid="mock-shaper-closing" />,
}));

vi.mock("@/shared/ui/vibrant-identity/VibrantPageIdentityBanner", () => ({
  VibrantPageIdentityBanner: () => null,
}));

const clipboardWrite = vi.fn(async (_text: string): Promise<void> => undefined);

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="shaper-location">{location.pathname}{location.search}</output>;
}

beforeEach(() => {
  clipboardWrite.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
    clipboard: { writeText: clipboardWrite },
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("3D 캐릭터 작업실 랜딩 섹션 딥링크 및 규격 CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지 처리가 적용된 3D 캐릭터 입출력 규격 CSV를 생성한다", () => {
    const csv = buildCharacterShaperSpecCsv([
      {
        stepOrder: 1,
        stageName: "=위험한 단계명",
        inputFormat: "@참조 이미지",
        outputFormat: "+레이어 PSD",
        layerCompatibility: "2D 캔버스 호환",
        recommendedUse: "주연 캐릭터 설계",
      },
    ]);

    expect(csv.startsWith("\uFEFF단계번호,작업단계,입력형식,출력형식,레이어호환,권장용도\r\n")).toBe(true);
    expect(csv).toContain("'=위험한 단계명");
    expect(csv).toContain("'@참조 이미지");
    expect(csv).toContain("'+레이어 PSD");

    expect(parseShaperLandingSectionParam("faq")).toBe("faq");
    expect(parseShaperLandingSectionParam(null, "#how-to")).toBe("guide");
    expect(parseShaperLandingSectionParam("invalid")).toBe("none");
  });

  it("section URL 쿼리로 FAQ 아코디언을 열고 작업실 링크 복사 및 규격표 CSV를 다운로드한다", async () => {
    const createUrl = vi.fn(() => "blob:shaper-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/studio/assets/characters/new?section=faq"]}>
        <CharacterShaperLandingPage />
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("character-shaper-faq-disclosure").hasAttribute("open")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "작업실 링크 복사" }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite.mock.calls[0]![0]).toContain("section=faq");
    expect(screen.getByRole("button", { name: "작업실 링크 복사됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "입출력 규격표 CSV" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-character-studio-spec.csv");
  });
});
