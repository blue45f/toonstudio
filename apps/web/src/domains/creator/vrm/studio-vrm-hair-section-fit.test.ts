import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { mergeStudioVrmAuthoredHairGeometry, studioVrmHairShapeKey, type StudioVrmHairColorLayer } from "./studio-vrm-authored-hair-geometry";
import {
  applyAvatarForgeHairStyleRecipe, AVATAR_FORGE_HAIR_STYLE_OPTIONS, buildAvatarForgeHairParts,
  createAvatarForgeState, sanitizeAvatarForgeState, type AvatarForgeHairParams, type AvatarForgeHairStyle,
} from "./studio-vrm-avatar-forge";
import { expandAvatarForgeHairPartsForRender, fitAvatarForgeHairParts } from "./studio-vrm-avatar-forge-hair-object";
import { HAIR_SECTIONS, hairSectionAdjustments, mergeAvatarForgeHair } from "./studio-vrm-hair-sections";
import { buildStudioVrmHairGeometryIdentity } from "./studio-vrm-hair-transition";
import type { StudioVrmHeadFit } from "./studio-vrm-head-fit";

const state = createAvatarForgeState();
const recipe = (style: AvatarForgeHairStyle) => applyAvatarForgeHairStyleRecipe(state, style).hair;
const hair: AvatarForgeHairParams = {
  ...recipe("bob"), frontPart: "front-see-through", sidePart: "side-wave", backPart: "back-bob",
};
const head: StudioVrmHeadFit = {
  source: "mesh", center: [0, 0.09, 0], radiusX: 0.1, radiusY: 0.13, radiusZ: 0.115,
  frontSign: 1, eyeCenter: [0, 0.06, 0.08], faceFront: 0.1,
};
const render = (h: AvatarForgeHairParams) => buildAvatarForgeHairParts(h, expandAvatarForgeHairPartsForRender);
const fit = (h: AvatarForgeHairParams) => fitAvatarForgeHairParts(render(h), head);
const factors = ["frontStrandWidth", "sideStrandWidth", "backStrandWidth", "sideLength", "backLength"] as const;

function positions(parts: ReturnType<typeof fit>) {
  const layers: StudioVrmHairColorLayer[] = [];
  const mesh = mergeStudioVrmAuthoredHairGeometry(parts, undefined, layers);
  if (!mesh) throw new Error("헤어 정점 누락");
  const array = mesh.getAttribute("position").array;
  mesh.dispose();
  return { array, layers };
}

describe("부위별 가닥 조절", () => {
  it("정수 배율만 보존하고 중립으로 돌리면 파츠·캐시 키까지 원상 복귀한다", () => {
    const adjusted = sanitizeAvatarForgeState({ ...state, hair: {
      ...hair, frontStrandWidth: 119.7, sideStrandWidth: 100.2, backStrandWidth: "90", sideLength: -1, backLength: Infinity,
    } }).hair;
    expect(adjusted).toEqual({ ...hair, frontStrandWidth: 120, sideLength: 80 });
    for (const key of factors) {
      const changed = mergeAvatarForgeHair(hair, { [key]: 150 });
      expect(changed[key]).toBe(120);
      expect(buildStudioVrmHairGeometryIdentity(changed)).not.toBe(buildStudioVrmHairGeometryIdentity(hair));
      const reset = mergeAvatarForgeHair(changed, { [key]: 100 });
      expect(reset).toStrictEqual(hair);
      expect(render(reset)).toStrictEqual(render(hair));
      expect(buildStudioVrmHairGeometryIdentity(reset)).toBe(buildStudioVrmHairGeometryIdentity(hair));
    }
  });

  it("부위 커트를 바꾸면 그 부분의 배율만, 전체 스타일을 바꾸면 모든 부위 배율을 지운다", () => {
    const custom = { ...hair, sideTint: "#886633", frontStrandWidth: 117, sideStrandWidth: 89, sideLength: 84, backLength: 109, backStrandWidth: 97 };
    const side = mergeAvatarForgeHair(custom, { sidePart: "side-tucked" });
    expect(side).toMatchObject({ sideTint: custom.sideTint, frontStrandWidth: 117, backLength: 109, backStrandWidth: 97, fringe: hair.fringe });
    expect(side).not.toHaveProperty("sideLength");
    expect(side).not.toHaveProperty("sideStrandWidth");
    expect(mergeAvatarForgeHair(custom, { bangStyle: "split" })).not.toHaveProperty("frontStrandWidth");
    expect(mergeAvatarForgeHair(custom, { backPart: undefined })).not.toHaveProperty("backLength");
    const style = applyAvatarForgeHairStyleRecipe({ ...state, hair: custom }, "long");
    for (const key of factors) expect(style.hair).not.toHaveProperty(key);
  });

  it("기본 헤어와 각 커트에서 실제 형상이 달라지는 조절기만 제공한다", () => {
    const cuts = AVATAR_FORGE_HAIR_STYLE_OPTIONS.map(({ id }) => recipe(id));
    for (const { id, options } of HAIR_SECTIONS) {
      for (const option of options) cuts.push({ ...hair, [`${id}Part`]: option.id });
    }
    cuts.push({ ...recipe("ponytail"), bangStyle: "none" });
    for (const cut of cuts) {
      const key = studioVrmHairShapeKey(render(cut));
      for (const { id } of HAIR_SECTIONS) {
        const controls = hairSectionAdjustments(cut, id);
        const changesShape = (field: string) => studioVrmHairShapeKey(render({ ...cut, [field]: 120 })) !== key;
        expect(controls, cut.style + " " + id).toEqual({
          width: changesShape(id + "StrandWidth"),
          length: id !== "front" && changesShape(id + "Length"),
        });
      }
    }
  });

  it("단발과 웨이브를 조합해도 선택한 부위의 정점만 바뀌고 내보내기 파츠도 반영한다", () => {
    const base = positions(fit(hair));
    for (const key of factors) {
      const role = key.startsWith("front") ? "bang" : key.startsWith("side") ? "side" : "back";
      const changed = { ...hair, [key]: 80 };
      const next = fit(changed);
      const { array, layers } = positions(next);
      expect(array.length).toBe(base.array.length);
      expect(layers.map(l => l.offset)).toEqual(base.layers.map(l => l.offset));
      const affected = new Set<string>();
      layers.forEach(({ offset, source }, index) => {
        const end = (layers[index + 1]?.offset ?? array.length / 3) * 3;
        for (let i = offset * 3; i < end; i++) {
          if (array[i] === base.array[i]) continue;
          const part = next[source]?.part;
          if (!part) throw new Error("정점에 대응하는 가닥 누락");
          affected.add(part.role);
          break;
        }
      });
      expect([...affected], key).toEqual([role]);
      expect(studioVrmHairShapeKey(buildAvatarForgeHairParts(changed))).not.toBe(studioVrmHairShapeKey(buildAvatarForgeHairParts(hair)));
    }
  });

  it("짧은 커트와 양갈래는 두피의 시작점을 그대로 두고 끝만 내려온다", () => {
    for (const cut of [recipe("comma"), recipe("twintail"), { ...recipe("pixie"), backPart: "back-short" as const }]) {
      const get = (backLength: number) => fit({ ...cut, backLength }).find(({ part }) => part.role === "tail" || part.role === "back")?.spine;
      const a = get(80), b = get(120);
      const rootA = a?.points[0], rootB = b?.points[0];
      const tipA = a?.points.at(-1), tipB = b?.points.at(-1);
      if (!rootA || !rootB || !tipA || !tipB) throw new Error(cut.style);
      expect(rootA.distanceTo(rootB)).toBeLessThan(1e-7);
      expect(tipA.y - tipB.y).toBeGreaterThan(0.005);
    }
  });

  it("로우 번은 옆머리를 늘려도 매듭에 모이는 갈래는 고정하고 볼 앞의 가닥만 내린다", () => {
    const bun: AvatarForgeHairParams = { ...recipe("bun"), sidePart: "side-tucked", backPart: "back-low-bun" };
    const base = render(bun);
    const longer = render({ ...bun, sideLength: 120 });
    const fixed = (parts: typeof base) => parts.filter(part => !part.id.startsWith("cheek-wisp-"));
    expect(fixed(longer)).toStrictEqual(fixed(base));
    const cheek = (parts: typeof base) => parts.find(part => part.id === "cheek-wisp-left")?.shortLock;
    expect(cheek(longer)?.start).toBe(cheek(base)?.start);
    expect(cheek(longer)?.end).toBeGreaterThan(cheek(base)?.end ?? Infinity);
  });

  it("포니테일과 땋은 머리를 길고 가늘게 해도 매듭에서 떨어지지 않는다", () => {
    for (const style of ["ponytail", "braid", "twin-braid"] as const) {
      const cut = recipe(style);
      const base = fit(cut);
      const adjusted = fit({ ...cut, backLength: 120, backStrandWidth: 80 });
      const knots = adjusted.filter(({ part }) => part.role === "bun");
      expect(knots).toHaveLength(style === "twin-braid" ? 2 : 1);
      for (const knot of knots) {
        expect(knot.matrix).toEqual(base.find(({ part }) => part.id === knot.part.id)?.matrix);
        const start = new THREE.Vector3().setFromMatrixPosition(knot.matrix);
        const id = style === "ponytail" ? "pony-tail" : knot.part.id.replace(/tie$/, "seg-0");
        const link = adjusted.find(({ part }) => part.id === id);
        if (!link) throw new Error(id);
        const contact = style === "ponytail"
          ? new THREE.Vector3(0, 1, 0).applyMatrix4(link.matrix).applyMatrix4(knot.matrix.clone().invert())
          : start.applyMatrix4(link.matrix.clone().invert());
        expect(contact.length(), id).toBeLessThan(1);
      }
    }
  });
});
