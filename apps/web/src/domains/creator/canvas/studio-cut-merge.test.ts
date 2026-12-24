import { isStudioAutoColorLayerPairElement } from "@toonstudio/contracts/studio-auto-color-layer-pair";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { planStudioSplitFrameSelected } from "../cuttoon-edit/studio-host-canvas-element-helpers";
import { createAutoColorPairFixture } from "../fill/studio-auto-color-layer-pair-test-fixture";
import { studioDrawElementToCrdtStroke } from "../live/studio-crdt-draw-bridge";
import { studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";
import { studioPageToCrdtPage } from "../live/studio-crdt-page-payload";
import { createEmptyStudioCommentsDocument, type StudioCommentsDocument } from "../review/comments";
import { createStudioDeferredStrokeCommitEngine, type StudioDeferredStrokeCommitEngineContext } from "../studio-cuttoon-editor/studio-deferred-stroke-commit";
import { loadPolygonClipping } from "../vector/studio-polygon-union";
import { commitStudioSmartShapeEdit, restoreStudioSmartShapeOriginal } from "../workspace/smart-shape-edit";
import { applyStudioPageMove } from "./studio-page-canvas-size";
import { planStudioCutMerge, type StudioCutMerge, type StudioCutMergeResult } from "./studio-cut-merge";

import type { LayerGroup } from "../layer/layers";
import type { PageState } from "../project/page-state";
import type { DrawEl, El } from "../studio-element-model";
import type { StudioPolygonClipping } from "./studio-cut-outline";

type Cut = Extract<El, { type: "frame" }>;

let clipping: StudioPolygonClipping;
beforeAll(async () => { clipping = await loadPolygonClipping(); });

const cut = (id: string, x: number, y: number, width: number, height: number, extra: Partial<Cut> = {}): Cut => ({ id, type: "frame", x, y, width, height, ...extra });
const picture = (id: string, x: number, y: number, width: number, height: number, extra: Partial<Extract<El, { type: "image" }>> = {}): El =>
  ({ id, type: "image", src: `/${id}.png`, x, y, width, height, rotation: 0, ...extra });
const folder = (id: string, name = "컷 폴더 · 컷", extra: Partial<LayerGroup> = {}): LayerGroup => ({ id, name, collapsed: false, hidden: false, locked: false, ...extra });
const page = (elements: El[], groups: LayerGroup[] = [], extra: Partial<PageState> = {}): PageState =>
  ({ id: "A", elements, groups, bg: "#ffffff", bgGrad: null, canvasH: 1000, ...extra });

const upper = cut("upper", 24, 24, 672, 230), lower = cut("lower", 24, 278, 672, 230);
const whole = { x: 24, y: 24, width: 672, height: 484 };

const merge = (source: PageState, ids: string[] = ["upper", "lower"], teamThreads: Parameters<typeof planStudioCutMerge>[1]["teamThreads"] = []): StudioCutMergeResult =>
  planStudioCutMerge(source, { selectedIds: ids, teamThreads, clipping });
const merged = (source: PageState, ids?: string[], teamThreads?: Parameters<typeof merge>[2]): StudioCutMerge => {
  const result = merge(source, ids, teamThreads);
  if (!result.ok) throw new Error(result.reason);
  return result.merge;
};
const reasonOf = (source: PageState, ids?: string[]) => { const result = merge(source, ids); return result.ok ? null : result.reason; };
const byId = (list: readonly El[]) => Object.fromEntries(list.map((element) => [element.id, element])) as Record<string, El>;
const idsOf = (list: readonly El[]) => list.map(({ id }) => id);

describe("컷 둘을 하나로 합치기", () => {
  it("간격을 메운 컷 하나가 먼저 읽는 컷의 번호로 남고, 그림은 옮기거나 지우지 않는다", () => {
    const [ink, mark] = [picture("ink", 40, 40, 300, 180), picture("mark", 60, 300, 300, 180)];
    const { move, cutId, notes } = merged(page([lower, upper, ink, mark]), ["lower", "upper"]);
    expect(cutId).toBe("upper");
    expect(idsOf(move.elements)).toEqual(["upper", "ink", "mark"]);
    expect(move.elements[0]).toEqual({ id: "upper", type: "frame", ...whole });
    expect(move.elements[1]).toBe(ink);
    expect(move.elements[2]).toBe(mark);
    expect(move.size).toEqual({ width: 720, height: 1000 });
    expect(notes).toMatchObject({ gap: 24, hasOtherLook: false, joinedTwins: 0, revealed: [], foldersStayApart: false, leftTeamPins: 0 });
  });

  it("양옆에 놓인 컷은 조금 어긋나 있어도 왼쪽 컷이 먼저다", () => {
    const left = cut("left", 24, 30, 300, 400), right = cut("right", 344, 29, 352, 401);
    expect(merged(page([right, left]), ["right", "left"]).cutId).toBe("left");
  });

  it("나누었다가 합치면 나누기 전의 원고로 돌아온다", () => {
    const look: Partial<Cut> = { name: "골목", bg: "data:image/png;base64,AA==", bgColor: "#101010", stroke: "#ff0000", strokeWidth: 6, storyBeat: { type: "setup", summary: "비가 온다" } };
    const whole = cut("whole", 24, 24, 672, 485, look);
    const contents = [
      picture("top", 40, 40, 300, 160, { frameClipId: "whole" }), picture("low", 40, 320, 300, 160, { frameClipId: "whole" }), picture("loose", 60, 60, 200, 90),
      // 두 컷에 걸쳐 나눌 때 한 장씩 더 생기는 그림과 음영.
      picture("cover", 0, 0, 720, 530, { opacity: 0.5, frameClipId: "whole" }), picture("shade", 0, 0, 720, 530, { clipBelow: true, frameClipId: "whole" }),
    ];
    const groups = [folder("own", "컷 폴더 · 골목")];
    let count = 0;
    const split = planStudioSplitFrameSelected({
      frame: whole, orientation: "horizontal", panelSplitRatio: 40, panelGutter: 30, elements: [picture("paper", 0, 0, 720, 1000), whole, ...contents], groups, allocateId: () => `new-${++count}`,
    })!;
    expect(split.elements).toHaveLength(1 + 2 + contents.length + 2);
    const halves = split.elements.filter(({ type }) => type === "frame").map(({ id }) => id);
    const { move, cutId } = merged(page(split.elements, split.groups), halves);
    expect(move.elements.map((element) => (element.id === cutId ? { ...element, id: "whole" } : "frameClipId" in element ? { ...element, frameClipId: "whole" } : element)))
      .toEqual([picture("paper", 0, 0, 720, 1000), whole, ...contents]);
    expect(move.records.groups).toHaveLength(1);
  });

  describe("컷을 나눌 때 한 장 더 생긴 그림", () => {
    const whole = { x: 40, y: 40, width: 600, height: 440 };
    const twin = (id: string, frameClipId: string, extra: Partial<Extract<El, { type: "image" }>> = {}) => picture(id, whole.x, whole.y, whole.width, whole.height, { name: "하늘", src: "/sky.png", frameClipId, ...extra });

    it("그대로면 한 장으로 모으고, 그것을 가리키던 말풍선 꼬리와 댓글은 남은 그림을 가리킨다", () => {
      const say = { id: "say", type: "bubble", variant: "speech", text: "저기", x: 300, y: 60, width: 120, height: 80, fill: "#fff", textFill: "#111", rotation: 0, tailAnchorId: "sky-2" } as El;
      const { move, notes } = merged(page([upper, lower, twin("sky", "upper", { opacity: 0.5 }), twin("sky-2", "lower", { opacity: 0.5 }), say]));
      expect(idsOf(move.elements)).toEqual(["upper", "sky", "say"]);
      expect(byId(move.elements)).toMatchObject({ say: { tailAnchorId: "sky" } });
      expect(notes).toMatchObject({ joinedTwins: 1, revealed: [] });
      const comments = { ...createEmptyStudioCommentsDocument(), threads: [{ id: "c", anchor: { type: "element", pageId: "A", elementId: "sky-2" } }] } as unknown as StudioCommentsDocument;
      expect(move.places({ guides: [], comments, symmetryCentre: { x: 0, y: 0 } }).next.comments.threads[0]!.anchor).toMatchObject({ elementId: "sky" });
    });

    it("한 장이라도 고쳤으면 둘 다 남기고, 같은 컷에 일부러 겹쳐 둔 같은 그림도 남긴다", () => {
      expect(idsOf(merged(page([upper, lower, twin("sky", "upper"), twin("sky-2", "lower", { opacity: 0.4 })])).move.elements)).toEqual(["upper", "sky", "sky-2"]);
      expect(idsOf(merged(page([upper, lower, twin("sky", "upper"), twin("sky-2", "upper")])).move.elements)).toEqual(["upper", "sky", "sky-2"]);
      expect(idsOf(merged(page([upper, lower, twin("sky", "upper"), twin("sky-2", "lower"), twin("sky-3", "lower")])).move.elements)).toEqual(["upper", "sky", "sky-3"]);
    });

    it("그 사이에 끼워 그린 것이 가려져 있으면, 모았을 때 드러나지 않게 둘 다 남긴다", () => {
      const between = picture("between", 60, 300, 100, 100, { frameClipId: "lower" });
      expect(idsOf(merged(page([upper, lower, twin("sky", "upper"), between, twin("sky-2", "lower")])).move.elements)).toEqual(["upper", "sky", "between", "sky-2"]);
      const apart = picture("apart", 60, 60, 100, 100, { frameClipId: "upper" });
      expect(idsOf(merged(page([upper, lower, twin("sky", "upper"), apart, twin("sky-2", "lower")])).move.elements)).toEqual(["upper", "sky", "apart"]);
    });

    it("음영을 고쳤으면 그림은 한 장으로 모으되 고친 음영은 그 그림 위에 남는다", () => {
      const shade = (id: string, frameClipId: string, extra = {}) => twin(id, frameClipId, { name: "그림자", src: "/shade.png", clipBelow: true, ...extra });
      const { move } = merged(page([upper, lower, twin("sky", "upper"), shade("dim", "upper"), twin("sky-2", "lower"), shade("dim-2", "lower", { opacity: 0.3 })]));
      expect(idsOf(move.elements)).toEqual(["upper", "sky", "dim", "dim-2"]);
      expect(byId(move.elements)).toMatchObject({ "dim-2": { frameClipId: "upper", opacity: 0.3 } });
      // 그림을 고쳤으면 그 그림에 잘리는 음영도 그림과 함께 남는다.
      const edited = merged(page([upper, lower, twin("sky", "upper"), shade("dim", "upper"), twin("sky-2", "lower", { opacity: 0.4 }), shade("dim-2", "lower")]));
      expect(idsOf(edited.move.elements)).toEqual(["upper", "sky", "dim", "sky-2", "dim-2"]);
    });

    it("자동 채색한 그림은 나눌 때 두 벌이 저마다 이어지고, 합치면 처음의 한 벌로 돌아온다", () => {
      const family = createAutoColorPairFixture({ x: 60, y: 60, width: 560, height: 400, rotation: 0 }), frame = cut("whole", 40, 40, 600, 440);
      let count = 0;
      const split = planStudioSplitFrameSelected({ frame, orientation: "horizontal", panelSplitRatio: 50, panelGutter: 20, elements: [frame, ...family], groups: [], allocateId: () => `new-${++count}` })!;
      const images = split.elements.filter((element) => element.type === "image");
      expect(images).toHaveLength(family.length * 2);
      // 저장할 때 채색 결과의 연결이 제 번호를 가리키는지 검사한다.
      const paired = images.filter(({ autoColorLayerPair }) => autoColorLayerPair !== undefined);
      expect(paired).toHaveLength(4);
      expect(paired.every(isStudioAutoColorLayerPairElement)).toBe(true);
      const halves = split.elements.filter(({ type }) => type === "frame").map(({ id }) => id);
      const { move, notes } = merged(page(split.elements), halves);
      expect(move.elements.slice(1).map(({ frameClipId: _link, ...element }) => element)).toEqual(family);
      expect(notes.joinedTwins).toBe(family.length);
      // 색 레이어를 고쳤으면 원본과 선도 짝을 잃지 않게 두 벌을 모두 남긴다.
      const edited = split.elements.map((element): El => (element === paired.at(-1) ? { ...element, opacity: 0.4 } : element));
      expect(merged(page(edited), halves).move.elements).toHaveLength(1 + family.length * 2);
    });

    it("움직임과 저장한 레이어 보기까지 같을 때만 모으고, 없어진 그림의 기록은 지운다", () => {
      const track = (id: string, src: string) => [{ frameIndex: 0, frame: { id, src, durationMs: 80 } }];
      const view = (layerId: string, visible: boolean) => ({ layerId, visible, opacity: 1 });
      const records = (src: string, visible: boolean): Partial<PageState> => ({
        animTimeline: { fps: 12, frameCount: 24, tracks: { sky: track("k1", "/a.png"), "sky-2": track("k2", src), other: track("k3", "/c.png") } },
        layerComps: [{ id: "night", name: "밤", createdAt: 1, layerStates: { sky: view("sky", false), "sky-2": view("sky-2", visible), lower: view("lower", true) } }],
      });
      const elements = [upper, lower, twin("sky", "upper"), twin("sky-2", "lower")];
      const { move } = merged(page(elements, [], records("/a.png", false)));
      expect(idsOf(move.elements)).toEqual(["upper", "sky"]);
      expect(Object.keys(move.records.animTimeline!.tracks)).toEqual(["sky", "other"]);
      expect(Object.keys(move.records.layerComps![0]!.layerStates)).toEqual(["sky"]);
      for (const changed of [records("/b.png", false), records("/a.png", true)]) expect(idsOf(merged(page(elements, [], changed)).move.elements)).toEqual(["upper", "sky", "sky-2"]);
    });

    it("3D 배경의 기록이 가리키는 그림은 지우지 않는다", () => {
      const elements = [upper, lower, twin("sky", "upper"), twin("sky-2", "lower", { bg3dLtBundleId: "stage" })];
      const shared3dStage = { background: { bundleId: "stage" } } as unknown as NonNullable<PageState["shared3dStage"]>;
      expect(idsOf(merged(page(elements)).move.elements)).toEqual(["upper", "sky"]);
      expect(idsOf(merged(page(elements, [], { shared3dStage })).move.elements)).toEqual(["upper", "sky", "sky-2"]);
    });

    it("도형으로 고친 획은 원래 자유선으로 되돌려도 남은 컷에 담겨 있다", () => {
      const line: DrawEl = { id: "line", type: "draw", kind: "freehand", points: [60, 300, 200, 420, 340, 300], stroke: "#111111", strokeWidth: 4, frameClipId: "lower" };
      const shaped = commitStudioSmartShapeEdit(line, "line", [60, 300, 340, 300])!;
      const { move } = merged(page([upper, lower, shaped]));
      const stroke = move.elements.find((element): element is DrawEl => element.id === "line")!;
      expect(stroke.frameClipId).toBe("upper");
      expect(restoreStudioSmartShapeOriginal(stroke)?.frameClipId).toBe("upper");
    });

    it("함께 놓인 3D 톤과 선은 모두 그대로일 때만 한 묶음으로 모은다", () => {
      const layer = (id: string, frameClipId: string, bg3dLtBundleId: string, src: string, extra = {}) => twin(id, frameClipId, { name: src, src, bg3dLtBundleId, groupId: "g", ...extra });
      const layers = (extra = {}) => [layer("tone", "upper", "b", "/tone.png"), layer("tone-2", "lower", "c", "/tone.png"), layer("line", "upper", "b", "/line.png"), layer("line-2", "lower", "c", "/line.png", extra)];
      expect(idsOf(merged(page([upper, lower, ...layers()])).move.elements)).toEqual(["upper", "tone", "line"]);
      expect(idsOf(merged(page([upper, lower, ...layers({ opacity: 0.4 })])).move.elements)).toEqual(["upper", "tone", "tone-2", "line", "line-2"]);
    });
  });

  describe("담긴 것", () => {
    it("없어진 컷에 이은 그림, 흘린 글, 말풍선 꼬리를 모두 남은 컷에 잇는다", () => {
      const elements = [upper, lower, picture("a", 40, 40, 100, 100, { frameClipId: "upper" }), picture("b", 40, 300, 100, 100, { frameClipId: "lower" }),
        { id: "say", type: "bubble", variant: "speech", text: "여기!", x: 400, y: 60, width: 120, height: 80, fill: "#fff", textFill: "#111", rotation: 0, tailAnchorId: "lower", extraTailAnchorIds: ["b", "lower"] } as El];
      expect(byId(merged(page(elements)).move.elements)).toMatchObject({
        a: { frameClipId: "upper" }, b: { frameClipId: "upper" }, say: { tailAnchorId: "upper", extraTailAnchorIds: ["b", "upper"] },
      });
    });

    it("컷에 잘리지 않던 것은 합친 뒤에도 잘리지 않고, 다른 컷에 담긴 것은 그 컷에 남는다", () => {
      const inset = cut("inset", 400, 60, 200, 150);
      const elements = [
        picture("paper", 0, 0, 720, 600), upper, lower, inset, picture("in-inset", 420, 80, 100, 100),
        // 두 컷 사이에 걸친 소리 글자. 컷이 커지면 가운데가 컷 안에 들어 양쪽 끝이 잘린다.
        picture("bang", 0, 240, 720, 60), picture("free", 100, 60, 90, 90, { noClip: true }),
      ];
      const next = byId(merged(page(elements)).move.elements);
      expect(next.paper).toMatchObject({ noClip: true });
      expect(next.bang).toMatchObject({ noClip: true });
      expect(next["in-inset"]).toBe(elements[4]);
      expect(next.free).toBe(elements[6]);
    });

    it("합친 컷은 두 컷의 그림보다 뒤에 놓인다", () => {
      const { move } = merged(page([picture("sky", 0, 600, 100, 100), lower, picture("b", 40, 300, 100, 100), picture("x", 500, 600, 100, 100), upper, picture("a", 40, 40, 100, 100)]));
      expect(idsOf(move.elements)).toEqual(["sky", "upper", "b", "x", "a"]);
    });

    it("컷 선에서 잘려 있다가 이어져 보이게 되는 것을 알려 준다", () => {
      const elements = [upper, lower, picture("tall", 40, 40, 100, 400, { frameClipId: "upper" }), picture("small", 40, 300, 100, 100)];
      expect(merged(page(elements)).notes.revealed.map(({ id }) => id)).toEqual(["tall"]);
    });
  });

  describe("컷의 모습", () => {
    it("테두리와 바탕은 먼저 읽는 컷의 것을 쓰고, 다르면 알려 준다", () => {
      const { move, notes } = merged(page([{ ...upper, bgColor: "#222222", strokeWidth: 5, stroke: "#ff0000" }, { ...lower, bgColor: "#ffffff", dashStyle: "dashed" }]));
      expect(move.elements[0]).toEqual({ id: "upper", type: "frame", ...whole, bgColor: "#222222", strokeWidth: 5, stroke: "#ff0000" });
      expect(notes.hasOtherLook).toBe(true);
    });

    it("한쪽에만 있는 이름과 이야기 메모는 남기고, 양쪽에 있는 메모는 이어 적는다", () => {
      const [first] = merged(page([upper, { ...lower, name: "골목", storyBeat: { type: "setup", summary: "비가 온다" } }])).move.elements;
      expect(first).toMatchObject({ name: "골목", storyBeat: { type: "setup", summary: "비가 온다" } });
      const [both] = merged(page([{ ...upper, name: "하나", storyBeat: { type: "climax", summary: "뛴다" } }, { ...lower, name: "둘", storyBeat: { type: "setup", summary: "비가 온다" } }])).move.elements;
      expect(both).toMatchObject({ name: "하나", storyBeat: { type: "climax", summary: "뛴다\n비가 온다" } });
    });

    it("배경 그림은 출처와 AI 기록까지 함께 남기고, 서로 다른 그림이 들었으면 하나를 버리는 대신 합치지 않는다", () => {
      const art = { bg: "/bg.png", aiProvenance: { provider: "local", model: "m" } } as unknown as Partial<Cut>;
      const { move, notes } = merged(page([upper, { ...lower, ...art }]));
      expect(move.elements[0]).toMatchObject(art);
      expect(notes.hasPicture).toBe(true);
      expect(reasonOf(page([{ ...upper, bg: "/other.png" }, { ...lower, ...art }]))).toBe("backgrounds");
    });

    it("모서리를 다시 고치는 원본은 합친 모양과 달라 남기지 않는다", () => {
      const vertices = [[0, 0], [672, 0], [672, 230], [0, 230]].map(([x = 0, y = 0]) => ({ x, y, cornerRadius: 0 }));
      const [only] = merged(page([{ ...upper, points: [0, 0, 672, 0, 672, 230, 0, 230], editableFrame: { version: 1, vertices } }, lower])).move.elements;
      expect(only).toEqual({ id: "upper", type: "frame", ...whole });
    });
  });

  describe("컷 폴더", () => {
    const inFolder = (id: string, y: number, groupId: string) => picture(id, 40, y, 100, 100, { groupId });

    it("두 컷 폴더에 든 레이어를 순서대로 한 폴더에 모은다", () => {
      const elements = [upper, inFolder("a1", 40, "f1"), inFolder("a2", 60, "f1"), picture("far", 40, 700, 100, 100), lower, inFolder("b1", 300, "f2")];
      const { move, folders } = merged(page(elements, [folder("f1"), folder("f2"), folder("mine", "캐릭터")]));
      expect(move.elements.map(({ id, groupId }) => `${id}:${groupId ?? "-"}`)).toEqual(["upper:-", "a1:f1", "a2:f1", "b1:f1", "far:-"]);
      expect(move.records.groups?.map(({ id }) => id)).toEqual(["f1", "mine"]);
      expect(folders).toEqual({ removedIds: ["f2"], keptId: "f1" });
    });

    it("사이에 겹친 레이어가 있으면 앞뒤가 바뀌지 않는 쪽으로 모으고, 그럴 수 없으면 둘로 남긴다", () => {
      const cover = picture("cover", 60, 320, 50, 50, { noClip: true });
      const oneWay = [upper, inFolder("a1", 40, "f1"), cover, lower, inFolder("b1", 300, "f2")];
      const groups = [folder("f1"), folder("f2")];
      expect(merged(page(oneWay, groups)).move.elements.map(({ id, groupId }) => `${id}:${groupId ?? "-"}`)).toEqual(["upper:-", "cover:-", "a1:f1", "b1:f1"]);
      const bothWays = [upper, inFolder("a1", 40, "f1"), picture("wide", 30, 30, 300, 460, { noClip: true }), lower, inFolder("b1", 300, "f2")];
      const { move, notes, folders } = merged(page(bothWays, groups));
      expect(idsOf(move.elements)).toEqual(["upper", "a1", "wide", "b1"]);
      expect(move.records.groups).toEqual(groups);
      expect(notes.foldersStayApart).toBe(true);
      expect(folders).toEqual({ removedIds: [], keptId: "f1" });
    });

    it("숨기거나 잠그거나 한 장으로 합쳐 얹는 폴더는 모으면 모습이 달라져 따로 둔다", () => {
      const elements = [upper, inFolder("a1", 40, "f1"), lower, inFolder("b1", 300, "f2")];
      for (const extra of [{ hidden: true }, { locked: true }, { compositePath: [{ id: "c", opacity: 0.5 }] }] as Partial<LayerGroup>[]) {
        const { move, notes } = merged(page(elements, [folder("f1"), folder("f2", "컷 폴더 · 컷", extra)]));
        expect(byId(move.elements).b1).toMatchObject({ groupId: "f2" });
        expect(notes.foldersStayApart).toBe(true);
      }
    });

    it("컷보다 많이 남은 빈 컷 폴더만 거두고, 작가가 만든 폴더와 다른 컷의 폴더는 남긴다", () => {
      const other = cut("other", 24, 600, 672, 200);
      const groups = [folder("f1"), folder("mine", "캐릭터"), folder("f2"), folder("f3")];
      expect(merged(page([upper, lower, other], groups)).move.records.groups?.map(({ id }) => id)).toEqual(["f1", "mine", "f2"]);
      expect(merged(page([upper, lower, other], [folder("f1"), folder("mine", "캐릭터")])).move.records.groups?.map(({ id }) => id)).toEqual(["f1", "mine"]);
    });
  });

  describe("합칠 수 없을 때", () => {
    it.each([
      { name: "하나만 골랐을 때", source: page([upper, lower]), ids: ["upper"], reason: "pick-two" },
      { name: "셋을 골랐을 때", source: page([upper, lower, cut("third", 24, 532, 672, 200)]), ids: ["upper", "lower", "third"], reason: "pick-two" },
      { name: "잠긴 컷", source: page([{ ...upper, locked: true }, lower]), reason: "locked" },
      { name: "잠긴 폴더에 든 컷", source: page([{ ...upper, groupId: "g" }, lower], [folder("g", "묶음", { locked: true })]), reason: "locked" },
      { name: "숨긴 컷", source: page([upper, { ...lower, hidden: true }]), reason: "hidden" },
      { name: "나란하지 않은 컷", source: page([cut("upper", 24, 24, 200, 200), cut("lower", 400, 400, 200, 200)]), reason: "apart" },
      { name: "사이에 다른 컷이 있을 때", source: page([upper, cut("middle", 24, 278, 672, 200), cut("lower", 24, 502, 672, 200)]), reason: "cut-between" },
    ])("$name 이유를 준다", ({ source, ids, reason }) => {
      expect(reasonOf(source, ids)).toBe(reason);
    });

    it("컷과 함께 고른 그림은 세지 않고, 두 컷을 모두 품은 큰 컷은 사이에 있는 컷이 아니다", () => {
      const backdrop = cut("backdrop", 0, 0, 720, 1000);
      expect(reasonOf(page([backdrop, upper, lower, picture("ink", 40, 40, 100, 100)]), ["upper", "ink", "lower"])).toBeNull();
    });

    it("숨긴 컷이 사이에 있으면 막지 않는다", () => {
      expect(reasonOf(page([upper, cut("middle", 24, 278, 672, 200, { hidden: true }), cut("lower", 24, 502, 672, 200)]))).toBeNull();
    });
  });

  describe("댓글", () => {
    const thread = (id: string, anchor: object) => ({ id, anchor });

    it("없어진 컷에 단 이 원고의 댓글은 남은 컷으로 옮기고, 되돌리면 돌아온다", () => {
      const comments = { ...createEmptyStudioCommentsDocument(), threads: [
        thread("on-lower", { type: "frame", pageId: "A", frameId: "lower" }), thread("in-lower", { type: "element", pageId: "A", elementId: "ink", frameId: "lower" }),
        thread("on-upper", { type: "frame", pageId: "A", frameId: "upper" }), thread("other-page", { type: "frame", pageId: "B", frameId: "lower" }),
      ] } as unknown as StudioCommentsDocument;
      const before = { guides: [], comments, symmetryCentre: { x: 0, y: 0 } };
      const { next, back } = merged(page([upper, lower])).move.places(before);
      expect(next.comments.threads.map(({ anchor }) => ("frameId" in anchor ? anchor.frameId : null))).toEqual(["upper", "upper", "upper", "lower"]);
      expect(back(next)).toEqual(before);
    });

    it("팀 댓글은 서버에 있어 옮기지 못하므로, 댓글이 달린 컷의 번호를 남긴다. 둘 다 달렸으면 놓친 수를 알려 준다", () => {
      const on = (frameId: string) => ({ anchor: { type: "frame" as const, pageId: "A", frameId } });
      const one = merged(page([{ ...upper, stroke: "#ff0000" }, lower, picture("a", 40, 40, 100, 100, { frameClipId: "upper" })]), undefined, [on("lower")]);
      expect(one.cutId).toBe("lower");
      expect(byId(one.move.elements)).toMatchObject({ lower: { stroke: "#ff0000", ...whole }, a: { frameClipId: "lower" } });
      expect(one.notes.leftTeamPins).toBe(0);
      expect(merged(page([upper, lower]), undefined, [on("upper"), on("lower"), on("lower")])).toMatchObject({ cutId: "upper", notes: { leftTeamPins: 2 } });
    });
  });

  it("합친 원고는 공유 원고의 저장 규칙을 지킨다", () => {
    const slanted: Partial<Cut> = { points: [0, 0, 672, 0, 600, 230, 0, 230] };
    const stroke = { id: "line", type: "draw", points: [60, 60, 200, 420], stroke: "#111111", strokeWidth: 4, frameClipId: "lower" } as El;
    const { move } = merged(page([{ ...upper, ...slanted }, lower, stroke, picture("ink", 40, 40, 100, 100)], [folder("f1"), folder("f2")]));
    for (const element of move.elements) {
      expect(() => (element.type === "draw"
        ? studioDrawElementToCrdtStroke("A", element as Parameters<typeof studioDrawElementToCrdtStroke>[1])
        : studioElementToCrdtSceneElement("A", element as Parameters<typeof studioElementToCrdtSceneElement>[1]))).not.toThrow();
    }
    expect(() => studioPageToCrdtPage({ ...page(move.elements), ...move.records })).not.toThrow();
  });

  it("페이지가 지금의 높이 한도보다 긴 예전 원고에서도 합친다. 크기를 바꾸는 일이 아니기 때문이다", () => {
    const commit = vi.fn(() => true), reportError = vi.fn();
    const old = page([upper, lower], [], { canvasH: 42_000 });
    expect(applyStudioPageMove({ plan: (latest) => merged(latest).move, disabled: false, latestPage: () => old, hasOtherPages: () => false, commit, notePlaces: vi.fn(), reportError })).toBe(true);
    expect(commit).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ id: "upper", ...whole })], expect.objectContaining({ canvasH: 42_000 }));
    expect(reportError).not.toHaveBeenCalled();
  });

  it("한 번에 커밋되어 되돌리기 한 번으로 두 컷과 폴더가 돌아온다", () => {
    const first = page([upper, lower, picture("b", 40, 300, 100, 100, { frameClipId: "lower" })], [folder("f1"), folder("f2")]);
    const history = { current: [[first]] }, at = { current: 0 }, notePlaces = vi.fn();
    const { commit } = createStudioDeferredStrokeCommitEngine({
      activePage: first, pages: [first], elements: first.elements, editorMountedRef: { current: true }, documentSaveInFlightRef: { current: false },
      collaborationAccessRef: { current: { locked: false } }, collaborationLockMessage: () => "", bg3dDccSourceRef: { current: null }, masterEditMode: false, pageEditLocked: false,
      advancedFillApplyingRef: { current: false }, invalidateAdvancedFillWork: () => true, coalesceKeyRef: { current: null }, currentPageIdRef: { current: "A" }, pagesHiRef: at, pagesHistoryRef: history,
      studioCrdtDocumentRef: { current: null }, studioCrdtSceneRuntimeRef: { current: null }, publishStudioCrdtSceneTransition: () => true, onHistoryBranch: vi.fn(), recordStudioHistoryTransition: vi.fn(),
      recordStudioHistoryJournalPages: vi.fn(), noteStudioHistoryRetention: vi.fn(), setPagesHistory: vi.fn(), setPagesHi: vi.fn(), setError: vi.fn(), setSharedDocumentNotice: vi.fn(),
      drawingRef: { current: null }, drawingPointerTransportRef: { current: { getSession: () => null } }, pendingStrokeCommitsRef: { current: null }, flushPendingStrokeCommitsRef: { current: () => true },
    } as unknown as StudioDeferredStrokeCommitEngineContext);
    expect(applyStudioPageMove({
      plan: (latest) => merged(latest).move, disabled: false, latestPage: () => history.current[at.current]![0]!, hasOtherPages: () => false, commit, notePlaces, reportError: vi.fn(),
    })).toBe(true);
    expect(history.current).toHaveLength(2);
    expect(history.current[1]![0]).toMatchObject({ elements: [{ id: "upper", ...whole }, { id: "b", frameClipId: "upper" }], groups: [{ id: "f1" }], canvasH: 1000 });
    expect(history.current[0]![0]).toBe(first);
    expect(notePlaces).toHaveBeenCalledOnce();
  });
});
