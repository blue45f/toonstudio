// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { collectStudioSvgFontFaces, studioSvgFontUses } from "./studio-svg-font-faces";

import type { SvgExportEl } from "./studio-svg-export-types";

const TEXT: SvgExportEl = { id: "t", type: "text", text: "가나", x: 0, y: 0, width: 100, fontSize: 20, fill: "#111111", rotation: 0 };
const WHOLE = "U+0-10FFFF";

/** 브라우저의 글꼴 목록 흉내. 부른 글꼴 이름과 같은 면을 모두 돌려준다. */
function documentWith(css: string, faces: readonly { family: string; weight?: string; unicodeRange?: string }[]) {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  const all = faces.map((face) => ({ style: "normal", weight: "400", unicodeRange: WHOLE, ...face }));
  const load = vi.fn(async (font: string) => all.filter(({ family }) => font.includes(family.replace(/"/gu, ""))));
  Object.defineProperty(document, "fonts", { configurable: true, value: { load } });
  return load;
}

afterEach(() => {
  document.head.replaceChildren();
  Reflect.deleteProperty(document, "fonts");
  vi.unstubAllGlobals();
});

describe("대사에 쓰인 글꼴 모으기", () => {
  it("글꼴·굵기·기울기마다 그 모양으로 적은 글자를 한 번씩 모은다", () => {
    const uses = studioSvgFontUses([
      { ...TEXT, text: "가나가", rubySpans: [{ start: 0, end: 1, ruby: "か" }], rangeFormats: [{ start: 1, end: 2, fontStyle: "bold italic" }] },
      { ...TEXT, id: "u", font: "'Jua', sans-serif", fontStyle: "normal", text: "다" },
      { id: "img", type: "image", src: "", x: 0, y: 0, width: 1, height: 1, rotation: 0 },
    ]);
    expect([...uses]).toEqual([
      ["700 16px Pretendard, sans-serif", "가나か"],
      ["italic 700 16px Pretendard, sans-serif", "나"],
      ["400 16px 'Jua', sans-serif", "다"],
    ]);
  });
});

describe("글꼴 파일을 SVG에 담기", () => {
  it("브라우저가 고른 조각만 받아 같은 글자 범위로 적는다", async () => {
    documentWith(`
      @font-face { font-family: 'Pretendard'; font-weight: 45 920; src: url(/fonts/a.woff2) format('woff2'); unicode-range: U+AC00-AC7F; }
      @font-face { font-family: 'Pretendard'; font-weight: 45 920; src: url(/fonts/b.woff2) format('woff2'); unicode-range: U+B098; }
      @font-face { font-family: 'Other'; src: url(/fonts/c.woff2); }`,
    [{ family: "Pretendard", weight: "45 920", unicodeRange: "U+AC00-AC7F" }]);
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => { fetched.push(new URL(url).pathname); return new Response(new Blob(["A"], { type: "font/woff2" })); });
    const css = await collectStudioSvgFontFaces([TEXT]);
    expect(fetched).toEqual(["/fonts/a.woff2"]);
    expect(css).toMatch(/^<style>@font-face\{font-family:"Pretendard";font-style:normal;font-weight:45 920;unicode-range:U\+AC00-AC7F;src:url\("data:[^"]+;base64,[^"]+"\)\}<\/style>$/u);
  });

  it("받지 못한 글꼴은 빼고, 글꼴을 다룰 수 없는 곳에서는 아무것도 담지 않는다", async () => {
    expect(await collectStudioSvgFontFaces([TEXT])).toBe("");
    documentWith("@font-face { font-family: 'Pretendard'; src: url(/fonts/a.woff2); }", [{ family: "Pretendard", weight: "", unicodeRange: WHOLE }]);
    vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
    expect(await collectStudioSvgFontFaces([TEXT])).toBe("");
  });

  it("대사가 없으면 글꼴을 찾지 않는다", async () => {
    const load = documentWith("", []);
    expect(await collectStudioSvgFontFaces([])).toBe("");
    expect(load).not.toHaveBeenCalled();
  });

  it("취소하면 멈춘다", async () => {
    documentWith("@font-face { font-family: 'Pretendard'; src: url(/fonts/a.woff2); }", [{ family: "Pretendard" }]);
    const controller = new AbortController(); controller.abort();
    await expect(collectStudioSvgFontFaces([TEXT], controller.signal)).rejects.toThrow();
  });
});
