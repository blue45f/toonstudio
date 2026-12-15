import { Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { listCharacterSlotEntries } from "../character-platform/sculpt-workspace/character-sculpt-catalog";
import { mergeStudioVrmAuthoredHairGeometry, resolveStudioVrmAuthoredHairClumpCenter } from "./studio-vrm-authored-hair-geometry";
import { buildAvatarForgeHairParts, createAvatarForgeState, type AvatarForgeHairStyle } from "./studio-vrm-avatar-forge";
import { expandAvatarForgeHairPartsForRender, fitAvatarForgeHairParts } from "./studio-vrm-avatar-forge-hair-object";
import { clearStudioVrmHairCollar } from "./studio-vrm-hair-lock-spine";
import { mergeAvatarForgeHair } from "./studio-vrm-hair-sections";
import { sampleStudioVrmHairDrape } from "./studio-vrm-hair-surface-fit";
import type { StudioVrmHeadFit } from "./studio-vrm-head-fit";

function head(sign: 1 | -1): StudioVrmHeadFit {
  return {
    source: "mesh", center: [0, 0.078, -0.004 * sign], radiusX: 0.103, radiusY: 0.117, radiusZ: 0.117,
    frontSign: sign, eyeCenter: [0, 0.06, 0.08 * sign], faceFront: 0.089,
  };
}

function fromShelf(style: AvatarForgeHairStyle, fit: StudioVrmHeadFit, ahoge?: number) {
  const entry = listCharacterSlotEntries("hair")
    .find(item => item.apply.kind === "forge-hair" && item.apply.hair.style === style);
  if (entry?.apply.kind !== "forge-hair") throw new Error("작업실에서 머리 모양을 찾지 못했습니다. " + style);
  const hair = mergeAvatarForgeHair(createAvatarForgeState().hair, entry.apply.hair);
  const parts = buildAvatarForgeHairParts(ahoge === undefined ? hair : { ...hair, ahoge }, expandAvatarForgeHairPartsForRender);
  return fitAvatarForgeHairParts(parts, fit);
}

describe.each([1, -1] as const)("기본 캐릭터의 실제 헤어 카드 · 정면 축 %i", sign => {
  const fit = head(sign);
  const { center, radiusX, radiusY, radiusZ } = fit;
  const height = (p: Vector3) => (p.y - center[1]) / radiusY;
  const depth = (p: Vector3) => sign * (p.z - center[2]) / radiusZ;

  it("기본 픽시는 높은 헤어라인에서 시작하고 긴 커튼뱅은 눈 바깥을 지난다", () => {
    const fringe = fromShelf("pixie", fit).find(({ part }) => part.id === "bang-sweep-main")!.spine!;
    expect(height(fringe.points[0])).toBeGreaterThan(0.45);
    expect(fringe.points.at(-1)!.y).toBeGreaterThan(fit.eyeCenter[1]);
    for (const style of ["long", "wavy"] as const) {
      const bangs = fromShelf(style, fit).filter(({ part }) => /^bang-curtain-(left|right)$/.test(part.id));
      expect(bangs).toHaveLength(2);
      for (const { spine } of bangs) {
        const tip = spine!.points.at(-1)!;
        expect(Math.abs(tip.x) / radiusX).toBeGreaterThan(0.65);
        expect(tip.y - fit.eyeCenter[1]).toBeGreaterThan(0.11 * radiusY);
      }
    }
  });

  it("반묶음은 기본 잔머리를 끄고 추가한 잔머리는 굵은 뿌리가 캡에 묻히며 옆으로 휜다", () => {
    expect(fromShelf("half-up", fit).some(({ part }) => part.role === "ahoge")).toBe(false);
    for (const amount of [0.1, 0.4, 1]) {
      const { points } = fromShelf("half-up", fit, amount).find(({ part }) => part.role === "ahoge")!.spine!;
      const root = points[0], end = points.at(-1)!;
      expect(Math.hypot(root.x / radiusX, height(root), depth(root))).toBeLessThan(1);
      expect(height(end)).toBeGreaterThan(1);
      expect(Math.max(...points.map(height))).toBeGreaterThan(height(end));
      expect(sign * (end.x - root.x) / radiusX).toBeGreaterThan(0.3);
    }
  });

  it("가슴 쪽 가닥과 등 쪽 가닥이 어깨에서 갈라지고 긴 머리 끝은 등판과 함께 끝난다", () => {
    for (const style of ["long", "wavy", "half-up"] as const) {
      const fitted = fromShelf(style, { ...fit, chestDepth: 1.32 });
      const drape = fitted.find(({ drapeLength }) => drapeLength !== undefined)!.drapeLength!;
      const sides = fitted.filter(({ part }) => /^(?:wavy-|halfup-)?side-(?:left|right)$/.test(part.id));
      expect(sides).toHaveLength(2);
      for (const side of sides) expect(depth(side.spine!.points.at(-1)!)).toBeGreaterThan(1.32);
      for (const { part, spine } of fitted) {
        if (!spine || part.role !== "back") continue;
        expect(depth(spine.points.at(-1)!)).toBeLessThan(-0.6);
        expect(-height(spine.points.at(-1)!)).toBeLessThanOrEqual(drape * 1.04);
      }
      const petite = fromShelf(style, { ...fit, torsoRatio: 0.55 });
      expect(petite.find(({ drapeLength }) => drapeLength !== undefined)!.drapeLength).toBeLessThan(drape * 0.84);
    }
  });

  it("웨이브는 등판과 겉가닥 전체에 물결을 주고 일반 롱과 실루엣이 갈린다", () => {
    const locks = fromShelf("wavy", fit);
    const shell = locks.find(({ drapeLength }) => drapeLength !== undefined)!;
    const wave = shell.part.wave!;
    expect(wave).toBeGreaterThan(0.6);
    expect(locks.find(({ part }) => part.id === "wavy-side-left")?.part.wave).toBe(wave);
    const extent = (strength: number, t: number) => Math.abs(sampleStudioVrmHairDrape(shell.drapeLength!, strength, t, 0.03, false)[0]);
    expect(extent(wave, 0.5) - extent(0, 0.5)).toBeGreaterThan(0.14);
  });

  it("양쪽 꼬리의 가로 굽힘은 대칭이고 앞뒤 깊이는 같다", () => {
    const twins = fromShelf("twintail", fit).filter(({ part }) => part.role === "tail");
    expect(twins).toHaveLength(2);
    for (const t of [0.15, 0.4, 0.88, 1]) {
      const [[lx, lz], [rx, rz]] = twins.map(({ part }) => resolveStudioVrmAuthoredHairClumpCenter(part, t));
      expect(lx).toBeCloseTo(-rx, 6);
      expect(lz).toBeCloseTo(rz, 6);
    }
  });

  it("히메컷은 턱을 조금 덮고 울프컷의 끝은 목덜미 안쪽 면에 이어진다", () => {
    const hime = fromShelf("hime", fit);
    const cheek = hime.filter(({ part }) => /^(?:hime-lock|cheek-wisp|temple-bridge)-/.test(part.id));
    expect(cheek).toHaveLength(6);
    for (const { part, spine } of cheek) {
      expect(height(spine!.points.at(-1)!)).toBeGreaterThan(-1.22);
      if (part.id.startsWith("hime-lock-")) expect(part.taper).toBeLessThanOrEqual(0.1);
    }
    const wolf = fromShelf("wolf", fit);
    const nape = wolf.find(({ part }) => part.id === "wolf-layer")!.drapeLength!;
    const tip = wolf.find(({ part }) => part.id === "wolf-nape-center")!.spine!.points.at(-1)!;
    expect(-height(tip)).toBeGreaterThan(nape);
    expect(-height(tip)).toBeLessThan(nape + 0.22);
  });

  it("묶음의 겉가닥은 본체 안에서 갈라지고 좌우 끝선의 높이가 일치한다", () => {
    for (const [style, ids] of [
      ["ponytail", ["pony-tail"]],
      ["twintail", ["twin-left", "twin-right"]],
    ] as const) {
      const locks = fromShelf(style, fit);
      const ends = ids.map(id => {
        const parent = locks.find(({ part }) => part.id === id)!;
        const inner = locks.find(({ part }) => part.id === id + "-inner")!.spine!;
        const outer = locks.find(({ part }) => part.id === id + "-outer")!.spine!;
        expect(inner.points[0].distanceTo(outer.points[0])).toBeLessThan(1e-6);
        if (parent.spine) expect(inner.points[0].distanceTo(parent.spine.points[4])).toBeLessThan(inner.halfWidth);
        expect(inner.points[10].distanceTo(outer.points[10])).toBeGreaterThan(2 * inner.halfWidth);
        expect(height(inner.points.at(-1)!)).toBeGreaterThan(height(outer.points.at(-1)!));
        return outer.points.at(-1)!;
      });
      if (ends.length > 1) {
        expect(ends[0].x).toBeCloseTo(-ends[1].x, 5);
        expect(ends[0].y).toBeCloseTo(ends[1].y, 5);
        expect(ends[0].z).toBeCloseTo(ends[1].z, 5);
      }
    }
  });

  it("옷깃 윗선에 닿지 않는 짧은 머리와 올림머리는 뒤로 당기지 않는다", () => {
    const coat = { ...fit, backClearance: 0.96, collarClearance: 0.83, collarTop: 1.38 };
    for (const style of ["short", "pixie", "bun"] as const) {
      const geometry = mergeStudioVrmAuthoredHairGeometry(fromShelf(style, fit))!;
      const before = geometry.getAttribute("position").clone();
      clearStudioVrmHairCollar(geometry, coat);
      expect(geometry.getAttribute("position").array.every((coordinate, i) => coordinate === before.array[i])).toBe(true);
      geometry.dispose();
    }
  });

  it("옷깃에 끝만 닿는 단발은 뒤로 뻗지 않고 깃 위에 내려앉는다", () => {
    const geometry = mergeStudioVrmAuthoredHairGeometry(fromShelf("bob", fit))!;
    const points = geometry.getAttribute("position");
    const normals = geometry.getAttribute("normal");
    const p = new Vector3();
    let reach = 0;
    for (let i = 0; i < points.count; i++) {
      p.fromBufferAttribute(points, i);
      if (depth(p) < -0.25) reach = Math.max(reach, -height(p));
    }
    const original = points.clone();
    clearStudioVrmHairCollar(geometry, { ...fit, backClearance: 0.96, collarClearance: 0.83, collarTop: reach });
    let lift = 0, error = 0;
    for (let i = 0; i < points.count; i++) {
      lift = Math.max(lift, (points.getY(i) - original.getY(i)) / radiusY);
      error = Math.max(error, Math.abs(points.getZ(i) - original.getZ(i)), Math.abs(p.fromBufferAttribute(normals, i).length() - 1));
    }
    expect(lift).toBeCloseTo(0.05, 3);
    expect(error).toBeLessThan(0.00001);
    geometry.dispose();
  });

  it("어깨까지 닿는 뒷머리는 옷깃 높이까지 서서히 휘고 끝과 앞머리를 구분한다", () => {
    const geometry = mergeStudioVrmAuthoredHairGeometry(fromShelf("long", fit))!;
    const before = geometry.getAttribute("position").clone();
    const coat = { ...fit, backClearance: 0.96, collarClearance: 0.83, collarTop: 1.38 };
    clearStudioVrmHairCollar(geometry, coat);
    const after = geometry.getAttribute("position");
    const a = new Vector3(), b = new Vector3();
    let atCollar = 0, nearScalp = 0, front = 0;
    for (let i = 0; i < before.count; i++) {
      a.fromBufferAttribute(before, i);
      b.fromBufferAttribute(after, i);
      const shift = depth(a) - depth(b), drop = -height(a);
      if (depth(a) < -0.6 && drop >= 1.38 && drop <= 1.7 && shift >= 0.82) atCollar++;
      if (depth(a) < -0.6 && drop > 0.3 && drop < 0.5 && shift < 0.29) nearScalp++;
      if (depth(a) > 0.1 && a.equals(b)) front++;
    }
    expect(atCollar).toBeGreaterThan(0);
    expect(nearScalp).toBeGreaterThan(0);
    expect(front).toBeGreaterThan(100);
    geometry.dispose();
  });

  it("두꺼운 망토는 뒤쪽 아래에만 여유를 주고 정점 법선과 앞머리를 보존한다", () => {
    const geometry = mergeStudioVrmAuthoredHairGeometry(fromShelf("long", fit))!;
    const points = geometry.getAttribute("position"), normals = geometry.getAttribute("normal");
    const original = points.clone();
    clearStudioVrmHairCollar(geometry, { ...fit, backClearance: 0.84 });
    let untouched = 0, shifted = 0, error = 0;
    const a = new Vector3(), b = new Vector3();
    for (let i = 0; i < points.count; i++) {
      a.fromBufferAttribute(original, i);
      b.fromBufferAttribute(points, i);
      if (depth(a) >= 0 || height(a) > 0) {
        error = Math.max(error, a.distanceTo(b));
        untouched++;
      }
      if (depth(a) - depth(b) > 0.65) shifted++;
      error = Math.max(error, Math.abs(b.fromBufferAttribute(normals, i).length() - 1));
    }
    expect(untouched).toBeGreaterThan(1000);
    expect(shifted).toBeGreaterThan(250);
    expect(error).toBeLessThan(0.00001);
    geometry.dispose();
  });
});
