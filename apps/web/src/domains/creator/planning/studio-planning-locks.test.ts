import { describe, expect, it } from "vitest";
import {
  applySceneCardRegeneration,
  isPlanningLocked,
  lockPlanningItem,
  moveSceneCardWithLocks,
  normalizePlanningLocks,
  planningLockImpact,
  stageLockId,
  togglePlanningLock,
  writeStoryStageDraftWithLocks,
} from "./studio-planning-locks";
import {
  buildSceneCardsFromTemplate,
  type StructureSceneCard,
} from "./studio-structure-scene-cards";
import { createStoryStagePipeline } from "./studio-story-stage-pipeline";

function cards(): readonly StructureSceneCard[] {
  return buildSceneCardsFromTemplate({ templateId: "four-part" });
}

describe("기획 잠금", () => {
  it("잠금·해제·영향 범위를 센다", () => {
    let locks = lockPlanningItem({}, {
      itemId: "minseo",
      kind: "character",
      label: "민서",
      now: 1,
    });
    locks = lockPlanningItem(locks, {
      itemId: "classroom",
      kind: "location",
      label: "교실",
      now: 2,
    });
    expect(isPlanningLocked(locks, "minseo")).toBe(true);
    const impact = planningLockImpact(locks, ["minseo", "classroom", "beat-1"]);
    expect(impact.lockedCount).toBe(2);
    expect(impact.regenerationTargetCount).toBe(1);
    expect(impact.lockedLabels).toEqual(["민서", "교실"]);
    locks = togglePlanningLock(locks, {
      itemId: "minseo",
      kind: "character",
      label: "민서",
    });
    expect(isPlanningLocked(locks, "minseo")).toBe(false);
  });

  it("재생성에서 잠긴 카드는 객체 그대로, 삭제 제안에서도 살아남는다", () => {
    const existing = cards();
    const lockedCard = existing[1] as StructureSceneCard;
    const locks = lockPlanningItem({}, {
      itemId: lockedCard.id,
      kind: "scene",
      label: lockedCard.title,
    });
    const regenerated = existing
      .filter((card) => card.id !== lockedCard.id)
      .map((card) => Object.freeze({ ...card, title: `${card.title} 새안` }));
    const result = applySceneCardRegeneration(existing, regenerated, locks);
    expect(result.keptFromDeletionIds).toEqual([lockedCard.id]);
    expect(result.cards.find((card) => card.id === lockedCard.id)).toBe(lockedCard);
    expect(result.replacedIds.length).toBe(existing.length - 1);

    const replaced = applySceneCardRegeneration(
      existing,
      existing.map((card) => Object.freeze({ ...card, title: "바뀐 제목" })),
      locks,
    );
    expect(replaced.keptLockedIds).toEqual([lockedCard.id]);
    expect(replaced.cards.find((card) => card.id === lockedCard.id)).toBe(lockedCard);
  });

  it("잠긴 카드 이동과 잠긴 자리를 바꾸는 이동을 막는다", () => {
    const existing = cards();
    const second = existing[1] as StructureSceneCard;
    const locks = lockPlanningItem({}, {
      itemId: second.id,
      kind: "scene",
      label: second.title,
    });
    const direct = moveSceneCardWithLocks(existing, second.id, 0, locks);
    expect(direct.ok).toBe(false);
    if (!direct.ok) expect(direct.reason).toBe("locked");

    const first = existing[0] as StructureSceneCard;
    const shifting = moveSceneCardWithLocks(existing, first.id, 3, locks);
    expect(shifting.ok).toBe(false);
    if (!shifting.ok) {
      expect(shifting.reason).toBe("would-shift-locked");
      expect(shifting.blocked[0]?.itemId).toBe(second.id);
    }

    const last = existing[existing.length - 1] as StructureSceneCard;
    const free = moveSceneCardWithLocks(
      existing,
      last.id,
      existing.length - 2,
      locks,
    );
    expect(free.ok).toBe(true);
  });

  it("잠긴 단계는 초안을 다시 쓰지 않는다", () => {
    const created = createStoryStagePipeline({ workId: "work-1", now: 1 });
    if (!created.ok) throw new Error("pipeline");
    const locks = lockPlanningItem({}, {
      itemId: stageLockId("keywords"),
      kind: "stage",
      label: "키워드",
    });
    const blocked = writeStoryStageDraftWithLocks(
      created.pipeline,
      "keywords",
      "복수",
      locks,
      2,
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.reason).toBe("locked");
    const free = writeStoryStageDraftWithLocks(
      created.pipeline,
      "keywords",
      "복수",
      {},
      2,
    );
    expect(free.ok).toBe(true);
  });

  it("외부 잠금 값을 다듬는다", () => {
    const locks = normalizePlanningLocks({
      a: { kind: "character", label: "민서", lockedAt: 5 },
      b: { kind: "없는종류", label: "" },
      c: "깨진 값",
    });
    expect(Object.keys(locks).sort()).toEqual(["a", "b"]);
    expect(locks.b?.kind).toBe("scene");
    expect(normalizePlanningLocks(null)).toEqual({});
  });
});
