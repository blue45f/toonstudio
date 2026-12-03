// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioScenePlacementSuggestionPanel } from "./StudioScenePlacementSuggestionPanel";
import type { ScenePlacementRequest, ScenePlacementScene } from "./studio-scene-placement-suggestion";

const HANGUL = /[가-힣]/u;

// 인물을 읽지 않은 장면 — 말풍선 도구 팝오버(StudioBubbleScenePlacementDisclosure)가 넘기는 모양과 같다.
const sceneWithoutFigures: ScenePlacementScene = { panel: { x: 0, y: 0, w: 800, h: 600 }, figures: [] };
const sceneWithHero: ScenePlacementScene = {
  panel: { x: 0, y: 0, w: 800, h: 600 },
  figures: [{ id: "hero", bounds: { x: 300, y: 200, w: 200, h: 300 }, facePoint: { x: 400, y: 215 } }],
};

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("StudioScenePlacementSuggestionPanel", () => {
  it("영어 화면에서는 근거·버튼·미리보기까지 영어로 보이고, 인물을 읽지 않은 장면에 캐릭터 근거를 붙이지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const requests: ScenePlacementRequest[] = [
      { kind: "balloon", id: "bubble-1", label: "New bubble", width: 220, height: 110 },
    ];
    render(
      <StudioScenePlacementSuggestionPanel scene={sceneWithoutFigures} requests={requests} onApply={vi.fn()} />,
    );

    const section = screen.getByRole("region", { name: "Scene placement suggestions" });
    expect(section.textContent).toContain("Speech bubble · New bubble");
    expect(section.textContent).toContain("Doesn't overlap other elements");
    expect(section.textContent).not.toContain("Doesn't cover characters");

    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByRole("button", { name: "Hide preview" })).toBeTruthy();
    expect(section.textContent).toContain("Preview — where each will go");
    expect(section.textContent).toContain("New bubble: (");
    expect(screen.getByRole("button", { name: "Apply selected placements" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(HANGUL.test(section.textContent ?? ""), section.textContent ?? "").toBe(false);
  });

  it("감정·형상은 내부 코드 대신 읽을 수 있는 이름으로 보이고, 어긋나면 번역된 경고를 낸다", () => {
    const requests: ScenePlacementRequest[] = [
      {
        kind: "balloon",
        id: "b1",
        width: 220,
        height: 110,
        speakerId: "hero",
        text: "당장 꺼져!!",
        emotion: "whisper-secret",
      },
    ];
    render(<StudioScenePlacementSuggestionPanel scene={sceneWithHero} requests={requests} onApply={vi.fn()} />);

    const section = screen.getByRole("region", { name: "씬 배치 제안" });
    expect(section.textContent).toContain("읽힌 감정: 분노·외침 (추천 형상 가시 외침)");
    expect(section.textContent).not.toContain("rage-shout");
    expect(section.textContent).not.toContain("shout-spiky");
    expect(screen.getByRole("note").textContent).toBe(
      "지정한 감정(속삭임)과 대사에서 읽은 감정(분노·외침)이 달라요. 맞는 쪽을 골라 주세요.",
    );
    expect(section.textContent).toContain("캐릭터를 가리지 않음");
    expect(section.textContent).toContain("꼬리 아래");
  });

  it("들어갈 자리가 없으면 한 번만 알리고 적용 단추를 막는다", () => {
    const requests: ScenePlacementRequest[] = [{ kind: "balloon", id: "huge", width: 900, height: 700 }];
    render(<StudioScenePlacementSuggestionPanel scene={sceneWithoutFigures} requests={requests} onApply={vi.fn()} />);

    expect(
      screen.getAllByText("이 컷에는 들어갈 자리가 없어 적용 대상에서 뺐어요. 요소 크기를 줄이거나 컷을 넓혀 보세요."),
    ).toHaveLength(1);
    expect(screen.queryByRole("note")).toBeNull();
    expect((screen.getByRole("button", { name: "선택한 배치 한 번에 적용" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("고른 후보를 패치로 넘겨 적용하고, 취소는 아무것도 넘기지 않는다", () => {
    const onApply = vi.fn();
    const onCancel = vi.fn();
    const requests: ScenePlacementRequest[] = [{ kind: "balloon", id: "b1", width: 220, height: 110, speakerId: "hero" }];
    render(
      <StudioScenePlacementSuggestionPanel scene={sceneWithHero} requests={requests} onApply={onApply} onCancel={onCancel} />,
    );

    const candidates = screen.getAllByRole("button", { name: /순위/ });
    expect(candidates.length).toBeGreaterThan(1);
    fireEvent.click(candidates[1]!);
    expect(candidates[1]!.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "선택한 배치 한 번에 적용" }));
    expect(onApply).toHaveBeenCalledTimes(1);
    const [patches] = onApply.mock.calls[0]!;
    expect(patches).toHaveLength(1);
    expect(patches[0]).toMatchObject({ id: "b1", kind: "balloon" });
  });
});
