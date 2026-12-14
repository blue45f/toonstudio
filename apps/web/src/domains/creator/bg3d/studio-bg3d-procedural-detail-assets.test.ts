import { Box3, Euler, Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { makeGeometry } from "../studio-background-3d-primitives";
import { proceduralDetailPart, proceduralEdgedSlab, proceduralOpenFrame } from "./studio-bg3d-procedural-detail-parts";
import {
  STUDIO_BG3D_PROCEDURAL_DETAIL_ASSETS,
  planStudioBg3dProceduralStarterInsertion,
  type StudioBg3dProceduralStarterPart,
} from "./studio-bg3d-procedural-starter-pack";
import { adaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

function partBounds(part: StudioBg3dProceduralStarterPart): Box3 {
  const geometry = makeGeometry(part.kind);
  try {
    geometry.applyMatrix4(new Matrix4().compose(new Vector3(...part.offset),
      new Quaternion().setFromEuler(new Euler(...part.rotation)), new Vector3(...part.scale)));
    geometry.computeBoundingBox();
    if (!geometry.boundingBox) throw new Error("실제 도형의 경계를 계산하지 못했어요.");
    return geometry.boundingBox.clone();
  } finally { geometry.dispose(); }
}

function asset(id: string) {
  const result = STUDIO_BG3D_PROCEDURAL_DETAIL_ASSETS.find((item) => item.id === id);
  if (!result) throw new Error(`조립 초안이 없어요: ${id}`);
  return result;
}

describe("절차형 조립 초안의 실제 형상과 재질", () => {
  it("공용 원기둥과 캡슐의 크기를 요청한 미터 치수로 맞춘다", () => {
    for (const kind of ["box", "cylinder", "sphere", "capsule"] as const) {
      const part = proceduralDetailPart("part", "검사 파츠", kind, [0, 0.35, 0], [0.045, 0.7, 0.045], "painted-metal");
      const size = partBounds(part).getSize(new Vector3());
      expect(size.x).toBeCloseTo(0.045, 6);
      expect(size.y).toBeCloseTo(0.7, 6);
      expect(size.z).toBeCloseTo(0.045, 6);
    }
  });

  it("세 조립 초안의 실제 경계가 지면과 선언한 미터 치수에 맞고 예산이 실제 삼각형과 일치한다", () => {
    expect(STUDIO_BG3D_PROCEDURAL_DETAIL_ASSETS).toHaveLength(3);
    for (const entry of STUDIO_BG3D_PROCEDURAL_DETAIL_ASSETS) {
      const bounds = entry.parts.reduce((box, part) => box.union(partBounds(part)), new Box3());
      const size = bounds.getSize(new Vector3());
      expect(bounds.min.y).toBeCloseTo(0, 6);
      expect(size.x).toBeCloseTo(entry.bounds.width, 6);
      expect(size.y).toBeCloseTo(entry.bounds.height, 6);
      expect(size.z).toBeCloseTo(entry.bounds.depth, 6);
      const triangles = entry.parts.reduce((count, part) => {
        const geometry = makeGeometry(part.kind);
        const result = (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
        geometry.dispose();
        return count + result;
      }, 0);
      expect(entry.budget.triangles).toBe(triangles);
      expect(entry.budget.nodes).toBeLessThanOrEqual(16);
      expect(entry.budget.drawCalls).toBe(entry.parts.length * 2);
      expect(entry.budget.textures).toBe(0);
    }
  });

  it("창틀 네 개구부와 좌판 사이 틈을 실물 도형이 막지 않는다", () => {
    const window = asset("ts3d-open-frame-window");
    for (const x of [-0.25, 0.25]) for (const y of [0.4, 1]) {
      expect(window.parts.some((part) => partBounds(part).containsPoint(new Vector3(x, y, 0)))).toBe(false);
    }
    const bench = asset("ts3d-slatted-platform-bench");
    for (const z of [-0.135, -0.045, 0.045, 0.135]) {
      expect(bench.parts.some((part) => partBounds(part).containsPoint(new Vector3(0, 0.435, z)))).toBe(false);
    }
  });

  it("상판 테두리는 다른 높이를 가지며 다리와 받침은 좌판 아래까지 이어진다", () => {
    const desk = asset("ts3d-joinery-writing-desk");
    const top = desk.parts.find((part) => part.id === "desktop-core");
    const edge = desk.parts.find((part) => part.id === "desktop-edge-front");
    if (!top || !edge) throw new Error("상판과 테두리가 필요해요.");
    expect(partBounds(top).max.y - partBounds(edge).max.y).toBeCloseTo(0.006, 6);
    for (const leg of desk.parts.filter((part) => part.id.startsWith("leg-"))) {
      expect(partBounds(leg).min.y).toBeCloseTo(0, 6);
      expect(partBounds(leg).max.y).toBeCloseTo(partBounds(top).min.y, 6);
    }
  });

  it("새 조립 초안의 목재·금속 재질이 실제 장면 저장과 재열기에서 유지된다", () => {
    const plan = planStudioBg3dProceduralStarterInsertion({
      assetId: "ts3d-joinery-writing-desk", occupiedNodeIds: [],
      currentUsage: { nodes: 0, triangles: 0, drawCalls: 0, materials: 0, textures: 0 },
      limits: { maxNodes: 100, maxTriangles: 10_000, maxDrawCalls: 100, maxMaterials: 100 },
    });
    if (!plan.ok) throw new Error(plan.reason);
    const adapted = adaptStudioBg3dRuntimeToDocument({ primitives: [...plan.primitives], customModels: [], attachmentByStorageModelId: new Map() });
    expect(adapted.counts.droppedPrimitives).toBe(0);
    const serialized = serializeStudioBg3dSceneDocument(adapted.document);
    if (!serialized) throw new Error("조립 초안 장면을 저장하지 못했어요.");
    const reopened = parseStudioBg3dSceneDocument(serialized);
    if (!reopened) throw new Error("조립 초안 장면을 다시 열지 못했어요.");
    expect(reopened.nodes.map((node) => node.materialOverride)).toEqual(plan.primitives.map((part) => part.materialOverride));
    expect(new Set(plan.primitives.map((part) => part.materialOverride?.roughness))).toEqual(new Set([0.66, 0.48]));
  });

  it("반전·비유한 치수와 개구부를 없애는 두께는 거부한다", () => {
    expect(() => proceduralDetailPart("bad", "잘못된 파츠", "box", [0, 0, 0], [1, Number.NaN, 1], "wood")).toThrow(RangeError);
    expect(() => proceduralOpenFrame("bad", [0, 0, 0], [1, 1, 0.1], 0.5, "painted-metal")).toThrow(RangeError);
    expect(() => proceduralEdgedSlab("bad", [0, 0, 0], [1, 0.05, 0.6], 0.31, "wood")).toThrow(RangeError);
  });
});
