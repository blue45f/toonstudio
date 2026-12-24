import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { acknowledgeStudioRasterImagePresentationDraw, registerStudioMountedRasterImagePresentation } from "../render/studio-raster-image-presentation";
import { addStudioScreenPicture, isStudioScreenPictureReady, type StudioScreenPictureUser } from "../render/studio-screen-picture-pool";
import { studioKonvaRuntime as Konva } from "../render/studio-konva-runtime";
import { STUDIO_KONVA_DOCUMENT_SHADOW_NAME } from "../workspace/single-object-drag-layer";
import { planLayerCompsBatchExport, type StudioLayerComp } from "./studio-layer-comps";
import { captureStudioLayerCompImage, describeLayerCompsBatchExport, executeLayerCompsBatchExport, type LayerCompMissingPictures } from "./studio-layer-comp-batch-export";
import type { El } from "../studio-element-model";
import type { LayerGroup } from "./layers";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const clean of cleanups.splice(0)) clean(); vi.unstubAllGlobals(); vi.useRealTimers(); });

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
    expect(await executeLayerCompsBatchExport({ ...input, captureStageDataUrl: () => { look(); return null; } })).toEqual({ exportedCount: 0, fileNames: [], missing: [] });
    look();
    // 켜고, 떠내고, 되돌리는 동안에는 원본으로 바로 보인다.
    expect(seen).toEqual([false, true, true, true, false]);
    await expect(executeLayerCompsBatchExport({ ...input, captureStageDataUrl: () => { throw new Error("떠내지 못함"); } })).rejects.toThrow("떠내지 못함");
    expect(isStudioScreenPictureReady(picture)).toBe(false);
    remove();
  });

  it("보기마다 같은 기록을 건네고, 빠진 그림을 이름으로 돌려준다", async () => {
    const image = (id: string, name?: string): El => ({ id, type: "image", src: "a", x: 0, y: 0, width: 1, height: 1, rotation: 0, ...(name === undefined ? {} : { name }) });
    const comps: StudioLayerComp[] = ["하나", "둘", "셋"].map((name) => ({ id: name, name, createdAt: 1, layerStates: {} }));
    const given: LayerCompMissingPictures[] = [];
    const restored = vi.fn();
    const result = await executeLayerCompsBatchExport({
      jobs: planLayerCompsBatchExport(comps, "ep01", "png"), comps, elements: [image("a", "배경"), image("b"), image("c", "인물")], groups: [],
      applySnapshotWithoutHistory: restored, triggerDownload: vi.fn(), waitForPaint: async () => undefined,
      captureStageDataUrl: (missing) => {
        given.push(missing);
        for (const id of ["b", "a", "마스터"].slice(0, given.length)) missing.set(id, true);
        return given.length === 2 ? null : "data:image/png;base64,AAAA";
      },
    });
    expect(new Set(given).size).toBe(1);
    // 가운데 보기를 떠내지 못해도 나머지는 내보낸다.
    expect(result).toEqual({ exportedCount: 2, fileNames: ["ep01_하나.png", "ep01_셋.png"], missing: ["이미지", "배경", "마스터 페이지의 그림"] });
    expect(restored).toHaveBeenCalledTimes(4);
  });
});

describe("describeLayerCompsBatchExport", () => {
  const describeResult = (exportedCount: number, missing: readonly string[] = []) => describeLayerCompsBatchExport(3, { exportedCount, fileNames: [], missing });

  it("내보내지 않은 보기와, 빠진 채로 내보낸 그림을 알린다", () => {
    expect(describeResult(3)).toBe("레이어 보기 3개를 내보냈어요.");
    expect(describeResult(1)).toBe("레이어 보기 1개를 내보냈어요. 2개는 그림을 다 그리지 못해 내보내지 않았어요.");
    expect(describeResult(3, ["배경"])).toBe("레이어 보기 3개를 내보냈어요. 그림 1개는 불러오지 못해 빠졌어요(배경).");
  });

  it("같은 이름은 한 번만, 이름은 셋까지만 적는다", () => {
    expect(describeResult(3, ["이미지", "배경", "이미지"])).toMatch(/그림 3개는 불러오지 못해 빠졌어요\(이미지, 배경\)\.$/u);
    expect(describeResult(3, ["가", "나", "다", "라"])).toMatch(/그림 4개는 불러오지 못해 빠졌어요\(가, 나, 다 등\)\.$/u);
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
    const url = await captureStudioLayerCompImage(shown, geometry, new Map());
    const { size, at } = await pixelsOf(url!);
    expect(size).toEqual([40, 30]);
    expect([at(2, 2), at(17, 27), at(22, 2), at(37, 27)]).toEqual([[255, 0, 0, 255], [255, 0, 0, 255], [255, 255, 255, 255], [255, 255, 255, 255]]);
    expect([shown.width(), shown.scaleX(), shown.x(), shown.getLayers().every((layer) => layer.isVisible())]).toEqual([30, 2, -20, true]);
    shown.destroy();
  });

  /** 켜 둔 그림. `isDrawn`이면 무대를 그릴 때마다 그려졌다고 알린다. */
  function picture(shown: ReturnType<typeof stage>, elementId: string, isDrawn: boolean) {
    const identity = { elementId, src: "data:image/png;base64,AAAA" };
    const state = { isDrawn };
    const [layer] = shown.getLayers();
    const tell = () => { if (state.isDrawn) acknowledgeStudioRasterImagePresentationDraw(identity); };
    layer!.on(`draw.${elementId}`, tell);
    const unregister = registerStudioMountedRasterImagePresentation(identity);
    cleanups.push(() => { unregister(); layer!.off(`draw.${elementId}`, tell); });
    return state;
  }
  /** 떠내는 데 걸린 시간(초)과 결과. 시간은 `limit`초까지 흘려보낸다. */
  async function capture(shown: ReturnType<typeof stage>, missing: LayerCompMissingPictures, limit = 30) {
    const done = vi.fn();
    const running = captureStudioLayerCompImage(shown, geometry, missing).then(done);
    let seconds = 0;
    for (await vi.advanceTimersByTimeAsync(0); done.mock.calls.length === 0 && seconds < limit; seconds += 0.5) await vi.advanceTimersByTimeAsync(500);
    if (done.mock.calls.length > 0) await running;
    return { seconds, url: done.mock.calls[0]?.[0] as string | null | undefined };
  }
  const PNG = expect.stringMatching(/^data:image\/png;base64,/u);

  it("방금 켠 그림이 그려진 뒤에 떠낸다", async () => {
    vi.useFakeTimers();
    const shown = stage();
    const late = picture(shown, "늦은 그림", false);
    const missing: LayerCompMissingPictures = new Map();
    const redraw = vi.spyOn(shown, "batchDraw");
    setTimeout(() => { late.isDrawn = true; shown.draw(); }, 5000);
    const { seconds, url } = await capture(shown, missing);
    // 그린 것을 알리도록 무대를 다시 그리게 한다.
    expect(redraw).toHaveBeenCalled();
    expect(seconds).toBeGreaterThanOrEqual(5);
    expect(seconds).toBeLessThan(7);
    expect([url, [...missing]]).toEqual([PNG, []]);
    shown.destroy();
  });

  it("끝내 오지 않은 그림은 빠진 채로 떠내고, 다음 보기에서는 그 그림을 다시 기다리지 않는다", async () => {
    vi.useFakeTimers();
    const shown = stage();
    picture(shown, "깨진 그림", false);
    const missing: LayerCompMissingPictures = new Map();
    const first = await capture(shown, missing);
    expect([first.url, [...missing.keys()]]).toEqual([PNG, ["깨진 그림"]]);
    expect(first.seconds).toBeGreaterThanOrEqual(15);
    expect(await capture(shown, missing)).toEqual({ seconds: 0, url: PNG });
    // 다른 그림은 여전히 기다린다.
    const late = picture(shown, "늦은 그림", false);
    setTimeout(() => { late.isDrawn = true; shown.draw(); }, 3000);
    const third = await capture(shown, missing);
    expect(third.seconds).toBeGreaterThanOrEqual(3);
    expect(third.seconds).toBeLessThan(5);
    expect([...missing.keys()]).toEqual(["깨진 그림"]);
    shown.destroy();
  });

  it("늦게라도 온 그림은 다시 기다리고, 한 번 빠졌던 것은 그대로 알린다", async () => {
    vi.useFakeTimers();
    const shown = stage();
    const slow = picture(shown, "느린 그림", false);
    const missing: LayerCompMissingPictures = new Map();
    await capture(shown, missing);
    slow.isDrawn = true;
    expect((await capture(shown, missing)).seconds).toBe(0);
    slow.isDrawn = false;
    setTimeout(() => { slow.isDrawn = true; shown.draw(); }, 2000);
    const { seconds } = await capture(shown, missing);
    expect(seconds).toBeGreaterThanOrEqual(2);
    expect(seconds).toBeLessThan(4);
    expect([...missing.keys()]).toEqual(["느린 그림"]);
    shown.destroy();
  });

  it("떠내다 실패하면 그 보기만 없던 것으로 하고 무대를 되돌린다", async () => {
    const shown = stage();
    vi.spyOn(shown, "toDataURL").mockImplementation(() => { throw new Error("보정 레이어 준비가 끝나지 않음"); });
    expect(await captureStudioLayerCompImage(shown, geometry, new Map())).toBeNull();
    expect([shown.width(), shown.scaleX(), shown.x(), shown.getLayers().every((layer) => layer.isVisible())]).toEqual([30, 2, -20, true]);
    shown.destroy();
  });
});
