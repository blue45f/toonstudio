// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioPlanningFlowPanel } from "./StudioPlanningFlowPanel";
import { buildSceneCardsFromTemplate } from "./studio-structure-scene-cards";
import type { StructureSceneCard } from "./studio-structure-scene-cards";

afterEach(cleanup);

function Harness(props: {
  readonly onCards?: (cards: readonly StructureSceneCard[]) => void;
}) {
  const [cards, setCards] = useState<readonly StructureSceneCard[]>([]);
  return (
    <StudioPlanningFlowPanel
      workId="work-1"
      workTitle="밤의 서점"
      sceneCards={cards}
      characters={[{ id: "minseo", name: "민서" }]}
      episodeIds={["ep-1"]}
      onSceneCardsChange={(next) => {
        setCards(next);
        props.onCards?.(next);
      }}
    />
  );
}

describe("StudioPlanningFlowPanel", () => {
  it("템플릿 → 장면 카드 → 격자 → 구조 지도가 이어진다", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "기승전결" }));
    fireEvent.click(screen.getByRole("button", { name: "장면 카드 만들기" }));
    expect(screen.getByText(/장면 카드 8개를 만들었어요/)).toBeTruthy();
    expect(screen.getByText("플롯라인 격자")).toBeTruthy();
    expect(screen.getByText(/채움 16\/16칸/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "구조 지도 동기화" }));
    expect(screen.getByText(/격자와 같아요/)).toBeTruthy();
  });

  it("잠긴 장면은 이동이 막히고 이유가 보인다", () => {
    const initial = buildSceneCardsFromTemplate({
      templateId: "episode-hook",
      episodeIds: ["ep-1"],
      characterIds: ["minseo", "junho"],
    });
    const onCards = vi.fn();
    function LockedHarness() {
      const [cards, setCards] = useState(initial);
      return (
        <StudioPlanningFlowPanel
          workId="work-1"
          sceneCards={cards}
          characters={[
            { id: "minseo", name: "민서" },
            { id: "junho", name: "준호" },
          ]}
          onSceneCardsChange={(next) => {
            setCards(next);
            onCards(next);
          }}
        />
      );
    }
    render(<LockedHarness />);
    fireEvent.click(screen.getByRole("button", { name: "S#2 잠그기" }));
    expect(screen.getByText(/잠금 1개/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "S#1 뒤로" }));
    expect(screen.getByText(/잠긴 장면의 자리가 바뀌어/)).toBeTruthy();
    expect(onCards).not.toHaveBeenCalled();
  });

  it("180도 경고가 장면 줄에 표시된다", () => {
    const initial = buildSceneCardsFromTemplate({
      templateId: "episode-hook",
      episodeIds: ["ep-1"],
      characterIds: ["minseo", "junho"],
    }).map((card) => Object.freeze({ ...card, locationId: "classroom" }));
    const target = initial[initial.length - 1] as StructureSceneCard;
    render(
      <StudioPlanningFlowPanel
        workId="work-1"
        sceneCards={initial}
        shotPromptsByCardId={{
          [target.id]: "미디엄 투샷 두 사람 마주 반대편",
        }}
        onSceneCardsChange={() => undefined}
      />,
    );
    expect(screen.getByText("180도 경고")).toBeTruthy();
    expect(screen.getByText(/180도 경고 1개/)).toBeTruthy();
  });
});
