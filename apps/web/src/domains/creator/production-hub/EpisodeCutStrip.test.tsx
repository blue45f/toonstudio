// @vitest-environment jsdom

import type { ClarificationThread, CutPlan } from "@toonstudio/contracts/production";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { EpisodeCutStrip } from "./EpisodeCutStrip";
import { episodeQuestionAnchor, placeEpisodeNotes } from "./episode-cut-strip-model";
import { createProductionDemoProject } from "./production-demo";

afterEach(cleanup);

function cut(cutId: string, order: number, sceneId = "scene-a"): CutPlan {
  return {
    id: `${cutId}-r1`, projectId: "p", episodeId: "e", sceneId, cutId, order, revision: 1, status: "draft",
    framing: `컷 ${order}`, camera: "", characterRefs: [], dialogueRefs: [], assetRequirementIds: [], layerRequirements: [],
    estimatedHours: 1, complexity: 2, approvedByAssignmentIds: [], createdAt: "2026-12-01T00:00:00.000Z",
  };
}

function thread(id: string, scope: ClarificationThread["scope"], blocking: boolean): ClarificationThread {
  return {
    id, handoffId: "h", scope, category: "continuity", blocking, question: `${id} 질문`, askedByAssignmentId: "a",
    answerOwnerAssignmentId: "b", dueAt: null, status: "open", answer: null, decisionRecordId: null,
    createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z",
  };
}

describe("EpisodeCutStrip", () => {
  it("컷 의견은 그 컷, 장면 의견은 장면 첫 컷, 회차 의견은 줄 아래에 붙고 막힌 의견이 있는 컷만 고칠 컷이다", () => {
    const cuts = [cut("c1", 1), cut("c2", 2), cut("c3", 3, "scene-b")];
    const placed = placeEpisodeNotes(cuts, [
      thread("on-cut", { kind: "cut", id: "c2", ancestors: [] }, true),
      thread("on-scene", { kind: "scene", id: "scene-b", ancestors: [] }, false),
      thread("on-episode", { kind: "episode", id: "e", ancestors: [] }, true),
    ]);
    expect(placed.cuts.map((entry) => [entry.cut.cutId, entry.notes.map((note) => note.id), entry.needsFix])).toEqual([
      ["c1", [], false],
      ["c2", ["on-cut"], true],
      ["c3", ["on-scene"], false],
    ]);
    expect(placed.loose.map((note) => note.id)).toEqual(["on-episode"]);
  });

  it("예시 회차의 컷 줄을 그리고 쪽지를 누르면 그 의견으로 초점이 간다", () => {
    const aggregate = createProductionDemoProject();
    const target = document.createElement("li");
    target.id = episodeQuestionAnchor("clarification-envelope-angle");
    target.tabIndex = -1;
    document.body.append(target);
    render(<EpisodeCutStrip aggregate={aggregate} episodeId="episode-12" clarifications={aggregate.clarifications} />);
    expect(screen.getByRole("region", { name: "컷 2개" })).toBeTruthy();
    const note = screen.getByRole("link", { name: /진행 막힘.*봉투 뒷면/u });
    fireEvent.click(note);
    expect(document.activeElement).toBe(target);
    target.remove();
  });
});
