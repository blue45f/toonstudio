import { describe, expect, it } from "vitest";

import {
  applyRasterMeshPreset,
  applyRasterMeshTransform,
  createRasterMeshLattice,
  getRasterMeshNode,
  moveRasterMeshNode,
  RASTER_MESH_GRID_MAX,
  RASTER_MESH_GRID_MIN,
  RASTER_MESH_PRESET_IDS,
  resetRasterMeshLattice,
  subdivideRasterMeshTriangles,
} from "./studio-raster-mesh-transform";

import type { StudioImageDataLike } from "../filter/filters";

function createPatternImage(width: number, height: number): StudioImageDataLike {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      data[idx] = (x * 37 + y * 11) & 0xff;
      data[idx + 1] = (x * 19 + y * 59) & 0xff;
      data[idx + 2] = (x * 71 + y * 23) & 0xff;
      // 반투명 픽셀과 투명(RGB != 0) 픽셀까지 섞어 바이트 무손실을 검증한다.
      data[idx + 3] = (x * 3 + y * 5) % 7 === 0 ? 0 : ((x * 43 + y * 29) & 0xff);
    }
  }
  return { width, height, data };
}

describe("studio-raster-mesh-transform", () => {
  it("제어 격자 크기를 2..13 x 2..13(칸 1~12) 범위로 클램프하고 대칭 4분할 삼각형을 생성한다", () => {
    const clampedSmall = createRasterMeshLattice(64, 48, 1, 0);
    expect(clampedSmall.rows).toBe(RASTER_MESH_GRID_MIN);
    expect(clampedSmall.cols).toBe(RASTER_MESH_GRID_MIN);
    expect(clampedSmall.nodes).toHaveLength(4);
    expect(subdivideRasterMeshTriangles(clampedSmall)).toHaveLength(4);

    expect(RASTER_MESH_GRID_MAX).toBe(13);
    const clampedLarge = createRasterMeshLattice(64, 48, 99, 40);
    expect(clampedLarge.rows).toBe(RASTER_MESH_GRID_MAX);
    expect(clampedLarge.cols).toBe(RASTER_MESH_GRID_MAX);
    expect(clampedLarge.nodes).toHaveLength(169);
    expect(subdivideRasterMeshTriangles(clampedLarge)).toHaveLength(12 * 12 * 4);

    // MediBang 의 칸 수 1~12 = 제어점 줄 2~13 — 그 사이 값은 그대로 쓴다.
    const twelveByNine = createRasterMeshLattice(64, 48, 12, 9);
    expect([twelveByNine.rows, twelveByNine.cols]).toEqual([12, 9]);
  });

  it("항등(identity) 제어 격자는 반투명·투명 경계를 포함해 입력 RGBA를 바이트 단위로 그대로 재현한다", () => {
    const src = createPatternImage(17, 15);
    const lattice = createRasterMeshLattice(17, 15, 5, 6);
    const warped = applyRasterMeshTransform(src, lattice);
    expect([...warped.data]).toEqual([...src.data]);
  });

  it.each([2, 3])("%d열에서도 깃발 물결이 원본의 양쪽을 반대 방향으로 이동한다", (columns) => {
    const source = createPatternImage(110, 80);
    const grid = createRasterMeshLattice(source.width, source.height, 3, columns);
    const wave = applyRasterMeshPreset(grid, "flag");
    const offsets = wave.nodes.map((node) => node.y - node.restY);
    expect(Math.min(...offsets)).toBeLessThan(-1);
    expect(Math.max(...offsets)).toBeGreaterThan(1);
    const pixels = applyRasterMeshTransform(source, wave);
    expect(pixels.data.some((value, index) => value !== source.data[index])).toBe(true);
    expect(grid.cols).toBe(columns);
    expect(applyRasterMeshPreset(grid, "flag", 0)).toEqual(grid);
  });

  it("최소 격자의 모든 모양이 실제로 바뀌며 충분히 촘촘한 격자는 그대로 쓴다", () => {
    const small = createRasterMeshLattice(100, 80, 2, 2);
    const detailed = createRasterMeshLattice(100, 80, 8, 10);
    for (const id of RASTER_MESH_PRESET_IDS) {
      const preset = applyRasterMeshPreset(small, id);
      expect(preset.nodes.some((p) => Math.hypot(p.x - p.restX, p.y - p.restY) > 1)).toBe(true);
      expect(applyRasterMeshPreset(detailed, id)).toMatchObject({ rows: 8, cols: 10 });
    }
  });

  it("4종의 메쉬 변형 프리셋(arc, bulge, flag, perspective-arch)과 초기화가 정상 동작한다", () => {
    const base = createRasterMeshLattice(41, 31, 5, 5);
    for (const preset of RASTER_MESH_PRESET_IDS) {
      const deformed = applyRasterMeshPreset(base, preset, 0.65);
      const changedCount = deformed.nodes.filter(
        (n) => Math.abs(n.x - n.restX) > 0.01 || Math.abs(n.y - n.restY) > 0.01,
      ).length;
      expect(changedCount).toBeGreaterThan(0);

      const reset = resetRasterMeshLattice(deformed);
      expect(reset.nodes.every((n) => n.x === n.restX && n.y === n.restY)).toBe(true);
    }
  });

  it("개별 제어점 이동이 워프 결과 픽셀을 지정한 방향으로 이동시킨다", () => {
    const width = 21;
    const height = 21;
    const data = new Uint8ClampedArray(width * height * 4);
    // 중앙 3x3 빨간 사각형 배치
    for (let y = 9; y <= 11; y += 1) {
      for (let x = 9; x <= 11; x += 1) {
        const idx = (y * width + x) * 4;
        data[idx] = 250;
        data[idx + 1] = 20;
        data[idx + 2] = 30;
        data[idx + 3] = 255;
      }
    }
    const src: StudioImageDataLike = { width, height, data };
    const base = createRasterMeshLattice(width, height, 3, 3);
    expect(getRasterMeshNode(base, 1, 1)?.restX).toBe(10);

    // 중앙 제어점 (1, 1)을 오른쪽으로 +4px 이동
    const moved = moveRasterMeshNode(base, 1, 1, 14, 10);
    const out = applyRasterMeshTransform(src, moved);

    const shiftedIdx = (10 * width + 14) * 4;
    expect(out.data[shiftedIdx]).toBeGreaterThan(200);
    expect(out.data[shiftedIdx + 3]).toBeGreaterThan(200);
  });
});

describe("제어점 연동(MediBang 메시 변형 Vertical·Horizontal Link)", () => {
  const moved = (before: ReturnType<typeof createRasterMeshLattice>, after: ReturnType<typeof createRasterMeshLattice>) =>
    after.nodes
      .map((node, index) => ({ node, index }))
      .filter(({ node, index }) => node.x !== before.nodes[index]!.x || node.y !== before.nodes[index]!.y)
      .map(({ node }) => `${node.row},${node.col}`);

  it("연동이 없으면 잡은 점만 움직인다", () => {
    const lattice = createRasterMeshLattice(100, 80, 4, 4);
    const next = moveRasterMeshNode(lattice, 1, 2, 70, 30, {});
    expect(moved(lattice, next)).toEqual(["1,2"]);
    expect(moveRasterMeshNode(lattice, 1, 2, 70, 30)).toEqual(next);
  });

  it("세로 연동은 같은 세로줄 전체를 잡은 점과 같은 만큼 옮긴다", () => {
    const lattice = createRasterMeshLattice(100, 80, 4, 4);
    const target = getRasterMeshNode(lattice, 1, 2)!;
    const next = moveRasterMeshNode(lattice, 1, 2, target.x + 7, target.y - 3, { vertical: true });
    expect(moved(lattice, next)).toEqual(["0,2", "1,2", "2,2", "3,2"]);
    for (let row = 0; row < 4; row += 1) {
      const before = getRasterMeshNode(lattice, row, 2)!;
      const after = getRasterMeshNode(next, row, 2)!;
      expect(after.x - before.x).toBeCloseTo(7, 9);
      expect(after.y - before.y).toBeCloseTo(-3, 9);
      // 쉬는 자리(rest)는 그대로라 초기화하면 원래 격자로 돌아간다.
      expect([after.restX, after.restY]).toEqual([before.restX, before.restY]);
    }
    expect(resetRasterMeshLattice(next)).toEqual(lattice);
  });

  it("가로 연동은 같은 가로줄, 둘 다 켜면 세로줄과 가로줄을 함께 옮긴다", () => {
    const lattice = createRasterMeshLattice(100, 80, 3, 4);
    const target = getRasterMeshNode(lattice, 2, 1)!;
    const row = moveRasterMeshNode(lattice, 2, 1, target.x + 5, target.y, { horizontal: true });
    expect(moved(lattice, row)).toEqual(["2,0", "2,1", "2,2", "2,3"]);

    const both = moveRasterMeshNode(lattice, 2, 1, target.x + 5, target.y + 4, { vertical: true, horizontal: true });
    expect(moved(lattice, both)).toEqual(["0,1", "1,1", "2,0", "2,1", "2,2", "2,3"]);
    expect(getRasterMeshNode(both, 2, 1)).toMatchObject({ x: target.x + 5, y: target.y + 4 });
  });

  it("범위 밖 점이나 유한하지 않은 좌표는 연동이 켜져 있어도 격자를 그대로 둔다", () => {
    const lattice = createRasterMeshLattice(100, 80, 4, 4);
    const link = { vertical: true, horizontal: true };
    expect(moveRasterMeshNode(lattice, 4, 0, 10, 10, link)).toBe(lattice);
    expect(moveRasterMeshNode(lattice, 0, -1, 10, 10, link)).toBe(lattice);
    expect(moveRasterMeshNode(lattice, 1, 1, Number.NaN, 10, link)).toBe(lattice);
  });
});
