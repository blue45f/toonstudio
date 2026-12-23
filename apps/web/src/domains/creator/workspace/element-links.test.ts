import { describe, expect, it, vi } from "vitest";

import { runStudioInsertClip } from "../cuttoon-edit/studio-host-content-insert-helpers";
import { exportPageToSvg } from "../export/studio-svg-export";
import { captureLayerComp } from "../layer/studio-layer-comps";
import { applyStudioDocumentMergeBake, planStudioDocumentMergeBake } from "../layer/studio-layer-merge-document-bake";
import { createStudioLayerOperations, type StudioLayerOperationsContext } from "../layer/studio-layer-operations";
import { buildClipboardPayload, planClipboardPaste } from "../studio-page-meta";
import { instantiateStudioTemplateFrames } from "../template/studio-template-layout-controller";
import { createEmptyAnimationTimelineDoc } from "../timeline/anim-tracks";

import { followStudioElementLinks } from "./element-links";
import { duplicateMirroredPage, duplicatePageState } from "./pages";
import { copyStudioSmartShapeSnapshot } from "./smart-shape-copy";

import type { BubbleEl, DrawEl, El, FrameEl, ImageEl, TextEl } from "../studio-element-model";

const panel: FrameEl = { id: "panel", type: "frame", x: 20, y: 30, width: 100, height: 80 };
const ink: DrawEl = { id: "ink", type: "draw", kind: "freehand", points: [30, 60, 110, 60], stroke: "#111111", strokeWidth: 4, frameClipId: "panel" };
const shape: DrawEl = { id: "shape", type: "draw", kind: "ellipse", points: [40, 40, 90, 90], stroke: "#111111", strokeWidth: 1 };
const caption: TextEl = { id: "caption", type: "text", text: "대사", x: 40, y: 40, width: 50, fontSize: 10, fill: "#111111", rotation: 0, flowShapeId: "shape" };
const bubble: BubbleEl = {
  id: "bubble", type: "bubble", variant: "speech", text: "안녕", x: 200, y: 30, width: 80, height: 60, fill: "#ffffff", textFill: "#111111", rotation: 0,
  tailAnchorId: "ink", extraTailAnchorIds: ["panel", "gone"],
};
/** 연결된 요소가 연결의 대상보다 먼저 온다. */
const linked: El[] = [ink, panel, caption, shape, bubble];
const ids = (prefix: string) => { let count = 0; return () => `${prefix}-${++count}`; };
const page = { id: "page", elements: linked, bg: "#ffffff", bgGrad: null, canvasH: 400 };

describe("요소를 새 ID로 복사할 때의 연결", () => {
  it.each([
    { how: "복제", copy: () => duplicatePageState(page, ids("copy")) },
    { how: "좌우 반전 복제", copy: () => duplicateMirroredPage(page, ids("copy"), 720) },
  ])("페이지 $how: 컷·도형·꼬리의 연결이 복사한 요소를 가리킨다", ({ copy }) => {
    const { elements } = copy();
    const idOf = (id: string) => elements[linked.findIndex((element) => element.id === id)]?.id;
    expect(elements[0]).toMatchObject({ frameClipId: idOf("panel") });
    expect(elements[2]).toMatchObject({ flowShapeId: idOf("shape") });
    expect(elements[4]).toMatchObject({ tailAnchorId: idOf("ink"), extraTailAnchorIds: [idOf("panel")] });
    expect(new Set(elements.map(({ id }) => id)).size).toBe(linked.length);
    expect(exportPageToSvg({ width: 720, height: 400, elements: elements.filter((element) => element.type !== "adjustment") }).svg).toContain("clip-path");
    expect(linked[0]).toBe(ink);
  });

  it("복제한 페이지의 번역·검수·타임라인·콤프도 복사한 요소의 것이 되고, 좌우 반전이면 움직임도 반대로 간다", () => {
    const keyframes = [{ frameIndex: 0, frame: { id: "frame", src: "", durationMs: 100 }, transform: { x: 30, y: 5, rotation: 12, scaleX: 1, scaleY: 1 } }, { frameIndex: 4, frame: { id: "still", src: "", durationMs: 100 } }];
    const source = {
      ...page,
      dialogueI18n: { caption: { source: "대사", en: "Line" }, gone: { en: "Gone" } }, dialogueReview: { caption: { en: "approved" as const } },
      animTimeline: { ...createEmptyAnimationTimelineDoc(), tracks: { ink: keyframes, gone: keyframes } },
      layerComps: [captureLayerComp("밤", linked.map(({ id }) => ({ id, visible: id !== "ink", opacity: 1 })))],
    };
    const copies = [duplicatePageState(source, ids("copy")), duplicateMirroredPage(source, ids("copy"), 720)] as const;
    for (const copy of copies) {
      const idOf = (id: string) => copy.elements[linked.findIndex((element) => element.id === id)]?.id ?? "";
      expect(copy.dialogueI18n).toEqual({ [idOf("caption")]: { source: "대사", en: "Line" } });
      expect(copy.dialogueReview).toEqual({ [idOf("caption")]: { en: "approved" } });
      expect(Object.keys(copy.animTimeline.tracks)).toEqual([idOf("ink")]);
      expect(copy.layerComps[0]?.layerStates[idOf("ink")]).toMatchObject({ layerId: idOf("ink"), visible: false });
    }
    expect(duplicatePageState({ ...source, layerComps: [{ name: "깨진 콤프" }] as never }, ids("copy"))).not.toHaveProperty("layerComps");
    const [plain, mirrored] = copies.map(({ animTimeline }) => Object.values(animTimeline.tracks)[0]);
    expect(plain).toEqual(keyframes);
    expect(mirrored).toEqual([{ ...keyframes[0], transform: { x: -30, y: 5, rotation: -12, scaleX: 1, scaleY: 1 } }, keyframes[1]]);
    expect(source.animTimeline.tracks.ink).toBe(keyframes);
  });

  it("같은 페이지에 붙이면 함께 복사하지 않은 컷의 연결을 남기고, 다른 페이지에 붙이면 푼다", () => {
    const payload = buildClipboardPayload([ink], { canvasW: 720, canvasH: 400, pageId: "page" }, 1);
    const paste = (pageId: string) => planClipboardPaste(payload, { canvasW: 720, canvasH: 400, pageId }, ids("copy"))?.els[0];
    expect(paste("page")).toHaveProperty("frameClipId", "panel");
    expect(paste("other")).not.toHaveProperty("frameClipId");
    const both = buildClipboardPayload([ink, panel], { canvasW: 720, canvasH: 400, pageId: "page" }, 1);
    expect(planClipboardPaste(both, { canvasW: 720, canvasH: 400, pageId: "page" }, ids("copy"))?.els[0]).toHaveProperty("frameClipId", "copy-2");
  });

  it("보관한 클립을 넣으면 함께 보관한 컷에 연결하고, 컷 없이 보관한 레이어의 연결은 푼다", () => {
    const insert = (els: readonly El[]): readonly El[] => {
      const commit = vi.fn((_next: El[]) => true);
      runStudioInsertClip({
        clip: { id: "clip", name: "컷", createdAt: 1, els: [...els] }, setError: vi.fn(), spawnCenter: () => [0, 0], shiftEl: (element) => element,
        masterEditMode: false, groups: [], elements: [], commit, setMenu: vi.fn(), setTool: vi.fn(),
      });
      return commit.mock.calls[0]?.[0] ?? [];
    };
    const [copiedInk, copiedPanel] = insert([ink, panel]);
    expect(copiedPanel?.id).not.toBe("panel");
    expect(copiedInk).toMatchObject({ frameClipId: copiedPanel?.id });
    expect(insert([ink])[0]).not.toHaveProperty("frameClipId");
  });

  it("꼬리가 향하던 요소를 하나도 복사하지 않으면 빈 목록을 남기지 않고, 연결이 아닌 값은 건드리지 않는다", () => {
    const copied = followStudioElementLinks({ ...bubble, id: "copy" }, new Map(), false);
    expect(copied).not.toHaveProperty("extraTailAnchorIds");
    expect(copied).toMatchObject({ id: "copy", text: "안녕", x: 200 });
    // 발행은 새 객체를 고친 요소로 보므로, 바뀐 연결이 없으면 같은 객체여야 한다.
    expect(followStudioElementLinks(bubble, new Map(), true)).toBe(bubble);
    expect(followStudioElementLinks(bubble, new Map([["ink", "ink"], ["panel", "panel"], ["gone", "gone"]]), false)).toBe(bubble);
    expect(followStudioElementLinks(bubble, new Map([["ink", "ink"], ["panel", "panel"]]), false).extraTailAnchorIds).toEqual(["panel"]);
  });

  it("맞춘 도형이 간직한 원래 획도 복사한 도형과 같은 컷에 연결한다", () => {
    const original: DrawEl = { ...ink, id: "shape", frameClipId: "panel" };
    const source: DrawEl = { ...shape, kind: "line", points: [30, 60, 110, 60], frameClipId: "panel", smartShape: { version: 1, kind: "line", original } };
    expect(copyStudioSmartShapeSnapshot(source, { ...source, id: "copy", frameClipId: "copy-panel" }).smartShape?.original).toMatchObject({ id: "copy", frameClipId: "copy-panel" });
    const { frameClipId, ...loose } = source;
    expect(frameClipId).toBe("panel");
    expect(copyStudioSmartShapeSnapshot(source, { ...loose, id: "copy" }).smartShape?.original).not.toHaveProperty("frameClipId");
  });
});

describe("컷이 없어질 때의 연결", () => {
  it("컷을 지우면 남은 레이어의 연결도 같은 커밋에서 풀린다", () => {
    const other: DrawEl = { ...ink, id: "other", frameClipId: "other-panel" };
    const elements: El[] = [panel, ink, { ...panel, id: "other-panel" }, other];
    const commit = vi.fn<StudioLayerOperationsContext["commit"]>(() => true);
    const operations = createStudioLayerOperations({
      markStudioDocumentChanged: () => true, elements, groups: [], elementById: new Map(elements.map((element) => [element.id, element])),
      selected: null, selectedId: null, activePage: { id: "page", elements, bg: "#ffffff", bgGrad: null, canvasH: 400 },
      animTimeline: createEmptyAnimationTimelineDoc(), masterEditMode: false, pageEditLocked: false, activeSurfaceReviewLocked: false,
      layerMergeBusy: false, extendedBlendMode: "marker", extendedBlendOpacity: 1,
      coalesceKeyRef: { current: null }, activeGroupIdRef: { current: null }, marqueeIdsRef: { current: [] }, currentCanvasSelectionIds: () => [],
      beginLiveResourceEditAsync: async () => true, endLiveResourceEdit: () => {}, commit, updateActivePage: () => {}, patchLayerItems: () => {},
      moveLayer: () => {}, applyGroupSelectionState: () => {}, setError: () => {}, setLayerMergeBusy: () => {}, setSelectedId: () => {},
      setMarqueeIds: () => {}, setActiveGroupId: () => {}, announceDrawingShortcut: () => {},
    });
    expect(operations.deleteLayerElements(["panel"])).toBe(true);
    const [next] = commit.mock.calls[0] ?? [];
    expect(next?.map(({ id }) => id)).toEqual(["ink", "other-panel", "other"]);
    expect(next?.[0]).not.toHaveProperty("frameClipId");
    expect(next?.[2]).toBe(other);
  });

  it("컷 틀을 바꾸면 옛 컷의 연결을 풀어 새 컷에 놓인 자리로 담기게 한다", () => {
    const next = instantiateStudioTemplateFrames([{ x: 0, y: 0, width: 300, height: 200 }], [panel, ink], ids("frame"));
    expect(next.map(({ id }) => id)).toEqual(["frame-1", "ink"]);
    expect(next[1]).not.toHaveProperty("frameClipId");
  });

  it("컷을 다른 레이어와 합치면 남은 레이어의 연결을 푼다", () => {
    const elements: El[] = [panel, shape, ink];
    const planned = planStudioDocumentMergeBake({
      plan: { sources: [{ id: "panel", zIndex: 0 }, { id: "shape", zIndex: 1 }], removeIds: ["panel", "shape"], insertIndex: 0, resultName: "합친 그림" },
      pageId: "page", width: 300, height: 200, elements,
    } as unknown as Parameters<typeof planStudioDocumentMergeBake>[0]);
    if (!planned.ok) throw new Error(planned.code);
    const merged: ImageEl = { id: "merged", type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 300, height: 200, rotation: 0 };
    const next = applyStudioDocumentMergeBake(elements, planned.plan, merged);
    expect(next.map(({ id }) => id)).toEqual(["merged", "ink"]);
    expect(next[1]).not.toHaveProperty("frameClipId");
  });
});
