import { describe, expect, it } from "vitest";

import { buildAvatarForgeHairParts, createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { addGeneratedPonytail, fitGeneratedPonytail } from "./studio-vrm-generated-ponytail";
import { buildStudioVrmHumanoidMesh } from "./studio-vrm-humanoid-mesh";
import { applyTrs, eulerXyzMatrix, FULL_UV_RECT, SurfaceBuilder } from "./studio-vrm-humanoid-mesh-geometry";

describe("생성 VRM 포니테일", () => {
  it.each([0, 0.5, 1])("새 생성의 묶음 높이 %s에서 꼬리 끝과 스프링이 어깨 뒤에 남는다", (tailHeight) => {
    const state = createAvatarForgeState();
    state.hair = { ...state.hair, style: "ponytail", length: 1.15, tailHeight };
    const { hairRig, rig, parts } = buildStudioVrmHumanoidMesh(state, 2, "srgb", true);
    const chain = hairRig?.chains.find(item => item.id === "pony-tail");
    const tip = chain?.joints.at(-1)?.worldRest;
    const positions = parts.find(part => part.nodeName === "Hair")?.primitives[0]?.positions;
    if (!chain || !tip || !positions) throw new Error("포니테일의 표면 또는 스프링 누락");
    const headScale = rig.nodeScale.head ?? [1, 1, 1];
    const depth = rig.worldRest.head[2] + headScale[2] * (rig.head.center[2] - rig.worldRest.head[2] - 1.5 * rig.head.radiusZ);
    expect(tip[2]).toBeLessThan(depth);
    for (let i = 1; i < chain.joints.length; i++) {
      expect(chain.joints[i].worldRest[1]).toBeLessThan(chain.joints[i - 1].worldRest[1]);
    }
    // 닫힌 단면 끝과 최종 본이 정확히 한 점에 있어야 머리를 돌려도 끝단만 분리되지 않는다.
    const vertices = Array.from(positions);
    const hasTip = vertices.some((x, index) => index % 3 === 0
      && Math.hypot(x - tip[0], vertices[index + 1] - tip[1], vertices[index + 2] - tip[2]) < 1e-6);
    expect(hasTip).toBe(true);
  });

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
