import { Euler, Matrix4, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { STUDIO_ASSET3D_WEBTOON_PROP_ASSETS } from "../scene-3d/studio-asset3d-character-lab-diorama-catalog";
import { makeGeometry } from "../studio-background-3d-primitives";
import { buildAsset3dPropDetailedPrimitives } from "./studio-bg3d-prop-diorama-builders";
import type { Bg3dPrimitiveItem } from "./studio-bg3d-rea-primitives";
import { detailStudioStreetProp } from "./studio-bg3d-street-props";

const ids = [
  "prop_street_lamp_post", "prop_cherry_blossom_tree", "prop_autumn_ginkgo_tree",
  "prop_hanok_main_gate", "prop_red_torii_gate", "prop_bus_stop_shelter",
  "prop_convenience_snack_shelf", "prop_pojangmacha_cart",
];
const origin = [-2.25, 1.75] as const;
const prefix = "street-set";
const tolerance = 0.001;

function compact(id: string) {
  const entry = STUDIO_ASSET3D_WEBTOON_PROP_ASSETS.find(item => item.id === id);
  if (!entry) throw new Error("소품이 없습니다. " + id);
  return { entry, parts: buildAsset3dPropDetailedPrimitives(entry, origin, prefix) };
}

function measure(part: Bg3dPrimitiveItem) {
  const geometry = makeGeometry(part.shape);
  try {
    const matrix = new Matrix4().makeRotationFromEuler(new Euler(...part.rotation));
    matrix.scale(new Vector3(...part.scale));
    matrix.setPosition(...part.position);
    geometry.applyMatrix4(matrix);
    geometry.computeBoundingBox();
    if (!geometry.boundingBox) throw new Error("경계를 계산하지 못했습니다. " + part.id);
    return { ...part, bounds: geometry.boundingBox.clone() };
  } finally {
    geometry.dispose();
  }
}

function kit(id: string) {
  const { entry, parts: source } = compact(id);
  const parts = detailStudioStreetProp(entry, source, origin, prefix).map(measure);
  const find = (suffix = "") => {
    const full = prefix + "-" + id + (suffix ? "-" + suffix : "");
    const item = parts.find(part => part.id === full);
    if (!item) throw new Error("세부 부품이 없습니다. " + full);
    return item;
  };
  const touches = (a: string, b: string) =>
    find(a).bounds.clone().expandByScalar(tolerance).intersectsBox(find(b).bounds);
  return { parts, find, touches, entry, source };
}

describe("거리 소품의 추가 묘사", () => {
  it.each(ids)("%s의 기본 부품과 그룹을 보존하고 모든 도형이 규격 안에서 지면에 연결된다", id => {
    const { parts, entry, source } = kit(id);
    expect(parts.length).toBeGreaterThanOrEqual(30);
    expect(parts.length).toBeLessThanOrEqual(47);
    expect(new Set(parts.map(part => part.id)).size).toBe(parts.length);
    expect(parts.slice(0, source.length).map(part => part.id)).toEqual(source.map(part => part.id));
    expect(parts.filter(part => part.tags.includes("varco3d-prop"))).toHaveLength(1);
    const [width, depth, height] = entry.footprintMeters;
    for (const part of parts) {
      expect(part.tags).toContain(id);
      expect(part.componentRef?.id).toBe("varco3d-prop:" + id);
      const { min, max } = part.bounds;
      expect(min.x, part.id).toBeGreaterThanOrEqual(origin[0] - width / 2 - tolerance);
      expect(max.x, part.id).toBeLessThanOrEqual(origin[0] + width / 2 + tolerance);
      expect(min.z, part.id).toBeGreaterThanOrEqual(origin[1] - depth / 2 - tolerance);
      expect(max.z, part.id).toBeLessThanOrEqual(origin[1] + depth / 2 + tolerance);
      expect(min.y, part.id).toBeGreaterThanOrEqual(-tolerance);
      expect(max.y, part.id).toBeLessThanOrEqual(height + tolerance);
    }
    const joined = new Set(parts.filter(part => Math.abs(part.bounds.min.y) <= tolerance));
    expect(joined.size).toBeGreaterThan(0);
    for (const part of joined) {
      const around = part.bounds.clone().expandByScalar(tolerance);
      for (const other of parts) if (around.intersectsBox(other.bounds)) joined.add(other);
    }
    expect(parts.filter(part => !joined.has(part)).map(part => part.id)).toEqual([]);
  });

  it("대상이 아닌 소품과 다른 배치의 배열은 그대로 돌려주고 기본판을 바꾸지 않는다", () => {
    const desk = compact("prop_dual_monitor_office_desk");
    expect(detailStudioStreetProp(desk.entry, desk.parts, origin, prefix)).toBe(desk.parts);
    const lamp = compact("prop_street_lamp_post");
    const before = JSON.stringify(lamp.parts);
    expect(detailStudioStreetProp(lamp.entry, lamp.parts, origin, "elsewhere")).toBe(lamp.parts);
    const rich = detailStudioStreetProp(lamp.entry, lamp.parts, origin, prefix);
    expect(detailStudioStreetProp(lamp.entry, rich, origin, prefix)).toEqual(rich);
    expect(JSON.stringify(lamp.parts)).toBe(before);
  });

  it("가로등의 곡선 장대가 기둥부터 둥근 전등까지 연결된다", () => {
    const { find, touches } = kit("prop_street_lamp_post");
    const links = ["", "arch-arm", ...Array.from({ length: 6 }, (_, i) => "arch-link-" + (i + 1)),
      "lantern-link", "lantern-cap", "lantern-brim", "lantern-globe", "lantern-base", "finial"];
    for (const [i, link] of links.entries()) {
      const next = links[i + 1];
      if (next) expect(touches(link, next), link + " → " + next).toBe(true);
    }
    expect(find("arch-link-3").bounds.max.y).toBeGreaterThan(find().bounds.max.y + 0.2);
    expect(find("lantern-globe").shape).toBe("sphere");
  });

  it("벚꽃은 옆으로 넓게, 은행잎은 높게 퍼지고 양쪽 모두 앞뒤로 가지가 뻗는다", () => {
    const spring = kit("prop_cherry_blossom_tree");
    const autumn = kit("prop_autumn_ginkgo_tree");
    expect(spring.find("crown-left").bounds.min.x).toBeLessThan(autumn.find("canopy-side-l").bounds.min.x);
    expect(spring.find("crown-top").bounds.max.y).toBeLessThan(autumn.find("canopy-upper").bounds.max.y);
    for (const tree of [spring, autumn]) {
      for (let i = 0; i < 4; i++) expect(tree.touches("branch-" + i, "twig-" + i)).toBe(true);
      expect(tree.find("twig-2").bounds.max.z).toBeGreaterThan(origin[1] + 0.8);
      expect(tree.find("twig-3").bounds.min.z).toBeLessThan(origin[1] - 0.8);
      expect(tree.parts.filter(item => item.id.includes("-foliage-"))).toHaveLength(12);
    }
  });

  it("한옥의 귀처마와 기와 골은 용마루에서 처마로 이어지고 도리이 금줄 양끝이 묶인다", () => {
    const gate = kit("prop_hanok_main_gate");
    for (const side of ["front", "rear"]) {
      expect(gate.touches("roof-" + side, "giwa-ridge")).toBe(true);
      expect(gate.touches("roof-" + side, "eave-" + side)).toBe(true);
      for (const end of ["l", "r"]) {
        const edge = gate.find("eave-tip-" + side + "-" + end);
        expect(edge.bounds.max.y).toBeGreaterThan(gate.find("eave-" + side).bounds.max.y);
      }
    }
    for (let i = 0; i < 9; i++) expect(gate.touches("round-tile-" + i, "roof-front")).toBe(true);
    const shrine = kit("prop_red_torii_gate");
    expect(shrine.touches("rope-knot-l", "rope-0")).toBe(true);
    expect(shrine.touches("rope-knot-r", "rope-7")).toBe(true);
    expect(shrine.find("rope-3").bounds.min.y).toBeLessThan(shrine.find("rope-0").bounds.min.y - 0.1);
  });

  it("정류장 노선표가 유리 앞에 있고 매대의 다섯 음료와 과자는 선반에 선다", () => {
    const shelter = kit("prop_bus_stop_shelter");
    expect(shelter.parts.filter(item => item.id.includes("-back-glass"))).toHaveLength(3);
    expect(shelter.find("line-map").bounds.min.z).toBeGreaterThan(shelter.find("back-glass-r").bounds.max.z);
    for (let i = 0; i < 5; i++) expect(shelter.touches("stop-" + i, "route-path")).toBe(true);
    const shelf = kit("prop_convenience_snack_shelf");
    for (let i = 0; i < 5; i++) {
      const soda = i ? "soda-" + i : "drinks-row";
      const bag = i === 0 ? "snacks-row-a" : i === 4 ? "snacks-row-b" : "bag-" + i;
      expect(shelf.touches(soda, "tier-3")).toBe(true);
      expect(shelf.touches(bag, "tier-2")).toBe(true);
    }
  });

  it("포장마차 양쪽 등은 천막에 매달리고 조리대에 냄비와 철판이 올라간다", () => {
    const cart = kit("prop_pojangmacha_cart");
    for (const side of ["l", "r"]) {
      expect(cart.touches("tent-canopy", "cord-" + side)).toBe(true);
      expect(cart.touches("cord-" + side, "lantern-" + side)).toBe(true);
    }
    for (const item of ["broth-pot", "tteok-pan"]) expect(cart.touches(item, "cooking-bar")).toBe(true);
    expect(cart.parts.filter(p => p.id.includes("-wheel-"))).toHaveLength(4);
  });
});
