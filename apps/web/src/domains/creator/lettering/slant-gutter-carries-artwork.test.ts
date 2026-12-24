import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { mergeSeededDialoguePagesIntoLiveCanvasPages } from "../studio-cuttoon-editor/studio-seeded-canvas-pages-merge";

import { autoApplyPanelSlantAndGutterInPages, type AutoApplyPanelSlantAndGutterOptions } from "./studio-cut-panel-slant-gutter-seed";

import type { PageState } from "../project/page-state";
import type { DrawEl, El, FrameEl, ImageEl } from "../studio-element-model";

type Extra = Record<string, unknown>;
const W = 720, H = 2_400;

const cut = (id: string, name: string, y: number, extra: Extra = {}): El =>
  ({ id, type: "frame", name, x: 48, y, width: 624, height: 500, bgColor: "#ffffff", stroke: "#111111", strokeWidth: 4, ...extra }) as El;
const image = (id: string, y: number, extra: Extra = {}): El =>
  ({ id, type: "image", src: `asset:${id}`, x: 100, y, width: 200, height: 200, rotation: 0, ...extra }) as El;
const sheet = (id: string, extra: Extra = {}): El => image(id, 0, { x: 0, width: W, height: H, ...extra });
const stroke = (id: string, y: number, extra: Extra = {}): El =>
  ({ id, type: "draw", kind: "freehand", points: [100, y, 200, y + 40, 300, y + 200], stroke: "#111111", strokeWidth: 6, ...extra }) as El;
const bubble = (id: string, y: number, extra: Extra = {}): El =>
  ({ id, type: "bubble", variant: "speech", text: "어디야?", x: 240, y, width: 200, height: 120, fill: "#ffffff", textFill: "#111111", rotation: 0, ...extra }) as El;

/** 여백을 맞추면 컷 2는 80px 올라가고 컷 3은 40px 내려간다. */
const CUTS = [cut("cut-1", "컷 1 · 섬광 폭발", 120), cut("cut-2", "컷 2 · 심연 암전", 840), cut("cut-3", "컷 3 · 방", 1_560)];
const page = (elements: El[], extra: Partial<PageState> = {}): PageState =>
  ({ id: "page-1", elements: [...CUTS, ...elements], bg: "#ffffff", bgGrad: null, canvasH: H, ...extra });

/** 이야기 편집기의 단추를 누르고, 그 결과를 열린 캔버스에 합친다. */
function press(source: PageState, options: AutoApplyPanelSlantAndGutterOptions = {}) {
  const pages = [source], result = autoApplyPanelSlantAndGutterInPages(pages, options);
  const [next] = result.pages === pages ? pages : mergeSeededDialoguePagesIntoLiveCanvasPages(pages, "page-1", result.pages);
  return { result, next: next! };
}
const topOf = (el: El): number => (el.type === "draw" ? el.points[1]! : el.y);
/** 요소마다 세로로 옮겨 간 거리. */
function moved(source: PageState, options?: AutoApplyPanelSlantAndGutterOptions): Record<string, number> {
  const { next } = press(source, options);
  return Object.fromEntries(source.elements.map((el) => [el.id, topOf(next.elements.find(({ id }) => id === el.id)!) - topOf(el)]));
}
const byId = <T extends El>(source: PageState, id: string) => source.elements.find((el) => el.id === id) as T;

afterEach(() => useI18n.setState({ lang: "ko" }));

describe("사선 컷·여백 리듬이 컷을 옮길 때", () => {
  it("그 안의 그림, 획, 스티커를 같은 만큼 옮긴다", () => {
    const sticker = { id: "sticker", type: "sticker", text: "★", x: 400, y: 1_000, fontSize: 40, rotation: 0 } as El;
    expect(moved(page([image("art-1", 200), image("art-2", 900), stroke("ink-2", 900), sticker, image("art-3", 1_700), stroke("ink-3", 1_700)])))
      .toEqual({ "cut-1": 0, "cut-2": -80, "cut-3": 40, "art-1": 0, "art-2": -80, "ink-2": -80, sticker: -80, "art-3": 40, "ink-3": 40 });
  });

  it("숨기거나 잠근 레이어도 두고 오지 않는다", () => {
    const groups = [{ id: "rough", name: "밑그림", hidden: true, locked: true }];
    const elements = [image("hidden", 900, { hidden: true }), stroke("locked", 900, { locked: true }), stroke("rough-3", 1_700, { groupId: "rough" })];
    expect(moved(page(elements, { groups }))).toMatchObject({ "cut-2": -80, "cut-3": 40, hidden: -80, locked: -80, "rough-3": 40 });
  });

  it("이어 둔 컷과 컷 폴더를 놓인 자리보다 먼저 따른다", () => {
    const groups = [{ id: "folder", name: "컷 폴더 · 컷 2 · 심연 암전" }];
    const elements = [
      image("linked", 1_700, { frameClipId: "cut-2" }), stroke("linked-ink", 900, { frameClipId: "cut-1" }),
      image("in-folder", 1_700, { groupId: "folder" }), stroke("cut-link-lost", 900, { frameClipId: "gone" }),
    ];
    expect(moved(page(elements, { groups }))).toMatchObject({ linked: -80, "linked-ink": 0, "in-folder": -80, "cut-link-lost": -80 });
  });

  it("다른 언어 화면에서 만든 컷 폴더도 제 컷의 폴더로 알아본다", () => {
    const groups = [{ id: "folder", name: "Cut folder · 컷 2 · 심연 암전" }];
    expect(moved(page([image("in-folder", 1_700, { groupId: "folder" })], { groups }))).toMatchObject({ "in-folder": -80 });
  });

  it("이름을 바꾼 컷의 폴더와, 숨긴 컷에 든 그림도 제 컷을 따른다", () => {
    const groups = [{ id: "folder", name: "컷 폴더 · 옛 이름" }];
    const elements = [image("inside", 900, { groupId: "folder" }), stroke("ink", 1_000, { groupId: "folder" }), image("strayed", 1_700, { groupId: "folder" })];
    expect(moved(page(elements, { groups }))).toMatchObject({ inside: -80, ink: -80, strayed: -80 });
    const hidden = page([image("hidden-art", 1_000, { height: 600 })]);
    expect(moved({ ...hidden, elements: hidden.elements.map((el) => (el.id === "cut-2" ? { ...el, hidden: true } : el)) })).toMatchObject({ "cut-2": -80, "hidden-art": -80 });
  });

  it("컷 폴더의 이름을 지은 언어와 화면의 언어가 달라도 같은 결과가 나온다", () => {
    // 여백에 튀어나온 머리카락은 폴더로만 컷 2의 것임을 안다. 놓인 자리는 컷 3에 더 가깝다.
    const hair = stroke("hair", 1_480, { points: [100, 1_480, 200, 1_500, 300, 1_540], groupId: "folder" }), face = stroke("face", 1_000, { groupId: "folder" });
    for (const lang of ["ko", "en"] as const) {
      useI18n.setState({ lang });
      for (const name of ["컷 폴더 · 컷 2 · 심연 암전", "Cut folder · 컷 2 · 심연 암전", "컷 폴더 · 옛 이름", "Cut folder · Old name"]) {
        expect(moved(page([hair, face], { groups: [{ id: "folder", name }] })), `${lang} ${name}`).toMatchObject({ "cut-2": -80, "cut-3": 40, hair: -80, face: -80 });
      }
    }
  });

  it("아래 그림에 클리핑한 것은 그 그림을 따른다", () => {
    const shade = image("shade", 0, { x: 0, width: W, height: H, clipBelow: true });
    expect(moved(page([image("base", 900), shade]))).toMatchObject({ "cut-2": -80, base: -80, shade: -80 });
  });

  it("컷에 걸친 것은 통째로, 여백에 놓인 것은 가까운 컷을 따라 옮긴다", () => {
    const elements = [
      image("hangs", 1_150, { height: 400 }), stroke("hair", 700, { points: [100, 780, 200, 790, 300, 835] }), stroke("near-1", 630, { points: [100, 630, 300, 660] }),
      bubble("end", 2_200),
    ];
    expect(moved(page(elements))).toMatchObject({ hangs: -80, hair: -80, "near-1": 0, end: 40 });
  });

  it("거울로 그린 획의 축과 바로잡기 전의 획도 함께 옮긴다", () => {
    const symmetry = { type: "vertical", centerX: 360, centerY: 1_000 };
    const source = page([stroke("wings", 900, { symmetry, smartShape: { version: 1, kind: "line", original: stroke("wings", 910, { symmetry }) } }), stroke("panes", 900, { kind: "rect", points: [100, 900, 200, 1_000], symmetry })]);
    const { next } = press(source), wings = byId<DrawEl & El>(next, "wings");
    expect(byId(next, "panes")).toMatchObject({ points: [100, 820, 200, 920], symmetry: { centerY: 920 } });
    expect(wings.symmetry).toEqual({ ...symmetry, centerY: 920 });
    expect(wings.smartShape?.original).toMatchObject({ points: [100, 830, 200, 870, 300, 1_030], symmetry: { centerY: 920 } });
  });

  it("말풍선 꼬리를 고정한 점은 말풍선이 아니라 가리키던 그림을 따라간다", () => {
    const source = page([
      bubble("asks", 380, { tailAnchorPoint: { x: 300, y: 1_000 }, extraTailAnchorPoints: [{ x: 200, y: 300 }, { x: 200, y: 1_700 }] }),
      bubble("replies", 900, { tailAnchorPoint: { x: 300, y: 1_200 } }), bubble("looks-back", 880, { tailAnchorPoint: { x: 300, y: 300 } }),
    ]);
    const { next } = press(source);
    expect(byId(next, "asks")).toMatchObject({ y: 380, tailAnchorPoint: { x: 300, y: 920 }, extraTailAnchorPoints: [{ x: 200, y: 300 }, { x: 200, y: 1_740 }] });
    expect(byId(next, "replies")).toMatchObject({ y: 820, tailAnchorPoint: { x: 300, y: 1_120 } });
    expect(byId(next, "looks-back")).toMatchObject({ y: 800, tailAnchorPoint: { x: 300, y: 300 } });
  });

  it("말풍선과 가리키던 그림이 다른 만큼 옮겨 가면 꼬리를 다시 겨눈다", () => {
    const tail = { tail: "left", tailDirection: "bottom", tailXRatio: 0.5, tailHeight: 150 };
    // 여백에 놓인 말풍선을 덮지 않으려고 컷 2는 56px만 올라간다.
    const point = press(page([bubble("say", 640, { ...tail, tailAnchorPoint: { x: 340, y: 1_000 } })])).next;
    expect(byId(point, "cut-2")).toMatchObject({ y: 784 });
    expect(byId(point, "say")).toMatchObject({ y: 640, tailDirection: "bottom", tailHeight: Math.round((944 - 760) * 0.55) });
    const hero = press(page([image("hero", 900, { height: 250 }), bubble("say", 640, { ...tail, tailAnchorId: "hero" })])).next;
    expect(byId(hero, "say")).toMatchObject({ y: 640, tailDirection: "bottom", tailHeight: Math.round((844 + 80 - 760) * 0.55) });
    const same = { ...bubble("say", 900, { ...tail, tailAnchorPoint: { x: 340, y: 1_200 } }) };
    expect(byId(press(page([same])).next, "say")).toMatchObject({ y: 820, tailHeight: 150 });
  });

  it("잠근 폴더의 말풍선은 사선 안으로 밀어 넣지 않는다", () => {
    const corner = { x: 60, groupId: "done" };
    const place = (locked: boolean) => press(page([bubble("say", 124, corner)], { groups: [{ id: "done", name: "완성", locked }] })).next;
    expect(byId(place(false), "say")).not.toMatchObject({ x: 60, y: 124 });
    expect(byId(place(true), "say")).toMatchObject({ x: 60, y: 124 });
  });

  it("대본에서 만든 네모 획은 점과 함께 적힌 자리도 옮긴다", () => {
    const seeded = { id: "mood", type: "draw", kind: "rect", frameId: "cut-2", x: 48, y: 840, width: 624, height: 500, points: [48, 840, 672, 1_340] };
    const { pages } = autoApplyPanelSlantAndGutterInPages([{ id: "seeds", elements: [...CUTS, seeded] }]);
    expect(pages[0]!.elements.find(({ id }) => id === "mood")).toMatchObject({ y: 760, points: [48, 760, 672, 1_260] });
  });

  it("페이지를 덮는 바탕과 보정은 제자리에 두고 페이지도 늘리지 않는다", () => {
    const paper = { ...stroke("paper", 0), kind: "rect", points: [0, 0, W, H], fill: "#fdf6e3" } as El;
    const adjustment = { id: "tint", type: "adjustment", x: 0, y: 0, width: W, height: H, rotation: 0, adjustment: "hue", parameters: {}, clipToBelow: false } as unknown as El;
    const live = sheet("live", { adjustmentLayer: { version: 1, scope: "composite-below" } });
    const sky = sheet("sky"), source = page([paper, adjustment, live, sky]);
    const options = { inkOf: () => ({ left: 0, top: 0, right: 1, bottom: 1, filled: true }) };
    expect(moved(source, options)).toMatchObject({ "cut-2": -80, paper: 0, tint: 0, live: 0, sky: 0 });
    expect(press(source, options).next.canvasH).toBe(H);
    expect(press(page([adjustment, live])).result).toMatchObject({ heldPageCount: 0, unreadSheets: [] });
  });

  it("페이지보다 짧은 바탕도 제자리에 두고, 이 도구가 페이지를 늘린 뒤에도 바탕으로 본다", () => {
    const paper = (height: number) => stroke("paper", 0, { kind: "rect", points: [0, 0, W, height], fill: "#fdf6e3" }), sky = (height: number) => sheet("sky", { height });
    const filled = { inkOf: () => ({ left: 0, top: 0, right: 1, bottom: 1, filled: true }) };
    const three = [cut("c1", "컷 1 · 방", 60), cut("c2", "컷 2 · 방", 660), cut("c3", "컷 3 · 방", 1_260)];
    for (const ground of [paper, sky]) {
      const short = { ...page([]), elements: [ground(1_800), ...three] };
      expect(moved(short, filled)).toEqual({ [ground(0).id]: 0, c1: 0, c2: 120, c3: 240 });
      expect(press(short, filled).result.heldPageCount).toBe(0);
      // 1,800px 페이지가 늘어난 뒤에 컷 1에 생각 풍선을 넣으면 여백을 다시 맞춰야 한다.
      const grown = press({ ...short, canvasH: 1_800 }, filled).next;
      expect(grown.canvasH).toBeGreaterThan(1_800);
      const again = { ...grown, elements: [...grown.elements, bubble("thinks", 200, { variant: "thought" })] };
      const { [ground(0).id]: groundShift, c2 = 0 } = moved(again, filled);
      expect(groundShift).toBe(0);
      expect(c2).not.toBe(0);
    }
  });

  it("흰 종이까지 칠해진 원고 스캔은 바탕으로 보지 않고 컷을 제자리에 둔다", () => {
    const filled = { inkOf: () => ({ left: 0, top: 0, right: 1, bottom: 1, filled: true }) };
    for (const mark of [{ blendMode: "multiply" }, { layerRole: "lineart" }, { layerRole: "rough" }, { fillReference: true }]) {
      const source = page([sheet("scan", mark), bubble("say", 900)]);
      expect(moved(source, filled)).toEqual({ "cut-1": 0, "cut-2": 0, "cut-3": 0, scan: 0, say: 0 });
      expect(press(source, filled).result).toMatchObject({ heldPageCount: 1, gutterAdjustedCount: 0 });
    }
    // 보통으로 겹친 배경 그림은 컷이 움직여도 어긋나지 않는다.
    for (const blendMode of [undefined, "normal", "source-over"]) expect(moved(page([sheet("sky", { blendMode, layerRole: "color" })]), filled)).toMatchObject({ "cut-2": -80, sky: 0 });
  });

  it("페이지만 한 색 그림이 내려가도 컷이 페이지 안에 있으면 페이지를 늘리지 않는다", () => {
    const two = [cut("c1", "컷 1 · 방", 120), cut("c2", "컷 2 · 방", 700)];
    const options = { inkOf: () => ({ left: 0.1, top: 720 / H, right: 0.8, bottom: 1_180 / H, filled: false }) };
    const linked = page([], { groups: [{ id: "folder", name: "컷 폴더 · 컷 2 · 방" }] });
    for (const color of [sheet("color"), sheet("color", { groupId: "folder" })]) {
      const source = { ...linked, elements: [...two, color] }, { next } = press(source, options);
      expect(moved(source, options)).toEqual({ c1: 0, c2: 140, color: 140 });
      expect(next.canvasH).toBe(H);
      // 이미 페이지 아래로 삐져나온 그림이 다시 내려가도 같다.
      const again = press({ ...next, elements: [...next.elements, bubble("thinks", 200, { variant: "thought" })] }, options).next;
      expect(byId<FrameEl & El>(again, "c2").y).toBeGreaterThan(840);
      expect(again.canvasH).toBe(H);
    }
  });

  it("맨 아래에 붙여 둔 작은 그림이 내려가면 잘리지 않게 페이지를 늘린다", () => {
    const { next } = press({ ...page([]), elements: [cut("c1", "컷 1 · 방", 120), cut("c2", "컷 2 · 방", 700), image("logo", H - 200)] });
    expect(byId<ImageEl & El>(next, "logo").y).toBe(H - 60);
    expect(next.canvasH).toBeGreaterThanOrEqual(H + 140);
  });

  it("맨 위에서 시작하지 않는 색 띠나 페이지보다 좁은 그림이 두 컷에 걸치면 컷과 어긋나게 하지 않는다", () => {
    const night = stroke("art", 700, { kind: "rect", points: [0, 700, W, 2_100], fill: "#101830" }), tower = stroke("art", 0, { kind: "rect", points: [0, 0, 260, 1_500], fill: "#101830" });
    for (const art of [night, tower]) {
      expect(moved(page([art]))).toMatchObject({ "cut-2": 0, "cut-3": 0, art: 0 });
      expect(press(page([art])).result.heldPageCount).toBe(1);
    }
  });

  it("거의 페이지만 한 컷이 있어도, 잘리지 않는 바탕은 그 컷을 따라가지 않는다", () => {
    const elements = [cut("low", "컷 1 · 섬광 폭발", 20, { height: 300 }), cut("tall", "컷 2 · 방", 540, { height: 1_000 }), stroke("paper", 0, { kind: "rect", points: [0, 0, W, 1_560], noClip: true })];
    expect(moved({ ...page([]), elements, canvasH: 1_560 })).toEqual({ low: 0, tall: -80, paper: 0 });
  });

  it("다시 눌러도 더 옮기지 않는다", () => {
    const { next } = press(page([image("art-2", 900), stroke("ink-3", 1_700), bubble("say", 900)]));
    expect(Object.values(moved(next)).every((distance) => distance === 0)).toBe(true);
  });

  it("여백에 대사가 있어도 한 번에 끝나고, 다시 눌러도 더 옮기지 않는다", () => {
    // 컷 1은 140px을 권한다. 대사가 처음에는 컷 2에 가깝다가 컷 2가 올라오면 컷 1에 가까워진다.
    const two = [cut("c1", "컷 1 · 섬광 폭발", 120), cut("c2", "컷 2 · 방", 1_120)];
    const once = press({ ...page([]), elements: [...two, bubble("say", 920, { height: 90 })] }).next;
    expect(Object.values(moved(once)).every((distance) => distance === 0)).toBe(true);
    const say = byId<El & { y: number }>(once, "say"), below = byId<FrameEl & El>(once, "c2");
    expect(say.y).toBeGreaterThanOrEqual(620);
    expect(say.y + 90).toBeLessThanOrEqual(below.y);
    expect(below.y - 620).toBe(140);

    // 컷 2가 올라와야 두 컷에 걸치는 짧은 바탕도 그 자리에서 재어 한 번에 끝낸다.
    const backed = { ...page([]), elements: [sheet("sky", { height: 900 }), ...two, bubble("say", 920, { height: 90 })] };
    expect(press(backed).result.unreadSheets).toEqual([{ id: "sky", src: "asset:sky" }]);
    const measured = press(backed, { inkOf: () => ({ left: 0, top: 0, right: 1, bottom: 1, filled: true }) }).next;
    expect(byId<FrameEl & El>(measured, "c2").y - 620).toBe(140);
  });
});

describe("여백에 여러 조각으로 그린 것", () => {
  /** 두 컷 사이가 100px이다. 권하는 여백은 220px이라 컷 2는 120px 내려간다. */
  const narrow = (elements: El[], extra: Partial<PageState> = {}): PageState =>
    ({ ...page([], extra), elements: [cut("c1", "컷 1 · 방", 120), cut("c2", "컷 2 · 방", 720), ...elements] });
  const line = (id: string, x: number, top: number, bottom: number, extra: Extra = {}): El => stroke(id, top, { points: [x, top, x + 30, (top + bottom) / 2, x + 50, bottom], ...extra });
  const shiftsOf = (source: PageState, ids: readonly string[]): number[] => { const all = moved(source); return ids.map((id) => all[id]!); };

  it("획 여러 개로 쓴 효과음은 한 그림으로 옮긴다", () => {
    const letters = [line("a", 200, 630, 660), line("b", 240, 640, 672), line("c", 290, 652, 690), line("d", 330, 668, 702), line("e", 370, 680, 712)];
    const loose = shiftsOf(narrow(letters), ["a", "b", "c", "d", "e", "c2"]);
    expect(new Set(loose.slice(0, 5)).size).toBe(1);
    expect(loose[5]).toBe(120);
    // 한 폴더에 묶어도, 큰 글자 사이가 조금 벌어져도 같다.
    const grouped = narrow(letters.map((el) => ({ ...el, groupId: "sfx" }) as El), { groups: [{ id: "sfx", name: "효과음" }] });
    expect(new Set(shiftsOf(grouped, ["a", "b", "c", "d", "e"])).size).toBe(1);
    const wide = [line("쿵", 100, 626, 700, { points: [100, 626, 180, 700] }), line("쾅", 215, 640, 716, { points: [215, 640, 295, 716] }), line("!", 330, 624, 690, { points: [330, 624, 390, 690] })];
    expect(new Set(shiftsOf(narrow(wide), ["쿵", "쾅", "!"])).size).toBe(1);
  });

  it("글 상자와 따로 놓은 글을 떼어 놓지 않는다", () => {
    const box = stroke("box", 640, { kind: "rect", points: [160, 640, 560, 710], fill: "#ffffff" });
    const words = { id: "words", type: "text", text: "그날 밤,\n아무도 오지 않았다", x: 180, y: 648, width: 360, fontSize: 22, fill: "#111111", rotation: 0 } as El;
    const [boxShift, wordShift] = shiftsOf(narrow([box, words]), ["box", "words"]);
    expect(boxShift).toBe(wordShift);
  });

  it("컷에서 튀어나온 인물은 컷 안의 몸을 따라간다", () => {
    const figure = [line("hair", 300, 624, 650), line("head", 300, 632, 710), line("neck", 310, 700, 770), line("body", 290, 760, 1_100)];
    expect(shiftsOf(narrow(figure), ["hair", "head", "neck", "body"])).toEqual([120, 120, 120, 120]);
    const falling = [line("torso", 300, 400, 610), line("legs", 300, 590, 660), line("shoes", 310, 655, 712)];
    expect(shiftsOf(narrow(falling), ["torso", "legs", "shoes"])).toEqual([0, 0, 0]);
    // 머리와 목 사이가 조금 떠 있어도 같다. 머리의 가운데는 컷 1에 더 가깝다.
    for (const chin of [706, 696]) expect(shiftsOf(narrow([line("head", 300, 624, chin), line("neck", 310, 714, 770)]), ["head", "neck"]), String(chin)).toEqual([120, 120]);
  });

  it("두 컷의 그림에 모두 닿은 그림이 있으면 컷을 옮기지 않고 그렇다고 알린다", () => {
    const rope = [line("hand-1", 300, 500, 615), line("rope-1", 310, 605, 670), line("rope-2", 320, 662, 735), line("hand-2", 330, 725, 900)];
    // 마지막 것은 컷 2에 살짝 걸쳤지만 컷 1에서 이어 그린 획 바로 옆에 있다.
    for (const source of [narrow(rope), narrow([line("slash", 300, 560, 790)]), narrow([line("arm", 300, 560, 628), line("hand", 352, 636, 726)])]) {
      expect(Object.values(moved(source)).every((distance) => distance === 0)).toBe(true);
      expect(press(source).result).toMatchObject({ heldPageCount: 1, gutterAdjustedCount: 0 });
    }
  });

  it("서로 떨어진 것은 저마다 가까운 컷을 따라간다", () => {
    const source = narrow([line("under-1", 100, 624, 640), line("over-2", 500, 690, 716), line("low", 610, 655, 716), bubble("answer", 625, { x: 200, width: 120, height: 24 }), bubble("next", 688, { x: 340, width: 120, height: 24 })]);
    expect(moved(source)).toMatchObject({ c2: 120, "under-1": 0, "over-2": 120, low: 120, answer: 0, next: 120 });
  });
});

describe("컷을 옮기면 그림이 어긋나거나 가려질 때", () => {
  const ink = (top: number, bottom: number) => ({ left: 0.1, top: top / H, right: 0.8, bottom: bottom / H, filled: false });

  it("한 컷에만 칠한 페이지 크기의 색은 그 컷을 따라간다", () => {
    const source = page([sheet("color-2"), sheet("flipped-3", { flippedY: true })]);
    const inks: Record<string, ReturnType<typeof ink>> = { "asset:color-2": ink(860, 1_300), "asset:flipped-3": ink(H - 2_000, H - 1_600) };
    expect(moved(source, { inkOf: ({ src }) => inks[src] })).toMatchObject({ "cut-2": -80, "color-2": -80, "cut-3": 40, "flipped-3": 40 });
  });

  it("여러 컷에 걸쳐 칠한 그림이 있으면 컷을 옮기지 않고 그렇다고 알린다", () => {
    const source = page([sheet("color"), image("art-2", 900)]), options = { inkOf: () => ink(200, 1_900) };
    expect(Object.values(moved(source, options)).every((distance) => distance === 0)).toBe(true);
    const { result, next } = press(source, options);
    expect(result).toMatchObject({ heldPageCount: 1, gutterAdjustedCount: 0 });
    expect(byId<FrameEl & El>(next, "cut-1").points).toHaveLength(8);
  });

  it("레이어 마스크로 가린 그림은 보이는 자리만 보고 정한다", () => {
    const seen: (string | undefined)[] = [];
    const options: AutoApplyPanelSlantAndGutterOptions = {
      inkOf: ({ maskSrc }) => { seen.push(maskSrc); return maskSrc ? ink(860, 1_300) : { left: 0, top: 0, right: 1, bottom: 1, filled: true }; },
    };
    const tone = (extra: Extra) => page([sheet("tone", { maskSrc: "asset:mask", ...extra }), stroke("ink-2", 900)]);
    expect(moved(tone({}), options)).toMatchObject({ "cut-2": -80, tone: -80, "ink-2": -80 });
    // 마스크를 꺼 두면 페이지를 덮는 바탕이다.
    expect(moved(tone({ maskEnabled: false }), options)).toMatchObject({ "cut-2": -80, tone: 0 });
    expect(new Set(seen)).toEqual(new Set(["asset:mask", undefined]));
    expect(press(tone({})).result.unreadSheets).toEqual([{ id: "tone", src: "asset:tone", maskSrc: "asset:mask" }]);
  });

  it.each([
    { how: "긴 컷과 그 아래의 짧은 컷을 함께 칠한", first: 1_000, second: 300, painted: [150, 1_480] },
    { how: "짧은 컷과 그 아래의 긴 컷을 함께 칠한", first: 250, second: 1_000, painted: [150, 1_430] },
    { how: "위 컷을 칠하다 아래 컷으로 조금 넘친", first: 500, second: 500, painted: [150, 800] },
  ])("$how 색이 있으면 색을 떼어 놓지 않고 컷을 제자리에 둔다", ({ first, second, painted }) => {
    const below = 120 + first + 80, elements = [
      cut("c1", "컷 1 · 방", 120, { height: first }), cut("c2", "컷 2 · 방", below, { height: second }), sheet("color"), stroke("ink-1", 150), stroke("ink-2", below + 20),
    ];
    const source = { ...page([]), elements }, options = { inkOf: () => ink(painted[0]!, painted[1]!) };
    expect(moved(source, options)).toEqual({ c1: 0, c2: 0, color: 0, "ink-1": 0, "ink-2": 0 });
    expect(press(source, options).result).toMatchObject({ heldPageCount: 1, gutterAdjustedCount: 0 });
  });

  it("아직 색이 있는 자리를 재지 않은 그림은 옮기기 전에 알려 준다", () => {
    const { result, next } = press(page([sheet("color")]));
    expect(result.unreadSheets.map(({ src }) => src)).toEqual(["asset:color"]);
    expect(byId<ImageEl & El>(next, "cut-2")).toMatchObject({ y: 840 });
    expect(press(page([image("art-2", 900)])).result.unreadSheets).toEqual([]);
  });

  it("여백에 놓인 대사를 다음 컷이 덮지 않을 만큼은 여백을 남긴다", () => {
    const wide = [cut("cut-1", "컷 1 · 섬광 폭발", 120), cut("cut-2", "컷 2 · 방", 1_220)];
    const { next } = press({ ...page([]), elements: [...wide, bubble("narration", 840), bubble("lower", 1_000)] });
    const second = byId<FrameEl & El>(next, "cut-2"), said = byId<El & { y: number }>(next, "narration"), lower = byId<El & { y: number }>(next, "lower");
    expect(second.y).toBeLessThan(1_220);
    expect(second.y).toBeGreaterThanOrEqual(lower.y + 120);
    expect(lower.y).toBeGreaterThanOrEqual(said.y + 120);
  });

  it.each([
    { how: "네 줄짜리 해설을 터지는 컷 아래에 놓았을", first: "컷 1 · 섬광 폭발", second: 1_120, extra: { text: "그날 밤\n아무도\n돌아오지\n않았다", y: 650 }, bottom: 650 + 4 * 28 * 1.4 },
    { how: "세 줄짜리 해설을 넓은 여백 가운데에 놓았을", first: "컷 1 · 방", second: 1_020, extra: { text: "그날 밤\n아무도\n오지 않았다", y: 760 }, bottom: 760 + 3 * 28 * 1.4 },
    { how: "상자 너비에서 저절로 줄이 바뀔", first: "컷 1 · 섬광 폭발", second: 1_120, extra: { text: "가".repeat(60), y: 650, width: 280 }, bottom: 650 + 4 * 28 * 1.4 },
    { how: "세로로 쓴 해설을 놓았을", first: "컷 1 · 방", second: 1_220, extra: { text: "아무도오지않은밤이었다", y: 650, vertical: true, width: 300 }, bottom: 650 + 11 * 28 * 0.9 },
  ])("$how 때도 다음 컷이 글을 덮지 않는다", ({ first, second, extra, bottom }) => {
    const words = { id: "words", type: "text", x: 160, width: 400, fontSize: 28, lineHeight: 1.4, fill: "#111111", rotation: 0, ...extra } as unknown as El;
    const { next } = press({ ...page([]), elements: [cut("c1", first, 120), cut("c2", "컷 2 · 방", second), words] });
    const shift = byId<El & { y: number }>(next, "words").y - extra.y, below = byId<FrameEl & El>(next, "c2").y;
    expect(below).toBeLessThan(second);
    expect(below).toBeGreaterThanOrEqual(bottom + shift);
  });

  it("돌려 놓은 말풍선도 돌린 자리까지 덮지 않는다", () => {
    for (const rotation of [25, 90]) {
      const turned = bubble("say", 640, { x: 360, width: 400, height: 80, rotation });
      const { next } = press({ ...page([]), elements: [cut("c1", "컷 1 · 방", 120), cut("c2", "컷 2 · 방", 1_320), turned] });
      const angle = rotation * Math.PI / 180, bottom = byId<El & { y: number }>(next, "say").y + 400 * Math.sin(angle) + 80 * Math.cos(angle);
      expect(byId<FrameEl & El>(next, "c2").y).toBeLessThan(1_320);
      expect(byId<FrameEl & El>(next, "c2").y).toBeGreaterThanOrEqual(bottom);
    }
  });

  it("나란히 놓인 컷과 컷 안의 작은 컷은 놓인 모양 그대로 옮긴다", () => {
    const elements = [
      cut("top", "컷 1 · 섬광 폭발", 120), cut("left", "컷 2 · 방", 840, { width: 300 }), cut("right", "컷 3 · 방", 860, { x: 372, width: 300 }),
      cut("inset", "컷 4 · 방", 1_000, { x: 80, width: 120, height: 150 }), image("inset-art", 1_020, { x: 90, width: 80, height: 80 }), image("right-art", 1_000, { x: 420 }),
    ];
    expect(moved({ ...page([]), elements })).toEqual({ top: 0, left: -80, right: -80, inset: -80, "inset-art": -80, "right-art": -80 });
  });

  it("권하는 여백이 잠근 컷 앞에 다 들어가지 않으면 앞의 컷을 내려 덮지 않는다", () => {
    const upTo = (locked: number) => [cut("cut-1", "컷 1 · 방", 120), cut("cut-2", "컷 2 · 방", 680), cut("cut-3", "컷 3 · 방", locked, { locked: true })];
    expect(moved({ ...page([]), elements: [...upTo(1_300), image("art-2", 750)] })).toEqual({ "cut-1": 0, "cut-2": 0, "cut-3": 0, "art-2": 0 });
    expect(moved({ ...page([]), elements: [...upTo(1_600), image("art-2", 750)] })).toEqual({ "cut-1": 0, "cut-2": 160, "cut-3": 0, "art-2": 160 });
  });
});
