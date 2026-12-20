import { describe, expect, it } from "vitest";
import { createMoodboard, deserializeMoodboard, serializeMoodboard } from "./studio-moodboard";
import { createNestedSubBoard, createSpatialStoryBoardDocument } from "./studio-spatial-story-board-canvas";

const original = createMoodboard({ id: "mood", title: "장면", projectId: "A" });
const root = createSpatialStoryBoardDocument();
const doc = createNestedSubBoard(root, {
  parentBoardId: root.rootBoardId, subBoardId: "roof", portalNodeId: "portal", titleKo: "옥상", x: 36, y: 48,
});
const display = { ...doc.nodes[0]!, id: "beat", kind: "scene-card" as const, targetSubBoardId: undefined, x: 296 };
const valid = {
  ...doc,
  nodes: [...doc.nodes, display],
  arrows: [{ id: "arrow", boardId: doc.rootBoardId, fromNodeId: "portal", toNodeId: "beat", curveOffsetPx: -16 }],
};

describe("프로젝트 자유 공간 보드 저장본", () => {
  it("이전 버전의 열 보드를 그대로 읽고 공간 구조와 위치는 손실 없이 왕복한다", () => {
    expect(deserializeMoodboard(serializeMoodboard(original))).toEqual({ ok: true, board: original });
    const raw = serializeMoodboard({ ...original, spatialBoard: valid });
    const restored = deserializeMoodboard(raw);
    expect(restored.ok && serializeMoodboard(restored.board)).toBe(raw);
  });

  it("카드에 붙인 이미지와 렌즈 태그는 공간 저장본에서 그대로 남는다", () => {
    const pictured = {
      ...valid,
      nodes: valid.nodes.map((node) => node.id === "beat"
        ? { ...node, imageDataUrl: "data:image/png;base64,AAAA", lensTag: "와이드", assetCategory: "location" as const }
        : node),
    };
    const restored = deserializeMoodboard(serializeMoodboard({ ...original, spatialBoard: pictured }));
    expect(restored.ok && restored.board.spatialBoard?.nodes.find((node) => node.id === "beat")).toMatchObject({
      imageDataUrl: "data:image/png;base64,AAAA",
      lensTag: "와이드",
      assetCategory: "location",
    });
  });

  it.each([
    ["빠진 루트", { ...valid, rootBoardId: "missing" }],
    ["순환 부모", { ...valid, boards: { ...valid.boards, roof: { ...valid.boards.roof, parentBoardId: "roof" } } }],
    ["중복 카드", { ...valid, nodes: [...valid.nodes, display] }],
    ["크기가 없는 카드", { ...valid, nodes: [valid.nodes[0], { ...display, width: 0 }] }],
    ["다른 보드의 카드와 연결", { ...valid, nodes: [valid.nodes[0], { ...display, boardId: "roof" }] }],
    ["없는 하위 보드", { ...valid, nodes: [{ ...valid.nodes[0], targetSubBoardId: "missing" }, display] }],
  ])("%s가 있는 보드는 조용히 정리하지 않고 읽기를 중단한다", (_name, spatialBoard) => {
    const raw = JSON.stringify({ ...original, spatialBoard });
    expect(deserializeMoodboard(raw)).toEqual({ ok: false, reason: "자유 공간 보드의 카드 또는 연결을 읽을 수 없어요." });
  });
});
