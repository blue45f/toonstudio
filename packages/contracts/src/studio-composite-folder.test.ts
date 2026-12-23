import { describe, expect, it } from "vitest";

import { STUDIO_COMPOSITE_PATH_MAX_DEPTH, isSameStudioCompositePath, isStudioCompositePath } from "./studio-composite-folder";

const folders = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `folder-${index}` }));

describe("isStudioCompositePath", () => {
  it("이름표만 있는 폴더와 모든 칸을 적은 폴더를 받는다", () => {
    expect(isStudioCompositePath([{ id: "outer" }])).toBe(true);
    expect(isStudioCompositePath([{ id: "outer", blendMode: "multiply", opacity: 0.5, clipBelow: true }, { id: "inner", opacity: 0 }])).toBe(true);
    expect(isStudioCompositePath([{ id: "f81d4fae-7dec-11d0-a765-00a0c91e6bf6", blendMode: "source-over", opacity: 1, clipBelow: false }])).toBe(true);
  });

  it("겹 수는 정한 만큼만 받는다", () => {
    expect(isStudioCompositePath([])).toBe(false);
    expect(isStudioCompositePath(folders(STUDIO_COMPOSITE_PATH_MAX_DEPTH))).toBe(true);
    expect(isStudioCompositePath(folders(STUDIO_COMPOSITE_PATH_MAX_DEPTH + 1))).toBe(false);
  });

  it("한 목록에 같은 폴더를 두 번 적지 못한다", () => {
    expect(isStudioCompositePath([{ id: "same" }, { id: "other" }, { id: "same" }])).toBe(false);
  });

  it.each([
    ["목록이 아닌 값", { id: "outer" }],
    ["빈 값", null],
    ["폴더가 아닌 값", ["outer"]],
    ["배열을 폴더로 적은 값", [["id"]]],
    ["빈 자리", [null]],
    ["이름표 없음", [{ opacity: 0.5 }]],
    ["빈 이름표", [{ id: "" }]],
    ["긴 이름표", [{ id: "a".repeat(65) }]],
    ["빈칸이 든 이름표", [{ id: "바깥 폴더" }]],
    ["기호로 시작하는 이름표", [{ id: "-outer" }]],
    ["숫자 이름표", [{ id: 3 }]],
    ["모르는 칸", [{ id: "outer", name: "바깥" }]],
    ["물려받은 이름의 칸", [{ id: "outer", hasOwnProperty: "id" }]],
    ["합성 모드가 아닌 글", [{ id: "outer", blendMode: "url(#x)" }]],
    ["대문자가 든 합성 모드", [{ id: "outer", blendMode: "Multiply" }]],
    ["숫자 합성 모드", [{ id: "outer", blendMode: 1 }]],
    ["1보다 큰 불투명도", [{ id: "outer", opacity: 1.01 }]],
    ["음수 불투명도", [{ id: "outer", opacity: -0.1 }]],
    ["숫자가 아닌 불투명도", [{ id: "outer", opacity: Number.NaN }]],
    ["글자로 적은 클리핑", [{ id: "outer", clipBelow: "true" }]],
    ["비워 둔 칸", [{ id: "outer", opacity: undefined }]],
    ["뒤에 섞인 잘못된 폴더", [{ id: "outer" }, { id: "inner", opacity: 2 }]],
  ])("%s은(는) 받지 않는다", (_name, value) => {
    expect(isStudioCompositePath(value)).toBe(false);
  });
});

describe("isSameStudioCompositePath", () => {
  const path = [{ id: "outer", opacity: 0.5 }, { id: "inner", blendMode: "multiply", clipBelow: true }];

  it("다른 객체라도 내용이 같으면 같은 목록이다", () => {
    expect(isSameStudioCompositePath(path, structuredClone(path))).toBe(true);
    expect(isSameStudioCompositePath(undefined, undefined)).toBe(true);
  });

  it.each([
    ["없는 목록", undefined],
    ["바깥 폴더만 있는 목록", path.slice(0, 1)],
    ["한 겹 더 있는 목록", [...path, { id: "core" }]],
    ["순서를 바꾼 목록", path.toReversed()],
    ["이름표가 다른 목록", [path[0]!, { ...path[1]!, id: "other" }]],
    ["합성 모드가 다른 목록", [path[0]!, { ...path[1]!, blendMode: "screen" }]],
    ["불투명도가 다른 목록", [{ ...path[0]!, opacity: 0.4 }, path[1]!]],
    ["클리핑이 다른 목록", [path[0]!, { ...path[1]!, clipBelow: false }]],
  ])("%s은(는) 다른 목록이다", (_name, other) => {
    expect(isSameStudioCompositePath(path, other)).toBe(false);
    expect(isSameStudioCompositePath(other, path)).toBe(false);
  });
});
