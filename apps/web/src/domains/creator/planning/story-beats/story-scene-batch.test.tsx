// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StorySceneBatchControls } from "./StorySceneBatchControls";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { mergePlotrCutWithNext, splitPlotrCut } from "./story-beat-script-cut-engine";
import { validateStoryDocument } from "./story-document-validation";
import { assignStoryCutsToScene, storyProductionScenes, storySceneCutIds } from "./story-scene-batch";

import type { SpatialBoardNode } from "../studio-spatial-story-board-canvas";
import type { PlotrDocumentState } from "./story-beat-types";

function sceneFixture(): PlotrDocumentState {
  const document = createPlotrDocumentFromTemplate("story-scene-test", "rofan");
  const scene: SpatialBoardNode = { id: "station", boardId: document.spatialBoard.rootBoardId,
    titleKo: "저녁 기차역", bodyKo: "", kind: "scene-card", x: 0, y: 0, width: 160, height: 100, tags: [] };
  return { ...document, spatialBoard: { ...document.spatialBoard, nodes: [
    scene, { ...scene, id: "station-2" }, { ...scene, id: "note", kind: "sticky" },
  ] } };
}
afterEach(cleanup);

describe("장면에 연결한 컷의 저장·생성 범위", () => {
  it("같은 제목의 장면도 ID로 구분하고 저장과 재열기 뒤 원본 컷을 유지한다", () => {
    const initial = sceneFixture();
    const [first, second, third] = initial.cuts;
    if (!first || !second || !third) throw new Error("합성 컷이 세 개 필요합니다");
    const grouped = assignStoryCutsToScene(initial, [first.id, third.id], "station-2");
    const reopened = validateStoryDocument(JSON.parse(JSON.stringify(grouped)), initial.projectId);
    expect(storySceneCutIds(reopened, "station-2")).toEqual([first.id, third.id]);
    expect(storySceneCutIds(reopened, "station")).toEqual([]);
    expect(reopened.cuts[1]).toEqual(second);
    expect(reopened.cuts[0]).toEqual({ ...first, productionSceneId: "station-2" });
    expect(assignStoryCutsToScene(reopened, [first.id], "note")).toBe(reopened);
  });

  it("삭제·중복 ID가 있는 장면이나 비장면 노드에는 요청을 만들지 않는다", () => {
    const initial = sceneFixture();
    const scene = storyProductionScenes(initial)[0]!;
    const linked = assignStoryCutsToScene(initial, [initial.cuts[0]!.id], scene.id);
    expect(storySceneCutIds({ ...linked, spatialBoard: { ...linked.spatialBoard, nodes: [] } }, scene.id)).toEqual([]);
    const bad = { ...linked, spatialBoard: { ...linked.spatialBoard, nodes: [...linked.spatialBoard.nodes, scene] } };
    expect(storySceneCutIds(bad, scene.id)).toEqual([]);
  });

  it("컷을 나누면 같은 연결을 유지하고 다른 장면을 실수로 합칠 수 없다", () => {
    const initial = sceneFixture();
    const first = initial.cuts[0]!;
    const grouped = assignStoryCutsToScene(initial, [first.id], "station");
    expect(mergePlotrCutWithNext(grouped.cuts, first.id)).toBe(grouped.cuts);
    expect(splitPlotrCut(grouped.cuts, first.id).slice(0, 2).map((cut) => cut.productionSceneId)).toEqual(["station", "station"]);
  });

  it("장면 선택과 컷 연결은 별개이며, 연결된 장면에 한해서만 생성할 수 있다", () => {
    const initial = sceneFixture();
    const first = initial.cuts[0]!;
    const props = { selectedCutIds: [first.id], disabled: false, onAssign: vi.fn(), onGenerate: vi.fn() };
    const view = render(<StorySceneBatchControls document={initial} {...props} />);
    fireEvent.change(screen.getByRole("combobox", { name: "작업할 장면" }), { target: { value: "station-2" } });
    fireEvent.click(screen.getByRole("button", { name: "선택 1컷 연결" }));
    expect(props.onAssign).toHaveBeenCalledWith("station-2");
    expect((screen.getByRole("button", { name: "이 장면의 빈 컷 생성 (0컷)" }) as HTMLButtonElement).disabled).toBe(true);
    view.rerender(<StorySceneBatchControls document={assignStoryCutsToScene(initial, [first.id], "station-2")} {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "이 장면의 빈 컷 생성 (1컷)" }));
    expect(props.onGenerate).toHaveBeenCalledWith("station-2");
    expect(screen.getByRole("status").textContent).toContain("연결 1컷");
  });
});
