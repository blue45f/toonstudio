// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { El } from "../studio-element-model";

import { useI18n } from "@/shared/lib/i18n";

import { StudioBubbleScenePlacementDisclosure } from "./StudioBubbleScenePlacementDisclosure";
import { buildBubbleScenePlacementRequest, buildBubbleScenePlacementScene } from "./studio-bubble-scene-placement-input";
import { suggestScenePlacements } from "./studio-scene-placement-suggestion";

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

const FRAME = { x: 100, y: 200, width: 600, height: 400 };
const EXISTING = {
  id: "existing",
  type: "bubble",
  variant: "speech",
  text: "먼저 놓인 대사",
  x: 112,
  y: 212,
  width: 260,
  height: 140,
  fill: "#fff",
  textFill: "#111",
  rotation: 0,
} as unknown as El;

function openDisclosure(container: HTMLElement): void {
  const details = container.querySelector("details");
  if (!details) throw new Error("펼침 상자가 없어요.");
  details.open = true;
  fireEvent(details, new Event("toggle"));
}

describe("StudioBubbleScenePlacementDisclosure", () => {
  it("접혀 있을 때는 아무것도 계산하지 않고, 컷을 고르지 않았으면 제안 대신 컷을 먼저 고르라고 알린다", () => {
    const onInsertBubble = vi.fn();
    const { container } = render(
      <StudioBubbleScenePlacementDisclosure
        frame={null}
        elements={[EXISTING]}
        variant="speech"
        sampleText="안녕"
        onInsertBubble={onInsertBubble}
      />,
    );

    expect(screen.queryByText(/인물은 알아보지 않아요|Characters aren't recognized/u)).toBeNull();
    openDisclosure(container);
    expect(screen.getByText(/인물은 알아보지 않아요|Characters aren't recognized/u)).toBeTruthy();
    expect(screen.getByText(/컷을 먼저 선택하면|Select a panel first/u)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "선택한 배치 한 번에 적용" })).toBeNull();
    expect(onInsertBubble).not.toHaveBeenCalled();
  });

  it("적용하면 1순위 자리의 중심에 고른 종류의 말풍선을 넣고 넣었다고 알린다", async () => {
    const onInsertBubble = vi.fn();
    const { container } = render(
      <StudioBubbleScenePlacementDisclosure
        frame={FRAME}
        elements={[EXISTING]}
        variant="heart"
        sampleText="두근"
        onInsertBubble={onInsertBubble}
      />,
    );

    openDisclosure(container);
    fireEvent.click(await screen.findByRole("button", { name: "선택한 배치 한 번에 적용" }));

    const [suggestion] = suggestScenePlacements(
      [buildBubbleScenePlacementRequest({ width: 200, height: 180 }, "두근")],
      buildBubbleScenePlacementScene(FRAME, [EXISTING]),
    );
    const best = suggestion?.candidates[0];
    expect(best).toBeDefined();
    if (!best) return;
    expect(onInsertBubble).toHaveBeenCalledTimes(1);
    expect(onInsertBubble).toHaveBeenCalledWith("heart", { x: best.x + 100, y: best.y + 90 });
    expect(screen.getByRole("status").textContent).toMatch(/고른 자리에 말풍선을 넣었어요\.|Added a bubble at the chosen spot\./u);
  });

  it("취소하면 알림을 지우고 말풍선을 더 넣지 않는다", async () => {
    const onInsertBubble = vi.fn();
    const { container } = render(
      <StudioBubbleScenePlacementDisclosure
        frame={FRAME}
        elements={[]}
        variant="speech"
        sampleText=""
        onInsertBubble={onInsertBubble}
      />,
    );

    openDisclosure(container);
    fireEvent.click(await screen.findByRole("button", { name: "선택한 배치 한 번에 적용" }));
    expect(screen.getByRole("status").textContent).not.toBe("");
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.getByRole("status").textContent).toBe("");
    expect(onInsertBubble).toHaveBeenCalledTimes(1);
  });
  it("제안 패널에는 내부 id 대신 요청 이름 '새 말풍선'이 보인다", async () => {
    const { container } = render(
      <StudioBubbleScenePlacementDisclosure
        frame={FRAME}
        elements={[]}
        variant="speech"
        sampleText=""
        onInsertBubble={vi.fn()}
      />,
    );

    openDisclosure(container);
    const region = await screen.findByRole("region", { name: "씬 배치 제안" });
    expect(region.textContent).toContain("말풍선 · 새 말풍선");
    expect(region.textContent).not.toContain("new-bubble");
  });

  it("영어 화면에서는 요청 이름과 적용 단추도 영어로 보인다", async () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <StudioBubbleScenePlacementDisclosure
        frame={FRAME}
        elements={[]}
        variant="speech"
        sampleText=""
        onInsertBubble={vi.fn()}
      />,
    );

    openDisclosure(container);
    const region = await screen.findByRole("region", { name: "Scene placement suggestions" });
    expect(region.textContent).toContain("Speech bubble · New bubble");
    expect(region.textContent).not.toContain("새 말풍선");
    expect(region.textContent).not.toContain("new-bubble");
    expect(screen.getByRole("button", { name: "Apply selected placements" })).toBeTruthy();
  });
});
