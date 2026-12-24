import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { acknowledgeStudioRasterImagePresentationDraw, registerStudioMountedRasterImagePresentation } from "../render/studio-raster-image-presentation";
import { addStudioScreenPicture, isStudioScreenPictureReady, type StudioScreenPictureUser } from "../render/studio-screen-picture-pool";
import { studioKonvaRuntime as Konva } from "../render/studio-konva-runtime";
import { STUDIO_KONVA_DOCUMENT_SHADOW_NAME } from "../workspace/single-object-drag-layer";
import { planLayerCompsBatchExport, type StudioLayerComp } from "./studio-layer-comps";
import { captureStudioLayerCompImage, executeLayerCompsBatchExport } from "./studio-layer-comp-batch-export";
import type { El } from "../studio-element-model";
import type { LayerGroup } from "./layers";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("executeLayerCompsBatchExport", () => {
  it("exports each saved layer comp and restores original visibility without polluting state", async () => {
    let currentEls: El[] = [
      { id: "line", type: "image", src: "a", x: 0, y: 0, width: 100, height: 100, rotation: 0, hidden: false },
      { id: "bubble", type: "bubble", variant: "speech", text: "안녕", x: 10, y: 10, width: 50, height: 30, fill: "#ffffff", textFill: "#111111", rotation: 0, hidden: false },
    ];
    let currentGroups: LayerGroup[] = [{ id: "g1", name: "배경", hidden: false }];
    const comps: StudioLayerComp[] = [
      {
        id: "clean",
        name: "클린본",
        createdAt: 1,
        layerStates: {
          line: { layerId: "line", visible: true, opacity: 1 },
          bubble: { layerId: "bubble", visible: false, opacity: 1 },
        },
        groupStates: { g1: { groupId: "g1", visible: true } },
      },
      {
        id: "night",
        name: "야간",
        createdAt: 2,
        layerStates: {
          line: { layerId: "line", visible: true, opacity: 0.7 },
          bubble: { layerId: "bubble", visible: true, opacity: 1 },
        },
        groupStates: { g1: { groupId: "g1", visible: false } },
      },
    ];
    const jobs = planLayerCompsBatchExport(comps, "ep01", "png");
    const capturedStates: boolean[] = [];
    const downloads = vi.fn();

    const result = await executeLayerCompsBatchExport({
      jobs,
      comps,
      elements: currentEls,
      groups: currentGroups,
      applySnapshotWithoutHistory: (els, groups) => {
        currentEls = els;
        currentGroups = groups;
      },
      captureStageDataUrl: () => {
        capturedStates.push(Boolean(currentEls.find((e) => e.id === "bubble")?.hidden));
        return `data:image/png;base64,${capturedStates.length}`;
      },
      triggerDownload: downloads,
      waitForPaint: async () => {},
    });

    expect(result.exportedCount).toBe(2);
    expect(capturedStates).toEqual([true, false]);
    expect(downloads).toHaveBeenCalledTimes(2);
    expect(downloads).toHaveBeenNthCalledWith(1, "ep01_클린본.png", "data:image/png;base64,1");
    expect(currentEls.find((e) => e.id === "bubble")?.hidden).toBe(false);
    expect(currentGroups[0]?.hidden).toBe(false);
  });

  it("보기를 켜고 화면이 그려진 뒤에 떠내며, 되돌린 것이 그려질 때까지 기다린다", async () => {
    const steps: string[] = [];
    const comps: StudioLayerComp[] = ["하나", "둘"].map((name) => ({ id: name, name, createdAt: 1, layerStates: {} }));
    await executeLayerCompsBatchExport({
      jobs: planLayerCompsBatchExport(comps, "ep01", "png"), comps, elements: [], groups: [],
      applySnapshotWithoutHistory: () => { steps.push("바꾸기"); },
      waitForPaint: async () => { steps.push("그리기"); },
      captureStageDataUrl: () => { steps.push("떠내기"); return "data:image/png;base64,AAAA"; },
      triggerDownload: () => { steps.push("받기"); },
    });
    const each = ["바꾸기", "그리기", "떠내기", "받기"];
    expect(steps).toEqual([...each, ...each, "바꾸기", "그리기"]);
  });

  it("내보내는 동안에는 큰 그림이 화면용 그림을 기다리지 않는다", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(() => new Promise(() => undefined)));
    const picture: StudioScreenPictureUser = { src: "data:image/png;base64,AAAA", width: 8000, height: 6000, wanted: 1, need: undefined, notify: () => undefined };
    const remove = addStudioScreenPicture(picture);
    const seen: boolean[] = [];
    const look = () => { seen.push(isStudioScreenPictureReady(picture)); };
    const comps: StudioLayerComp[] = [{ id: "하나", name: "하나", createdAt: 1, layerStates: {} }];
    const input = { jobs: planLayerCompsBatchExport(comps, "ep01", "png"), comps, elements: [], groups: [], applySnapshotWithoutHistory: look, triggerDownload: vi.fn(), waitForPaint: async () => undefined };
    look();
    expect(await executeLayerCompsBatchExport({ ...input, captureStageDataUrl: () => { look(); return null; } })).toEqual({ exportedCount: 0, fileNames: [] });
    look();
    // 켜고, 떠내고, 되돌리는 동안에는 원본으로 바로 보인다.
    expect(seen).toEqual([false, true, true, true, false]);
    await expect(executeLayerCompsBatchExport({ ...input, captureStageDataUrl: () => { throw new Error("떠내지 못함"); } })).rejects.toThrow("떠내지 못함");
    expect(isStudioScreenPictureReady(picture)).toBe(false);
    remove();
  });
});

describe("captureStudioLayerCompImage", () => {
  /** 40×30 문서를 두 배로 확대하고 밀어 둔 무대. 문서는 왼쪽 절반이 빨강, 종이는 흰색이고 격자는 초록이다. */
  function stage() {
    const { stage: shown } = createStudioKonvaPixels(30, 30);
    shown.setAttrs({ scaleX: 2, scaleY: 2, x: -20, y: -10 });
    const [paper, artwork, guides] = [new Konva.Layer(), new Konva.Layer(), new Konva.Layer()];
    paper.add(new Konva.Rect({ name: "bg", width: 40, height: 30, fill: "#fff" }));
    const document = new Konva.Group({ name: STUDIO_KONVA_DOCUMENT_SHADOW_NAME });
    document.add(new Konva.Rect({ width: 20, height: 30, fill: "#f00" }));
    artwork.add(document);
    guides.add(new Konva.Rect({ width: 40, height: 30, fill: "#0f0", opacity: 0.5 }));
    shown.add(paper, artwork, guides);
    shown.draw();
    return shown;
  }
  const geometry = { documentWidth: 40, documentHeight: 30, effectiveScale: 2 };
  async function pixelsOf(url: string) {
    const image = Konva.Util.createImageElement();
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
    const canvas = Konva.Util.createCanvasElement();
    [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    return { size: [canvas.width, canvas.height], at: (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data] };
  }

  it("보기를 확대하고 옮겨 두었어도 문서만 원래 크기로 떠내고, 무대를 되돌린다", async () => {
    const shown = stage();
    const url = await captureStudioLayerCompImage(shown, geometry);
    const { size, at } = await pixelsOf(url!);
    expect(size).toEqual([40, 30]);
    expect([at(2, 2), at(17, 27), at(22, 2), at(37, 27)]).toEqual([[255, 0, 0, 255], [255, 0, 0, 255], [255, 255, 255, 255], [255, 255, 255, 255]]);
    expect([shown.width(), shown.scaleX(), shown.x(), shown.getLayers().every((layer) => layer.isVisible())]).toEqual([30, 2, -20, true]);
    shown.destroy();
  });

  it("방금 켠 그림이 그려진 뒤에 떠내고, 끝내 그려지지 않으면 떠내지 않는다", async () => {
    vi.useFakeTimers();
    const shown = stage();
    const identity = { elementId: "그림", src: "data:image/png;base64,AAAA" };
    const unregister = registerStudioMountedRasterImagePresentation(identity);
    const redraw = vi.spyOn(shown, "batchDraw");
    const done = vi.fn();
    const capture = captureStudioLayerCompImage(shown, geometry).then(done);
    await vi.advanceTimersByTimeAsync(5000);
    expect(done).not.toHaveBeenCalled();
    // 그린 것을 알리도록 무대를 다시 그리게 한다.
    expect(redraw).toHaveBeenCalled();
    acknowledgeStudioRasterImagePresentationDraw(identity);
    await capture;
    expect(done).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^data:image\/png;base64,/));
    const missed = captureStudioLayerCompImage(shown, geometry);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await missed).toBeNull();
    unregister();
    shown.destroy();
  });
});
