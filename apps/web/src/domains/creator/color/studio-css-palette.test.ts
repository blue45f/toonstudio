import { describe, expect, it } from "vitest";

import { importCssVariablePalette } from "../studio-palette-interchange";
import { readStudioCssPalette } from "./studio-css-palette";

describe("readStudioCssPalette", () => {
  it("reads class color properties and ignores background-color", () => {
    const read = readStudioCssPalette(`
      .a {color: rgba(197, 12, 12, 0.705)}
      .b {color: rgb(14, 186, 14)}
      .c {color: hsl(273, 70%, 46%)}
      .d {color: hsla(334, 98%, 47%, 0.938)}
      .e {color: #04f1d5}
      .color1 {background-color: #ff0000; color: #08bfff;}
    `);
    expect(read.fatal).toBe(false);
    expect(read.colors.map((color) => color.name)).toEqual(["a", "b", "c", "d", "e", "color1"]);
    expect(read.colors.map((color) => color.hex)).toEqual([
      "#c50c0c",
      "#0eba0e",
      "#7e23c7",
      "#ed0268",
      "#04f1d5",
      "#08bfff",
    ]);
    expect(read.alphaDiscarded).toBe(true);
  });

  it("strips comments and keeps a class with an empty name", () => {
    const read = readStudioCssPalette(`
      .b { color: /***** test comment *******/ rgb(120, 0, 16) }
      . { color: hsla(140, 100%, 35%, 0.795) }
    `);
    expect(read.colors[0]).toEqual({ hex: "#780010", name: "b" });
    expect(read.colors[1]?.name).toBe("색상");
    expect(read.colors[1]?.hex).toBe("#00b33c");
  });

  it("refuses a color rule that is not a class", () => {
    expect(readStudioCssPalette("a { color: rgb(0, 0, 0) }").fatal).toBe(true);
    expect(() => importCssVariablePalette("a { color: #fff }")).toThrow();
  });

  it("still reads CSS variables when there is no class color", () => {
    const imported = importCssVariablePalette(`:root { --brand-red: #f00; --bad: linear-gradient(red, blue); }`);
    expect(imported.palette.name).toBe("CSS 변수 팔레트");
    expect(imported.palette.colors).toEqual([{ hex: "#ff0000", name: "brand red" }]);
    expect(imported.skippedColors).toBe(1);
  });

  it("reads variable palettes even when the root also declares a foreground color", () => {
    const imported = importCssVariablePalette(":root { --brand: #f00; color: #fff; }");
    expect(imported.palette.colors).toEqual([{ hex: "#ff0000", name: "brand" }]);
    expect(imported.palette.name).toBe("CSS 변수 팔레트");
  });

  it.each([
    ".a { color: #f00 } .b { color: #0f0",
    ".a { color: #f00 }}",
    ".a { color: #f00 } trailing",
    ".a { color: #f00; /* unfinished",
    '.a { color: #f00; content: "unfinished }',
    ".a { color: rgb(255 0 0 }",
    "@media screen { .a { color: #f00 } }",
  ])("rejects malformed or unsupported nested CSS without importing a partial palette: %s", (input) => {
    expect(readStudioCssPalette(input)).toMatchObject({ fatal: true, colors: [] });
    expect(() => importCssVariablePalette(input)).toThrow();
  });

  it.each([
    "rgb(,0,0)", "rgb(255 0 0 / )", "rgb(0xff,0,0)", "rgb(1 2 3 0.5)",
    "rgb(255, 0, 0 / 50%)", "rgba(1, 2, 3, )", "rgb(% 0 0)", "rgb(Infinity 0 0)",
    "hsl( 100%, 50%)", "hsl(0xff 100% 50%)", "hsl(120 100% 50% / )",
  ])("rejects non-CSS numeric tokens: %s", (value) => {
    expect(readStudioCssPalette(".a { color: " + value + " }").fatal).toBe(true);
  });

  it("supports angle units, decimal exponents and important declaration priority", () => {
    const read = readStudioCssPalette([
      ".a { color: hsl(120deg 100% 50%) !important; color: #f00; }",
      ".b { color: hsl(.5turn 100% 50%); }",
      ".c { color: hsl(200grad 100% 50%); }",
      ".d { color: hsl(3.141592653589793rad 100% 50%); }",
      ".e { color: rgb(2.55e2 0 0 / 5e1%); }",
      ".f { color: #f00 !important; color: #00f ! IMPORTANT; }",
    ].join("\n"));
    expect(read.fatal).toBe(false);
    expect(read.colors.map((color) => color.hex)).toEqual([
      "#00ff00", "#00ffff", "#00ffff", "#00ffff", "#ff0000", "#0000ff",
    ]);
    expect(read.alphaDiscarded).toBe(true);
  });

  it("does not interpret comments, braces or declarations inside strings", () => {
    const read = readStudioCssPalette([
      ".a {",
      'content: "/* ;color:#0f0; } */"; background-image: url("a;b");',
      "color: /* real comment */ #f00;",
      "}",
    ].join("\n"));
    expect(read).toMatchObject({ fatal: false, colors: [{ name: "a", hex: "#ff0000" }] });
  });

  it("rejects a 64 KiB missing-brace input within a bounded time", () => {
    const start = performance.now();
    expect(readStudioCssPalette("a".repeat(65_536))).toMatchObject({ fatal: true, colors: [] });
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  it("bounds bytes, rule count and retained colors while checking the entire input", () => {
    expect(readStudioCssPalette("a".repeat(4 * 1024 * 1024 + 1)).fatal).toBe(true);
    expect(readStudioCssPalette("/*" + "색".repeat(1_400_000) + "*/").fatal).toBe(true);
    expect(readStudioCssPalette(".a { color: #f00 }".repeat(4_097)).fatal).toBe(true);
    const manyColors = ".a { color: #f00 }".repeat(1_002);
    expect(readStudioCssPalette(manyColors).colors).toHaveLength(1_001);
    const imported = importCssVariablePalette(manyColors);
    expect(imported.palette.colors).toHaveLength(1_000);
    expect(imported.truncated).toBe(true);
    expect(imported.warnings.map((warning) => warning.code)).toContain("truncated");
    expect(readStudioCssPalette(manyColors + ".bad { color: #00f").fatal).toBe(true);
  });
  it("퍼센트 RGB를 실제 브라우저의 반올림 경계와 동일하게 읽는다", () => {
    const read = readStudioCssPalette(".gray { color: rgb(50% 50% 50%) } .mix { color: rgb(10% 30% 90%) }");
    expect(read.fatal).toBe(false);
    expect(read.colors.map((color) => color.hex)).toEqual(["#808080", "#1a4de6"]);
  });
});
