import { describe, expect, it } from "vitest";

import { buildStudioPublicDraftProjection, projectStudioPublicDraftSource } from "./studio-public-draft-projection";

interface Layer { readonly id: string; readonly [key: string]: unknown }
interface Folder { readonly id: string; readonly name: string; readonly compositePath?: readonly { readonly id: string; readonly clipBelow?: boolean }[] }

const rough = (id: string, over: Record<string, unknown> = {}): Layer => ({ id, type: "draw", layerRole: "rough", points: [0, 0, 9, 9], ...over });
const ink = (id: string, over: Record<string, unknown> = {}): Layer => ({ id, type: "draw", points: [0, 0, 9, 9], ...over });
const tone = (id: string, over: Record<string, unknown> = {}): Layer => ink(id, { clipBelow: true, ...over });

/** 밑그림을 빼고 공개한 페이지에 남는 레이어. */
function published(elements: readonly Layer[], groups: readonly Folder[] = []): unknown {
  const document = { pagesList: [{ id: "page", elements, groups }] };
  const source = projectStudioPublicDraftSource({ ...document, publicDraftProjection: buildStudioPublicDraftProjection(document, "exclude") });
  return (source.pagesList as readonly { readonly elements: readonly Layer[] }[])[0]?.elements.map(({ id }) => id);
}

describe("밑그림을 뺀 공개 원고와 클리핑", () => {
  it("선화에 클리핑한 톤은 밑그림과 상관없으므로 그대로 공개한다", () => {
    expect(published([rough("sketch"), ink("line"), tone("shade"), tone("light")])).toEqual(["line", "shade", "light"]);
    expect(published([ink("line"), tone("shade"), rough("memo")])).toEqual(["line", "shade"]);
  });

  it("클리핑 묶음 가운데에 낀 밑그림을 빼도 남은 톤은 같은 선화로 잘린다", () => {
    expect(published([ink("line"), tone("draft-shade", { layerRole: "rough" }), tone("shade")])).toEqual(["line", "shade"]);
  });

  it("남길 레이어가 밑그림으로 잘리면 보이던 모습대로 나눌 수 없어 거절한다", () => {
    expect(() => published([rough("sketch"), tone("shade")])).toThrow("안전하게 분리");
    expect(() => published([ink("line"), rough("sketch"), tone("shade"), tone("light")])).toThrow("안전하게 분리");
  });

  it("다른 폴더의 톤은 바로 아래 것으로 잘리므로 그것이 밑그림이면 거절한다", () => {
    const folders = [{ id: "a", name: "인물" }, { id: "b", name: "배경" }];
    expect(() => published([ink("line", { groupId: "a" }), tone("draft-shade", { groupId: "a", layerRole: "rough" }), tone("shade", { groupId: "b" })], folders)).toThrow("안전하게 분리");
    expect(published([ink("line", { groupId: "a" }), tone("shade", { groupId: "b" }), rough("sketch", { groupId: "a" })], folders)).toEqual(["line", "shade"]);
  });

  it("합성 폴더에 클리핑한 것은 폴더에 남는 그림이 있을 때만 그대로 공개한다", () => {
    const folders = [{ id: "a", name: "인물", compositePath: [{ id: "body" }] }];
    const inside = { groupId: "a" };
    expect(published([rough("sketch", inside), ink("line", inside), tone("shade")], folders)).toEqual(["line", "shade"]);
    expect(() => published([rough("sketch", inside), tone("shade")], folders)).toThrow("안전하게 분리");
  });

  it("밑그림이 갈라놓던 합성 폴더가 하나로 합쳐지면 섞이는 결과가 달라지므로 거절한다", () => {
    const folders = [{ id: "a", name: "인물", compositePath: [{ id: "body" }] }, { id: "b", name: "인물 2", compositePath: [{ id: "body" }] }];
    expect(() => published([ink("line", { groupId: "a" }), rough("sketch"), ink("shade", { groupId: "b" })], folders)).toThrow("안전하게 분리");
    expect(published([rough("sketch"), ink("line", { groupId: "a" }), ink("shade", { groupId: "b" })], folders)).toEqual(["line", "shade"]);
  });

  it("보정 레이어도 바로 아래에만 거는 것은 같은 규칙을 따른다", () => {
    expect(() => published([rough("sketch"), { id: "curve", type: "adjustment", clipToBelow: true }])).toThrow("안전하게 분리");
    expect(published([rough("sketch"), ink("line"), { id: "curve", type: "adjustment", clipToBelow: true }])).toEqual(["line", "curve"]);
    expect(() => published([rough("sketch"), { id: "live", type: "image", adjustmentLayer: { scope: "clip-previous" } }])).toThrow("안전하게 분리");
  });

  it("거절할 때 어느 레이어 때문인지 이름과 함께 알린다", () => {
    expect(() => published([rough("sketch", { name: "콘티" }), tone("shade", { name: "피부 톤" })])).toThrow("«피부 톤»");
  });
});
