// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LayeredStageLayerDock, type LayeredStageLayerDockProps } from "./LayeredStageLayerDock";
import type { WorkbenchRasterLayer } from "./layered-stage-canvas-engine";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./LayeredStageLayerThumbnail", () => ({ LayeredStageLayerThumbnail: () => <span aria-hidden="true" /> }));
afterEach(cleanup);

const layer = (id: string): WorkbenchRasterLayer => ({
  kind: "raster", characterId: null, commercialRights: null, id, name: id, parentId: null, stage: "lineart", x: 0, y: 0,
  width: 1, height: 1, rgba: new Uint8Array([12, 34, 56, 255]), visible: true, opacity: 1, blendMode: "normal",
});
const props = (): LayeredStageLayerDockProps => ({
  layers: [layer("선화"), layer("소품")], activeLayerId: "선화", sceneInstruction: "옷깃 수정", moodId: "sunlit-station",
  locked: false, generationDisabledReason: null, onSceneInstructionChange: vi.fn(), onMoodChange: vi.fn(),
  onGenerateRegion: vi.fn(), onSelectLayer: vi.fn(), onToggleVisibility: vi.fn(), onMoveLayer: vi.fn(), onChangeLayerOpacity: vi.fn(),
});

describe("selected-layer tools", () => {
  it("shows one opacity control and routes reorder, opacity and visibility to the selected layer", () => {
    const input = props();
    function Dock() {
      const [activeLayerId, select] = useState("선화");
      return <LayeredStageLayerDock {...input} activeLayerId={activeLayerId} onSelectLayer={(id, stage) => { select(id); input.onSelectLayer(id, stage); }} />;
    }
    render(<Dock />);
    expect(screen.getAllByRole("slider")).toHaveLength(1);
    expect(screen.queryByLabelText("소품 불투명도")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "소품" }));
    expect(input.onSelectLayer).toHaveBeenCalledWith("소품", "lineart");
    fireEvent.change(screen.getByLabelText("소품 불투명도"), { target: { value: "35" } });
    fireEvent.click(screen.getByRole("button", { name: "소품 위로" }));
    fireEvent.click(screen.getByRole("button", { name: "소품 숨기기" }));
    expect(input.onChangeLayerOpacity).toHaveBeenCalledWith("소품", 0.35);
    expect(input.onMoveLayer).toHaveBeenCalledWith(1, -1);
    expect(input.onToggleVisibility).toHaveBeenCalledWith("소품");
    expect(screen.queryByLabelText("선화 불투명도")).toBeNull();
  });

  it("keeps all six generation modes reachable through the named AI section and respects the provider lock", () => {
    const input = props();
    const view = render(<LayeredStageLayerDock {...input} />);
    const summary = screen.getByText("AI로 이어 그리기");
    expect(summary.closest("details")?.open).toBe(false);
    fireEvent.click(summary);
    for (const name of ["스케치 초안 (1장)", "선화 생성 (1장)", "채색 생성 (1장)", "선화+채색 동시 (2장)", "영역 배경 추가 (1장)", "영역 군중 추가 (1장)"]) {
      fireEvent.click(screen.getByRole("button", { name }));
    }
    expect(vi.mocked(input.onGenerateRegion).mock.calls.map(([mode]) => mode)).toEqual([
      "sketch", "lineart", "coloring", "lineart-and-coloring", "background", "crowd",
    ]);
    view.rerender(<LayeredStageLayerDock {...input} generationDisabledReason="제공자 연결 필요" />);
    expect(screen.getByText("제공자 연결 필요")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "선화 생성 (1장)" }));
    expect(input.onGenerateRegion).toHaveBeenCalledTimes(6);
    expect((screen.getByLabelText("바꾸고 싶은 모습") as HTMLTextAreaElement).value).toBe("옷깃 수정");
  });
});
