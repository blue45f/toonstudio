import { readPsd, writePsd, type Layer } from "ag-psd";
import { describe, expect, it } from "vitest";

import { groupPsdExportLayers, type StudioPsdFolderElement } from "./studio-psd-folder-structure";

import type { LayerGroup } from "../layer/layers";

interface Sheet {
  readonly name: string; readonly groupId?: string; readonly clipping?: boolean; readonly folders?: StudioPsdFolderElement["psdFolderPath"];
  /** PSD에서 왔을 때의 그룹. 적지 않으면 지금 그룹과 같다. */
  readonly psdGroupId?: string;
}

/** 레이어를 PSD로 쓴 뒤 다시 읽어, 폴더의 합성 방법까지 한 줄씩 적는다. */
function written(sheets: readonly Sheet[], groups: readonly LayerGroup[]): string[] {
  const layers: Layer[] = sheets.map(({ name, clipping }) => ({
    name, left: 0, top: 0, clipping, imageData: { width: 1, height: 1, data: new Uint8ClampedArray(4) },
  }));
  const elements = sheets.map(({ groupId, folders, psdGroupId = groupId }) => ({ groupId, psdGroupId: folders ? psdGroupId : undefined, psdFolderPath: folders }));
  const psd = readPsd(writePsd({ width: 4, height: 4, children: groupPsdExportLayers(layers, elements, groups) }), {
    skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true,
  });
  const lines: string[] = [];
  const describeLayers = (children: readonly Layer[], depth: number) => {
    for (const { name, children: inner, blendMode, opacity = 1, clipping } of children) {
      const details = [...(inner ? [blendMode, `${Math.round(opacity * 100)}%`] : []), ...(clipping ? ["클리핑"] : [])];
      lines.push(`${"  ".repeat(depth)}${name}${details.length > 0 ? ` (${details.join(", ")})` : ""}`);
      if (inner) describeLayers(inner, depth + 1);
    }
  };
  describeLayers(psd.children ?? [], 0);
  return lines;
}

describe("PSD 폴더에 옮기는 합성 폴더", () => {
  it("합성 폴더의 합성 모드·불투명도·클리핑을 PSD 폴더에 적는다", () => {
    expect(written(
      [{ name: "바탕" }, { name: "명암", groupId: "shade" }, { name: "반사", groupId: "shade", clipping: true }],
      [{ id: "shade", name: "그림자", compositePath: [{ id: "f", blendMode: "multiply", opacity: 0.6, clipBelow: true }] }],
    )).toEqual(["바탕", "그림자 (multiply, 60%, 클리핑)", "  명암", "  반사 (클리핑)"]);
  });

  it("합성 방법을 적지 않은 합성 폴더는 통과 폴더가 아니라 일반 폴더다", () => {
    expect(written([{ name: "선", groupId: "ink" }], [{ id: "ink", name: "선화", compositePath: [{ id: "f" }] }]))
      .toEqual(["선화 (normal, 100%)", "  선"]);
  });

  it("같은 합성 폴더를 적은 그룹들은 한 폴더에 담고, 안쪽 폴더는 그 안에 넣는다", () => {
    expect(written(
      [{ name: "살색", groupId: "a1" }, { name: "눈", groupId: "b" }, { name: "머리", groupId: "a2" }],
      [
        { id: "a1", name: "인물", compositePath: [{ id: "outer", opacity: 0.5 }] },
        { id: "b", name: "인물 / 얼굴", compositePath: [{ id: "outer", opacity: 0.5 }, { id: "inner", blendMode: "screen" }] },
        { id: "a2", name: "인물", compositePath: [{ id: "outer", opacity: 0.5 }] },
      ],
    )).toEqual(["인물 (normal, 50%)", "  살색", "  인물 / 얼굴 (screen, 100%)", "    눈", "  머리"]);
  });

  it("합성 폴더의 이름은 하위 폴더 이름이 덧붙지 않은 그룹에서 온다. 그룹의 차례와는 상관없다", () => {
    const compositePath = [{ id: "f", opacity: 0.5 }];
    expect(written(
      [{ name: "리본", groupId: "pass" }, { name: "몸", groupId: "own" }],
      [{ id: "pass", name: "인물 / 장식", compositePath }, { id: "own", name: "인물", compositePath }],
    )).toEqual(["인물 (normal, 50%)", "  인물 / 장식 (pass through, 100%)", "    리본", "  몸"]);
  });

  it("이름이 같아도 다른 합성 폴더면 나눠 담는다", () => {
    expect(written(
      [{ name: "앞", groupId: "a" }, { name: "뒤", groupId: "b" }],
      [{ id: "a", name: "효과", compositePath: [{ id: "f1" }] }, { id: "b", name: "효과", compositePath: [{ id: "f2" }] }],
    )).toEqual(["효과 (normal, 100%)", "  앞", "효과 (normal, 100%)", "  뒤"]);
  });

  it("직접 담은 그룹이 없는 합성 폴더에는 이름을 지어 붙인다", () => {
    expect(written(
      [{ name: "눈", groupId: "b" }], [{ id: "b", name: "얼굴", compositePath: [{ id: "outer" }, { id: "inner" }] }],
    )).toEqual(["레이어 폴더 (normal, 100%)", "  얼굴 (normal, 100%)", "    눈"]);
  });

  it("합성 폴더 안의 통과 그룹은 통과 폴더로 남기되, 클리핑이 그 경계를 넘으면 풀어 놓는다", () => {
    const groups: LayerGroup[] = [
      { id: "own", name: "인물", compositePath: [{ id: "f" }] },
      { id: "pass", name: "인물 / 장식", compositePath: [{ id: "f" }] },
    ];
    expect(written([{ name: "몸", groupId: "own" }, { name: "리본", groupId: "pass" }], groups))
      .toEqual(["인물 (normal, 100%)", "  몸", "  인물 / 장식 (pass through, 100%)", "    리본"]);
    expect(written([{ name: "몸", groupId: "own" }, { name: "리본", groupId: "pass", clipping: true }], groups))
      .toEqual(["인물 (normal, 100%)", "  몸", "  리본 (클리핑)"]);
  });

  it("합성 폴더에 클리핑한 요소는 통과 폴더에 넣지 않는다. 넣으면 기준이 사라진다", () => {
    const groups: LayerGroup[] = [
      { id: "base", name: "인물 / 선", compositePath: [{ id: "f" }] }, { id: "above", name: "인물" }, { id: "below", name: "인물" },
    ];
    expect(written([
      { name: "밑색", groupId: "below" }, { name: "펜", groupId: "base" }, { name: "펜 색", groupId: "above", clipping: true },
    ], groups)).toEqual(["인물 (pass through, 100%)", "  밑색", "인물 / 선 (normal, 100%)", "  펜", "펜 색 (클리핑)"]);
  });

  it("요소에 클리핑한 합성 폴더도 기준과 같은 폴더에 놓는다", () => {
    expect(written(
      [{ name: "밑색", groupId: "below" }, { name: "명암", groupId: "shade" }],
      [{ id: "below", name: "인물" }, { id: "shade", name: "인물 / 명암", compositePath: [{ id: "f", clipBelow: true }] }],
    )).toEqual(["밑색", "인물 / 명암 (normal, 100%, 클리핑)", "  명암"]);
  });

  it("합성 폴더가 얽히지 않은 클리핑은 원본의 폴더를 그대로 둔다", () => {
    expect(written(
      [{ name: "밑색", groupId: "a" }, { name: "명암", groupId: "b", clipping: true }, { name: "선", groupId: "c" }],
      [{ id: "a", name: "가" }, { id: "b", name: "나" }, { id: "c", name: "다", compositePath: [{ id: "f" }] }],
    )).toEqual(["가 (pass through, 100%)", "  밑색", "나 (pass through, 100%)", "  명암 (클리핑)", "다 (normal, 100%)", "  선"]);
  });

  it("PSD에서 온 그룹에 건 합성은 원본의 가장 안쪽 폴더에 적는다", () => {
    const outer = { id: "outer", name: "바깥" };
    const inner = [outer, { id: "inner", name: "안쪽" }];
    expect(written(
      [{ name: "아래", groupId: "outer", folders: [outer] }, { name: "기준", groupId: "inner", folders: inner }, { name: "위", groupId: "top", folders: [outer], clipping: true }],
      [{ id: "outer", name: "바깥" }, { id: "inner", name: "바깥 / 안쪽", compositePath: [{ id: "f", blendMode: "multiply" }] }, { id: "top", name: "바깥" }],
    )).toEqual(["바깥 (pass through, 100%)", "  아래", "  안쪽 (multiply, 100%)", "    기준", "  위 (클리핑)"]);
  });

  it("다른 그룹으로 옮긴 레이어는 원본의 폴더가 아니라 지금 그룹으로 적는다", () => {
    const folders = [{ id: "outer", name: "바깥" }, { id: "inner", name: "안쪽" }];
    const compositePath = [{ id: "f", blendMode: "multiply" }];
    expect(written(
      [{ name: "몸", groupId: "own" }, { name: "리본", groupId: "pass", folders, psdGroupId: "inner" }],
      [{ id: "own", name: "인물", compositePath }, { id: "pass", name: "인물 / 장식", compositePath }],
    )).toEqual(["인물 (multiply, 100%)", "  몸", "  인물 / 장식 (pass through, 100%)", "    리본"]);
  });

  it("쓸 수 없는 합성 폴더 목록은 없는 것으로 보고 통과 폴더로 적는다", () => {
    expect(written([{ name: "선", groupId: "ink" }], [{ id: "ink", name: "선화", compositePath: [{ id: "f", opacity: 2 }] }]))
      .toEqual(["선화 (pass through, 100%)", "  선"]);
  });
});
