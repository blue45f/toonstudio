// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readPsd } from "ag-psd";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildUnderpaintingCanvasImageElements,
  createDefaultUnderpaintingDemoLineart,
  exportUnderpaintingResultToPsdBlob,
  mergeUnderpaintingLayersIntoPages,
} from "./studio-underpainting-canvas-bridge";
import {
  consumeStudioUnderpaintingSyncRequest,
  convertAutoColorSeedsToUnderpaintingPins,
  requestStudioUnderpaintingOpen,
} from "./studio-underpainting-open-request";
import { runThreeLayerUnderpainting, type UnderpaintingOutputLayer } from "./studio-underpainting-three-layer-engine";
import { StudioUnderpaintingColorizePanel, type StudioUnderpaintingColorizePanelProps } from "./StudioUnderpaintingColorizePanel";

describe("3층 A~F 자동 밑색 · 명암 엔진 브리지 & 패널", () => {
  afterEach(() => {
    cleanup();
    consumeStudioUnderpaintingSyncRequest();
    vi.restoreAllMocks();
  });

  it("A~F 마킹 핀 배치, 첫 컷 팔레트 전파 토글, 광원 각도, 캔버스 삽입 커밋을 수행한다", async () => {
    const onCommit = vi.fn();
    const onActivity = vi.fn();
    render(
      <StudioUnderpaintingColorizePanel
        cutId="CUT-02"
        firstCutPalettes={{
          A: {
            label: "A",
            name: "주인공",
            baseRgb: [210, 140, 120],
            shadowRgb: [130, 80, 90],
            highlightRgb: [250, 220, 200],
          },
        }}
        onCommit={onCommit}
        onActivity={onActivity}
      />,
    );

    const canvas = screen.getByTestId("underpainting-live-canvas");
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: 200,
      height: 200,
      right: 200,
      bottom: 200,
      toJSON: () => ({}),
    } as DOMRect);

    fireEvent.click(screen.getByTestId("underpainting-label-C"));
    fireEvent.click(canvas, { clientX: 70, clientY: 60 });
    expect(screen.getByTestId("underpainting-status").textContent).toContain("인물 C");

    const propagateToggle = screen.getByTestId("underpainting-propagate-toggle") as HTMLInputElement;
    expect(propagateToggle.checked).toBe(true);
    fireEvent.click(propagateToggle);
    expect(propagateToggle.checked).toBe(false);

    fireEvent.click(screen.getByTestId("underpainting-light-top-right-45"));
    fireEvent.click(screen.getByTestId("underpainting-commit-canvas-btn"));

    await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1));
    const [result, job] = onCommit.mock.calls[0]!;
    expect(result.layers.map((layer: UnderpaintingOutputLayer) => layer.role)).toEqual([
      "lineart",
      "highlight",
      "shadow",
      "base",
    ]);
    expect(job.cutId).toBe("CUT-02");
    expect(job.propagateFromFirstCut).toBe(false);
    expect(onActivity).toHaveBeenCalled();
  });

  it("밑칠 반영을 기다리는 동안 버튼을 여러 번 눌러도 레이어가 중복으로 들어가지 않는다", async () => {
    let complete!: (value: boolean) => void;
    const onCommit = vi.fn(() => new Promise<boolean>((resolve) => { complete = resolve; }));
    render(<StudioUnderpaintingColorizePanel onCommit={onCommit} />);
    const button = screen.getByTestId("underpainting-commit-canvas-btn");
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onCommit).toHaveBeenCalledOnce();
    expect(button).toHaveProperty("disabled", true);
    expect(button.textContent).toContain("넣는 중");
    complete(false);
    await waitFor(() => expect(button).toHaveProperty("disabled", false));
    expect(screen.getByTestId("underpainting-status").textContent).toContain("넣지 못했어요");
  });

  it("비동기 오류와 거절 뒤에도 같은 밑칠로 재시도하고 성공할 때만 반영을 알린다", async () => {
    const onCommit = vi.fn<NonNullable<StudioUnderpaintingColorizePanelProps["onCommit"]>>()
      .mockRejectedValueOnce(new Error("원고 잠김"))
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const onActivity = vi.fn();
    render(<StudioUnderpaintingColorizePanel onCommit={onCommit} onActivity={onActivity} />);
    const button = screen.getByTestId("underpainting-commit-canvas-btn");
    const status = () => screen.getByTestId("underpainting-status").textContent;

    fireEvent.click(button);
    await waitFor(() => expect(status()).toContain("원고 잠김"));
    expect(onActivity).toHaveBeenLastCalledWith(status());
    fireEvent.click(button);
    await waitFor(() => expect(status()).not.toContain("원고 잠김"));
    expect(status()).toContain("넣지 못했어요");
    expect(onActivity).toHaveBeenLastCalledWith(status());
    expect(onActivity).not.toHaveBeenCalledWith(expect.stringContaining("캔버스에 반영했어요"));

    fireEvent.click(button);
    await waitFor(() => expect(status()).toContain("캔버스에 반영했어요"));
    expect(onCommit).toHaveBeenCalledTimes(3);
    expect(onCommit.mock.calls[2]?.[1]).toEqual(onCommit.mock.calls[0]?.[1]);
    expect(onActivity).toHaveBeenLastCalledWith(status());
  });

  it("실제 분리 레이어 4장을 bottom-to-top ImageEl 스택과 표준 PSD 파일로 내보낸다", async () => {
    const demo = createDefaultUnderpaintingDemoLineart(64, 64);
    const result = runThreeLayerUnderpainting(demo.image, {
      cutId: "CUT-09",
      lineartLayerId: "line-9",
      characterPalettes: {},
      markingStrokes: demo.defaultStrokes,
      outputMode: "base_shadow_highlight",
      shadingLevel: "cel_highlight",
      propagateFromFirstCut: true,
    });

    const elements = buildUnderpaintingCanvasImageElements(result, { width: 1080, height: 1350 }, "test");
    expect(elements).toHaveLength(4);
    expect(elements.map((el) => [el.layerRole, el.blendMode, Boolean(el.clipBelow), Boolean(el.locked)])).toEqual([
      ["color", "source-over", false, false],
      ["tone", "multiply", true, false],
      ["effect", "screen", true, false],
      ["lineart", "multiply", false, true],
    ]);
    expect(elements.every((el) => el.src.startsWith("data:image/png;base64,"))).toBe(true);

    const merged = mergeUnderpaintingLayersIntoPages([], undefined, elements);
    expect(merged.nextPages).toHaveLength(1);
    expect(merged.nextPages[0]?.elements).toHaveLength(4);

    const { blob, filename, layerCount } = await exportUnderpaintingResultToPsdBlob(result);
    expect(layerCount).toBe(4);
    expect(filename).toBe("CUT-09_3layer_underpainting.psd");
    const parsed = readPsd(await blob.arrayBuffer(), { skipLayerImageData: true, skipCompositeImageData: true });
    expect(parsed.children?.map((child) => child.name)).toEqual(["기본색", "음영", "하이라이트", "원본 선화 (잠금)"]);
    expect(parsed.children?.[3]?.blendMode).toBe("multiply");
  });

  it("틈새 닫기 반경 슬라이더와 미세 하이라이트(<24px²) 보호 토글이 실시간 SVG 단면도와 작업 파라미터에 반영된다", async () => {
    const onCommit = vi.fn();
    const { container } = render(<StudioUnderpaintingColorizePanel cutId="CUT-GAP" onCommit={onCommit} />);

    const glyph = container.querySelector('svg[data-visual-glyph="fill-gap-underpaint"]');
    expect(glyph?.getAttribute("aria-hidden")).toBe("true");
    expect(glyph?.getAttribute("data-gap-radius")).toBe("3");
    expect(glyph?.getAttribute("data-micro-protect")).toBe("true");

    fireEvent.change(screen.getByTestId("underpainting-gap-close-slider"), { target: { value: "9" } });
    fireEvent.click(screen.getByTestId("underpainting-micro-highlight-toggle"));

    const updatedGlyph = container.querySelector('svg[data-visual-glyph="fill-gap-underpaint"]');
    expect(updatedGlyph?.getAttribute("data-gap-radius")).toBe("9");
    expect(updatedGlyph?.getAttribute("data-micro-protect")).toBe("false");

    fireEvent.click(screen.getByTestId("underpainting-commit-canvas-btn"));
    await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1));
    const [, job] = onCommit.mock.calls[0]!;
    expect(job.gapCloseRadiusPx).toBe(9);
    expect(job.protectMicroDetailAreaPx).toBe(0);
  });

  it("AutoColorHints 시드 동기화 요청을 받으면 패널 마킹 핀에 반영한다", async () => {
    const pins = convertAutoColorSeedsToUnderpaintingPins(
      [{ id: "s1", x: 32, y: 16, color: [220, 120, 100, 255] }],
      64,
      64,
      "CUT-SYNC",
    );
    expect(pins.markingStrokes).toHaveLength(1);
    expect(pins.markingStrokes[0]?.label).toBe("A");

    requestStudioUnderpaintingOpen({
      cutId: "CUT-SYNC",
      sourceHintsSeedCount: 1,
      markingStrokes: pins.markingStrokes,
      characterPalettes: pins.characterPalettes,
    });

    render(<StudioUnderpaintingColorizePanel />);
    expect(screen.getByText(/색상 안내 핀 1개 연동/u)).toBeTruthy();
  });
});
