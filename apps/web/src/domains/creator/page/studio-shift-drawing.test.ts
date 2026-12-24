import { describe, expect, it, vi } from "vitest";

import { createDefaultStudioDrawingAssistDocument } from "../brush/studio-drawing-assist-document";
import { applyStudioPageMove } from "../canvas/studio-page-canvas-size";
import { planStudioDiagonalSplitFrames } from "../cuttoon-edit/studio-host-canvas-element-helpers";
import { buildStudioEditableFrame, createStudioEditableFrameSource } from "../lettering/studio-editable-frame-builder";
import { studioDrawElementToCrdtStroke } from "../live/studio-crdt-draw-bridge";
import { studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";
import { studioPageToCrdtPage } from "../live/studio-crdt-page-payload";
import { containingPanel } from "../workspace/element-geometry";
import { planStudioVerticalSpace, planStudioVerticalSpaceMove, type StudioVerticalSpaceRequest } from "./studio-shift-drawing";

import type { PageState } from "../project/page-state";
import type { El, FrameEl, ImageEl } from "../studio-element-model";
import type { StudioImageInk } from "./studio-page-layout";

const W = 720, H = 2000;
const frame = (id: string, y: number, height: number, extra: Partial<FrameEl & El> = {}) =>
  ({ id, type: "frame", x: 40, y, width: 640, height, ...extra }) as FrameEl & El;
const image = (id: string, y: number, height = 100, extra: Partial<ImageEl & El> = {}) =>
  ({ id, type: "image", src: `/${id}.png`, x: 100, y, width: 100, height, rotation: 0, ...extra }) as ImageEl & El;
/** 채우기나 번짐이 만드는, 페이지만 한 그림. */
const sheet = (id: string, extra: Partial<ImageEl & El> = {}) => image(id, 0, H, { x: 0, width: W, ...extra });
const text = (id: string, y: number, extra: Partial<El> = {}) =>
  ({ id, type: "text", text: "가나다", x: 100, y, width: 200, fontSize: 40, fill: "#111111", rotation: 0, ...extra }) as El;
const bubble = (id: string, y: number, extra: Partial<El> = {}) =>
  ({ id, type: "bubble", variant: "speech", text: "여기!", x: 100, y, width: 120, height: 80, fill: "#fff", textFill: "#111", rotation: 0, ...extra }) as El;
const stroke = (id: string, points: number[], extra: Partial<El> = {}) =>
  ({ id, type: "draw", kind: "freehand", points, stroke: "#111111", strokeWidth: 4, ...extra }) as El;
const paper = stroke("paper", [0, 0, W, H], { kind: "rect", fill: "#fff8e7", strokeWidth: 0, locked: true } as Partial<El>);

const page = (elements: readonly El[], extra: Partial<PageState> = {}): PageState =>
  ({ id: "p1", elements: [...elements], bg: "#ffffff", bgGrad: null, canvasH: H, ...extra });

function plan(source: PageState, operation: StudioVerticalSpaceRequest["operation"], baseline: number, amount: number, ink: Record<string, StudioImageInk> = {}) {
  const result = planStudioVerticalSpace(source, { operation, baseline, amount }, ({ id }) => ink[id]);
  return { ...result, byId: Object.fromEntries(result.elements.map((element) => [element.id, element])) as Record<string, El> };
}
const insert = (elements: readonly El[], baseline: number, amount: number, ink?: Record<string, StudioImageInk>) => plan(page(elements), "insertion", baseline, amount, ink);
const remove = (elements: readonly El[], baseline: number, amount: number, ink?: Record<string, StudioImageInk>) => plan(page(elements), "deletion", baseline, amount, ink);
const ids = (elements: readonly El[]) => elements.map(({ id }) => id);

describe("컷을 끌어 맞춰 높이가 소수가 된 페이지", () => {
  const uneven = (elements: readonly El[]) => page(elements, { canvasH: 1460.37 });
  /** 계산한 것을 실제로 넣는다. 화면과 같은 길이다. */
  const apply = (source: PageState, request: StudioVerticalSpaceRequest) => {
    const commit = vi.fn(() => true), reportError = vi.fn();
    const applied = applyStudioPageMove({ plan: (latest) => planStudioVerticalSpaceMove(latest, request), disabled: false, latestPage: () => source, hasOtherPages: () => false, commit, notePlaces: vi.fn(), reportError });
    return { applied, reported: reportError.mock.calls, patch: (commit.mock.calls as unknown[][])[0]?.[1], elements: (commit.mock.calls as unknown[][])[0]?.[0] as El[] | undefined };
  };

  it("넣고 뺄 수 있고, 새 높이는 정수로 올려 적는다", () => {
    const source = uneven([frame("low", 1000, 436.37)]);
    expect(plan(source, "insertion", 800, 300)).toMatchObject({ ok: true, canvasH: 1761 });
    expect(apply(source, { operation: "insertion", baseline: 800, amount: 300 })).toMatchObject({ applied: true, reported: [], patch: { canvasH: 1761 }, elements: [{ y: 1300, height: 436.37 }] });
    expect(apply(source, { operation: "deletion", baseline: 600, amount: 300 })).toMatchObject({ applied: true, reported: [], patch: { canvasH: 1161 }, elements: [{ y: 700 }] });
  });

  it("페이지를 덮은 색은 올려 적은 높이까지 덮고, 맨 아래에 넣으면 아무것도 내려가지 않는다", () => {
    const cover = stroke("cover", [0, 0, W, 1460.37], { kind: "rect", fill: "#fff8e7", strokeWidth: 0 } as Partial<El>);
    const source = uneven([cover, frame("low", 1000, 470)]);
    expect(plan(source, "insertion", 800, 300).byId.cover).toMatchObject({ points: [0, 0, W, 1761] });
    expect(ids(plan(source, "insertion", 1461, 300).moved)).toEqual([]);
  });
});

describe("세로 여백 넣기", () => {
  it("기준선 아래의 요소와 꼬리의 점만 내려가고 페이지가 그만큼 길어진다", () => {
    const result = insert([
      frame("top", 100, 500), image("top-ink", 200), bubble("say", 300, { tailAnchorPoint: { x: 160, y: 1100 }, extraTailAnchorPoints: [{ x: 90, y: 500 }, { x: 90, y: 1300 }] }),
      frame("bottom", 1000, 600), image("bottom-ink", 1100, 100, { hidden: true, locked: true }), text("caption", 1700),
    ], 800, 600);
    expect(result).toMatchObject({ ok: true, canvasH: 2600 });
    expect(result.byId).toMatchObject({
      top: { y: 100, height: 500 }, "top-ink": { y: 200 }, bottom: { y: 1600, height: 600 }, "bottom-ink": { y: 1700, height: 100, hidden: true, locked: true }, caption: { y: 2300 },
    });
    expect(result.byId.say).toMatchObject({ y: 300, tailAnchorPoint: { x: 160, y: 1700 }, extraTailAnchorPoints: [{ x: 90, y: 500 }, { x: 90, y: 1900 }] });
    expect(ids(result.moved)).toEqual(["bottom", "bottom-ink", "caption"]);
  });

  it("기준선에 걸친 컷은 그만큼 길어지고, 다각형 컷의 꼭짓점과 다시 편집할 원본도 함께 늘어난다", () => {
    const built = buildStudioEditableFrame({ id: "round", source: createStudioEditableFrameSource(24), x: 20, y: 700 });
    if (!built.ok) throw new Error(built.reason);
    const round = { ...built.frame, editableFrame: built.source } as FrameEl & El;
    const slanted = frame("slanted", 700, 400, { points: [0, 40, 640, 0, 640, 400, 0, 360] });
    const result = insert([frame("plain", 700, 400), slanted, round], 900, 600);
    expect(result.byId.plain).toMatchObject({ y: 700, height: 1000 });
    expect(result.byId.slanted).toMatchObject({ y: 700, height: 1000, points: [0, 40, 640, 0, 640, 1000, 0, 960] });
    const stretched = result.byId.round as FrameEl;
    expect(stretched.height).toBe(round.height + 600);
    expect(stretched.editableFrame!.vertices.map(({ y }) => y)).toEqual([0, 25, 1005, 975]);
    // 둥근 모서리는 새 꼭짓점에서 다시 만든다. 점만 밀면 모서리가 길게 늘어난다.
    const again = buildStudioEditableFrame({ id: "round", source: stretched.editableFrame!, x: stretched.x, y: stretched.y });
    expect(stretched.points).toEqual(again.ok ? again.frame.points : null);
    expect(ids(result.stretched)).toEqual(["plain", "slanted", "round"]);
  });

  it("기준선에 걸친 그림, 획, 글자, 말풍선은 늘리지 않고 가운데가 있는 쪽을 따른다", () => {
    const result = insert([
      image("high", 850, 100), image("low", 890, 100), stroke("line-high", [10, 800, 20, 950]), stroke("line-low", [10, 880, 20, 1000], { pressures: [0.2, 0.9] } as Partial<El>),
      text("lines", 860, { text: "한 줄\n두 줄\n세 줄" } as Partial<El>), bubble("balloon", 850),
    ], 920, 300);
    expect(result.byId).toMatchObject({
      high: { y: 850, height: 100 }, low: { y: 1190, height: 100 }, "line-high": { points: [10, 800, 20, 950] },
      "line-low": { points: [10, 1180, 20, 1300], pressures: [0.2, 0.9] }, lines: { y: 1160, fontSize: 40 }, balloon: { y: 850, height: 80 },
    });
    expect(ids(result.crossing)).toEqual(["high", "low", "line-high", "line-low", "lines", "balloon"]);
  });

  it("글은 화면이 그리는 줄로 잰다. 저절로 접힌 줄과, 첫 줄에서 위로 솟은 큰 글자까지 든다", () => {
    const { moved, crossing } = insert([
      text("wrapped", 860, { text: "가".repeat(20) } as Partial<El>), text("tall", 960, { rangeFormats: [{ start: 0, end: 1, fontSize: 160 }] } as Partial<El>),
    ], 920, 300);
    expect(ids(moved)).toEqual(["wrapped", "tall"]);
    expect(ids(crossing)).toEqual(["wrapped", "tall"]);
  });

  it("컷 안의 것은 컷을 따른다: 넘친 그림, 이어 둔 그림, 숨긴 컷의 그림, 작은 컷", () => {
    const result = insert([
      frame("stay", 100, 800), image("hangs", 700, 380), image("linked", 1500, 100, { frameClipId: "stay" }),
      frame("move", 1000, 600), image("pokes", 940, 200, { noClip: true }), frame("inset", 930, 200, { x: 60, width: 200 }),
      frame("spare", 1650, 200, { hidden: true }), image("spare-ink", 1700, 100),
    ], 950, 400);
    expect(result.byId).toMatchObject({
      stay: { y: 100 }, hangs: { y: 700 }, linked: { y: 1500 }, move: { y: 1400 }, pokes: { y: 1340 }, inset: { y: 1330, height: 200 },
      spare: { y: 2050 }, "spare-ink": { y: 2100 },
    });
  });

  it("거울로 그린 획의 축, 교정하기 전 획, 도형에 흘린 글, 잘라 넣은 그림, 지운 자국이 함께 움직인다", () => {
    const smartShape = { version: 1, original: { id: "raw", type: "draw", points: [10, 1200, 90, 1300], stroke: "#111111", strokeWidth: 4, symmetry: { type: "vertical", centerX: 360, centerY: 1000 } } };
    const result = insert([
      stroke("wings", [100, 1100, 140, 1160], { symmetry: { type: "vertical", centerX: 200, centerY: 900 } } as Partial<El>),
      stroke("corrected", [10, 1200, 90, 1300], { kind: "ellipse", smartShape } as unknown as Partial<El>),
      stroke("sign", [300, 900, 600, 1200], { kind: "ellipse", fill: "#ffeeaa" } as Partial<El>), text("in-sign", 200, { flowShapeId: "sign" } as Partial<El>),
      image("base", 960, 200), image("shade", 700, 200, { clipBelow: true }),
      stroke("rub", [120, 980, 180, 990], { mode: "eraser", strokeWidth: 20 } as Partial<El>),
    ], 1000, 500);
    expect(result.byId.wings).toMatchObject({ points: [100, 1600, 140, 1660], symmetry: { centerX: 200, centerY: 1400 } });
    expect(result.byId.corrected).toMatchObject({ points: [10, 1700, 90, 1800], smartShape: { original: { points: [10, 1700, 90, 1800], symmetry: { centerX: 360, centerY: 1500 } } } });
    expect(result.byId.sign).toMatchObject({ points: [300, 1400, 600, 1700] });
    expect(result.byId["in-sign"]).toMatchObject({ y: 700, flowShapeId: "sign" });
    expect(result.byId.base).toMatchObject({ y: 1460 });
    expect(result.byId.shade).toMatchObject({ y: 1200 });
    expect(result.byId.rub).toMatchObject({ points: [120, 1480, 180, 1490] });
  });

  it("가리개, 저장한 선택, 채색 힌트처럼 요소에서 잰 값은 그대로다", () => {
    const kept = { maskSrc: "/mask.png", filterMaskSrc: "/filter.png", savedSelections: { version: 1, items: [] }, colorizeMask: { hints: [{ points: [1, 2] }] }, customShapePoints: [0, 0, 10, 0, 10, 10] };
    const result = insert([image("masked", 1200, 100, kept as unknown as Partial<ImageEl & El>)], 1000, 500);
    expect(result.byId.masked).toMatchObject({ y: 1700, ...kept });
  });

  it("페이지 전체를 덮는 도형과 보정은 페이지에 맞춰 늘리고, 그림은 제자리에 둔다", () => {
    const adjustment = { id: "tint", type: "adjustment", x: 0, y: 0, width: W, height: H, rotation: 0, adjustment: "hue", parameters: {}, clipToBelow: false } as unknown as El;
    const live = sheet("live", { adjustmentLayer: { version: 1, scope: "composite-below" } });
    const result = insert([sheet("photo"), paper, adjustment, live, image("low", 1500)], 400, 600, { photo: { left: 0, top: 0, right: 1, bottom: 1 } });
    expect(result.byId).toMatchObject({ photo: { y: 0, height: H }, paper: { points: [0, 0, W, 2600] }, tint: { y: 0, height: 2600 }, live: { y: 0, height: 2600 }, low: { y: 2100 } });
    expect(ids(result.backdrops)).toEqual(["photo"]);
    expect(ids(result.fitted)).toEqual(["paper", "tint", "live"]);
  });

  it("마스크가 있는 보정은 늘리지 않는다. 기준선 아래에 있으면 내려가고, 그림에 클리핑했으면 그 그림을 따르고, 걸쳐 있으면 남긴다", () => {
    const tone = (id: string, y: number, height: number, extra: Record<string, unknown> = {}) =>
      ({ id, type: "adjustment", x: 0, y, width: W, height, rotation: 0, adjustment: "hue", parameters: {}, clipToBelow: false, maskSrc: "/mask.png", ...extra }) as unknown as El;
    const live = { adjustmentLayer: { version: 1, scope: "composite-below" } } as const;
    const result = insert([
      image("low", 1500), tone("clipped", 0, H, { clipToBelow: true }), tone("above", 0, 700), tone("below", 900, H), tone("across", 0, H),
      sheet("live-across", { ...live, filterMaskSrc: "/filter.png" }), image("live-below", 1200, 300, { ...live, maskSrc: "/mask.png" }),
    ], 800, 600);
    expect(result.byId).toMatchObject({
      low: { y: 2100 }, clipped: { y: 600, height: H }, above: { y: 0, height: 700 }, below: { y: 1500, height: H }, across: { y: 0, height: H },
      "live-across": { y: 0, height: H }, "live-below": { y: 1800, height: 300 },
    });
    expect(ids(result.maskedCorrections)).toEqual(["across", "live-across"]);
    expect(result.fitted).toEqual([]);
    expect(result.crossing).toEqual([]);
    // 뺄 때도 막지 않고 남긴다.
    const removed = remove([image("low", 1500), tone("across", 0, H), tone("below", 1200, H)], 800, 300);
    expect(removed).toMatchObject({ ok: true, byId: { low: { y: 1200 }, across: { y: 0, height: H }, below: { y: 900 } } });
    expect(ids(removed.maskedCorrections)).toEqual(["across"]);
  });

  it("페이지만 하게 저장된 색 레이어는 색이 칠해진 자리로 정한다", () => {
    const low: StudioImageInk = { left: 0.1, top: 0.6, right: 0.9, bottom: 0.8 };
    const result = insert([sheet("low-color"), sheet("high-color"), sheet("both"), sheet("empty")], 1000, 600, {
      "low-color": low, "high-color": { ...low, top: 0.1, bottom: 0.3 }, both: { ...low, top: 0.2, bottom: 0.95 }, empty: { left: 0, top: 0, right: 0, bottom: 0 },
    });
    expect(result.byId).toMatchObject({ "low-color": { y: 600, height: H }, "high-color": { y: 0 }, both: { y: 600 }, empty: { y: 0 } });
    expect(ids(result.crossing)).toEqual(["both"]);
    expect(result.backdrops).toEqual([]);
  });

  it("컷 안에 채운 색은 큰 컷이 페이지 한가운데에 있어도 색이 있는 컷을 따른다", () => {
    const paint = (id: string) => sheet(id, { noClip: true });
    /** 위에서 `from`부터 `to`까지 색이 있다. */
    const inkAt = (from: number, to: number): StudioImageInk => ({ left: 0.06, top: from / H, right: 0.94, bottom: to / H });
    const strips = { above: frame("strip", 100, 300), below: frame("strip", 1660, 300) }, splash = { above: frame("splash", 440, 1500), below: frame("splash", 100, 1500) };
    // 큰 컷이 위, 작은 컷이 아래: 작은 컷 위에 넣으면 작은 컷과 그 색만 내려간다.
    const low = insert([splash.below, strips.below, paint("strip-color"), paint("splash-color")], 1640, 300, { "strip-color": inkAt(1662, 1958), "splash-color": inkAt(102, 1598) });
    expect(low.byId).toMatchObject({ splash: { y: 100 }, strip: { y: 1960 }, "strip-color": { y: 300 }, "splash-color": { y: 0 } });
    // 작은 컷이 위, 큰 컷이 아래: 큰 컷과 그 색만 내려가고 작은 컷의 색은 남는다.
    const high = insert([strips.above, splash.above, paint("strip-color"), paint("splash-color")], 420, 300, { "strip-color": inkAt(102, 398), "splash-color": inkAt(442, 1938) });
    expect(high.byId).toMatchObject({ strip: { y: 100 }, splash: { y: 740 }, "strip-color": { y: 0 }, "splash-color": { y: 300 } });
    // 색이 어느 컷에도 들지 않으면 컷을 따르지 않고 색이 놓인 높이로 정한다.
    const loose = insert([splash.below, paint("margin-color")], 1640, 300, { "margin-color": inkAt(1700, 1900) });
    expect(loose.byId).toMatchObject({ splash: { y: 100 }, "margin-color": { y: 300 } });
  });

  it("기준선에 누운 변이 걸친 컷은 쐐기 모양으로 늘리지 않고 통째로 남거나 내려간다", () => {
    let count = 0;
    const pair = planStudioDiagonalSplitFrames({ elements: [], groups: [], canvasHeight: H, canvasWidth: W, allocateId: () => `d${++count}` });
    const [upper, lower] = pair.elements as (FrameEl & El)[];
    const result = insert([upper!, image("in-upper", 60, 100), lower!, image("in-lower", 380, 60)], lower!.y, 300);
    expect(result.byId).toMatchObject({ [upper!.id]: { y: 24, height: upper!.height, points: upper!.points }, "in-upper": { y: 60 }, [lower!.id]: { y: lower!.y + 300, height: lower!.height, points: lower!.points }, "in-lower": { y: 680 } });
    expect(ids(result.stretched)).toEqual([]);
    expect(ids(result.crossing)).toEqual([upper!.id]);
    // 가운데가 기준선보다 아래면 통째로 내려간다. 윗변이 누운 컷이다.
    const roof = frame("roof", 500, 600, { points: [0, 200, 640, 0, 640, 600, 0, 600] });
    expect(insert([roof], 600, 300)).toMatchObject({ byId: { roof: { y: 800, height: 600, points: roof.points } }, stretched: [] });
    // 옆변만 걸치면 누운 윗변이 있어도 고르게 늘어난다.
    expect(insert([roof], 900, 300).byId.roof).toMatchObject({ y: 500, height: 900, points: [0, 200, 640, 0, 640, 900, 0, 900] });
  });

  it("둥근 모서리는 누운 변으로 보지 않는다", () => {
    const { vertices, ...source } = createStudioEditableFrameSource(150), corners = [[0, 0], [640, 0], [640, 400], [0, 400]] as const;
    const built = buildStudioEditableFrame({ id: "round", source: { ...source, vertices: vertices.map((vertex, index) => ({ ...vertex, x: corners[index]![0], y: corners[index]![1] })) }, x: 20, y: 700 });
    if (!built.ok) throw new Error(built.reason);
    const round = { ...built.frame, editableFrame: built.source } as FrameEl & El;
    const result = insert([round], round.y + round.height - 30, 300);
    expect(ids(result.stretched)).toEqual(["round"]);
    expect((result.byId.round as FrameEl).editableFrame!.vertices.map(({ y }) => y)).toEqual([0, 0, 700, 700]);
  });

  it("컷이 길어져도 전에 잘리지 않던 그림은 잘리지 않고, 컷에 담긴 그림은 그 컷에 남는다", () => {
    const wide = (id: string, extra: Partial<ImageEl & El> = {}) => image(id, 0, 1080, { x: 0, width: W, ...extra });
    const source = page([wide("scene"), frame("cut", 200, 600, { x: 24, width: 672 }), image("in-cut", 300)], { canvasH: 1080 });
    expect(containingPanel(source.elements[0]!, source.elements)).toBeNull();
    const { elements, byId } = plan(source, "insertion", 540, 300);
    expect(byId.cut).toMatchObject({ y: 200, height: 900 });
    expect(byId.scene).toMatchObject({ x: 0, y: 0, height: 1080, noClip: true });
    expect(byId["in-cut"]).not.toHaveProperty("noClip");
    expect(containingPanel(byId["in-cut"]!, elements)?.id).toBe("cut");
    expect(() => studioElementToCrdtSceneElement("p1", byId.scene as Parameters<typeof studioElementToCrdtSceneElement>[1])).not.toThrow();
  });

  it("3D 장면의 톤·선과 자동 채색의 색·선처럼 한 그림을 나눈 레이어는 떨어지지 않는다", () => {
    const pass = (id: string) => image(id, 800, 400, { bg3dLtBundleId: "scene" });
    const result = insert([pass("tone"), pass("line")], 990, 500, { tone: { left: 0, top: 0, right: 1, bottom: 0.3 }, line: { left: 0, top: 0.6, right: 1, bottom: 1 } });
    expect(result.byId).toMatchObject({ tone: { y: 1300 }, line: { y: 1300 } });
  });

  it("원근자, 평행선자, 격자 원점, 따라 그리기 그림은 놓인 높이를 따른다", () => {
    const assist = createDefaultStudioDrawingAssistDocument({ canvasWidth: W, canvasHeight: H });
    const shared = { enabled: true, visible: true, scope: { kind: "page" as const, groupId: null } };
    const drawingAssist: PageState["drawingAssist"] = {
      ...assist,
      perspective: { ...assist.perspective, eyeLevelY: 1200, points: [{ id: "a", x: -400, y: 1200 }, { id: "b", x: 900, y: 1200 }] },
      isometric: { ...assist.isometric, originX: 360, originY: 300 },
      advanced: { ...assist.advanced, rulers: [
        { ...shared, id: "r1", type: "parallel", name: "평행선자", angleDeg: 0, originX: 10, originY: 1500, guideSpacing: 32 },
        { ...shared, id: "r2", type: "curve", name: "곡선자", snapMode: "on-curve", fixedOffset: 0, p0: { x: 0, y: 900 }, p1: { x: 1, y: 1300 }, p2: { x: 2, y: 1300 }, p3: { x: 3, y: 1300 } },
        { ...shared, id: "r3", type: "radial", name: "방사선자", centerX: 5, centerY: 100 },
      ] },
    };
    const drawingPractice = { version: 1, view: { centerX: 360, centerY: 1400, scale: 1 } } as unknown as PageState["drawingPractice"];
    const { records } = plan(page([], { drawingAssist, drawingPractice }), "insertion", 1000, 500);
    expect(records.drawingAssist).toMatchObject({
      perspective: { eyeLevelY: 1700, points: [{ x: -400, y: 1700 }, { x: 900, y: 1700 }] }, isometric: { originX: 360, originY: 300 },
      advanced: { rulers: [{ originY: 2000 }, { p0: { x: 0, y: 1400 }, p1: { x: 1, y: 1800 }, p3: { x: 3, y: 1800 } }, { centerY: 100 }] },
    });
    expect(records.drawingPractice).toMatchObject({ view: { centerX: 360, centerY: 1900 } });
    expect(plan(page([]), "insertion", 1000, 500).records).toEqual({});
  });

  it.each(["컷 폴더 · 골목", "Cut folder · 골목"])("컷 사이로 나온 말풍선은 «%s»의 컷과 떨어지지 않는다", (name) => {
    const elements = [frame("alley", 100, 700, { name: "골목" }), frame("roof", 1000, 500), bubble("hangs", 850, { groupId: "f1" }), bubble("loose", 850)];
    const groups = [{ id: "f1", name, collapsed: false, hidden: false, locked: false }];
    const result = plan(page(elements, { groups }), "insertion", 870, 300);
    expect(result.byId).toMatchObject({ alley: { y: 100 }, hangs: { y: 850 }, loose: { y: 1150 }, roof: { y: 1300 } });
    expect(ids(result.crossing)).toEqual(["loose"]);
    // 다른 컷 안에 놓인 것은 폴더보다 눈에 보이는 컷을 따른다.
    const strayed = plan(page([...elements, image("strayed", 1200, 100, { groupId: "f1" })], { groups }), "insertion", 870, 300);
    expect(strayed.byId.strayed).toMatchObject({ y: 1500 });
  });

  it("재단선은 안을 지나면 그만큼 길어지고, 바뀐 자리는 공유 원고에 적을 수 있다", () => {
    const printFrames = [{ trim: { x: 40, y: 60, width: 640, height: 1500 }, bleed: 12, inner: { x: 80, y: 100, width: 560, height: 700 } }];
    const source = page([], { printFrames }), { records, canvasH } = plan(source, "insertion", 1000, 500);
    expect(records.printFrames).toEqual([{ trim: { x: 40, y: 60, width: 640, height: 2000 }, bleed: 12, inner: { x: 80, y: 100, width: 560, height: 700 } }]);
    expect(studioPageToCrdtPage({ ...source, canvasH, ...records }).payload.props).toMatchObject({ printFrames: records.printFrames });
    expect(plan(source, "insertion", 1700, 500).records).toEqual({});
  });

  it("맨 위에 넣으면 모두 내려가고 맨 아래에 넣으면 아무것도 움직이지 않는다. 페이지를 넘친 컷도 늘리지 않는다", () => {
    const elements = [frame("bleed-top", -10, 500), frame("bleed-bottom", 1600, 410), paper];
    expect(insert(elements, 0, 300).byId).toMatchObject({ "bleed-top": { y: 290, height: 500 }, "bleed-bottom": { y: 1900, height: 410 }, paper: { points: [0, 0, W, 2300] } });
    expect(insert(elements, H, 300).byId).toMatchObject({ "bleed-top": { y: -10, height: 500 }, "bleed-bottom": { y: 1600, height: 410 }, paper: { points: [0, 0, W, 2300] } });
  });

  it("페이지 높이의 한도를 넘으면 넣지 않고 지금 넣을 수 있는 높이를 알린다", () => {
    const tall = page([image("low", 20_000)], { canvasH: 29_500 });
    expect(plan(tall, "insertion", 10_000, 600)).toMatchObject({ ok: false, limit: 500, canvasH: 29_500 });
    expect(plan(tall, "insertion", 10_000, 600).elements).toEqual(tall.elements);
    expect(plan(tall, "insertion", 10_000, 500)).toMatchObject({ ok: true, canvasH: 30_000 });
    expect(plan(tall, "insertion", 10_000, 0)).toMatchObject({ ok: false });
  });

  it("옮긴 요소와 페이지는 모두 공유 원고의 저장 규칙을 지킨다", () => {
    const built = buildStudioEditableFrame({ id: "round", source: createStudioEditableFrameSource(24), x: 20, y: 900 });
    if (!built.ok) throw new Error(built.reason);
    const source = page([
      { ...built.frame, editableFrame: built.source } as El, frame("slanted", 900, 400, { points: [0, 40, 640, 0, 640, 400, 0, 360] }), image("ink", 1300), text("caption", 1700),
      bubble("say", 300, { tailAnchorPoint: { x: 160, y: 1100 }, extraTailAnchorPoints: [{ x: 90, y: 1300 }] }),
      stroke("wings", [100, 1100, 140, 1160], { symmetry: { type: "vertical", centerX: 200, centerY: 900 } } as Partial<El>),
    ], { drawingAssist: createDefaultStudioDrawingAssistDocument({ canvasWidth: W, canvasHeight: H }) });
    const { elements, canvasH, records } = plan(source, "insertion", 1000, 600);
    for (const element of elements) {
      expect(() => (element.type === "draw"
        ? studioDrawElementToCrdtStroke("p1", element as Parameters<typeof studioDrawElementToCrdtStroke>[1])
        : studioElementToCrdtSceneElement("p1", element as Parameters<typeof studioElementToCrdtSceneElement>[1]))).not.toThrow();
    }
    expect(studioPageToCrdtPage({ ...source, elements: [...elements], canvasH, ...records }).payload.props).toMatchObject({ canvasH: 2600 });
  });
});

describe("세로 여백 빼기", () => {
  const top = frame("top", 100, 700), bottom = frame("bottom", 1400, 500), ink = image("ink", 1500);

  it("구간이 비어 있으면 아래를 당기고 페이지를 줄인다", () => {
    const result = remove([top, bottom, ink, bubble("say", 300, { tailAnchorPoint: { x: 160, y: 1450 }, extraTailAnchorPoints: [{ x: 90, y: 1000 }] })], 850, 400);
    expect(result).toMatchObject({ ok: true, canvasH: 1600, blockers: [] });
    expect(result.byId).toMatchObject({ top: { y: 100, height: 700 }, bottom: { y: 1000, height: 500 }, ink: { y: 1100 } });
    expect(result.byId.say).toMatchObject({ y: 300, tailAnchorPoint: { x: 160, y: 1050 }, extraTailAnchorPoints: [{ x: 90, y: 850 }] });
  });

  it("구간에 걸치거나 든 것은 지우지 않고, 무엇이 막는지와 뺄 수 있는 높이를 알린다", () => {
    const elements = [top, bottom, ink, bubble("inside", 1000), stroke("edge", [100, 760, 120, 1100]), image("tucked", 1200, 50, { hidden: true })];
    const result = remove(elements, 850, 600);
    expect(result).toMatchObject({ ok: false, limit: 0, canvasH: H });
    expect(ids(result.blockers)).toEqual(["bottom", "inside", "edge", "tucked"]);
    expect(result.elements).toEqual(elements);
    // 600px가 들어가는 빈 구간이 없으면 가장 높은 것을, 있으면 가까운 것을 권한다.
    expect(result.gap).toEqual({ top: 1250, bottom: 1400 });
    expect(remove(elements, 850, 90).gap).toEqual({ top: 1102, bottom: 1200 });
    expect(remove(elements, 1102, 600)).toMatchObject({ ok: false, limit: 98 });
    expect(remove(elements, 1102, 98)).toMatchObject({ ok: true, canvasH: H - 98 });
  });

  it("직접 그린 말풍선은 대사 칸 밖으로 뻗은 윤곽까지 막는다", () => {
    const drawn = bubble("drawn", 850, { customShapePoints: [0, 0, 120, 0, 120, 80, 60, 240, 0, 80] } as Partial<El>);
    expect(ids(remove([drawn], 960, 100).blockers)).toEqual(["drawn"]);
    expect(ids(insert([drawn], 960, 300).crossing)).toEqual(["drawn"]);
  });

  it("컷에 잘려 보이지 않는 부분은 막지 않고, 자르지 않는 그림은 넘친 만큼 막는다", () => {
    const spilled = image("spilled", 300, 900);
    expect(remove([top, bottom, spilled], 850, 400)).toMatchObject({ ok: true });
    expect(ids(remove([top, bottom, { ...spilled, noClip: true }], 850, 400).blockers)).toEqual(["spilled"]);
  });

  it("컷이 구간을 통째로 지나면 그 안이 비었을 때만 컷을 줄인다. 꼭짓점이 구간에 있거나 남는 컷이 너무 작으면 막는다", () => {
    const tall = frame("tall", 500, 1000);
    expect(remove([tall], 800, 400).byId.tall).toMatchObject({ y: 500, height: 600 });
    expect(remove([tall, image("inside", 900)], 800, 400)).toMatchObject({ ok: false });
    expect(remove([frame("bent", 500, 1000, { points: [0, 0, 640, 0, 640, 1000, 0, 500] })], 800, 400)).toMatchObject({ ok: false });
    expect(remove([frame("sliver", 795, 410)], 800, 400)).toMatchObject({ ok: false });
  });

  it("뺄 구간을 누운 변이 지나면 컷이 찌그러지므로 막는다", () => {
    const slope = frame("slope", 200, 900, { points: [0, 0, 640, 0, 640, 300, 0, 900] });
    const result = remove([slope], 600, 100);
    expect(result).toMatchObject({ ok: false, limit: 0 });
    expect(ids(result.blockers)).toEqual(["slope"]);
  });

  it("컷이 짧아져도 담긴 그림은 컷에서 풀려 드러나지 않는다", () => {
    const tall = frame("tall", 200, 1000), spill = image("spill", 250, 700, { x: 40, width: 640 });
    const shorter = remove([tall, spill], 960, 200);
    expect(shorter.byId.tall).toMatchObject({ height: 800 });
    expect(containingPanel(shorter.byId.spill!, shorter.elements)?.id).toBe("tall");
  });

  it("넣은 자리를 같은 만큼 빼면 원래 원고로 돌아온다", () => {
    const source = [
      frame("tall", 500, 1000, { points: [0, 0, 640, 0, 640, 1000, 0, 900] }), image("up", 600), image("down", 1200),
      paper, stroke("line", [10, 1300, 20, 1400]), frame("next", 1600, 300), bubble("say", 620, { tailAnchorPoint: { x: 5, y: 1250 } }),
    ];
    const inserted = insert(source, 900, 600);
    const restored = plan(page(inserted.elements, { canvasH: inserted.canvasH }), "deletion", 900, 600);
    expect(restored).toMatchObject({ ok: true, canvasH: H });
    expect(restored.elements).toEqual(source);
  });

  it("페이지 전체를 덮는 것은 막지 않는다. 도형과 보정은 줄이고 그림은 제자리에 둔다", () => {
    const result = remove([sheet("photo"), paper, top, bottom], 850, 400);
    expect(result).toMatchObject({ ok: true });
    expect(result.byId).toMatchObject({ photo: { y: 0, height: H }, paper: { points: [0, 0, W, 1600] }, bottom: { y: 1000 } });
  });

  it("페이지 아래 끝까지만 빼고, 가장 낮은 높이보다 줄이지 않는다", () => {
    expect(remove([top], 1900, 400)).toMatchObject({ ok: false, limit: 100 });
    expect(plan(page([], { canvasH: 300 }), "deletion", 0, 300)).toMatchObject({ ok: false, limit: 200 });
    expect(plan(page([], { canvasH: 300 }), "deletion", 0, 200)).toMatchObject({ ok: true, canvasH: 100 });
  });
});
