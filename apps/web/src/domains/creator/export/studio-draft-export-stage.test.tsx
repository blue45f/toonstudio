import { afterEach, describe, expect, it } from "vitest";

import { StudioCanvasViewportDocumentLayer } from "../canvas/StudioCanvasViewportDocumentLayer";
import { useStudioCaptureStage } from "../canvas/use-studio-capture-stage";
import { studioDocumentLayerProps } from "../__fixtures__/studio-document-layer-pixels.test-support";
import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { exportWithStudioDraftChoice, setStudioDraftExportChoice } from "./studio-draft-export";

import type { DrawEl, El } from "../studio-element-model";

const SIZE = { width: 60, height: 40 };
const NOTHING: ReadonlySet<string> = new Set();
const line = (id: string, y: number, extra: Partial<DrawEl> = {}): DrawEl => ({
  id, type: "draw", kind: "line", mode: "pen", points: [5, y, 55, y], stroke: "#111111", strokeWidth: 6, opacity: 1, ...extra,
});
const elements: El[] = [line("sketch", 10, { layerRole: "rough" }), line("ink", 30)];
const master: El[] = [line("shared-sketch", 20, { layerRole: "rough" })];

function Stage() {
  const { hiddenIds, masterElements } = useStudioCaptureStage({ hiddenForMe: NOTHING, page: { elements, groups: [] }, masterElements: master, capturing: true, exporting: true });
  return <StudioCanvasViewportDocumentLayer {...studioDocumentLayerProps(SIZE, elements, { isExporting: true, localHiddenElementIds: hiddenIds, masterRenderEls: masterElements })} />;
}

afterEach(() => setStudioDraftExportChoice("ask"));

describe("화면을 찍어 내보낼 때의 캔버스", () => {
  it("빼기로 고르면 내보내는 동안만 밑그림이 그려지지 않는다", async () => {
    const pixels = createStudioKonvaPixels(SIZE.width, SIZE.height);
    // 저장소가 바뀌면 React가 스스로 다시 그린다. 같은 노드를 다시 넘기면 그 결과가 바로 반영된다.
    const drawn = () => {
      pixels.render(<Stage />);
      return { sketch: pixels.pixel(30, 10)[3], shared: pixels.pixel(30, 20)[3], ink: pixels.pixel(30, 30)[3] };
    };
    const everything = { sketch: 255, shared: 255, ink: 255 };
    setStudioDraftExportChoice("include");
    await expect(exportWithStudioDraftChoice(2, async () => drawn())).resolves.toEqual(everything);
    setStudioDraftExportChoice("exclude");
    await expect(exportWithStudioDraftChoice(2, async () => drawn())).resolves.toEqual({ sketch: 0, shared: 0, ink: 255 });
    expect(drawn()).toEqual(everything);
  });
});
