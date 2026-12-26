import { Euler, Matrix4, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { STUDIO_ASSET3D_WEBTOON_PROP_ASSETS } from "../scene-3d/studio-asset3d-character-lab-diorama-catalog";
import { makeGeometry } from "../studio-background-3d-primitives";
import { detailStudioInteriorProp } from "./studio-bg3d-interior-props";
import { buildAsset3dPropDetailedPrimitives } from "./studio-bg3d-prop-diorama-builders";
import type { Bg3dPrimitiveItem } from "./studio-bg3d-rea-primitives";

const ids = [
  "prop_school_desk_chair", "prop_school_steel_lockers", "prop_wooden_park_bench", "prop_apartment_keypad_door",
  "prop_cafe_table_set", "prop_teal_fabric_sofa", "prop_wooden_single_bed", "prop_dual_monitor_office_desk",
];
const origin = [-1.75, 2.625] as const;
const prefix = "room";
const tolerance = 0.001;

function compact(id: string) {
  const prop = STUDIO_ASSET3D_WEBTOON_PROP_ASSETS.find(item => item.id === id);
  if (!prop) throw new Error("소품을 찾을 수 없습니다. " + id);
  return { prop, source: buildAsset3dPropDetailedPrimitives(prop, origin, prefix) };
}

function measure(item: Bg3dPrimitiveItem) {
  const shape = makeGeometry(item.shape);
  try {
    const matrix = new Matrix4().makeRotationFromEuler(new Euler(...item.rotation));
    matrix.scale(new Vector3(...item.scale)).setPosition(...item.position);
    shape.applyMatrix4(matrix);
    shape.computeBoundingBox();
    if (!shape.boundingBox) throw new Error("도형의 경계를 측정할 수 없습니다. " + item.id);
    return { ...item, bounds: shape.boundingBox.clone() };
  } finally {
    shape.dispose();
  }
}

function assembly(id: string) {
  const { prop, source } = compact(id);
  const parts = detailStudioInteriorProp(prop, source, origin, prefix).map(measure);
  function find(suffix = "") {
    const key = prefix + "-" + id + (suffix ? "-" + suffix : "");
    const item = parts.find(part => part.id === key);
    if (!item) throw new Error("부품을 찾을 수 없습니다. " + key);
    return item;
  }
  function touches(a: string, b: string) {
    expect(find(a).bounds.clone().expandByScalar(tolerance).intersectsBox(find(b).bounds), a + " ↔ " + b).toBe(true);
  }
  return { prop, parts, source, find, touches };
}

describe("생활 소품의 가구와 소지품 묘사", () => {
  it.each(ids)("%s의 부품이 원래 크기 안에서 바닥에 이어지고 기존 선택과 태그를 유지한다", id => {
    const { prop, source, parts } = assembly(id);
    expect(parts.length).toBeGreaterThanOrEqual(34);
    expect(parts.length).toBeLessThanOrEqual(42);
    expect(new Set(parts.map(p => p.id)).size).toBe(parts.length);
    expect(parts.slice(0, source.length).map(p => [p.id, p.tags])).toEqual(source.map(p => [p.id, p.tags]));
    expect(parts.filter(p => p.tags.includes("varco3d-prop"))).toHaveLength(1);
    const [width, depth, height] = prop.footprintMeters;
    for (const item of parts) {
      expect(item.tags).toContain(prop.id);
      expect(item.componentRef).toEqual(source[0]?.componentRef);
      const { min, max } = item.bounds;
      expect(min.x, item.id).toBeGreaterThanOrEqual(origin[0] - width / 2 - tolerance);
      expect(max.x, item.id).toBeLessThanOrEqual(origin[0] + width / 2 + tolerance);
      expect(min.z, item.id).toBeGreaterThanOrEqual(origin[1] - depth / 2 - tolerance);
      expect(max.z, item.id).toBeLessThanOrEqual(origin[1] + depth / 2 + tolerance);
      expect(min.y, item.id).toBeGreaterThanOrEqual(-tolerance);
      // 카페의 표기 높이는 상판까지다. 컵과 다과만 그 위에 올린다.
      const extra = id === "prop_cafe_table_set" && item.id.includes("-coffee-") ? 0.08 : 0;
      expect(max.y, item.id).toBeLessThanOrEqual(height + extra + tolerance);
    }
    const connected = new Set(parts.filter(p => Math.abs(p.bounds.min.y) <= tolerance));
    expect(connected.size).toBeGreaterThan(0);
    for (const part of connected) {
      const bounds = part.bounds.clone().expandByScalar(tolerance);
      for (const other of parts) if (bounds.intersectsBox(other.bounds)) connected.add(other);
    }
    expect(parts.filter(p => !connected.has(p)).map(p => p.id)).toEqual([]);
  });

  it.each(ids)("%s의 몰딩과 마감판은 같은 방향의 면이 겹쳐 깜박이지 않는다", id => {
    const boxes = assembly(id).parts.filter(p => p.shape === "box" && p.rotation.every(angle => angle === 0));
    for (const [index, a] of boxes.entries()) {
      for (const b of boxes.slice(index + 1)) {
        const overlap = a.bounds.clone().intersect(b.bounds).getSize(new Vector3());
        // 맞대어 조립한 접합면은 깊이가 없다. 안쪽으로 파고든 같은 면만 걸러낸다.
        if (Math.min(overlap.x, overlap.y, overlap.z) < 0.0001) continue;
        for (const axis of ["x", "y", "z"] as const) {
          for (const face of ["min", "max"] as const) {
            const gap = Math.abs(a.bounds[face][axis] - b.bounds[face][axis]);
            expect(gap, `${a.id} · ${b.id} / ${axis} ${face}`).toBeGreaterThan(0.0001);
          }
        }
      }
    }
  });

  it("지원하지 않는 소품과 다른 배치의 부품은 그대로 두고, 여러 번 불러도 장식을 중복하지 않는다", () => {
    const other = compact("prop_street_lamp_post");
    expect(detailStudioInteriorProp(other.prop, other.source, origin, prefix)).toBe(other.source);
    for (const id of ids) {
      const { source, prop } = compact(id);
      const before = JSON.stringify(source);
      expect(detailStudioInteriorProp(prop, source, origin, "outside")).toBe(source);
      const first = detailStudioInteriorProp(prop, source, origin, prefix);
      expect(detailStudioInteriorProp(prop, first, origin, prefix)).toEqual(first);
      expect(JSON.stringify(source)).toEqual(before);
    }
  });

  it("감춘 가구가 다시 보이거나 장식을 통해 잠금이 풀리지 않는다", () => {
    const { prop, source } = compact("prop_teal_fabric_sofa");
    const hidden = source.map(item => ({ ...item, visible: false, locked: true }));
    const enriched = detailStudioInteriorProp(prop, hidden, origin, prefix);
    expect(enriched.length).toBeGreaterThan(hidden.length);
    expect(enriched.every(item => !item.visible && item.locked)).toBe(true);
  });

  it("학교 가방이 책상 걸쇠에 매달리고 의자와 맞닿지 않는다", () => {
    const { find, touches } = assembly("prop_school_desk_chair");
    touches("bag-strap", "bag-hook");
    touches("bag", "bag-strap");
    expect(find("bag").bounds.min.x).toBeGreaterThan(find("chair-seat").bounds.max.x);
    expect(find("book-bottom").bounds.min.y).toBeCloseTo(find().bounds.max.y, 4);
    expect(find("textbook").rotation).toEqual(find("book-cover").rotation);
  });

  it("사물함 표찰이 문마다 구분되고 잠금장치가 문 앞을 향한다", () => {
    const { parts, find } = assembly("prop_school_steel_lockers");
    for (const col of [1, 2, 3]) {
      expect(parts.filter(p => p.id.includes("-mark-" + col + "-"))).toHaveLength(col);
      expect(find("keyhole-" + col).bounds.max.z).toBeGreaterThan(find("door-" + col).bounds.max.z);
    }
  });

  it("벤치 판재의 틈을 남기면서 좌판 네 장이 양쪽 받침에 걸린다", () => {
    const { find, touches } = assembly("prop_wooden_park_bench");
    let previous: string | undefined;
    for (const suffix of ["", "seat-1", "seat-2", "seat-3"]) {
      touches(suffix, "saddle-l");
      touches(suffix, "saddle-r");
      if (previous !== undefined) expect(find(suffix).bounds.min.z - find(previous).bounds.max.z).toBeGreaterThan(0.01);
      previous = suffix;
    }
    expect(find("backrest").position[2]).toBeLessThan(find("back-rail").position[2]);
  });

  it("현관문 키패드는 손잡이 위에 가로 3개, 세로 4개로 배치한다", () => {
    const { parts, find, touches } = assembly("prop_apartment_keypad_door");
    const keys = parts.filter(p => p.id.includes("-key-"));
    expect(keys).toHaveLength(12);
    expect(new Set(keys.map(key => key.position[0])).size).toBe(3);
    expect(new Set(keys.map(key => key.position[1])).size).toBe(4);
    for (const key of keys) expect(key.bounds.min.y).toBeGreaterThan(find("lever-handle").bounds.max.y);
    touches("handle-pivot", "lever-handle");
    touches("number-ring", "unit-plate");
  });

  it("카페 좌판이 상판 아래에 있고 두 잔 모두 받침 위에 선다", () => {
    const { find, touches } = assembly("prop_cafe_table_set");
    for (const side of ["l", "r"]) {
      const cup = side === "l" ? "coffee-cups" : "coffee-cup-r";
      const plate = find("coffee-saucer-" + side);
      expect(plate.bounds.min.y).toBeCloseTo(find().bounds.max.y, 4);
      expect(find(cup).bounds.min.y).toBeCloseTo(plate.bounds.max.y, 4);
      expect(find(`chair-${side}-pad`).bounds.max.y).toBeLessThan(find().bounds.min.y - 0.2);
      touches(cup, "coffee-handle-" + side);
    }
  });

  it("소파의 세 자리마다 곡면 등받이와 솔기를 두고 가운데 자리는 비워 둔다", () => {
    const { find, touches } = assembly("prop_teal_fabric_sofa");
    for (const index of [1, 2, 3]) {
      expect(find("pad-top-" + index).shape).toBe("capsule");
      touches("seam-" + index, "seat-roll-" + index);
      touches("pad-" + index, "backrest");
    }
    for (const side of ["l", "r"]) {
      touches("pillow-" + side, side === "l" ? "cushion-1" : "cushion-3");
      expect(find("pillow-" + side).bounds.intersectsBox(find("cushion-2").bounds)).toBe(false);
    }
  });

  it("침대의 베개가 머리판 쪽에 놓이고 양옆으로 이불 끝이 내려온다", () => {
    const { find, touches } = assembly("prop_wooden_single_bed");
    expect(find("headboard").bounds.max.z).toBeLessThan(find("pillow").bounds.min.z);
    expect(find("pillow").bounds.max.z).toBeLessThan(find("duvet").bounds.min.z);
    touches("pillow", "mattress");
    touches("duvet", "mattress");
    for (const side of ["l", "r"]) {
      touches("duvet", "duvet-edge-" + side);
      expect(find("duvet-edge-" + side).bounds.min.y).toBeLessThan(find("mattress").bounds.max.y);
    }
  });

  it("모니터 각도에 맞춰 두 화면에 그림이 붙고 입력 장치는 각각 책상에 닿는다", () => {
    const { find, touches } = assembly("prop_dual_monitor_office_desk");
    for (const [side, art] of [["l", "sky"], ["r", "paper"]]) {
      const screen = find("display-" + side);
      const panel = find("screen-" + art);
      const offset = new Vector3(...panel.position).sub(new Vector3(...screen.position));
      offset.applyAxisAngle(new Vector3(0, 1, 0), -screen.rotation[1]);
      expect(panel.rotation).toEqual(screen.rotation);
      expect(Math.abs(offset.z - (panel.scale[2] + screen.scale[2]) / 2)).toBeLessThan(tolerance);
      expect(Math.abs(offset.x) + panel.scale[0] / 2).toBeLessThan(screen.scale[0] / 2);
    }
    touches("keyboard", "");
    touches("mat", "");
    touches("mat", "mouse");
    expect(find("mouse").bounds.min.x).toBeGreaterThan(find("keyboard").bounds.max.x);
  });
});
