import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { studioVrmGarmentPartMatrix } from "./studio-vrm-garment-part-frame";
import {
  buildStudioVrmGarmentGeometry, planStudioVrmGarmentSkinInfluences, type StudioVrmGarmentSkinBone,
} from "./studio-vrm-skinned-garment";
import { measuredTorsoClearanceM } from "./studio-vrm-garment-clearance";
import {
  buildGarmentParts, createWardrobeEquip, FALLBACK_WARDROBE_METRICS, mergeWardrobeCostumeVisibility,
  type WardrobeMetrics,
} from "./studio-vrm-wardrobe";
import { resolveGarmentPartColor } from "./studio-vrm-wardrobe-regions";

const measured: WardrobeMetrics = {
  ...FALLBACK_WARDROBE_METRICS,
  torsoForward: [0, 0, 1],
  torso: {
    source: "measured", version: 1, measuredRingCount: 6, sampleCount: 1200,
    rings: [
      { t: 0.05, halfWidth: 0.14, halfDepth: 0.115, centerX: 0, centerZ: -0.009 },
      { t: 0.22, halfWidth: 0.118, halfDepth: 0.096, centerX: 0.002, centerZ: 0.004 },
      { t: 0.42, halfWidth: 0.128, halfDepth: 0.105, centerX: 0.003, centerZ: 0.019 },
      { t: 0.63, halfWidth: 0.164, halfDepth: 0.114, centerX: 0.003, centerZ: 0.034 },
      { t: 0.79, halfWidth: 0.142, halfDepth: 0.111, centerX: 0.001, centerZ: 0.023 },
      { t: 0.96, halfWidth: 0.053, halfDepth: 0.065, centerX: 0, centerZ: 0.002 },
    ],
  },
};

describe("니트의 어깨선과 목깃", () => {
  // 루미의 척추를 원점으로 잡고, 목 방향을 +Y로 세운 단면에서 잰 어깨와 목 뒤의 피부 위치.
  const metrics = { ...measured, shoulderW: 0.21711, spineToNeck: 0.35646, hipsToSpine: 0.05355 };
  const skin = [
    // 좌우 거리(mm), 척추에서 목까지의 높이 비율, 앞뒤 거리(mm)
    [107.75, 0.9712, -13.1], [109.66, 0.97142, 19.68], [110.91, 0.98469, 3.6],
    [74.67, 0.97779, -17.22], [50.65, 1.01168, -16.34], [55.07, 1.01704, -1.33],
  ] as const;

  it.each([0.8, 1, 1.4])("품 %s에서 양쪽 어깨와 목 뒤를 같은 겉감으로 덮는다", fit => {
    const parts = buildGarmentParts("sweater", metrics, fit);
    const shell = parts[0];
    if (shell?.shape.kind !== "lathe") throw new Error("니트 몸판이 없습니다.");
    const geometry = buildStudioVrmGarmentGeometry(shell.shape);
    const material = new THREE.MeshBasicMaterial({ side: THREE.BackSide });
    try {
      const cloth = new THREE.Mesh(geometry, material);
      cloth.applyMatrix4(studioVrmGarmentPartMatrix(shell));
      cloth.updateMatrixWorld(true);
      for (const side of [-1, 1]) {
        for (const [x, level, z] of skin) {
          const start = new THREE.Vector3(side * x / 1000, metrics.spineToNeck * level, z / 1000);
          const ray = new THREE.Raycaster(start, new THREE.Vector3(side, 0, 0));
          const [hit] = ray.intersectObject(cloth, false);
          expect(hit?.distance ?? 0, start.toArray().join(", ")).toBeGreaterThan(0.002);
        }
      }
      expect(parts.some(part => part.bone === "spine" && part.shape.kind === "cylinder")).toBe(false);
      expect(measuredTorsoClearanceM("sweater", metrics, fit)).toBeGreaterThan(0);
      const equip = { color: "#b84c30", regions: { sleeve: { color: "#efdbb8" } } };
      expect(resolveGarmentPartColor(equip, shell)).toBe(equip.color);
      const sleeves = parts.filter(part => part.bone.endsWith("Arm"));
      expect(sleeves).toHaveLength(4);
      expect(sleeves.filter(part => part.skinMode === "set-in-sleeve")).toHaveLength(2);
      for (const part of sleeves) expect(resolveGarmentPartColor(equip, part)).toBe(equip.regions.sleeve.color);
    } finally {
      geometry.dispose();
      material.dispose();
    }
  });

  it("깃 끝의 지름과 높이를 유지하고 팔을 들어도 깃 전체가 가슴을 따른다", () => {
    const bones = new Set<StudioVrmGarmentSkinBone>(["hips", "spine", "chest", "leftUpperArm", "rightUpperArm"]);
    for (const m of [metrics, FALLBACK_WARDROBE_METRICS]) {
      const [shell, ...pieces] = buildGarmentParts("sweater", m);
      if (shell?.shape.kind !== "lathe") throw new Error("니트 몸판이 없습니다.");
      const profile = shell.shape.profile;
      const rim = profile.at(-1);
      if (!rim) throw new Error("깃 윗단이 없습니다.");
      expect(rim.y + shell.offset[1]).toBeCloseTo(m.spineToNeck * 1.09, 6);
      expect(rim.radius).toBeCloseTo(m.shoulderW * 0.24, 6);
      // 단면 실측이 없으면 몸판부터 깃까지 골격 기본 타원 비율을 그대로 쓴다.
      const depthRatio = m.torso ? 1 : 0.85;
      expect(rim.radius * (rim.depth ?? 1) * (shell.squash?.[2] ?? 1)).toBeCloseTo(rim.radius * depthRatio, 6);
      const seam = m.spineToNeck * (m.torso ? 0.97 : 0.92) - shell.offset[1];
      expect(shell.skinJointRange?.[1]).toBeCloseTo(seam, 6);
      const neck = profile.filter(r => r.y >= seam - 1e-6);
      expect(neck.length).toBeGreaterThan(2);
      for (const ring of neck) {
        expect(planStudioVrmGarmentSkinInfluences(shell, ring.y, bones)).toEqual([{ bone: "chest", weight: 1 }]);
      }
      for (const part of pieces) {
        if (part.shape.kind !== "lathe" || part.shape.detail !== "rib-lines") continue;
        expect(part.skinJointRange).toEqual(shell.skinJointRange);
        const geometry = buildStudioVrmGarmentGeometry(part.shape);
        try {
          geometry.computeBoundingBox();
          const bottom = -m.hipsToSpine * 2.4 - shell.offset[1];
          expect(geometry.boundingBox?.min.y).toBeCloseTo(bottom + (seam - bottom) * 0.585, 6);
        } finally {
          geometry.dispose();
        }
      }
    }
  });
});

describe("몸판을 따라 재단한 여밈과 주머니", () => {
  it.each([
    ["shirt", ["shirt-placket", "shirt-buttons", "shirt-collar"]],
    ["cardigan", ["knit-inset", "knit-edge", "knit-pockets", "knit-buttons", "knit-hem"]],
    ["hoodie", ["folded-hood", "zip-tape", "zip-teeth", "zip-pockets", "knit-hem"]],
    ["sweater", ["rib-lines", "knit-hem"]],
    ["pants", ["side-pockets", "seat-inset", "waistband", "fly"]],
    ["wide", ["side-pockets", "seat-inset", "waistband", "fly"]],
    ["jeans", ["side-pockets", "seat-inset", "waistband", "fly"]],
  ] as const)("%s 장식은 품과 단면이 바뀌어도 겉감과 같은 본·중심·스킨 범위를 쓴다", (id, names) => {
    for (const fit of [0.8, 1, 1.4]) {
      const [shell, ...pieces] = buildGarmentParts(id, measured, fit);
      if (shell?.shape.kind !== "lathe") throw new Error("몸판이 없습니다.");
      const details: string[] = [];
      let triangles = 0;
      for (const part of pieces) {
        if (part.shape.kind !== "lathe" || !part.shape.detail) continue;
        details.push(part.shape.detail);
        expect(part.bone).toBe(shell.bone);
        expect(part.skinMode).toBe(shell.skinMode);
        expect(part.forward).toEqual(shell.forward);
        expect(part.align).toEqual(shell.align);
        expect(part.offset).toEqual(shell.offset);
        expect(part.shape.profile).toEqual(shell.shape.profile);
        const geometry = buildStudioVrmGarmentGeometry(part.shape);
        try {
          const position = geometry.getAttribute("position");
          const normal = geometry.getAttribute("normal");
          const index = geometry.getIndex();
          if (!index) throw new Error("재단한 면이 없습니다.");
          expect(index.count).toBeGreaterThan(0);
          expect(index.array.every(i => i < position.count)).toBe(true);
          expect(position.array.every(Number.isFinite)).toBe(true);
          expect(normal.array.every(Number.isFinite)).toBe(true);
          triangles += index.count / 3;

          // 편향된 타원 단면을 직접 보간해 안으로 묻힌 장식과 중심에서 멀리 떠 있는 장식을 검출한다.
          const profile = shell.shape.profile;
          let min = Infinity, max = 0;
          for (let i = 0; i < position.count; i++) {
            const y = position.getY(i);
            let j = 1;
            while (j < profile.length - 1 && profile[j]!.y < y) j++;
            const a = profile[j - 1]!, b = profile[j]!;
            const t = Math.max(0, Math.min(1, (y - a.y) / (b.y - a.y)));
            const x = position.getX(i) - (1 - t) * (a.centerX ?? 0) - t * (b.centerX ?? 0);
            const z = position.getZ(i) - (1 - t) * (a.centerZ ?? 0) - t * (b.centerZ ?? 0);
            const width = a.radius * (1 - t) + b.radius * t;
            const depth = a.radius * (a.depth ?? 1) * (1 - t) + b.radius * (b.depth ?? 1) * t;
            const fraction = Math.hypot(x / width, z / depth);
            min = Math.min(min, fraction);
            max = Math.max(max, fraction);
          }
          if (part.shape.detail === "seat-inset") {
            expect(min).toBeCloseTo(0.13, 4);
            expect(max).toBeCloseTo(1, 4);
            geometry.computeBoundingBox();
            expect(geometry.boundingBox!.max.y).toBeCloseTo(profile[0]!.y, 5);
          } else if (part.shape.detail !== "folded-hood") {
            expect(min, part.shape.detail).toBeGreaterThan(1);
            expect(max, part.shape.detail).toBeLessThan(1.18);
          }
        } finally {
          geometry.dispose();
        }
      }
      expect(details).toEqual(names);
      expect(triangles).toBeLessThan(6000);
    }
  });

  it.each(["cardigan", "hoodie"])("%s를 입을 때만 기존 셔츠 소매를 가린다", (id) => {
    const original = { hidden: ["scarf"], recolor: { blouse: "#db8084" } };
    const meshes = [
      { slot: "tops", key: "blouse" }, { slot: "bottoms", key: "denim" }, { slot: "shoes", key: "boots" },
    ] as const;
    const equipped = { outer: createWardrobeEquip(id)! };
    expect(mergeWardrobeCostumeVisibility(original, equipped, meshes, true).hidden).toEqual(["scarf", "blouse"]);
    expect(mergeWardrobeCostumeVisibility(original, equipped, meshes, false)).toEqual(original);
    expect(mergeWardrobeCostumeVisibility(original, {}, meshes, true)).toEqual(original);
    expect(mergeWardrobeCostumeVisibility(original, { outer: createWardrobeEquip("blazer")! }, meshes, true)).toEqual(original);
    expect(original.hidden).toEqual(["scarf"]);
  });
});

describe("민소매의 어깨와 진동 재단", () => {
  it.each([0.8, 1, 1.4])("품 %s에서 앞뒤의 무늬를 잇고 안감이 진동 양쪽에 맞닿는다", fit => {
    const metrics = { ...measured, shoulderW: 0.21711, spineToNeck: 0.35646, hipsToSpine: 0.05355 };
    const parts = buildGarmentParts("tank", metrics, fit);
    const shell = parts[0];
    const inset = parts.find(part => part.shape.kind === "lathe" && part.shape.detail === "armhole-inset");
    if (shell?.shape.kind !== "lathe" || inset?.shape.kind !== "lathe") throw new Error("민소매 안감 누락");
    const bottom = shell.offset[1] + shell.shape.profile[0]!.y;
    expect(bottom).toBeGreaterThan(-1.3 * metrics.hipsToSpine);
    expect(bottom).toBeLessThan(-metrics.hipsToSpine);
    expect(inset.bone).toBe(shell.bone);
    expect(inset.offset).toEqual(shell.offset);
    const body = buildStudioVrmGarmentGeometry(shell.shape);
    const lining = buildStudioVrmGarmentGeometry(inset.shape);
    try {
      const bodyPositions = body.getAttribute("position"), uv = body.getAttribute("uv");
      const liningPositions = lining.getAttribute("position"), liningUv = lining.getAttribute("uv");
      const points = new Map<string, THREE.Vector2>();
      const key = (attr: typeof bodyPositions, i: number) =>
        [attr.getX(i), attr.getY(i), attr.getZ(i)].map(x => Math.round(x * 1e6)).join("/");
      let seams = 0;
      for (let i = 0; i < bodyPositions.count; i++) {
        const id = key(bodyPositions, i);
        const previous = points.get(id);
        const current = new THREE.Vector2(uv.getX(i), uv.getY(i));
        if (previous && current.y < 0.63) {
          const difference = Math.abs(current.x - previous.x);
          expect(Math.min(difference, 1 - difference)).toBeCloseTo(0, 6);
          expect(current.y).toBeCloseTo(previous.y, 6);
          seams++;
        }
        points.set(id, current);
      }
      expect(seams).toBeGreaterThan(32);
      let joined = 0;
      for (let i = 0; i < liningPositions.count; i++) {
        if (liningUv.getX(i) !== 0) continue;
        expect(points.has(key(liningPositions, i))).toBe(true);
        joined++;
      }
      expect(joined).toBeGreaterThan(80);
    } finally {
      body.dispose();
      lining.dispose();
    }
  });

  it("지퍼를 잠가도 안감은 유지하고 겹치는 어깨끈 장식만 접는다", () => {
    const details = buildGarmentParts("tank", measured, 1, { itemId: "hoodie", effectiveFit: 1 })
      .map(part => part.shape.kind === "lathe" && part.shape.detail);
    expect(details).toEqual(["tank-body", "armhole-inset"]);
  });
});

describe("겹쳐 입은 상의의 재단", () => {
  it("안옷을 입히면 가디건 V넥이 실제로 열리고, 벗으면 안감이 돌아온다", () => {
    const top = { itemId: "shirt", effectiveFit: 1 };
    function openings(layer?: typeof top) {
      const [panel] = buildGarmentParts("cardigan", measured, 1, layer);
      if (panel?.shape.kind !== "lathe") throw new Error("가디건 몸판 누락");
      const { profile } = panel.shape;
      const geometry = buildStudioVrmGarmentGeometry(panel.shape);
      const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geometry, material);
      const ray = new THREE.Raycaster();
      try {
        return [0.24, 0.68, 0.9].map(t => {
          const y = THREE.MathUtils.lerp(profile[0]!.y, profile[profile.length - 1]!.y, t);
          ray.set(new THREE.Vector3(0.003, y, 1), new THREE.Vector3(0, 0, -1));
          return ray.intersectObject(mesh).some(hit => hit.point.z > 0);
        });
      } finally {
        geometry.dispose();
        material.dispose();
      }
    }
    expect(openings(top)).toEqual([true, false, false]);
    expect(openings()).toEqual([true, true, true]);
  });

  it("후드에 가려진 리본과 주머니는 옷을 벗을 때 복구하고, 가디건의 앞트임에선 리본을 살린다", () => {
    const details = (item: string, layer?: string) => buildGarmentParts(item, measured, 1.4,
      layer ? { itemId: layer, effectiveFit: 0.8 } : undefined)
      .flatMap(part => part.shape.kind === "lathe" && part.shape.detail ? [part.shape.detail] : []);
    expect(details("sailor", "hoodie")).not.toContain("ribbon");
    expect(details("sailor", "cardigan")).toContain("ribbon");
    expect(details("scrubs", "hoodie")).not.toContain("breast-pocket");
    expect(details("tshirt", "cardigan")).not.toContain("breast-pocket");
    expect(details("sailor")).toContain("ribbon");
    expect(details("scrubs")).toContain("breast-pocket");
    expect(details("tshirt")).toContain("breast-pocket");
  });

  it("겉옷 속에 접힌 안옷의 여유만 줄이고 수동 품은 보존한다", () => {
    for (const itemId of ["tshirt", "sailor", "shirt", "sweater", "tank", "dress", "scrubs"]) {
      const before = buildGarmentParts(itemId, measured, 1.4);
      const top = buildGarmentParts(itemId, measured, 1.4, { itemId: "cardigan", effectiveFit: 0.8 })[0];
      const outer = buildGarmentParts("cardigan", measured, 0.8, { itemId, effectiveFit: 1.4 })[0];
      if (top?.shape.kind !== "lathe" || outer?.shape.kind !== "lathe") throw new Error(itemId);
      const y = 0.12;
      const widths = [top, outer].map(part => {
        if (part.shape.kind !== "lathe") throw new Error(itemId);
        const { profile } = part.shape;
        const through = y - part.offset[1];
        const i = profile.findIndex(ring => ring.y > through);
        const a = profile[i - 1]!, b = profile[i]!;
        return THREE.MathUtils.lerp(a.radius, b.radius, (through - a.y) / (b.y - a.y));
      });
      expect(widths[1]! - widths[0]!, itemId).toBeGreaterThan(0.005);
      expect(buildGarmentParts(itemId, measured, 1.4)).toEqual(before);
    }
  });
});

it.each([
  ["coat", ["notched-lapels", "double-buttons", "welt-pockets", "belt-clasp"]],
  ["labcoat", ["medical-lapels", "medical-buttons", "breast-pocket", "pen-clips"]],
  ["robe", ["robe-braid", "brooch", "folded-hood", "robe-hem"]],
  ["armor", ["breastplate", "armor-trim", "waist-belt", "belt-clasp"]],
] as const)("%s의 장식은 몸판·자락과 같은 본에 붙고 좁거나 넓은 품에서도 온전하다", (itemId, details) => {
  for (const fit of [0.8, 1, 1.4]) {
    const parts = buildGarmentParts(itemId, measured, fit, { itemId: "shirt", effectiveFit: 1 });
    const torso = parts.find(part => part.bone === "spine" && part.shape.kind === "lathe");
    const skirt = parts.find(part => part.bone === "hips" && part.shape.kind === "lathe");
    const present: string[] = [];
    for (const part of parts) {
      if (part.shape.kind !== "lathe" || !part.shape.detail) continue;
      const base = part.bone === "hips" ? skirt : torso;
      if (base?.shape.kind !== "lathe") throw new Error("장식이 붙을 옷감이 없습니다.");
      expect(part.offset).toEqual(base.offset);
      expect(part.shape.profile).toBe(base.shape.profile);
      expect(part.skinMode).toBe(base.skinMode);
      const mesh = buildStudioVrmGarmentGeometry(part.shape);
      try {
        expect(mesh.getAttribute("position").array.every(Number.isFinite)).toBe(true);
        expect(mesh.getAttribute("normal").array.every(Number.isFinite)).toBe(true);
        expect(mesh.index?.count).toBeGreaterThan(0);
        present.push(part.shape.detail);
      } finally {
        mesh.dispose();
      }
    }
    expect(present).toEqual(expect.arrayContaining([...details]));
    expect(parts.some(part => part.shape.kind === "box")).toBe(false);
    expect(parts.filter(part => part.skinMode === "set-in-sleeve")).toHaveLength(2);
  }
});
