// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  freshIdeasIdeaBank,
  loadFreshIdeasBridgeEnvelope,
} from "@/domains/creator/public/fresh-ideas-bridges";

import { StoryLabFreshIdeasRemixer } from "./StoryLabFreshIdeasRemixer";
import { buildStoryLabFreshIdeasAngles } from "./story-lab-remix-angles";

const PENDING_SCRIPT_SEED_KEY = "toonstudio:pending-script-seed";

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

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

  it("stages 4-cut storyboard packet, publishes Spark handoff + Konva script seed, and saves to Idea Bank", async () => {
    const appendSpy = vi.spyOn(freshIdeasIdeaBank, "append").mockResolvedValue([
      {
        id: "rec-story-lab-1",
        savedAtIso: "2026-12-06T00:00:00.000Z",
        dateIso: "2026-12-06",
        sourceTitleAndUrl: "태엽 기록소 1화 (/story-lab)",
        lensId: "03-data-evidence-angle",
        headlineKo: "테스트 헤드라인",
        targetPersonaAndChannel: "웹툰 작가 · story-lab-4cut",
        effortTagKo: "35분 리서치·지표",
        draftStatus: "Drafted",
      },
    ]);

    render(
      <StoryLabFreshIdeasRemixer
        story={{
          title: "태엽 기록소 1화",
          protagonist: "유진",
          desire: "봉인된 기록소 복원",
          world: "태엽 성채",
        }}
        locale="ko"
        onApplyFields={vi.fn()}
      />,
    );

    const cut4Btn = screen.getByTestId("story-lab-cut-count-4");
    const openBtn = screen.getByTestId("story-lab-open-studio-packet-btn");
    expect(cut4Btn.className).toContain("min-h-11");
    expect(openBtn.className).toContain("min-h-11");
    expect(openBtn.textContent).toContain("3·4컷 콘티 패킷으로 스튜디오 열기");

    fireEvent.click(screen.getByTestId("story-lab-remix-lens-03"));
    fireEvent.click(cut4Btn);
    fireEvent.click(openBtn);

    const status = await screen.findByTestId("story-lab-studio-handoff-status");
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent).toContain("4컷");
    expect(status.textContent).toContain("누적 1건");

    const studioLink = screen.getByTestId("story-lab-open-studio-link");
    expect(studioLink.getAttribute("href")).toBe("/studio?tool=fresh-ideas");
    expect(studioLink.className).toContain("min-h-11");

    const envelope = loadFreshIdeasBridgeEnvelope();
    expect(envelope.sparkHandoff).not.toBeNull();
    expect(envelope.sparkHandoff?.challengeId).toBe("story-lab");
    expect(envelope.sparkHandoff?.recommendedCutCount).toBe(4);
    expect(envelope.sparkHandoff?.recommendedCoreLensId).toBe("data-evidence-angle");

    const rawScriptSeed = window.sessionStorage.getItem(PENDING_SCRIPT_SEED_KEY);
    expect(rawScriptSeed).not.toBeNull();
    const parsedScriptSeed = JSON.parse(rawScriptSeed!) as {
      readonly cutCount: number;
      readonly dialogueCount: number;
      readonly scriptText: string;
    };
    expect(parsedScriptSeed.cutCount).toBe(4);
    expect(parsedScriptSeed.dialogueCount).toBeGreaterThanOrEqual(4);
    expect(parsedScriptSeed.scriptText).toContain("[컷 1");
    expect(parsedScriptSeed.scriptText).toContain("[컷 4");

    expect(appendSpy).toHaveBeenCalledTimes(1);
    expect(appendSpy).toHaveBeenCalledWith([
      expect.objectContaining({
        lensId: "03-data-evidence-angle",
        draftStatus: "Drafted",
        targetPersonaAndChannel: expect.stringContaining("story-lab-4cut"),
      }),
    ]);
  });

  it("keeps English confirmation Hangul-free and still stages Studio seed when Idea Bank is unavailable", async () => {
    vi.spyOn(freshIdeasIdeaBank, "append").mockRejectedValue(new Error("OPFS busy"));

    const { container } = render(
      <StoryLabFreshIdeasRemixer
        story={{
          title: "Clockwork Archive Ep 1",
          protagonist: "Aria",
          desire: "restore the archive",
          world: "the clockwork citadel",
        }}
        locale="en"
        onApplyFields={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("story-lab-open-studio-packet-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("story-lab-studio-handoff-status")).toBeTruthy();
    });

    expect(container.textContent ?? "").not.toMatch(/[가-힣]/);
    expect(screen.getByTestId("story-lab-open-studio-link").getAttribute("href")).toBe(
      "/studio?tool=fresh-ideas",
    );
    expect(window.sessionStorage.getItem(PENDING_SCRIPT_SEED_KEY)).not.toBeNull();
  });
});
