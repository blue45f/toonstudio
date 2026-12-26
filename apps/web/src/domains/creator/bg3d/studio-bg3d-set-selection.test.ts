import { Group, LineSegments, Scene } from "three";
import { describe, expect, it, vi } from "vitest";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import { hideStudioBg3dCaptureHelpers } from "./studio-bg3d-capture-exclusion";
import { StudioBg3dPrimitiveGeometryPool } from "./studio-bg3d-render-optimization";
import { createStudioBg3dSetSelection, isWholeStudioBg3dSet } from "./studio-bg3d-set-selection";

function blocks(count: number) {
  return Array.from({ length: count }, (_, i): BgPrimitive => ({
    id: "part-" + i, kind: "box", color: "#f1ebe2",
    position: [i, 0.5, 0], scale: [1, 1, 1], rotation: [0, 0, 0],
  }));
}

describe("배경 전체 선택 표시", () => {
  it("작은 소품, 부분 선택, 인물이 섞인 경우는 각 부품의 기존 테두리를 유지한다", () => {
    const parts = blocks(96);
    const ids = new Set(parts.map(part => part.id));
    expect(isWholeStudioBg3dSet(ids, parts)).toBe(true);
    ids.delete("part-28");
    expect(isWholeStudioBg3dSet(ids, parts)).toBe(false);
    ids.add("actor");
    expect(isWholeStudioBg3dSet(ids, parts)).toBe(false);
    expect(isWholeStudioBg3dSet(new Set(["part-0"]), blocks(1))).toBe(false);
  });

  it("모서리 한 벌이 보이는 부품의 실제 외곽을 따라가고 저장과 선화 캡처에서는 빠진다", () => {
    const scene = new Scene();
    const parts = blocks(96);
    const objects = new Map<string, Group>();
    const common = new Group();
    common.position.set(1, 1, 2);
    common.rotation.y = Math.PI / 2;
    scene.add(common);
    const pool = new StudioBg3dPrimitiveGeometryPool();
    const label = createStudioBg3dSetSelection(scene);
    const line = scene.getObjectByProperty("isLineSegments", true);
    if (!(line instanceof LineSegments) || !line.parent) throw new Error("배경 모서리가 없습니다.");
    const frame = line.parent;
    const release = vi.spyOn(line.geometry, "dispose");
    try {
      label.sync(parts, objects, pool, false);
      expect(frame.visible).toBe(false);
      for (const part of parts) {
        const object = new Group();
        object.position.fromArray(part.position);
        common.add(object);
        objects.set(part.id, object);
      }
      common.children[95].visible = false;
      parts[94].visible = false;
      label.sync(parts, objects, pool, false);
      expect(frame.visible).toBe(true);
      expect(frame.position.x).toBeCloseTo(1);
      expect(frame.position.z).toBeCloseTo(2 - 93 / 2);
      expect(frame.scale.z).toBeCloseTo(94.035);
      expect(line.geometry.getAttribute("position").count).toBe(48);
      const read = vi.spyOn(pool, "get");
      label.sync(parts, objects, pool, false);
      expect(read).not.toHaveBeenCalled();
      const restore = hideStudioBg3dCaptureHelpers(scene);
      common.position.x = 7;
      label.sync(parts, objects, pool, true);
      expect(line.visible).toBe(false);
      expect(frame.position.x).toBeCloseTo(7);
      restore();
      expect(line.visible).toBe(true);
      common.visible = false;
      label.sync(parts, objects, pool, false);
      expect(frame.visible).toBe(false);
    } finally {
      label.dispose();
      pool.dispose();
    }
    expect(frame.parent).toBeNull();
    expect(release).toHaveBeenCalledOnce();
  });
});
