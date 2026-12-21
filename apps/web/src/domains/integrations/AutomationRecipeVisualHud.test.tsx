// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { AutomationRecipeVisualHud } from "./AutomationRecipeVisualHud";

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("AutomationRecipeVisualHud", () => {
  it("레시피 실행 가능·사용 중·꺼짐 3단 분포 막대와 파이프라인 오디오 브리핑을 표시한다", () => {
    const recipes = [
      { id: "r-1", name: "검수 알림", trigger: "review.requested" as const, enabled: true, actions: [] },
      { id: "r-2", name: "공개 동기화", trigger: "episode.published" as const, enabled: true, actions: [] },
      { id: "r-3", name: "보관 백업", trigger: "episode.published" as const, enabled: false, actions: [] },
    ];
    const validations = {
      "r-1": { valid: true, executable: true, errors: [], warnings: [], recipeDigest: "d1", plan: [] },
    };

    const { container } = render(
      <AutomationRecipeVisualHud recipes={recipes} validations={validations} />,
    );

    expect(screen.getByTestId("automation-recipe-visual-hud")).toBeTruthy();
    expect(screen.getByText("레시피 파이프라인 3개")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 12'] rect")).toHaveLength(3);

    const btn = screen.getByTestId("automation-recipe-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 파이프라인 상태를 출력한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <AutomationRecipeVisualHud
        recipes={[{ id: "r-1", name: "Sync", trigger: "review.requested", enabled: true, actions: [] }]}
        validations={{}}
      />,
    );
    expect(screen.getByText("1 recipe pipelines")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
