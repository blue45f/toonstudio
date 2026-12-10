import { describe, expect, it } from "vitest";
import { isStudioFramePolygonPoints } from "@toonstudio/contracts/studio-authoring-geometry";
import { buildStudioEditableFrame, createStudioEditableFrameSource } from "../studio-editable-frame-builder";

describe("편집 원본을 보존하는 실제 컷 프레임", () => {
  it("장식 SVG 대신 실제 프레임 폴리곤과 원래 네 꼭짓점을 함께 만든다", () => {
    const built = buildStudioEditableFrame({ id: "panel", source: createStudioEditableFrameSource(32), x: 100, y: 80 });
    expect(built.ok).toBe(true);
    if (!built.ok) throw new Error(built.reason);
    expect(built.frame.type).toBe("frame");
    expect(isStudioFramePolygonPoints(built.frame.points)).toBe(true);
    expect(built.frame.points?.length).toBeGreaterThan(8);
    expect(built.source.vertices).toHaveLength(4);
    expect(built.source.vertices.every((vertex) => vertex.cornerRadius === 32)).toBe(true);
    const reopened = buildStudioEditableFrame({ id: built.frame.id, source: JSON.parse(JSON.stringify(built.source)),
      x: built.frame.x, y: built.frame.y });
    expect(reopened).toEqual(built);
    const square = buildStudioEditableFrame({ id: "panel", source: { ...built.source,
      vertices: built.source.vertices.map((vertex) => ({ ...vertex, cornerRadius: 0 })) }, x: built.frame.x, y: built.frame.y });
    if (!square.ok) throw new Error(square.reason);
    expect(square.frame.points).not.toEqual(built.frame.points);
    expect([square.frame.x, square.frame.y, square.frame.width, square.frame.height])
      .toEqual([built.frame.x, built.frame.y, built.frame.width, built.frame.height]);
  });
  it("최대 64개 원래 꼭짓점을 보존하면서 저장 폴리곤을 256개 이하로 제한한다", () => {
    const vertices = Array.from({ length: 64 }, (_, index) => ({ x: 500 + 400 * Math.cos(index / 64 * Math.PI * 2),
      y: 500 + 400 * Math.sin(index / 64 * Math.PI * 2), cornerRadius: 5 }));
    const built = buildStudioEditableFrame({ id: "many", source: { version: 1, vertices } });
    expect(built.ok).toBe(true);
    if (!built.ok) throw new Error(built.reason);
    expect(built.source.vertices).toHaveLength(64);
    expect(isStudioFramePolygonPoints(built.frame.points)).toBe(true);
  });
  it("자기 교차와 비정상 좌표는 프레임 생성 전에 거부한다", () => {
    const bowTie = [{ x: 0, y: 0, cornerRadius: 5 }, { x: 100, y: 100, cornerRadius: 5 },
      { x: 0, y: 100, cornerRadius: 5 }, { x: 100, y: 0, cornerRadius: 5 }];
    expect(buildStudioEditableFrame({ id: "bad", source: { version: 1, vertices: bowTie } }).ok).toBe(false);
    expect(buildStudioEditableFrame({ id: "bad", source: createStudioEditableFrameSource(Number.NaN) }).ok).toBe(false);
  });
});
