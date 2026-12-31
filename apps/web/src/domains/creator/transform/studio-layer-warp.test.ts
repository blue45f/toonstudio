import { describe, expect, it } from "vitest";

import type { PageState } from "../project/page-state";
import type { ImageEl } from "../studio-element-model";
import { createIdentityCornerPinQuad } from "./studio-corner-pin-transform";
import { editableWarpImages, planLayerWarp, warpBounds, warpImagePixels, warpShapeState, WarpSizeError } from "./studio-layer-warp";
import { createRasterMeshLattice, moveRasterMeshNode } from "./studio-raster-mesh-transform";

const original: ImageEl = {
  type: "image", id: "ink", name: "선화", src: "data:image/png;base64,AA==",
  x: 10, y: 20, width: 9, height: 9, rotation: 0, opacity: 0.85,
};
const color = { ...original, id: "color", name: "밑색", x: 14, width: 5 };
const page: PageState = { id: "p", elements: [original, color], canvasH: 1000, bg: "#fff", bgGrad: null };
const bounds = warpBounds([original, color]);
const grid = { width: 9, height: 9 };
const lattice = createRasterMeshLattice(9, 9, 3, 3);
const quad = createIdentityCornerPinQuad(9, 9);

function dot(x: number, y: number, width = 9, height = 9) {
  const data = new Uint8ClampedArray(width * height * 4);
  data.set([255, 85, 35, 255], (y * width + x) * 4);
  return { width, height, data };
}

describe("공통 격자의 실제 픽셀 변형", () => {
  it("원고에서 겹친 선화와 밑색이 해상도와 시작점이 달라도 함께 이동한다", () => {
    const half = { ...color, x: 14.5, width: 4.5 };
    const geometry = { bounds, grid, shape: { mode: "mesh" as const, lattice: moveRasterMeshNode(lattice, 1, 1, 6, 4) } };
    const ink = warpImagePixels(dot(4, 4), original, geometry, 1000);
    const flat = warpImagePixels(dot(0, 4), half, geometry, 1000);
    for (const { image, padding } of [ink, flat]) {
      const x = image === ink.image ? 6 : 4 + padding.left;
      expect(image.data[(image.width * 4 + x) * 4 + 3]).toBe(255);
    }
  });

  it("4점 원근을 바깥으로 밀어도 픽셀을 자르지 않고 여백을 남긴다", () => {
    const q = { ...quad, topLeft: { x: -2, y: 0 } };
    const result = warpImagePixels(dot(0, 0), original, { bounds, grid, shape: { mode: "corner-pin", quad: q } }, 1000);
    expect(result.padding).toEqual({ left: 2, right: 0, top: 0, bottom: 0 });
    expect(result.image.width).toBe(11);
    expect(result.image.data[3]).toBe(255);
  });

  it("변형을 시작하기 전과 격자 뒤집힘, 교차, 크기 초과를 구분한다", () => {
    expect(warpShapeState({ mode: "mesh", lattice }, grid)).toBe("unchanged");
    expect(warpShapeState({ mode: "corner-pin", quad }, grid)).toBe("unchanged");
    expect(warpShapeState({ mode: "mesh", lattice: moveRasterMeshNode(lattice, 1, 1, -2, 8) }, grid)).toBe("invalid");
    expect(warpShapeState({ mode: "corner-pin", quad: { ...quad, topLeft: quad.bottomRight } }, grid)).toBe("invalid");
    expect(() => warpImagePixels(dot(0, 0), original, { bounds, grid, shape: { mode: "mesh", lattice } }, 20)).toThrow(WarpSizeError);
  });
});

const edit = {
  original, nextSrc: "data:image/png;base64,AQ==", natural: grid,
  padding: { left: 0, top: 0, right: 0, bottom: 0 },
};
const second = { ...edit, original: color };

describe("레이어 변형의 원고 반영", () => {
  it("잠금·숨김·움직이는 원본·보호된 레이어와 읽기 전용 페이지를 제외한다", () => {
    expect(editableWarpImages({ ...page, elements: [
      { ...original, locked: true }, { ...original, hidden: true }, { ...original, alphaLocked: true },
      { ...original, isAnimatedGif: true }, { ...original, maskSrc: "mask" }, { ...original, rotation: 8 },
      { ...original, groupId: "g" }, color,
    ], groups: [{ id: "g", name: "보호", locked: true }] })).toEqual([color]);
    expect(editableWarpImages({ ...page, review: { status: "approved", locked: true } })).toEqual([]);
  });

  it("두 그림을 한 번에 바꾸고 다른 페이지, 순서와 메타데이터를 보존한다", () => {
    const other = { ...page, id: "other" };
    const plan = planLayerWarp([other, page], page.id, [edit, second], "원본");
    expect(plan?.[0]).toBe(other);
    expect(plan?.[1]?.elements).toEqual([original, color].map((el) => ({ ...el, src: edit.nextSrc })));
    expect(page.elements[0]?.type === "image" && page.elements[0].src).toBe("data:image/png;base64,AA==");
  });

  it("늦게 도착한 결과, 대상 삭제, 처리 중 잠금과 중복은 전부 취소한다", () => {
    for (const elements of [[original], [original, { ...color, src: "changed" }], [original, { ...color, locked: true }]]) {
      expect(planLayerWarp([{ ...page, elements }], page.id, [edit, second], "원본")).toBeNull();
    }
    expect(planLayerWarp([page], "other", [edit], "원본")).toBeNull();
    expect(planLayerWarp([page], page.id, [edit, edit], "원본")).toBeNull();
  });
});
