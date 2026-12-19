// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSpatialStoryBoardDocument } from "../studio-spatial-story-board-canvas";
import { PlotrSpatialBoardView } from "./StoryBeatSpatialBoardView";
import { buildCubicBezierEdgePath, compileSpatialMindmapBranchToConti } from "./studio-infinite-mindmap-engine";

function createSeededSpatialDoc() {
  const base = createSpatialStoryBoardDocument();
  return {
    ...base,
    nodes: [
      {
        id: "node-1",
        boardId: base.rootBoardId,
        kind: "scene-card" as const,
        titleKo: "1막 옥상 조우",
        bodyKo: "서연이 철조망 앞에서 회중시계를 줍는다.",
        x: 60,
        y: 60,
        width: 220,
        height: 112,
        tags: ["옥상"],
      },
      {
        id: "node-2",
        boardId: base.rootBoardId,
        kind: "scene-card" as const,
        titleKo: "2막 그림자 등장",
        bodyKo: "등 뒤 철문이 열리며 낯선 인물이 걸어 나온다.",
        x: 360,
        y: 120,
        width: 220,
        height: 112,
        tags: ["전환"],
      },
    ],
    arrows: [
      {
        id: "arrow-1",
        boardId: base.rootBoardId,
        fromNodeId: "node-1",
        toNodeId: "node-2",
        labelKo: "다음 장면",
      },
    ],
  };
}

describe("무한 팬/줌 마인드맵 공간 스토리보드", () => {
  afterEach(() => cleanup());

  it("줌(50%..200%), 포인터 팬, 노드 드래그 재배치, 베지어 엣지 경로를 지원한다", () => {
    const doc = createSeededSpatialDoc();
    const onChange = vi.fn();
    render(<PlotrSpatialBoardView document={doc} onChange={onChange} />);

    expect(screen.getByTestId("mindmap-zoom-pct").textContent).toBe("100%");
    fireEvent.click(screen.getByTestId("mindmap-zoom-in-btn"));
    expect(screen.getByTestId("mindmap-zoom-pct").textContent).toBe("115%");
    fireEvent.click(screen.getByTestId("mindmap-zoom-out-btn"));
    fireEvent.click(screen.getByTestId("mindmap-zoom-out-btn"));
    expect(screen.getByTestId("mindmap-zoom-pct").textContent).toBe("85%");
    fireEvent.click(screen.getByTestId("mindmap-zoom-reset-btn"));
    expect(screen.getByTestId("mindmap-zoom-pct").textContent).toBe("100%");

    // 배경 포인터 팬
    const stage = screen.getByTestId("mindmap-pan-stage");
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 160, clientY: 140 });
    fireEvent.pointerUp(stage, { pointerId: 1, clientX: 160, clientY: 140 });
    expect(screen.getByTestId("mindmap-transform-layer").getAttribute("style")).toContain("translate(60px, 40px)");

    // 노드 드래그 재배치
    const firstNode = doc.nodes.find((node) => node.boardId === doc.rootBoardId)!;
    const nodeEl = screen.getByTestId(`spatial-node-${firstNode.id}`);
    fireEvent.pointerDown(nodeEl, { pointerId: 2, pointerType: "mouse", isPrimary: true, button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerMove(nodeEl, { pointerId: 2, clientX: 130, clientY: 95 });
    fireEvent.pointerUp(nodeEl, { pointerId: 2, clientX: 130, clientY: 95 });
    expect(onChange).toHaveBeenCalled();

    const bezier = buildCubicBezierEdgePath([20, 40], [260, 120], -12);
    expect(bezier.pathD).toContain(" C ");
  });

  it("카드 본문은 터치 스크롤을 방해하지 않고 이동 손잡이만 드래그를 저장한다", () => {
    const doc = createSeededSpatialDoc();
    const onChange = vi.fn();
    render(<PlotrSpatialBoardView document={doc} onChange={onChange} />);

    const card = screen.getByTestId("spatial-node-node-1");
    const title = screen.getByRole("heading", { name: "1막 옥상 조우" });
    const handle = card.querySelector("[data-spatial-drag-handle]");
    if (!handle) throw new Error("이동 손잡이가 없습니다");
    const touch = { pointerId: 7, pointerType: "touch", isPrimary: true, button: 0 };
    fireEvent.pointerDown(title, { ...touch, clientX: 30, clientY: 30 });
    fireEvent.pointerMove(title, { ...touch, clientX: 72, clientY: 66 });
    fireEvent.pointerUp(title, { ...touch, clientX: 72, clientY: 66 });
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.pointerDown(handle, { ...touch, clientX: 30, clientY: 30 });
    fireEvent.pointerMove(handle, { ...touch, clientX: 72, clientY: 66 });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerUp(handle, { ...touch, clientX: 72, clientY: 66 });
    expect(onChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      nodes: expect.arrayContaining([expect.objectContaining({ id: "node-1", x: 116, y: 96 })]),
    }));
  });

  it("선택한 카드에서 콘티를 만들고 대본과 컷 수를 보여준다", () => {
    const doc = createSeededSpatialDoc();
    const onCompile = vi.fn();
    render(<PlotrSpatialBoardView document={doc} onChange={vi.fn()} onCompileBranchToConti={onCompile} />);

    const rootNodes = doc.nodes.filter((n) => n.boardId === doc.rootBoardId);
    const firstNode = rootNodes[0]!;
    fireEvent.click(screen.getByText(firstNode.titleKo));
    fireEvent.click(screen.getByRole("button", { name: `“${firstNode.titleKo}”에서 콘티 만들기` }));

    expect(onCompile).not.toHaveBeenCalled();
    expect(screen.getByTestId("mindmap-compiled-preview").textContent).toContain(firstNode.titleKo);
    fireEvent.click(screen.getByRole("button", { name: "이 초안을 대본·콘티에 적용" }));
    expect(onCompile).toHaveBeenCalledTimes(1);
    const compiled = onCompile.mock.calls[0]![0];
    expect(compiled.cutCount).toBeGreaterThanOrEqual(1);
    expect(compiled.compiledScript).toContain(firstNode.titleKo);
    expect(screen.queryByTestId("mindmap-compiled-preview")).toBeNull();
    expect(screen.getByText(`장면 카드 ${compiled.cutCount}개로 대본과 콘티 초안을 만들었어요.`)).toBeTruthy();

    const pureCompiled = compileSpatialMindmapBranchToConti({
      nodes: rootNodes,
      arrows: doc.arrows,
      selectedNodeId: firstNode.id,
    });
    expect(pureCompiled.includedNodeIds).toContain(firstNode.id);
  });
  it("미리보기 이후 선택이 달라지면 이전 초안을 적용할 수 없다", () => {
    const doc = createSeededSpatialDoc();
    const onCompile = vi.fn();
    render(<PlotrSpatialBoardView document={doc} onChange={vi.fn()} onCompileBranchToConti={onCompile} />);
    const [firstNode, secondNode] = doc.nodes.filter((node) => node.boardId === doc.rootBoardId);
    if (!firstNode || !secondNode) throw new Error("장면 카드가 두 개 필요합니다");

    fireEvent.click(screen.getByText(firstNode.titleKo));
    fireEvent.click(screen.getByRole("button", { name: `“${firstNode.titleKo}”에서 콘티 만들기` }));
    fireEvent.click(screen.getByText(secondNode.titleKo));

    expect(screen.queryByRole("button", { name: "이 초안을 대본·콘티에 적용" })).toBeNull();
    expect(screen.getByText(/보드나 선택한 카드가 바뀌었어요/)).toBeTruthy();
    expect(onCompile).not.toHaveBeenCalled();
  });
});
