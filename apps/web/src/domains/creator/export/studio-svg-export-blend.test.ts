import { describe, expect, it } from "vitest";

import { exportPageToSvg, type SvgExportEl, type SvgExportPageInput } from "./studio-svg-export";
import { STUDIO_LAYER_BLEND_MODE_OPTIONS } from "../studio-blend-preview";
import { resolveSvgExportSkipLabel } from "../status-i18n/studio-producer-error-i18n-exports";
import { CSS_BLEND_MODES, studioSvgBlend, studioSvgCssBlendMode } from "./studio-svg-export-elements";

function rectEl(blendMode: string): Extract<SvgExportEl, { type: "draw" }> {
  return {
    id: "d1",
    type: "draw",
    kind: "rect",
    points: [10, 20, 110, 80],
    stroke: "#111111",
    strokeWidth: 2,
    fill: "#ff0000",
    blendMode,
  };
}

function page(elements: SvgExportEl[]): SvgExportPageInput {
  return { width: 200, height: 200, bg: "#ffffff", elements };
}

const PAPER = '<rect width="200" height="200" fill="#ffffff"/>';
const ISOLATED = '<g style="isolation:isolate">';
/** 페이지에 그린 것만. 파일의 머리와 `defs`는 뺀다. */
const drawnOf = (input: SvgExportPageInput) => exportPageToSvg(input).svg.replace(/^<svg [^>]*>(?:<defs>.*<\/defs>)?/u, "").replace(/<\/svg>$/u, "");
/** 그린 것의 구조. 요소는 `<rect>`로 줄이고, 필터와 마스크의 이름은 번호를 떼어 적는다. */
const outlineOf = (input: SvgExportPageInput) => drawnOf(input).replace(/<rect x="10"[^>]*>/gu, "<rect>").replace(/url\(#([a-z]+)\d+\)/gu, "url(#$1)");
const eraser: SvgExportEl = { id: "e", type: "draw", kind: "freehand", mode: "eraser", points: [0, 50, 200, 50], stroke: "#000000", strokeWidth: 10 };

describe("SVG 내보내기 더하기(발광)", () => {
  it("lighter 는 plus-lighter, CSS 혼합 모드는 그대로, 나머지는 null 로 옮긴다", () => {
    expect(studioSvgCssBlendMode("lighter")).toBe("plus-lighter");
    expect(studioSvgCssBlendMode("multiply")).toBe("multiply");
    expect(studioSvgCssBlendMode("luminosity")).toBe("luminosity");
    expect(studioSvgCssBlendMode("destination-out")).toBeNull();
    expect(studioSvgCssBlendMode("plus-lighter")).toBeNull();
  });

  it("lighter 요소를 mix-blend-mode:plus-lighter 그룹으로 내보내고 근사 고지를 남기지 않는다", () => {
    const { svg, skipped } = exportPageToSvg(page([rectEl("lighter")]));
    expect(svg).toContain('<g style="mix-blend-mode:plus-lighter">');
    expect(skipped.some((skip) => skip.id === "d1")).toBe(false);
  });
});

describe("SVG 내보내기의 CSS에 없는 합성 모드", () => {
  it("가장 가까운 모드로 바꾸고 알린다. 나누기는 가까운 것이 없어 보통으로 그린다", () => {
    const replaced = STUDIO_LAYER_BLEND_MODE_OPTIONS.map(({ id }) => ({ id, ...studioSvgBlend(id) })).filter(({ notice }) => notice !== null);
    expect(replaced.map(({ id, css }) => [id, css])).toEqual([
      ["linear-dodge", "plus-lighter"], ["linear-burn", "multiply"], ["vivid-light", "hard-light"], ["linear-light", "hard-light"], ["pin-light", "hard-light"],
      ["hard-mix", "hard-light"], ["darker-color", "darken"], ["lighter-color", "lighten"], ["subtract", "difference"], ["divide", null],
    ]);
    // 보통은 편집기에서 source-over, 다른 프로그램에서 가져온 원고에서는 normal이다.
    for (const blend of [undefined, "", "source-over", "normal"]) expect(studioSvgBlend(blend)).toEqual({ css: null, notice: null });
    for (const { css } of replaced) expect(css === null || css === "plus-lighter" || CSS_BLEND_MODES.has(css)).toBe(true);
  });

  it("요소와 합성 폴더에 함께 쓰고, 무엇이 달라지는지 말해 준다", () => {
    const burned = exportPageToSvg(page([rectEl("linear-burn")]));
    expect(burned.svg).toContain('<g style="mix-blend-mode:multiply">');
    expect(burned.skipped.map(({ id, mode, label }) => [id, mode, resolveSvgExportSkipLabel(label)])).toEqual([
      ["d1", "approximated", "혼합 모드(linear-burn)는 SVG에 없어 가장 비슷한 모드로 바꿔 내보냈어요. 색이 화면과 조금 다를 수 있어요."],
    ]);

    const inFolder = { ...rectEl("source-over"), groupId: "g" };
    const folder = (blendMode: string) => exportPageToSvg({ ...page([inFolder]), groups: [{ id: "g", name: "폴더", compositePath: [{ id: "f", blendMode }] }] });
    expect(folder("subtract").svg).toContain('<g style="isolation:isolate;mix-blend-mode:difference">');
    expect(folder("subtract").skipped).toEqual([{ id: "d1", type: "draw", mode: "approximated", label: { code: "blendModeApproximated", params: { blend: "subtract" } } }]);
    expect(folder("divide").svg).toContain('<g style="isolation:isolate">');
    expect(folder("divide").skipped).toEqual([{ id: "d1", type: "draw", mode: "approximated", label: { code: "blendModeUnsupported", params: { blend: "divide" } } }]);
    expect(folder("multiply").skipped).toEqual([]);
  });
});

describe("SVG 내보내기의 종이와 원고", () => {
  it("섞이는 것이 있으면 원고를 종이와 떼어 놓는다. 화면의 종이는 따로 놓인 장이다", () => {
    expect(outlineOf(page([rectEl("source-over"), rectEl("screen"), rectEl("source-over")])))
      .toBe(`${PAPER}${ISOLATED}<rect><g style="mix-blend-mode:screen"><rect></g><rect></g>`);
    const inFolder = { ...rectEl("source-over"), groupId: "g" };
    expect(outlineOf({ ...page([inFolder]), groups: [{ id: "g", name: "폴더", compositePath: [{ id: "f", blendMode: "overlay" }] }] }))
      .toBe(`${PAPER}${ISOLATED}<g style="isolation:isolate;mix-blend-mode:overlay"><rect></g></g>`);
    expect(outlineOf(page([rectEl("source-over"), eraser, rectEl("linear-burn")])))
      .toBe(`${PAPER}${ISOLATED}<g mask="url(#sem)"><rect></g><g style="mix-blend-mode:multiply"><rect></g></g>`);
  });

  it("그라데이션 종이도 그룹 밖에 둔다", () => {
    expect(outlineOf({ ...page([rectEl("color")]), bgGrad: ["#ffffff", "#4060c0"] }))
      .toBe(`<rect width="200" height="200" fill="url(#sg)"/>${ISOLATED}<g style="mix-blend-mode:color"><rect></g></g>`);
  });

  it.each([
    ["섞이는 것이 없다", page([rectEl("source-over"), eraser])],
    ["SVG에 비슷한 모드도 없어 보통으로 옮긴다", page([rectEl("divide")])],
    ["섞이는 요소를 숨겼다", page([rectEl("source-over"), { ...rectEl("screen"), id: "d2", hidden: true }])],
    ["글에 합성 모드의 이름이 적혀 있다", page([{ id: "t", type: "text", text: "mix-blend-mode:screen", x: 0, y: 0, width: 100, fontSize: 12, fill: "#000000", rotation: 0 }])],
    ["섞이는 것이 합성 폴더 안에만 있다", {
      ...page([{ ...rectEl("screen"), groupId: "g" }]), groups: [{ id: "g", name: "폴더", compositePath: [{ id: "f", opacity: 0.5 }] }],
    }],
    ["파일에 종이가 없다", { ...page([rectEl("screen")]), transparentBg: true }],
  ] satisfies [string, SvgExportPageInput][])("%s: 그룹을 더하지 않는다", (_reason, input) => {
    expect(drawnOf(input)).not.toContain(ISOLATED);
  });

  it("섞이는 것이 없는 파일은 한 글자도 달라지지 않는다", () => {
    const box = (id: string, groupId?: string): SvgExportEl =>
      ({ id, type: "draw", kind: "rect", points: [2, 2, 10, 10], stroke: "#111111", strokeWidth: 2, fill: "#ff0000", groupId });
    const erase: SvgExportEl = { id: "e", type: "draw", kind: "freehand", mode: "eraser", points: [0, 6, 16, 6], stroke: "#000000", strokeWidth: 4 };
    const drawn = '<rect x="2" y="2" width="8" height="8" rx="3" fill="#ff0000" stroke="#111111" stroke-width="2" stroke-linejoin="round"/>';
    expect(exportPageToSvg({
      width: 16, height: 16, bg: "#ffffff", elements: [box("a"), erase, box("b", "g")],
      groups: [{ id: "g", name: "폴더", compositePath: [{ id: "f", opacity: 0.5 }] }],
    }).svg).toBe('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><defs>'
      + '<filter id="sef1" filterUnits="userSpaceOnUse" x="0" y="0" width="16" height="16" color-interpolation-filters="sRGB">'
      + '<feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0"/></filter>'
      + '<mask id="sem2" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x="0" y="0" width="16" height="16" style="mask-type:luminance">'
      + '<rect x="0" y="0" width="16" height="16" fill="#ffffff"/><g filter="url(#sef1)">'
      + '<path d="M 0 6 L 16 6" fill="none" stroke="#000000" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></g></mask></defs>'
      + `<rect width="16" height="16" fill="#ffffff"/><g mask="url(#sem2)">${drawn}</g><g style="isolation:isolate" opacity="0.5">${drawn}</g></svg>`);
  });
});

describe("SVG 내보내기의 반전", () => {
  const FLIPPED = '<g style="mix-blend-mode:difference" filter="url(#swf)">';
  const NOTICE = { mode: "approximated", label: { code: "blendModeApproximated", params: { blend: "invert" } } };
  const inFolder = (extra: object, elements: SvgExportEl[], id = "f"): SvgExportPageInput =>
    ({ ...page(elements.map((element) => ({ ...element, groupId: "g" }))), groups: [{ id: "g", name: "폴더", compositePath: [{ id, ...extra }] }] });

  it("모양만 흰색으로 바꿔 차이로 얹는다. 화면과 같은 색이라 알릴 것이 없다", () => {
    expect(studioSvgBlend("invert")).toEqual({ css: "difference", notice: null, whitens: true });
    const { svg, skipped } = exportPageToSvg(page([rectEl("invert"), { ...rectEl("invert"), id: "d2" }]));
    expect(outlineOf(page([rectEl("invert"), { ...rectEl("invert"), id: "d2" }]))).toBe(`${PAPER}${FLIPPED}<rect></g>${FLIPPED}<rect></g>`);
    // 필터는 파일에 하나만 적는다.
    expect(svg.match(/<filter /gu)).toHaveLength(1);
    expect(svg).toContain('<filter id="swf1" filterUnits="userSpaceOnUse" x="0" y="0" width="200" height="200" color-interpolation-filters="sRGB">'
      + '<feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0"/></filter>');
    expect(skipped).toEqual([]);
  });

  it("컷으로 자르는 반전과 합성 폴더에 건 반전도 같다", () => {
    const panel: SvgExportEl = { id: "p", type: "frame", x: 0, y: 0, width: 150, height: 150 };
    expect(outlineOf(page([panel, rectEl("invert")]))).toContain('<g clip-path="url(#sc)" style="mix-blend-mode:difference" filter="url(#swf)"><rect></g>');
    const folder = inFolder({ blendMode: "invert", opacity: 0.5 }, [rectEl("source-over")]);
    expect(outlineOf(folder)).toBe(`${PAPER}<g style="isolation:isolate;mix-blend-mode:difference" filter="url(#swf)" opacity="0.5"><rect></g>`);
    expect(exportPageToSvg(folder).skipped).toEqual([]);
    // 합성 폴더 안에는 종이가 비치지 않으므로, 맨 자리가 흰색이 되는 것까지 화면과 같다.
    expect(outlineOf(inFolder({}, [rectEl("invert")]))).toBe(`${PAPER}${ISOLATED}${FLIPPED}<rect></g></g>`);
    expect(exportPageToSvg(inFolder({}, [rectEl("invert")])).skipped).toEqual([]);
  });

  it("반전은 종이까지 뒤집으므로, 첫 반전부터는 종이와 떼어 놓지 않는다", () => {
    expect(outlineOf(page([rectEl("screen"), rectEl("invert"), rectEl("source-over")])))
      .toBe(`${PAPER}${ISOLATED}<g style="mix-blend-mode:screen"><rect></g></g>${FLIPPED}<rect></g><rect>`);
    // 숨긴 반전은 아무것도 뒤집지 않는다.
    expect(outlineOf(page([{ ...rectEl("invert"), hidden: true }, rectEl("screen")]))).toBe(`${PAPER}${ISOLATED}<g style="mix-blend-mode:screen"><rect></g></g>`);
  });

  it("반전한 뒤에 지운 자리에는 종이를 다시 칠한다. 마스크로 지우면 반전이 종이와 떨어진다", () => {
    const { svg, skipped } = exportPageToSvg(page([rectEl("source-over"), eraser, rectEl("invert"), eraser, rectEl("source-over")]));
    expect(outlineOf(page([rectEl("source-over"), eraser, rectEl("invert"), eraser, rectEl("source-over")])))
      .toBe(`${PAPER}<g mask="url(#sem)"><rect></g>${FLIPPED}<rect></g><g mask="url(#srm)">${PAPER}</g><rect>`);
    expect(svg.match(/<filter /gu)).toHaveLength(2);
    expect(skipped).toEqual([]);
    // 반전만 그린 페이지도 지울 것이 있다.
    expect(outlineOf(page([rectEl("invert"), eraser]))).toBe(`${PAPER}${FLIPPED}<rect></g><g mask="url(#srm)">${PAPER}</g>`);
    // 종이가 비치지 않는 폴더와 종이가 없는 파일에서는 늘 마스크로 지운다.
    const erased = `<g mask="url(#sem)">${FLIPPED}<rect></g></g>`;
    expect(outlineOf(inFolder({}, [rectEl("invert"), eraser]))).toBe(`${PAPER}${ISOLATED}${erased}</g>`);
    expect(outlineOf({ ...page([rectEl("invert"), eraser]), transparentBg: true })).toBe(erased);
  });

  it("화면과 다르게 나오는 반전은 알린다", () => {
    const skippedOf = (input: SvgExportPageInput) => exportPageToSvg(input).skipped;
    const invert = { ...rectEl("invert"), id: "flip" };
    // 파일에 종이가 없으면 뒤집을 종이도 없다.
    expect(skippedOf({ ...page([invert]), transparentBg: true })).toMatchObject([{ id: "flip", ...NOTICE }]);
    expect(skippedOf({ ...inFolder({ blendMode: "invert" }, [rectEl("source-over")]), transparentBg: true })).toMatchObject([{ id: "d1", ...NOTICE }]);
    expect(skippedOf({ ...inFolder({}, [invert]), transparentBg: true })).toEqual([]);
    // 첫 반전 뒤에 섞이는 것은 종이와도 섞인다. 반전끼리는 괜찮다.
    const again = { ...rectEl("invert"), id: "again" };
    expect(skippedOf(page([rectEl("screen"), invert, rectEl("source-over"), rectEl("screen"), again, rectEl("screen")]))).toMatchObject([{ id: "flip", ...NOTICE }]);
    expect(skippedOf(page([rectEl("screen"), invert, rectEl("source-over"), again]))).toEqual([]);
  });

  it("지우개가 만든 반전 폴더에 반전 획이 둘 이상이면 알린다. 화면은 겹친 곳을 비우지만 SVG에는 그런 합성이 없다", () => {
    const strokes = (count: number) => Array.from({ length: count }, (_, index) => ({ ...rectEl("invert"), id: `s${index}` }));
    const skippedOf = (count: number, id: string, blendMode = "invert") => exportPageToSvg(inFolder({ blendMode }, [...strokes(count), eraser], id)).skipped;
    expect(skippedOf(2, "erase:g")).toMatchObject([{ id: "s0", ...NOTICE }]);
    expect(skippedOf(1, "erase:g")).toEqual([]);
    // 작가가 만든 폴더와, 다른 모드로 바꾼 폴더는 겹친 곳을 비우지 않는다.
    expect(skippedOf(2, "f")).toEqual([]);
    expect(skippedOf(2, "erase:g", "multiply")).toEqual([]);
    const hidden = inFolder({ blendMode: "invert" }, [...strokes(1), { ...rectEl("invert"), id: "h", hidden: true }], "erase:g");
    expect(exportPageToSvg(hidden).skipped).toEqual([]);
  });
});
