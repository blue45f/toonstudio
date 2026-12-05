// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { StoryLabFreshIdeasRemixer } from "./StoryLabFreshIdeasRemixer";
import { buildStoryLabFreshIdeasAngles } from "./story-lab-remix-angles";

describe("StoryLabFreshIdeasRemixer bilingual 5-lens narrative twists (AC-R2-05)", () => {
  it("generates 5 orthogonal Korean narrative angles using protagonist, desire, and world", () => {
    const koAngles = buildStoryLabFreshIdeasAngles(
      { protagonist: "유진", desire: "봉인된 기록소 복원", world: "태엽 성채" },
      "ko",
    );
    expect(koAngles).toHaveLength(5);
    expect(koAngles[0]?.obstacle).toContain("유진");
    expect(koAngles[0]?.obstacle).toContain("봉인된 기록소 복원");
    expect(koAngles[4]?.id).toBe("hidden-cost");
  });

  it("renders strictly Hangul-free English copy in en locale and emits empty-only / overwrite updates", () => {
    const enAngles = buildStoryLabFreshIdeasAngles(
      { protagonist: "Aria", desire: "restore the archive", world: "the clockwork citadel" },
      "en",
    );
    expect(enAngles).toHaveLength(5);
    for (const angle of enAngles) {
      expect(angle.labelEn).not.toMatch(/[가-힣]/);
      expect(angle.obstacle).not.toMatch(/[가-힣]/);
      expect(angle.stakes).not.toMatch(/[가-힣]/);
      expect(angle.turn).not.toMatch(/[가-힣]/);
      expect(angle.ending).not.toMatch(/[가-힣]/);
    }

    const onApply = vi.fn();
    const { container } = render(
      <StoryLabFreshIdeasRemixer
        story={{ protagonist: "Aria", desire: "restore the archive", world: "the clockwork citadel" }}
        locale="en"
        onApplyFields={onApply}
      />,
    );

    expect(container.textContent ?? "").not.toMatch(/[가-힣]/);

    fireEvent.click(screen.getByTestId("story-lab-remix-lens-05"));
    fireEvent.click(screen.getByTestId("story-lab-fresh-ideas-apply-btn"));
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({ obstacle: expect.stringContaining("Aria") }),
      "empty-only",
    );

    fireEvent.click(screen.getByTestId("story-lab-fresh-ideas-overwrite-btn"));
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({ ending: expect.stringContaining("Aria") }),
      "overwrite",
    );
  });
});
