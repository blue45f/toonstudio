import { describe, expect, it } from "vitest";
import {
  applyStageDraftProposal,
  applyTemplateToSceneCards,
  mapSceneNodeId,
  planningFlowStatus,
  proposeStageDraftFromSceneCards,
  sceneCardsFromStructureMap,
  syncStructureMapFromSceneCards,
} from "./studio-planning-flow";
import { lockPlanningItem } from "./studio-planning-locks";
import type { StructureSceneCard } from "./studio-structure-scene-cards";
import {
  approveStoryStage,
  createStoryStagePipeline,
  submitStoryStageForReview,
  writeStoryStageDraft,
  type StoryStagePipeline,
} from "./studio-story-stage-pipeline";
import { updateStoryMapNode } from "./story-structure-map-model";

function approvedThroughSynopsis(): StoryStagePipeline {
  const created = createStoryStagePipeline({ workId: "work-1", now: 1 });
  if (!created.ok) throw new Error("pipeline");
  let pipeline = created.pipeline;
  for (const [stageId, text] of [
    ["keywords", "복수, 학원"],
    ["logline", "민서가 진실을 찾는다"],
    ["synopsis", "민서가 학교에서 단서를 모은다"],
  ] as const) {
    const draft = writeStoryStageDraft(pipeline, stageId, text, 2);
    if (!draft.ok) throw new Error(stageId);
    const review = submitStoryStageForReview(draft.pipeline, stageId, 3);
    if (!review.ok) throw new Error(stageId);
    const approved = approveStoryStage(review.pipeline, stageId, {
      decidedBy: "작가",
      now: 4,
    });
    if (!approved.ok) throw new Error(stageId);
    pipeline = approved.pipeline;
  }
  return pipeline;
}

function filledCards(): readonly StructureSceneCard[] {
  const { cards } = applyTemplateToSceneCards({
    templateId: "episode-hook",
    existingCards: [],
    episodeIds: ["ep-1", "ep-2"],
    characterIds: ["minseo"],
  });
  return cards.map((card, index) =>
    index === 0
      ? Object.freeze({
          ...card,
          goal: "단서를 찾는다",
          conflict: "문이 잠겼다",
          turn: "열쇠를 발견한다",
          locationId: "classroom",
        })
      : card,
  );
}

describe("기획 흐름 연결", () => {
  it("템플릿 적용은 재적용해도 중복이 없고 잠긴 카드를 지킨다", () => {
    const first = applyTemplateToSceneCards({
      templateId: "episode-hook",
      existingCards: [],
      episodeIds: ["ep-1"],
    });
    expect(first.addedIds.length).toBe(6);
    const locked = first.cards[0] as StructureSceneCard;
    const edited = first.cards.map((card) =>
      card.id === locked.id
        ? Object.freeze({ ...card, title: "작가가 고친 제목" })
        : card,
    );
    const second = applyTemplateToSceneCards({
      templateId: "episode-hook",
      existingCards: edited,
      episodeIds: ["ep-1"],
    });
    expect(second.addedIds).toEqual([]);
    expect(second.skippedIds.length).toBe(6);
    expect(second.cards[0]?.title).toBe("작가가 고친 제목");
  });

  it("카드에서 단계 초안을 제안하고 적용은 승인 게이트를 따른다", () => {
    const cards = filledCards();
    const pipeline = approvedThroughSynopsis();
    const proposal = proposeStageDraftFromSceneCards(
      pipeline,
      cards,
      "treatment",
      {},
    );
    expect(proposal.canApply).toBe(true);
    expect(proposal.text).toContain("목표: 단서를 찾는다");
    expect(proposal.text).not.toContain("설명보다 먼저");
    expect(proposal.completeCards).toBe(1);
    const applied = applyStageDraftProposal(pipeline, proposal, {}, 10);
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.pipeline.stages.treatment.status).toBe("draft");
    }

    const created = createStoryStagePipeline({ workId: "work-1", now: 1 });
    if (!created.ok) throw new Error("pipeline");
    const blocked = proposeStageDraftFromSceneCards(
      created.pipeline,
      cards,
      "treatment",
      {},
    );
    expect(blocked.canApply).toBe(false);
    expect(blocked.blockedReason).toBe("previous-not-approved");
  });

  it("장면 카드를 구조 지도로 동기화하고 제목을 되돌린다", () => {
    const cards = filledCards();
    const synced = syncStructureMapFromSceneCards(null, cards, {
      workTitle: "밤의 서점",
      episodeTitles: { "ep-1": "1화", "ep-2": "2화" },
      characterNames: { minseo: "민서" },
      locationNames: { classroom: "교실" },
    });
    const sceneNodes = synced.map.nodes.filter((node) => node.kind === "scene");
    expect(sceneNodes.length).toBe(cards.length);
    expect(
      synced.map.nodes.some(
        (node) => node.kind === "character" && node.title === "민서",
      ),
    ).toBe(true);
    expect(
      synced.map.relations.some((relation) => relation.label === "등장"),
    ).toBe(true);
    expect(sceneNodes[0]?.status).toBe("fixed");

    const firstCard = cards[0] as StructureSceneCard;
    const renamed = updateStoryMapNode(synced.map, mapSceneNodeId(firstCard.id), {
      title: "S#1 지도에서 고친 제목",
    });
    const back = sceneCardsFromStructureMap(renamed, cards, {});
    expect(back.retitledIds).toEqual([firstCard.id]);
    expect(back.cards[0]?.title).toBe("지도에서 고친 제목");

    const locks = lockPlanningItem({}, {
      itemId: firstCard.id,
      kind: "scene",
      label: firstCard.title,
    });
    const lockedBack = sceneCardsFromStructureMap(renamed, cards, locks);
    expect(lockedBack.keptLockedIds).toEqual([firstCard.id]);
    expect(lockedBack.cards[0]?.title).toBe(firstCard.title);
  });

  it("카드가 사라지면 잠기지 않은 생성 노드만 정리한다", () => {
    const cards = filledCards();
    const synced = syncStructureMapFromSceneCards(null, cards, {
      workTitle: "작품",
    });
    const removed = cards[0] as StructureSceneCard;
    const locks = lockPlanningItem({}, {
      itemId: removed.id,
      kind: "scene",
      label: removed.title,
    });
    const pruned = syncStructureMapFromSceneCards(synced.map, cards.slice(1), {
      workTitle: "작품",
      locks,
      pruneRemovedScenes: true,
    });
    expect(pruned.prunedNodeIds).toEqual([]);
    expect(pruned.keptLockedNodeIds).toContain(mapSceneNodeId(removed.id));

    const prunedFree = syncStructureMapFromSceneCards(synced.map, cards.slice(1), {
      workTitle: "작품",
      pruneRemovedScenes: true,
    });
    expect(prunedFree.prunedNodeIds).toEqual([mapSceneNodeId(removed.id)]);
  });

  it("흐름 상태를 단계별로 센다", () => {
    const cards = filledCards();
    const synced = syncStructureMapFromSceneCards(null, cards, {
      workTitle: "작품",
    });
    const steps = planningFlowStatus({
      cards,
      pipeline: approvedThroughSynopsis(),
      map: synced.map,
    });
    expect(steps.map((step) => step.id)).toEqual([
      "template",
      "scene-cards",
      "stages",
      "map",
    ]);
    expect(steps[0]?.state).toBe("done");
    expect(steps[2]?.count).toBe(3);
    expect(steps[3]?.state).toBe("done");
    const empty = planningFlowStatus({ cards: [], pipeline: null, map: null });
    expect(empty[1]?.state).toBe("blocked");
  });
});
