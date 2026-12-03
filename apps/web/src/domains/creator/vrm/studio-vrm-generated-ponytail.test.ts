import { describe, expect, it } from "vitest";

import { buildAvatarForgeHairParts, createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { addGeneratedPonytail, fitGeneratedPonytail } from "./studio-vrm-generated-ponytail";
import { applyTrs, eulerXyzMatrix, FULL_UV_RECT, SurfaceBuilder } from "./studio-vrm-humanoid-mesh-geometry";

describe("생성 VRM 포니테일", () => {
  it.each([0, 0.5, 1])("묶음 높이 %s에서 스프링과 닫힌 꼬리의 시작점이 매듭 안에 함께 놓인다", (tailHeight) => {
    const state = createAvatarForgeState("action-pony");
    const parts = buildAvatarForgeHairParts({ ...state, hair: { ...state.hair, tailHeight } });
    const find = (id: string) => {
      const part = parts.find((candidate) => candidate.id === id);
      if (!part) throw new Error(id);
      return { part, transform: { translation: part.position, rotation: eulerXyzMatrix(...part.rotation), scale: part.scale } };
    };
    const knot = find("pony-root");
    const fitted = fitGeneratedPonytail(find("pony-tail"), knot.transform);
    const spine = fitted.spine;
    if (!spine) throw new Error("꼬리 중심선이 없습니다");
    const root = spine(0);
    const anchor = applyTrs([0, 0, -0.35], knot.transform.translation, knot.transform.rotation, knot.transform.scale);
    root.forEach((coordinate, axis) => expect(coordinate).toBeCloseTo(anchor[axis], 10));
    expect(spine(0.5)[2]).toBeLessThan(root[2]);
    expect(spine(1)[1]).toBeLessThan(spine(0.5)[1]);

    const surface = new SurfaceBuilder();
    addGeneratedPonytail(surface, fitted, spine, () => [[0, 1]], FULL_UV_RECT);
    const { indices } = surface.build();
    const edges = new Map<string, number>();
    let signedVolume = 0;
    // UV 양끝에 복제된 정점을 같은 공간 좌표로 묶어 물리적 경계를 센다.
    for (let i = 0; i < indices.length; i += 3) {
      const points = indices.slice(i, i + 3).map((index) => surface.positionAt(index));
      const [a, b, c] = points;
      signedVolume += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
      const keys = points.map((point) => point.map((component) => Math.round(component * 1e8)).join(","));
      expect(new Set(keys).size).toBe(3);
      keys.forEach((key, side) => {
        const pair = [key, keys[(side + 1) % 3]].sort().join("/");
        edges.set(pair, (edges.get(pair) ?? 0) + 1);
      });
    }
    expect(new Set(edges.values())).toEqual(new Set([2]));
    expect(signedVolume).toBeGreaterThan(0);
  });
});
