import { describe, expect, it } from "vitest";
import {
  checkSceneContinuity,
  planSceneShots,
  suggestSceneShot,
} from "./studio-scene-shot-wiring";
import {
  buildSceneCardsFromTemplate,
  type StructureSceneCard,
} from "./studio-structure-scene-cards";

function dialogueCards(): readonly StructureSceneCard[] {
  return buildSceneCardsFromTemplate({
    templateId: "episode-hook",
    episodeIds: ["ep-1"],
    characterIds: ["minseo", "junho"],
  }).map((card) => Object.freeze({ ...card, locationId: "classroom" }));
}

describe("장면 샷 연결", () => {
  it("구간과 인물 수로 자동 배치를 제안한다", () => {
    const cards = dialogueCards();
    const opening = suggestSceneShot(cards[0] as StructureSceneCard);
    expect(opening.shotSize).toBe("WS");
    expect(opening.framingStyle).toBe("two-shot");
    const turnCard = cards.find(
      (card) => card.position !== null && card.position >= 0.6 && card.position < 0.85,
    ) as StructureSceneCard;
    expect(suggestSceneShot(turnCard).shotSize).toBe("CU");

    const solo = Object.freeze({
      ...(cards[0] as StructureSceneCard),
      characterIds: Object.freeze(["minseo"]),
    });
    expect(suggestSceneShot(solo).framingStyle).toBe("single");
    const group = Object.freeze({
      ...(cards[0] as StructureSceneCard),
      characterIds: Object.freeze(["a", "b", "c"]),
    });
    expect(suggestSceneShot(group).framingStyle).toBe("group");
  });

  it("제안 문장이 샷 문법으로 읽히고 장면마다 계획이 생긴다", () => {
    const plans = planSceneShots({ cards: dialogueCards() });
    expect(plans.length).toBe(6);
    expect(plans[0]?.shotSize).toBe("WS");
    expect(plans[0]?.actorCount).toBe(2);
    expect(plans.every((plan) => !plan.axisWarning)).toBe(true);
    expect(plans[0]?.promptSource).toBe("suggestion");
  });

  it("반대편 배치는 180도 경고를 장면 단위로 표시한다", () => {
    const cards = dialogueCards();
    const target = cards[1] as StructureSceneCard;
    const plans = planSceneShots({
      cards,
      promptsByCardId: { [target.id]: "미디엄 투샷 두 사람 마주 반대편" },
    });
    const warned = plans.find((plan) => plan.cardId === target.id);
    expect(warned?.axisWarning).toBe(true);
    expect(warned?.axisGuard.status).toBe("axis-cross-warning");
    expect(warned?.promptSource).toBe("author");

    const approved = planSceneShots({
      cards,
      promptsByCardId: { [target.id]: "미디엄 투샷 두 사람 마주 반대편" },
      intentionalAxisCrossCardIds: [target.id],
    });
    expect(approved.find((plan) => plan.cardId === target.id)?.axisWarning).toBe(
      false,
    );
    expect(
      approved.find((plan) => plan.cardId === target.id)?.axisGuard.status,
    ).toBe("intentional-override-approved");
  });

  it("장소가 바뀌면 180도 비교를 새로 시작한다", () => {
    const cards = dialogueCards().map((card, index) =>
      index === 1 ? Object.freeze({ ...card, locationId: "rooftop" }) : card,
    );
    const target = cards[1] as StructureSceneCard;
    const plans = planSceneShots({
      cards,
      promptsByCardId: { [target.id]: "미디엄 투샷 두 사람 마주 반대편" },
    });
    expect(plans.find((plan) => plan.cardId === target.id)?.axisWarning).toBe(
      false,
    );
  });

  it("연속성 경고를 장면 단위로 묶고 전환 정보와 나눈다", () => {
    const cards = dialogueCards().map((card, index) =>
      index === 1
        ? Object.freeze({ ...card, locationId: "rooftop", characterIds: Object.freeze(["minseo"]) })
        : card,
    );
    const first = cards[0] as StructureSceneCard;
    const second = cards[1] as StructureSceneCard;
    const report = checkSceneContinuity(cards, [
      {
        cardId: first.id,
        properties: [
          {
            nodeId: "minseo",
            nodeName: "민서",
            category: "held-item",
            key: "손에 든 물건",
            value: "우산",
          },
        ],
      },
      {
        cardId: second.id,
        properties: [
          {
            nodeId: "minseo",
            nodeName: "민서",
            category: "held-item",
            key: "손에 든 물건",
            value: "없음",
          },
        ],
      },
    ]);
    const entry = report.byCard.find((item) => item.cardId === second.id);
    expect(entry?.errorCount).toBe(1);
    expect(report.totalErrors).toBe(1);
    expect(entry?.transitionNotes).toContain("장소가 바뀌는 장면이에요");
    expect(entry?.transitionNotes).toContain("빠지는 인물 1명");
  });
});
