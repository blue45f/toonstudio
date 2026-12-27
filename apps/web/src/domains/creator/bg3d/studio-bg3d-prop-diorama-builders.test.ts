import { Euler, Matrix4, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { DEFAULT_STUDIO_BG3D_RAW_DOCUMENT } from "../contracts/studio-bg3d-scene-document-defaults";
import { STUDIO_ASSET3D_WEBTOON_PROP_ASSETS } from "../scene-3d/studio-asset3d-character-lab-diorama-catalog";
import { makeGeometry } from "../studio-background-3d-primitives";
import { buildAsset3dPropDetailedPrimitives } from "./studio-bg3d-prop-diorama-builders";
import type { Bg3dPrimitiveItem } from "./studio-bg3d-rea-primitives";

// 위치와 배율이 각각 1mm 단위로 반올림된다. 원점 밖에서도 실제 메시의 회전·치수를 검사한다.
const tolerance = 0.001;
const origin = [1.5, -0.8] as const;

function measure(item: Bg3dPrimitiveItem) {
  const geometry = makeGeometry(item.shape);
  try {
    const matrix = new Matrix4().makeRotationFromEuler(new Euler(...item.rotation));
    matrix.scale(new Vector3(...item.scale));
    matrix.setPosition(...item.position);
    geometry.applyMatrix4(matrix);
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    if (!bounds) throw new Error(`도형의 경계를 측정할 수 없습니다. ${item.id}`);
    const triangles = (geometry.index ?? geometry.getAttribute("position")).count / 3;
    return { ...item, bounds, triangles };
  } finally {
    geometry.dispose();
  }
}

type MeasuredPart = ReturnType<typeof measure>;

function assembly(id: string) {
  const entry = STUDIO_ASSET3D_WEBTOON_PROP_ASSETS.find((prop) => prop.id === id);
  if (!entry) throw new Error(`소품 누락 ${id}`);
  const parts = buildAsset3dPropDetailedPrimitives(entry, origin, "set").map(measure);
  const find = (suffix = "") => {
    const part = parts.find((p) => p.id === `set-${id}${suffix ? "-" + suffix : ""}`);
    if (!part) throw new Error(`${id} 부품 누락 ${suffix}`);
    return part;
  };
  return { parts, find };
}

function expectStacked(top: MeasuredPart, bottom: MeasuredPart) {
  expect(top.bounds.min.y, top.id).toBeCloseTo(bottom.bounds.max.y, 4);
  expect(top.bounds.clone().expandByScalar(tolerance).intersectsBox(bottom.bounds), top.id).toBe(true);
}

describe("실제 배경 도형으로 조립한 소품", () => {
  it.each(STUDIO_ASSET3D_WEBTOON_PROP_ASSETS)("$id 부품이 바닥과 연결되고 지정 범위 안에 놓인다", (entry) => {
    const { parts } = assembly(entry.id);
    expect(new Set(parts.map((p) => p.id)).size).toBe(parts.length);
    expect(parts.length).toBeLessThanOrEqual(20);
    const [width, depth, height] = entry.footprintMeters;
    const resting = parts.filter((p) => Math.abs(p.bounds.min.y) <= tolerance);
    expect(resting.length).toBeGreaterThan(0);
    // 경계 상자가 바닥과 직접 또는 다른 부품을 통해 이어져야 한다. 원형 접합부는 아래에서 따로 검사한다.
    const joined = new Set(resting);
    for (const lower of joined) {
      const contact = lower.bounds.clone().expandByScalar(tolerance);
      for (const p of parts) if (!joined.has(p) && contact.intersectsBox(p.bounds)) joined.add(p);
    }
    expect(parts.filter((p) => !joined.has(p)).map((p) => p.id)).toEqual([]);
    for (const { bounds, id } of parts) {
      expect(bounds.min.y, id).toBeGreaterThanOrEqual(-tolerance);
      // 카페 테이블 규격은 상판 높이이며, 커피는 상판 위에 놓인다.
      const extra = entry.id === "prop_cafe_table_set" && id.includes("-coffee-") ? 0.08 : 0;
      expect(bounds.max.y, id).toBeLessThanOrEqual(height + extra + tolerance);
      expect(bounds.min.x, id).toBeGreaterThanOrEqual(origin[0] - width / 2 - tolerance);
      expect(bounds.max.x, id).toBeLessThanOrEqual(origin[0] + width / 2 + tolerance);
      expect(bounds.min.z, id).toBeGreaterThanOrEqual(origin[1] - depth / 2 - tolerance);
      expect(bounds.max.z, id).toBeLessThanOrEqual(origin[1] + depth / 2 + tolerance);
    }
  });

  it("소품을 종류별로 하나씩 모아도 기본 장면의 노드·삼각형 한도 안에 든다", () => {
    const budget = DEFAULT_STUDIO_BG3D_RAW_DOCUMENT.budgets.complexity;
    const parts = STUDIO_ASSET3D_WEBTOON_PROP_ASSETS.flatMap(({ id }) => assembly(id).parts);
    expect(parts.length).toBeLessThanOrEqual(budget.maxNodes);
    expect(parts.reduce((total, p) => total + p.triangles, 0)).toBeLessThanOrEqual(budget.maxTriangles);
  });

  it("카페의 지름 78cm 상판·기둥·받침이 이어지고 두 좌판에 각각 네 다리와 등받이가 붙는다", () => {
    const { find, parts } = assembly("prop_cafe_table_set");
    const table = find();
    const size = table.bounds.getSize(new Vector3());
    expect(size.x).toBeCloseTo(0.78, 4);
    expect(size.z).toBeCloseTo(0.78, 4);
    expectStacked(table, find("table-bracket"));
    expectStacked(find("table-bracket"), find("table-post"));
    expectStacked(find("table-post"), find("table-disc"));
    expect(find("table-disc").bounds.min.y).toBeCloseTo(0, 4);
    expectStacked(find("coffee-cups"), table);
    expectStacked(find("coffee-cup-r"), table);
    for (const side of ["l", "r"]) {
      const seat = find(`chair-${side}-seat`);
      const back = find(`chair-${side}-back`);
      const radius = seat.bounds.getSize(new Vector3()).x / 2;
      expect(radius).toBeCloseTo(0.195, 4);
      const legs = parts.filter((p) => p.id.includes(`-chair-${side}-leg-`));
      expect(legs).toHaveLength(4);
      for (const leg of legs) {
        expect(leg.bounds.min.y).toBeCloseTo(0, 4);
        expect(leg.bounds.max.y).toBeGreaterThanOrEqual(seat.bounds.min.y - tolerance);
        // 16각형 좌판의 내접원 안에 각 다리의 가장 먼 모서리까지 들어와야 한다.
        const dx = Math.abs(leg.position[0] - seat.position[0]) + leg.scale[0] / 2;
        const dz = Math.abs(leg.position[2] - seat.position[2]) + leg.scale[2] / 2;
        expect(Math.hypot(dx, dz)).toBeLessThan(radius * Math.cos(Math.PI / 16));
        if (leg.id.includes("-back-")) {
          expect(leg.bounds.clone().expandByScalar(tolerance).intersectsBox(back.bounds)).toBe(true);
        } else {
          expectStacked(seat, leg);
        }
      }
    }
  });

  it("소파의 다리·쿠션과 침대의 머리판·발판이 각각 바닥과 좌면을 지지한다", () => {
    const sofa = assembly("prop_teal_fabric_sofa").find;
    for (const id of ["leg-fl", "leg-fr", "leg-bl", "leg-br"]) {
      expect(sofa(id).bounds.min.y).toBeCloseTo(0, 4);
      expectStacked(sofa(), sofa(id));
    }
    for (const i of [1, 2, 3]) {
      const cushion = sofa(`cushion-${i}`);
      expectStacked(cushion, sofa());
      if (i > 1) expect(cushion.bounds.min.x).toBeGreaterThan(sofa(`cushion-${i - 1}`).bounds.max.x);
    }
    const bed = assembly("prop_wooden_single_bed").find;
    for (const id of ["headboard", "footboard"]) {
      expect(bed(id).bounds.min.y).toBeCloseTo(0, 4);
      expect(bed(id).bounds.clone().expandByScalar(tolerance).intersectsBox(bed().bounds)).toBe(true);
    }
    expectStacked(bed("mattress"), bed());
    expectStacked(bed("duvet"), bed("mattress"));
    expectStacked(bed("pillow"), bed("mattress"));
  });

  it("듀얼 모니터가 받침 위에서 안쪽을 향하고 의자 등받이는 상판을 뚫지 않는다", () => {
    const { find } = assembly("prop_dual_monitor_office_desk");
    for (const side of ["l", "r"]) {
      const monitor = find(`monitor-${side}`);
      const screen = find(`display-${side}`);
      const base = find(`monitor-base-${side}`);
      const post = find(`monitor-post-${side}`);
      expectStacked(find(), find(`leg-${side}`));
      expectStacked(base, find());
      expectStacked(post, base);
      expectStacked(monitor, post);
      expect(screen.rotation).toEqual(monitor.rotation);
      expect(Math.sign(screen.rotation[1])).toBe(side === "l" ? 1 : -1);
      const offset = new Vector3(...screen.position).sub(new Vector3(...monitor.position));
      offset.applyAxisAngle(new Vector3(0, 1, 0), -monitor.rotation[1]);
      expect(Math.abs(offset.x)).toBeLessThan(tolerance);
      expect(Math.abs(offset.z - (monitor.scale[2] + screen.scale[2]) / 2)).toBeLessThan(tolerance);
    }
    expectStacked(find("keyboard"), find());
    expectStacked(find("chair-post"), find("chair-foot"));
    expectStacked(find("task-chair"), find("chair-post"));
    expectStacked(find("chair-back"), find("task-chair"));
    expect(find("chair-back").bounds.min.z).toBeGreaterThan(find().bounds.max.z);
  });

  it("한옥 지붕은 앞뒤 처마로 낮아지고 두 기둥이 문턱부터 인방까지 이어진다", () => {
    const { find } = assembly("prop_hanok_main_gate");
    for (const side of ["l", "r"]) {
      expectStacked(find(), find(`pillar-${side}`));
      expectStacked(find(`pillar-${side}`), find("stone-threshold"));
    }
    for (const side of ["front", "rear"]) {
      const roof = find(`roof-${side}`);
      expect(Math.sign(roof.rotation[0])).toBe(side === "front" ? 1 : -1);
      expect(roof.bounds.intersectsBox(find("giwa-ridge").bounds)).toBe(true);
      expect(roof.bounds.intersectsBox(find(`eave-${side}`).bounds)).toBe(true);
    }
  });

  it.each([
    ["prop_commuter_bicycle", 2], ["prop_delivery_scooter", 2], ["prop_city_bus", 4],
    ["prop_yellow_sedan_taxi", 4], ["prop_white_hatchback_car", 4], ["prop_pojangmacha_cart", 4],
  ] as const)("%s 바퀴는 회전한 실제 타이어 끝으로 바닥에 닿는다", (id, count) => {
    const { parts } = assembly(id);
    const tires = parts.filter((p) => p.id.includes("-wheel-"));
    expect(tires).toHaveLength(count);
    for (const tire of tires) {
      const size = tire.bounds.getSize(new Vector3());
      expect(tire.bounds.min.y).toBeCloseTo(0, 4);
      expect(size.x).toBeCloseTo(size.y, 4);
      expect(size.z).toBeLessThan(size.y / 2);
    }
  });
});
