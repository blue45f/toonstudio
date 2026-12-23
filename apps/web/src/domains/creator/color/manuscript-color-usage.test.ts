import { describe, expect, it } from "vitest";

import {
  findNearlySameColors,
  formatPageRanges,
  readManuscriptBrushes,
  readManuscriptColors,
  unifyManuscriptColors,
} from "./manuscript-color-usage";

import type { PageState } from "../project/page-state";
import type { DrawEl, El } from "../studio-element-model";

let nextId = 0;
function stroke(color: string, patch: Partial<DrawEl> = {}): El {
  nextId += 1;
  return { id: `el-${nextId}`, type: "draw", points: [0, 0, 100, 0], stroke: color, strokeWidth: 6, ...patch };
}
function page(id: string, elements: El[], patch: Partial<PageState> = {}): PageState {
  return { id, elements, bg: "#ffffff", bgGrad: null, canvasH: 1200, ...patch };
}
const strokesOf = (pages: readonly PageState[]) =>
  pages.flatMap((entry) => entry.elements.map((element) => (element as DrawEl).stroke));

describe("원고에서 쓴 색", () => {
  it("모든 페이지를 모아 많이 쓴 순서로 세고, 쓴 쪽 번호를 함께 준다", () => {
    const colors = readManuscriptColors([
      page("a", [stroke("#3A2A1E"), stroke("#3a2a1e"), stroke("#f2c9a8")]),
      page("b", [stroke("#111111")]),
      page("c", [stroke("#3a2a1e"), stroke("#f2c9a8")]),
    ]);
    expect(colors).toEqual([
      { hex: "#3a2a1e", uses: 3, pages: [1, 3] },
      { hex: "#f2c9a8", uses: 2, pages: [1, 3] },
      { hex: "#111111", uses: 1, pages: [2] },
    ]);
  });

  it("지우개·숨긴 레이어·투명한 선은 세지 않는다", () => {
    expect(readManuscriptColors([page("a", [
      stroke("#ff0000", { mode: "eraser" }),
      stroke("#00ff00", { hidden: true }),
      stroke("transparent", { kind: "rect", fill: "#0000ff" }),
    ])])).toEqual([{ hex: "#0000ff", uses: 1, pages: [1] }]);
  });

  it("숨긴 폴더 안의 레이어도 세지 않는다", () => {
    const folder = { id: "g", name: "밑그림", hidden: true } as unknown as NonNullable<PageState["groups"]>[number];
    expect(readManuscriptColors([page("a", [stroke("#00aaff", { groupId: "g" })], { groups: [folder] })])).toEqual([]);
  });

  it("그라데이션이나 무늬에 가려 보이지 않는 채우기 색은 세지 않는다", () => {
    const gradient = { type: "linear", stops: [{ offset: 0, color: "#ffffff" }, { offset: 1, color: "#000000" }] } as unknown as DrawEl["gradient"];
    const colors = readManuscriptColors([page("a", [stroke("#111111", { kind: "rect", fill: "#abcdef", gradient })])]);
    expect(colors.map((color) => color.hex)).toEqual(["#111111"]);
  });

  it("말풍선과 글자, 컷의 색도 센다", () => {
    const colors = readManuscriptColors([page("a", [
      { id: "b", type: "bubble", x: 0, y: 0, width: 100, height: 60, text: "안녕", variant: "speech", fill: "#fffaf0", textFill: "#222222", fontSize: 20 } as unknown as El,
      { id: "t", type: "text", x: 0, y: 0, width: 100, text: "쾅", fill: "#d00000", fontSize: 40, fontFamily: "sans", rotation: 0 } as unknown as El,
      { id: "f", type: "frame", x: 0, y: 0, width: 100, height: 100, bgColor: "#eeeeff", stroke: "#101010" } as unknown as El,
    ])]);
    expect(new Set(colors.map((color) => color.hex))).toEqual(new Set(["#fffaf0", "#222222", "#d00000", "#eeeeff", "#101010"]));
  });

  it("그린 것이 없으면 빈 목록이다", () => {
    expect(readManuscriptColors([page("a", [])])).toEqual([]);
  });
});

describe("거의 같은 색 찾기", () => {
  const groups = (...hexes: string[]) => findNearlySameColors(
    hexes.map((hex, index) => ({ hex, uses: hexes.length - index, pages: [1] })),
  ).map((group) => group.map((color) => color.hex));

  it("나란히 놓아야 겨우 구별되는 색끼리만 묶고, 많이 쓴 색을 앞에 둔다", () => {
    expect(groups("#3a2a1e", "#f2c9a8", "#3b2b1f", "#111111")).toEqual([["#3a2a1e", "#3b2b1f"]]);
  });

  it("검정에 가까운 선끼리도 묶는다", () => {
    expect(groups("#000000", "#050505")).toEqual([["#000000", "#050505"]]);
  });

  it("일부러 나눈 밑색과 그림자는 묶지 않는다", () => {
    expect(groups("#f2c9a8", "#e0b08c", "#c98f6b")).toEqual([]);
    expect(groups("#000000", "#222222")).toEqual([]);
  });

  it("조금씩 달라지는 색을 줄줄이 이어 한 묶음으로 만들지 않는다", () => {
    const ramp = Array.from({ length: 12 }, (_, step) => {
      const value = (0x60 + step * 4).toString(16);
      return `#${value}${value}${value}`;
    });
    for (const group of groups(...ramp)) expect(group.length).toBeLessThanOrEqual(3);
  });

  it("색이 아주 많아도 빨리 끝난다", () => {
    const colors = Array.from({ length: 4000 }, (_, index) => ({
      hex: `#${((index * 4_194_301) % 0xffffff).toString(16).padStart(6, "0")}`, uses: 1, pages: [1],
    }));
    const started = performance.now();
    findNearlySameColors(colors);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe("색 맞추기", () => {
  it("고른 색으로 바꾸고, 바뀌지 않은 페이지는 같은 객체로 둔다", () => {
    const pages = [page("a", [stroke("#3b2b1f"), stroke("#f2c9a8")]), page("b", [stroke("#111111")])];
    const result = unifyManuscriptColors(pages, ["#3a2a1e", "#3b2b1f"], "#3a2a1e");
    expect(result).toMatchObject({ changed: 1, lockedLayers: 0, lockedPages: 0 });
    expect(strokesOf(result.pages)).toEqual(["#3a2a1e", "#f2c9a8", "#111111"]);
    expect(result.pages[1]).toBe(pages[1]);
    expect(strokesOf(pages)).toEqual(["#3b2b1f", "#f2c9a8", "#111111"]);
  });

  it("바꾼 곳은 쓴 곳과 같은 방식으로 세서, 화면에 보인 수와 어긋나지 않는다", () => {
    const pages = [page("a", [stroke("#3b2b1f", { kind: "rect", fill: "#3b2b1f" }), stroke("#3b2b1f")])];
    const [before] = readManuscriptColors(pages);
    expect(before?.uses).toBe(3);
    expect(unifyManuscriptColors(pages, ["#3b2b1f"], "#3a2a1e").changed).toBe(3);
  });

  it("같은 요소를 고친 뒤에는 새 색으로 다시 센다", () => {
    const pages = [page("a", [stroke("#3b2b1f")])];
    expect(readManuscriptColors(pages).map((color) => color.hex)).toEqual(["#3b2b1f"]);
    const { pages: after } = unifyManuscriptColors(pages, ["#3b2b1f"], "#3a2a1e");
    expect(readManuscriptColors(after).map((color) => color.hex)).toEqual(["#3a2a1e"]);
    expect(readManuscriptColors(pages).map((color) => color.hex)).toEqual(["#3b2b1f"]);
  });

  it("잠근 레이어와 검수로 잠근 페이지는 그대로 두고 그 수를 알려 준다", () => {
    const locked = stroke("#3b2b1f", { locked: true });
    const reviewLocked = page("b", [stroke("#3b2b1f")], { review: { status: "approved", locked: true } as unknown as PageState["review"] });
    const pages = [page("a", [locked, stroke("#3b2b1f")]), reviewLocked];
    const result = unifyManuscriptColors(pages, ["#3b2b1f"], "#3a2a1e");
    expect(result).toMatchObject({ changed: 1, lockedLayers: 1, lockedPages: 1 });
    expect(result.pages[0]?.elements[0]).toBe(locked);
    expect(result.pages[1]).toBe(reviewLocked);
  });

  it("잠근 폴더 안의 레이어도 그대로 둔다", () => {
    const folder = { id: "g", name: "선화", locked: true } as unknown as NonNullable<PageState["groups"]>[number];
    const pages = [page("a", [stroke("#3b2b1f", { groupId: "g" })], { groups: [folder] })];
    const result = unifyManuscriptColors(pages, ["#3b2b1f"], "#3a2a1e");
    expect(result).toMatchObject({ changed: 0, lockedLayers: 1 });
    expect(result.pages[0]).toBe(pages[0]);
  });

  it("지우개와 숨긴 레이어는 건드리지 않는다", () => {
    const pages = [page("a", [stroke("#3b2b1f", { mode: "eraser" }), stroke("#3b2b1f", { hidden: true })])];
    const result = unifyManuscriptColors(pages, ["#3b2b1f"], "#3a2a1e");
    expect(result.changed).toBe(0);
    expect(result.pages[0]).toBe(pages[0]);
  });
});

describe("원고에서 쓴 붓과 굵기", () => {
  it("붓마다 굵기를 많이 쓴 순서로 모은다", () => {
    const brushes = readManuscriptBrushes([
      page("a", [
        stroke("#000000", { brush: "gpen", brushCatalogId: "g-pen", brushCatalogName: "G펜", strokeWidth: 6 }),
        stroke("#000000", { brush: "gpen", brushCatalogId: "g-pen", brushCatalogName: "G펜", strokeWidth: 6.04 }),
        stroke("#000000", { brush: "gpen", brushCatalogId: "g-pen", brushCatalogName: "G펜", strokeWidth: 4 }),
      ]),
      page("b", [
        stroke("#000000", { brush: "gpen", brushCatalogId: "g-pen", brushCatalogName: "G펜", strokeWidth: 6, opacity: 0.5 }),
        stroke("#000000", { strokeWidth: 12 }),
      ]),
    ]);
    expect(brushes).toEqual([
      {
        brushId: "g-pen", name: "G펜", uses: 4,
        widths: [
          { width: 6, opacity: 1, uses: 2, pages: [1] },
          { width: 4, opacity: 1, uses: 1, pages: [1] },
          { width: 6, opacity: 0.5, uses: 1, pages: [2] },
        ],
      },
      { brushId: "pen", name: undefined, uses: 1, widths: [{ width: 12, opacity: 1, uses: 1, pages: [2] }] },
    ]);
  });

  it("도형과 지우개, 숨긴 획은 붓으로 세지 않는다", () => {
    expect(readManuscriptBrushes([page("a", [
      stroke("#000000", { kind: "rect" }),
      stroke("#000000", { mode: "eraser" }),
      stroke("#000000", { hidden: true }),
    ])])).toEqual([]);
  });
});

describe("쪽 번호 묶기", () => {
  it("이어진 쪽은 한 구간으로 줄인다", () => {
    expect(formatPageRanges([1])).toBe("1");
    expect(formatPageRanges([1, 2, 3, 7])).toBe("1–3, 7");
    expect(formatPageRanges([2, 4, 5])).toBe("2, 4–5");
  });
});
