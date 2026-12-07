// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";
import { buildThreeCutRemixBlueprint } from "@/shared/lib/title-to-three-cut-remix-bridge";

import { TitleDetailQuickDecisionRibbon } from "./TitleDetailQuickDecisionRibbon";

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
});

describe("TitleDetailQuickDecisionRibbon 키보드 접근성", () => {
  it("읽기 페이스 버튼 그룹에서 방향키와 Home/End로 선택 페이스와 포커스를 즉시 전환한다", () => {
    const sampleTitle = {
      slug: "submerged-library",
      genres: ["판타지", "미스터리"],
      status: "ongoing" as const,
      totalEpisodes: 42,
      availability: [],
    };
    const blueprint = buildThreeCutRemixBlueprint({
      slug: sampleTitle.slug,
      genres: sampleTitle.genres,
    });

    render(
      <MemoryRouter>
        <TitleDetailQuickDecisionRibbon
          title={sampleTitle}
          showAvailability={false}
          firstEpisodeHref="/read/submerged-library/1"
          remixBlueprint={blueprint}
        />
      </MemoryRouter>,
    );

    const commuteBtn = screen.getByTestId("title-pace-option-commute-10m");
    const bingeBtn = screen.getByTestId("title-pace-option-weekend-binge");

    commuteBtn.focus();
    fireEvent.keyDown(commuteBtn, { key: "ArrowRight" });
    expect(document.activeElement).toBe(bingeBtn);
    expect(bingeBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.keyDown(bingeBtn, { key: "Home" });
    expect(document.activeElement).toBe(commuteBtn);
    expect(commuteBtn.getAttribute("aria-pressed")).toBe("true");
  });
});
