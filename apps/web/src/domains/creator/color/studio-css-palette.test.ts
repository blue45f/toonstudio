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
});
