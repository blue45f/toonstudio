import { describe, expect, it, vi } from "vitest";

import { studioDrawReach } from "../brush/studio-draw-paint-bounds";
import { planStudioSplitFrameSelected } from "../cuttoon-edit/studio-host-canvas-element-helpers";
import { bindStudioCuttoonStagePointersUp } from "../studio-cuttoon-editor/studio-cuttoon-stage-pointers-up";
import { containingPanel } from "../workspace/element-geometry";
import { commitStudioSmartShapeEdit, restoreStudioSmartShapeOriginal } from "../workspace/smart-shape-edit";

import { replaceStudioSplitPanel } from "./panel-split-links";

import type { PageState } from "../project/page-state";
import type { StudioCuttoonStagePointersApi } from "../studio-cuttoon-editor/studio-cuttoon-stage-pointers-api";
import type { StudioCuttoonStagePointersHost } from "../studio-cuttoon-editor/studio-cuttoon-stage-pointers-types";
import type { DrawEl, El } from "../studio-element-model";

type Cut = Extract<El, { type: "frame" }>;

const panel: Cut = { id: "panel", type: "frame", x: 0, y: 0, width: 200, height: 200 };
/** 가운데가 (x, y)인 획. */
const at = (id: string, x: number, y: number, link: Pick<DrawEl, "frameClipId"> = { frameClipId: "panel" }): DrawEl => ({
  id, type: "draw", kind: "freehand", points: [x - 10, y - 5, x + 10, y + 5], stroke: "#111111", strokeWidth: 2, ...link,
});
const linksOf = (elements: readonly El[]) => Object.fromEntries(elements.filter(({ type }) => type === "draw").map(({ id, frameClipId }) => [id, frameClipId]));

/** 요소마다 이름과, 화면에서 그 요소를 자르는 컷. 나뉜 컷은 위(왼쪽)부터 1, 2로 적고 자르는 컷이 없으면 0이다. */
const seenIn = (elements: readonly El[]): string[] => {
  const cuts = cutsOf(elements).map(({ id }) => id);
  return elements.filter(({ type }) => type !== "frame").map((element) => `${element.name ?? element.id}@${element.noClip ? 0 : cuts.indexOf(containingPanel(element, elements)?.id ?? "") + 1}`);
};
const picture = (id: string, x: number, y: number, width: number, height: number, extra: Partial<Extract<El, { type: "image" }>> = {}): El =>
  ({ id, name: id, type: "image", src: `/${id}.png`, x, y, width, height, rotation: 0, ...extra });

const cutsOf = (elements: readonly El[]) => elements.filter((element): element is Cut => element.type === "frame").toSorted((a, b) => a.y - b.y || a.x - b.x);

type Records = Pick<PageState, "animTimeline" | "layerComps">;

/** 캔버스에 가로줄을 그어 `panel`을 나눈 결과. `back`이면 오른쪽에서 왼쪽으로 긋는다. */
function planAcrossCanvas(elements: El[], records: Records = {}, y = 100, back = false): { readonly elements: El[]; readonly records: Records } {
  const [from, to] = back ? [210, -10] : [-10, 210];
  const commit = vi.fn((_next: El[], _patch?: Records) => true);
  const values: Record<string, unknown> = {
    activePage: { id: "A", bg: "#ffffff", canvasH: 400, elements, ...records }, elements, elementById: new Map(elements.map((element) => [element.id, element])), groups: [], panelGutter: 20, commit,
    panelSplitDragRef: { current: { targetFrameId: "panel", start: { x: from, y } } },
    panelSplitLastLineRef: { current: { a: { x: from, y }, b: { x: to, y } } },
    drawingPointerTransportRef: { current: { getSession: () => null, consumeHandledNativeEnd: () => false } },
    liquifyHandledNativeEndEventsRef: { current: new WeakSet() }, pixelSelectionHandledNativeEndEventsRef: { current: new WeakSet() },
    stopQuickShapeTracking: vi.fn(), flushPanelSplitPreview: vi.fn(), setSelectedId: vi.fn(), setPanelSplitPreview: vi.fn(),
  };
  const host = new Proxy(values, {
    get(target, property: string) {
      if (!(property in target) && property.endsWith("Ref")) target[property] = { current: null };
      return target[property];
    },
  }) as unknown as StudioCuttoonStagePointersHost;
  const api = {} as StudioCuttoonStagePointersApi;
  bindStudioCuttoonStagePointersUp(host, api);
  api.onStageUp({ evt: { pointerId: 1, pointerType: "mouse" }, target: { getStage: () => null } } as unknown as Parameters<typeof api.onStageUp>[0]);
  const [next = [], patch = {}] = commit.mock.calls[0] ?? [];
  return { elements: next, records: patch };
}
const splitAcrossCanvas = (elements: El[], y?: number): El[] => planAcrossCanvas(elements, {}, y).elements;

/** 비율로 `panel`을 나눈 결과. */
function planByRatio(elements: El[], records: Pick<PageState, "animTimeline" | "layerComps"> = {}, orientation: "horizontal" | "vertical" = "horizontal", gutter = 20) {
  let count = 0;
  const [cut] = elements.filter((element): element is Cut => element.id === "panel");
  return planStudioSplitFrameSelected({
    frame: cut!, orientation, panelSplitRatio: 50, panelGutter: gutter, elements, groups: [], records, allocateId: () => `half-${++count}`,
  });
}
const splitByRatio = (elements: El[], orientation?: "horizontal" | "vertical", gutter?: number): El[] | null => planByRatio(elements, {}, orientation, gutter)?.elements ?? null;

const WAYS = [
  { way: "비율로 나누면", split: (elements: El[]) => splitByRatio(elements) ?? [], plan: (elements: El[], records: Records) => planByRatio(elements, records) },
  { way: "줄을 그어 나누면", split: (elements: El[]) => splitAcrossCanvas(elements), plan: (elements: El[], records: Records) => planAcrossCanvas(elements, records) },
];

describe("컷을 나눈 뒤의 연결", () => {
  it.each([
    { orientation: "horizontal" as const, elements: [at("first", 100, 30), at("second", 100, 170), at("gap", 100, 66)], links: { first: "panel", second: "half-1", gap: "half-1" } },
    { orientation: "vertical" as const, elements: [at("first", 30, 100), at("second", 170, 100), at("gap", 57, 100)], links: { first: "panel", second: "half-1", gap: "panel" } },
  ])("비율로 나누면($orientation) 가운데가 든 쪽, 여백이면 가까운 쪽에 연결한다", ({ orientation, elements, links }) => {
    let count = 0;
    const split = planStudioSplitFrameSelected({
      frame: panel, orientation, panelSplitRatio: 30, panelGutter: 20, elements: [panel, ...elements, at("free", 100, 30, {}), at("other", 100, 30, { frameClipId: "other-panel" })],
      groups: [], allocateId: () => `half-${++count}`,
    });
    expect(linksOf(split?.elements ?? [])).toEqual({ ...links, free: undefined, other: "other-panel" });
  });

  /** `panel`을 두 모양으로 나눈 뒤의 요소들. */
  const splitInto = (first: Partial<Cut>, second: Partial<Cut>, elements: readonly El[]) => {
    let count = 0;
    return replaceStudioSplitPanel({
      page: { elements: [panel, ...elements] }, first: { ...panel, ...first }, second: { ...panel, ...second, id: "lower" }, makeId: () => `copy-${++count}`,
    }).elements;
  };

  it("비스듬히 나눈 컷은 두 쪽의 상자가 겹쳐도 실제 모양으로 가르고, 경계에 걸친 획은 양쪽에 둔다", () => {
    const elements = [at("in-upper", 60, 60), at("in-lower", 140, 140), at("near-edge", 90, 100), at("outside", 230, 230)];
    expect(linksOf(splitInto({ points: [0, 0, 200, 0, 0, 200] }, { points: [200, 0, 200, 200, 0, 200] }, elements))).toEqual({
      "in-upper": "panel", "in-lower": "lower", "near-edge": "panel", "copy-1": "lower", outside: "lower",
    });
  });

  it("컷 밖에 있는 요소는 변의 연장선이 아니라 변까지의 거리로 고르고, 거리가 같으면 앞쪽에 연결한다", () => {
    // 위쪽 컷의 아랫변을 늘이면 (140, 42)를 지나지만, 가까운 것은 아래쪽 컷이다.
    const elements = [at("beside-line", 140, 42), at("middle", 95, 50)];
    expect(linksOf(splitInto({ width: 40, height: 40 }, { x: 150, y: 60, width: 40, height: 40 }, elements))).toEqual({ "beside-line": "lower", middle: "panel" });
  });

  it("캔버스에 선을 그어 나누면 같은 커밋에서 다시 연결한다", () => {
    const next = splitAcrossCanvas([panel, at("top", 100, 30), at("bottom", 100, 170)]);
    const [upper, lower] = cutsOf(next);
    expect(linksOf(next)).toEqual({ top: upper?.id, bottom: lower?.id });
  });

  it("먼저 읽는 쪽이 원래 컷의 번호를 이어받아, 컷에 단 댓글이 떨어지지 않는다. 줄을 거꾸로 그어도 같다", () => {
    const elements = [panel, at("top", 100, 30), at("bottom", 100, 170)];
    for (const next of [splitByRatio(elements) ?? [], splitAcrossCanvas(elements), planAcrossCanvas(elements, {}, 100, true).elements]) {
      const [upper, lower] = cutsOf(next);
      expect(upper).toMatchObject({ id: "panel", y: 0, height: 90 });
      expect(lower).toMatchObject({ y: 110, height: 90 });
      expect(lower?.id).not.toBe("panel");
      expect(linksOf(next)).toEqual({ top: "panel", bottom: lower?.id });
    }
  });
});

describe("컷에 담겨 있던 그림", () => {
  it.each(WAYS)("$way 컷을 가득 채운 그림은 두 컷이 저마다 제 부분을 보인다", ({ split }) => {
    for (const link of [{}, { frameClipId: "panel" }]) {
      const cover = picture("cover", -20, -20, 240, 240, { opacity: 0.8, ...link });
      const next = split([panel, cover, at("top", 100, 30, {})]);
      expect(seenIn(next).toSorted()).toEqual(["cover@1", "cover@2", "top@1"]);
      const [one, other] = next.filter(({ name }) => name === "cover");
      expect(other?.id).not.toBe(one?.id);
      expect({ ...other, id: "cover", frameClipId: undefined }).toEqual({ ...cover, frameClipId: undefined });
    }
  });

  it.each(["horizontal", "vertical"] as const)("비율 슬라이더를 어디에 두고 나눠도(%s) 컷에 꼭 맞춘 그림이 두 컷에 모두 보인다", (orientation) => {
    const frame: Cut = { ...panel, x: 24, y: 24, width: 672, height: 480 }, art = picture("art", 24, 24, 672, 480);
    for (let ratio = 20; ratio <= 80; ratio += 1) {
      let count = 0;
      const split = planStudioSplitFrameSelected({ frame, orientation, panelSplitRatio: ratio, panelGutter: 24, elements: [frame, art], groups: [], allocateId: () => `half-${++count}` });
      expect(seenIn(split?.elements ?? []).toSorted(), `${ratio}%`).toEqual(["art@1", "art@2"]);
    }
  });

  it.each(WAYS)("$way 한쪽에만 걸친 그림은 한 장 그대로다. 놓인 자리로 컷을 알 수 있으면 연결을 적지 않는다", ({ split }) => {
    const elements: El[] = [
      panel, at("top", 100, 30, {}), picture("tall", 20, 112, 60, 160), { ...at("open", 100, 100, {}), noClip: true }, at("outside", 100, 260, {}),
    ];
    const next = split(elements), [, lower] = cutsOf(next);
    // 나뉜 컷보다 너무 큰 그림은 자리만으로는 담을 컷을 잃으므로 연결한다.
    expect(next.filter(({ type }) => type !== "frame").map(({ id, frameClipId }) => [id, frameClipId])).toEqual([["top", undefined], ["tall", lower?.id], ["open", undefined], ["outside", undefined]]);
  });

  describe("대사", () => {
    const say = (id: string, y: number, height: number, extra = {}): El =>
      ({ id, name: id, type: "bubble", variant: "speech", text: "여기!", x: 60, y, width: 80, height, fill: "#fff", textFill: "#111", rotation: 0, ...extra }) as El;

    it.each(WAYS)("$way 두 컷에 걸친 말풍선과 글자는 두 번 적거나 자르지 않고 온전히 한 번만 보인다", ({ split }) => {
      const note = { id: "note", name: "note", type: "text", text: "쿵", x: 20, y: 60, width: 160, fontSize: 40, fill: "#111", rotation: 0 } as El;
      const next = split([panel, say("low", 60, 90), say("linked", 60, 60, { frameClipId: "panel" }), note, say("centre", 70, 60)]);
      expect(seenIn(next)).toEqual(["low@0", "linked@0", "note@0", "centre@0"]);
      // 가운데가 간격에 놓여 이미 잘리지 않는 말풍선에는 아무것도 적지 않는다.
      expect(next.at(-1)).toEqual(say("centre", 70, 60));
    });

    it.each(WAYS)("$way 한쪽 컷에 다 들어가는 말풍선은 그 컷에 담기고, 예전부터 컷 선에 잘려 있던 것은 드러나지 않는다", ({ split }) => {
      const next = split([panel, say("inside", 20, 50), say("inside-linked", 120, 50, { frameClipId: "panel" }), say("cut-off", 40, 100, { x: 160 })]);
      expect(seenIn(next)).toEqual(["inside@1", "inside-linked@2", "cut-off@1"]);
    });

    it("몸통은 한쪽 컷에 들어도 꼬리나 다음 줄이 새 컷 선을 넘으면 자르지 않는다", () => {
      const lines = { id: "lines", name: "lines", type: "text", text: "하나\n둘\n셋", x: 20, y: 40, width: 100, fontSize: 24, fill: "#111", rotation: 0 } as El;
      const next = splitByRatio([
        panel, say("tail", 35, 45), say("no-tail", 35, 45, { tail: "none" }), say("up", 115, 45), say("up-tail", 115, 45, { tailDirection: "top" }), say("second-tail", 35, 45, { tail: "none", extraTails: [{ direction: "bottom", ratio: 0.5, length: 40, base: 12, side: "center" }] }),
        say("dots", 20, 45, { variant: "thought" }), say("spikes", 20, 65, { variant: "shout", tail: "none" }), lines,
      ]) ?? [];
      // 뾰족한 말풍선의 끝은 말풍선 칸을 넘지 않으므로 그 컷에 담긴다.
      expect(seenIn(next)).toEqual(["tail@0", "no-tail@1", "up@2", "up-tail@0", "second-tail@0", "dots@0", "spikes@1", "lines@0"]);
    });

    it("직접 그린 말풍선은 그린 윤곽으로 본다. 새 컷 선을 넘으면 자르지 않고, 넘지 않으면 꺼진 꼬리나 큰 꼬리 값과 상관없이 컷에 담는다", () => {
      const outline = [0, 0, 80, 0, 80, 45], reaching = [...outline, 40, 70, 0, 45], within = [...outline, 0, 45];
      const next = splitByRatio([panel, say("reaching", 35, 45, { tail: "none", customShapePoints: reaching }), say("within", 35, 45, { tailHeight: 90, customShapePoints: within })]) ?? [];
      expect(seenIn(next)).toEqual(["reaching@0", "within@1"]);
    });
  });

  it.each(WAYS)("$way 간격에만 있는 그림은 걸친 그림의 그 부분처럼 가려지고, 가까운 컷에 담겨 있다", ({ split }) => {
    const next = split([panel, at("centre", 100, 103, {})]), [, lower] = cutsOf(next);
    expect(linksOf(next)).toEqual({ centre: lower?.id });
  });

  it("꺾인 획은 상자가 아니라 지나간 자리로 걸친 컷을 찾는다", () => {
    const corner: DrawEl = { ...at("corner", 0, 0, {}), name: "corner", points: [10, 150, 10, 10, 150, 10] };
    const { elements: next } = replaceStudioSplitPanel({
      page: { elements: [panel, corner] }, makeId: () => "copy",
      first: { ...panel, points: [0, 0, 190, 0, 0, 190] }, second: { ...panel, id: "lower", points: [200, 10, 200, 200, 10, 200] },
    });
    expect(seenIn(next)).toEqual(["corner@1"]);
  });

  it("채운 도형은 테두리가 컷 밖에 있어도 두 컷에 남고, 넓게 뿌리는 붓은 뿌린 자리까지 본다", () => {
    const blob: DrawEl = { ...at("blob", 0, 0, {}), name: "blob", points: [-9, -9, 209, -9, 209, 209, -9, 209, -9, -9], fill: "#88aaff" };
    const spray: DrawEl = { ...at("spray", 0, 0, {}), name: "spray", points: [40, 80, 160, 80], brush: "spray", strokeWidth: 30 };
    const pen: DrawEl = { ...spray, id: "pen", name: "pen", brush: "pen", strokeWidth: 4 };
    expect(studioDrawReach(spray)).toBeGreaterThan(40);
    expect(seenIn(splitByRatio([panel, blob, spray, pen]) ?? []).toSorted()).toEqual(["blob@1", "blob@2", "pen@1", "spray@1", "spray@2"]);
  });

  it("대칭으로 그린 획은 비친 쪽까지 두 컷에 남는다", () => {
    const wings: DrawEl = { ...at("wings", 40, 100, {}), name: "wings", symmetry: { type: "vertical", centerX: 100, centerY: 100 } as DrawEl["symmetry"] };
    expect(seenIn(splitByRatio([panel, wings], "vertical") ?? [])).toEqual(["wings@1", "wings@2"]);
  });

  it("그림에 클리핑한 음영은 그림과 함께 나뉘고, 한쪽에만 그린 음영은 그쪽 그림 위로 간다", () => {
    const base = picture("base", 0, 0, 200, 200), all = picture("all", 0, 0, 200, 200, { clipBelow: true });
    const low = { ...at("low", 100, 170, {}), name: "low", clipBelow: true } as El, high = { ...at("high", 100, 30, {}), name: "high", clipBelow: true } as El;
    const next = splitByRatio([panel, base, all, low, high, picture("above", 20, 20, 40, 40)]) ?? [];
    expect(seenIn(next)).toEqual(["base@1", "all@1", "high@1", "base@2", "all@2", "low@2", "above@1"]);
  });

  it("글자에 클리핑한 그림은 글자가 온전히 보이면 글자 위에서 잘리지 않고, 한쪽 컷에 든 글자의 것은 그 컷에 남는다", () => {
    const word = (id: string, y: number, height: number) => ({ id, name: id, type: "bubble", variant: "speech", text: "쾅", x: 40, y, width: 100, height, fill: "#fff", textFill: "#111", rotation: 0 }) as El;
    const texture = (id: string, y: number, height: number) => picture(id, 40, y, 100, height, { clipBelow: true });
    const next = splitByRatio([panel, word("across", 40, 110), texture("fire", 40, 110), word("inside", 10, 60), texture("ice", 10, 60)]) ?? [];
    expect(seenIn(next)).toEqual(["across@0", "fire@0", "inside@1", "ice@1"]);
  });

  it("큰 컷 위에 놓은 작은 컷의 그림은 나뉜 컷이 더 작아져도 작은 컷에 남는다", () => {
    const inset: Cut = { ...panel, id: "inset", x: 20, y: 60, width: 160, height: 135 };
    const next = splitByRatio([panel, inset, picture("face", 40, 110, 90, 70)]) ?? [];
    expect(containingPanel(next.find(({ id }) => id === "face")!, next)?.id).toBe("inset");
  });

  it.each(WAYS)("$way 한 장 더 생긴 그림도 타임라인의 움직임과 저장한 레이어 보기를 따른다", ({ plan }) => {
    const track = [{ frameIndex: 0, frame: { id: "k0", src: "/a.png", durationMs: 80 } }, { frameIndex: 6, frame: { id: "k6", src: "/b.png", durationMs: 80 }, transform: { x: 4, y: 0, rotation: 0, scaleX: 1, scaleY: 1 } }];
    const state = (layerId: string, visible: boolean) => ({ layerId, visible, opacity: 0.5 });
    const records: Records = {
      animTimeline: { fps: 12, frameCount: 24, tracks: { cover: track, top: track } },
      layerComps: [{ id: "night", name: "밤", createdAt: 1, layerStates: { panel: state("panel", true), cover: state("cover", false), top: state("top", true) } }],
    };
    const result = plan([panel, picture("cover", -20, -20, 240, 240), at("top", 100, 30, {})], records)!;
    const [copy] = result.elements.filter(({ id, name }) => name === "cover" && id !== "cover"), [upper, lower] = cutsOf(result.elements);
    const tracks = result.records.animTimeline!.tracks;
    expect(Object.keys(tracks).toSorted()).toEqual(["cover", "top", copy!.id].toSorted());
    expect(tracks.cover).toBe(track);
    expect(tracks[copy!.id]).toEqual(track.map((keyframe) => ({ ...keyframe, frame: { ...keyframe.frame, id: expect.any(String) } })));
    expect(tracks[copy!.id]!.map(({ frame }) => frame.id)).not.toEqual(["k0", "k6"]);
    expect(result.records.layerComps![0]!.layerStates).toEqual({
      cover: state("cover", false), top: state("top", true), [copy!.id]: state(copy!.id, false), [upper!.id]: state(upper!.id, true), [lower!.id]: state(lower!.id, true),
    });
  });

  it("도형으로 고친 획은 원래 자유선으로 되돌려도 나뉜 컷에 담겨 있다", () => {
    const line: DrawEl = { ...at("line", 100, 100), points: [40, 20, 100, 180, 160, 20] };
    const next = splitByRatio([panel, commitStudioSmartShapeEdit(line, "polyline", [40, 20, 100, 190, 160, 20])!]) ?? [];
    const strokes = next.filter((element): element is DrawEl => element.type === "draw");
    expect(strokes).toHaveLength(2);
    expect(strokes.map((stroke) => restoreStudioSmartShapeOriginal(stroke))).toEqual(strokes.map(({ id, frameClipId }) => ({ ...line, id, frameClipId })));
  });

  it("움직임도 저장한 보기도 없으면 기록을 건드리지 않는다", () => {
    expect(planByRatio([panel, picture("cover", -20, -20, 240, 240)])?.records).toEqual({});
  });

  it("함께 놓인 3D 톤과 선은 새 묶음 번호를 함께 받고, 봉인된 묶음은 복제하지 않고 한쪽에 둔다", () => {
    const scene = { version: 1 } as unknown as Extract<El, { type: "image" }>["bg3dScene"];
    const layers = [picture("tone", 0, 0, 200, 200, { bg3dLtBundleId: "b", groupId: "g", bg3dScene: scene }), picture("line", 0, 0, 200, 200, { bg3dLtBundleId: "b", groupId: "g" })];
    const next = (splitByRatio([panel, ...layers]) ?? []).filter((element) => element.type === "image");
    expect(next.map(({ name }) => name)).toEqual(["tone", "tone", "line", "line"]);
    const [tone, toneCopy, line, lineCopy] = next.map(({ bg3dLtBundleId }) => bg3dLtBundleId);
    expect([tone, line]).toEqual(["b", "b"]);
    expect(toneCopy).toBe(lineCopy);
    expect(toneCopy).not.toBe("b");
    const sealed = picture("sealed", 0, 0, 200, 200, { bg3dLtBundleReference: { bundleId: "s" } as unknown as Extract<El, { type: "image" }>["bg3dLtBundleReference"] });
    expect(seenIn(splitByRatio([panel, sealed]) ?? [])).toEqual(["sealed@1"]);
  });
});

describe("나뉜 컷의 모습", () => {
  it.each(WAYS)("$way 두 컷이 나눈 컷의 순서에 들어가 안의 그림을 가리지 않는다", ({ split }) => {
    const elements: El[] = [at("behind", 100, 30, {}), panel, at("top", 100, 30), at("loose", 100, 170, {})];
    const order = split(elements).map((element) => (element.type === "frame" ? "cut" : element.id));
    expect(order).toEqual(["behind", "cut", "cut", "top", "loose"]);
  });

  it.each(WAYS)("$way 테두리, 바탕, 이름, 이야기 메모와 AI 사용 기록이 남는다", ({ split }) => {
    const look = {
      name: "골목", bg: "data:image/png;base64,AA==", bgColor: "#101010", stroke: "#ff0000", strokeWidth: 6, dashStyle: "dashed", opacity: 0.9,
      storyBeat: { type: "setup", summary: "비가 온다" }, aiProvenance: { provider: "local", model: "m" },
    } as unknown as Partial<Cut>;
    const cuts = cutsOf(split([{ ...panel, ...look }]));
    expect(cuts).toHaveLength(2);
    for (const cut of cuts) expect(cut).toMatchObject(look);
  });

  it.each(WAYS)("$way 기운 컷은 기운 변을 지킨다", ({ split }) => {
    const slanted: Cut = { ...panel, points: [40, 0, 200, 0, 160, 200, 0, 200] };
    const [upper, lower] = cutsOf(split([slanted]));
    expect([upper?.points?.length, lower?.points?.length]).toEqual([8, 8]);
    expect([upper?.x, upper?.width, lower?.x, lower?.width]).toEqual([22, 178, 0, 178]);
    expect([upper?.height, lower?.height]).toEqual([90, 90]);
  });

  it("모서리를 다시 고치는 원본은 전체 모양을 적은 것이라 나뉜 컷에 남기지 않는다", () => {
    const vertices = [[0, 0], [200, 0], [200, 200], [0, 200]].map(([x = 0, y = 0]) => ({ x, y, cornerRadius: 0 }));
    const editable: Cut = { ...panel, points: [0, 0, 200, 0, 200, 200, 0, 200], editableFrame: { version: 1, vertices } };
    for (const { split } of WAYS) for (const cut of cutsOf(split([editable]))) expect("editableFrame" in cut).toBe(false);
  });

  it("나눈 두 컷과 간격을 더하면 나누기 전의 크기다", () => {
    const [upper, lower] = cutsOf(splitByRatio([{ ...panel, height: 201 }]) ?? []);
    expect(lower!.y + lower!.height).toBe(201);
    expect(upper!.height + lower!.height + 20).toBe(201);
  });

  it("간격을 빼면 한쪽이 너무 작아질 때는 나누지 않는다", () => {
    expect(splitByRatio([{ ...panel, height: 100 }], "horizontal", 120)).toBeNull();
    expect(splitByRatio([{ ...panel, width: 60 }], "vertical", 20)).toBeNull();
  });
});
