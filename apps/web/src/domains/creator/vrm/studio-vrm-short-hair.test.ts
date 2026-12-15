import { describe, expect, it } from "vitest";

import { findCharacterSlotEntry } from "../character-platform/sculpt-workspace/character-sculpt-catalog";
import { mergeStudioVrmAuthoredHairGeometry, studioVrmHairShapeKey } from "./studio-vrm-authored-hair-geometry";
import {
  applyAvatarForgeHairStyleRecipe, avatarForgeBangStyleOptions, buildAvatarForgeHairParts, createAvatarForgeState,
  parseAvatarForgeState,
  serializeAvatarForgeState, type AvatarForgeHairParams, type AvatarForgeHairPart,
} from "./studio-vrm-avatar-forge";
import { expandAvatarForgeHairPartsForRender, fitAvatarForgeHairParts } from "./studio-vrm-avatar-forge-hair-object";
import { fitStudioVrmGeneratedHairLock } from "./studio-vrm-generated-hair-lock-fit";
import { mergeAvatarForgeHair } from "./studio-vrm-hair-sections";
import { eulerXyzMatrix, FULL_UV_RECT, SurfaceBuilder } from "./studio-vrm-humanoid-mesh-geometry";
import { SHORT_HAIR_RECIPES, type ShortHairStyle } from "./studio-vrm-short-hair";
import { shortHairCapAngle } from "./studio-vrm-short-hair-fit";

import type { StudioVrmHeadFit } from "./studio-vrm-head-fit";

const cuts = ["comma", "crop", "quiff"] as const;

function fromShelf(style: ShortHairStyle, patch: Partial<AvatarForgeHairParams> = {}) {
  const entry = findCharacterSlotEntry("hair:" + style);
  if (entry?.apply.kind !== "forge-hair") throw new Error("헤어 카드가 없습니다.");
  return mergeAvatarForgeHair(createAvatarForgeState().hair, { ...entry.apply.hair, ...patch });
}

function parts(style: ShortHairStyle, patch: Partial<AvatarForgeHairParams> = {}) {
  return buildAvatarForgeHairParts(fromShelf(style, patch), expandAvatarForgeHairPartsForRender);
}

function head(frontSign: 1 | -1, scale: number): StudioVrmHeadFit {
  return {
    frontSign, source: "mesh", center: [0.001, 0.078 * scale, -0.004 * frontSign * scale],
    eyeCenter: [0.001, 0.06 * scale, 0.08 * frontSign * scale], faceFront: 0.089 * scale,
    radiusX: 0.103 * scale, radiusY: 0.117 * scale, radiusZ: 0.114 * scale,
  };
}

function byId(plan: AvatarForgeHairPart[], id: string) {
  const part = plan.find(item => item.id === id);
  if (!part) throw new Error("갈래가 없습니다. " + id);
  return part;
}

describe.each(cuts)("작업실 짧은 헤어 %s", style => {
  it("카드와 직접 선택한 기본 커트는 모양이 같고 저장한 조절값으로 다시 만들 수 있다", () => {
    const preset = applyAvatarForgeHairStyleRecipe(createAvatarForgeState(), style);
    expect(fromShelf(style)).toEqual({ ...preset.hair, replaceOriginal: true });
    const hair = fromShelf(style, { length: 0.91, frontTint: "#199def", sideTint: "#faad33", fringe: 0.81 });
    const saved = serializeAvatarForgeState({ ...preset, hair });
    const restored = parseAvatarForgeState(JSON.stringify(saved));
    expect(restored.hair).toEqual(hair);
    expect(JSON.stringify(saved)).not.toContain("shortLock");
    expect(buildAvatarForgeHairParts(restored)).toEqual(buildAvatarForgeHairParts(hair));
  });

  it("앞·옆·뒤에 독립된 가닥이 있고 부위 교체와 브릿지 염색이 다른 부위를 바꾸지 않는다", () => {
    const base = parts(style);
    const edited = parts(style, { frontPart: "front-slick-back", sideTint: "#e9b443" });
    expect(edited.filter(p => p.role === "bang")).toHaveLength(0);
    expect(edited.filter(p => p.role === "side").every(p => p.baseColor === "#e9b443")).toBe(true);
    for (const role of ["cap", "back"] as const) {
      expect(edited.filter(p => p.role === role)).toEqual(base.filter(p => p.role === role));
    }
    expect(parts(style, { sidePart: "side-none" }).some(p => p.role === "side")).toBe(false);
    const striped = parts(style, { accentMode: "streak", accentColor: "#e9b443" });
    expect(striped.some(p => p.role === "bang" && p.accentColor === "#e9b443")).toBe(true);
    expect(studioVrmHairShapeKey(striped)).toBe(studioVrmHairShapeKey(base));
    const mixed = parts(style, { backPart: "back-twintail" });
    expect(mixed.some(p => p.role === "tail")).toBe(true);
    expect(mixed.some(p => p.id === style + "-nape")).toBe(false);
  });

  it("다른 앞머리를 쓴 뒤 커트 고유의 앞머리를 다시 선택할 수 있다", () => {
    const label = { comma: "쉼표뱅", crop: "짧은 일자뱅", quiff: "올림머리" }[style];
    const chip = avatarForgeBangStyleOptions(style).find(option => option.label === label);
    if (!chip) throw new Error("앞머리 복원 버튼이 없습니다.");
    const mixed = fromShelf(style, { frontPart: "front-slick-back", backTint: "#1b1930" });
    const restored = mergeAvatarForgeHair(mixed, { bangStyle: chip.id });
    expect(buildAvatarForgeHairParts(restored)).toEqual(buildAvatarForgeHairParts(fromShelf(style, { backTint: "#1b1930" })));
  });

  it("이마 안에 뿌리를 묻고 귀를 감싸며 뒷머리 끝이 밑머리에서 길게 튀어나오지 않는다", () => {
    const brim = (azimuth: number) => shortHairCapAngle(style, Math.cos(azimuth));
    const ear = shortHairCapAngle(style, -0.08);
    const slope = (shortHairCapAngle(style, 0.32) + shortHairCapAngle(style, -0.48)) * 0.5;
    expect(ear).toBeLessThan(slope - 0.08);
    for (const { id, shortLock, role } of parts(style)) {
      if (!shortLock) continue;
      expect(brim(shortLock.azimuth) - shortLock.start, id).toBeGreaterThan(0.09);
      if (role === "back") expect(shortLock.end - brim(shortLock.sweep), id).toBeLessThan(0.1);
    }
  });

  it.each([1, -1] as const)("얼굴 축 %i에서 작은 두상도 정수리를 덮고 기본 앞머리는 눈 위에 머문다", sign => {
    for (const size of [0.45, 1]) {
      const fit = head(sign, size);
      const locks = fitAvatarForgeHairParts(parts(style), fit);
      const normalizedY = (y: number) => (y - fit.center[1]) / fit.radiusY;
      const cap = locks.filter(lock => lock.part.role === "cap");
      expect(cap).toHaveLength(1);
      expect(locks.filter(lock => lock.part.role === "bang").length).toBeGreaterThan(3);
      for (const { part, spine } of locks) {
        if (part.role === "cap") continue;
        if (!spine) throw new Error(part.id);
        const root = spine.points[0];
        const radius = Math.hypot((root.x - fit.center[0]) / fit.radiusX, normalizedY(root.y), (root.z - fit.center[2]) / fit.radiusZ);
        expect(radius, part.id).toBeLessThan(1);
        expect(radius, part.id).toBeGreaterThan(0.95);
        if (part.role === "bang") expect(Math.min(...spine.points.map(p => p.y)), part.id).toBeGreaterThan(fit.eyeCenter[1]);
      }
      const geometry = mergeStudioVrmAuthoredHairGeometry(locks);
      if (!geometry) throw new Error("병합된 헤어가 없습니다.");
      try {
        for (const attr of ["position", "normal", "color"]) expect(geometry.getAttribute(attr).array.every(Number.isFinite)).toBe(true);
        expect(geometry.getAttribute("position").count).toBeLessThan(10_000);
        expect(normalizedY(geometry.boundingBox!.max.y)).toBeGreaterThan(1);
      } finally { geometry.dispose(); }
    }
  });

  it("작은 얼굴에서 최대로 늘린 앞머리도 눈 아래에서 얼굴 안으로 말리지 않는다", () => {
    for (const sign of [1, -1] as const) {
      const fit = head(sign, 0.45);
      const faceFront = sign * fit.center[2] + 0.97 * fit.radiusZ;
      const locks = fitAvatarForgeHairParts(parts(style, { fringe: 1.35 }), { ...fit, faceFront });
      let samples = 0;
      for (const { part, spine } of locks) {
        if (part.role !== "bang" || !spine) continue;
        for (const point of spine.points) {
          if (point.y > fit.eyeCenter[1]) continue;
          const lateral = (point.x - fit.center[0]) / fit.radiusX;
          const depth = sign * (point.z - fit.center[2]) / fit.radiusZ;
          expect(depth, part.id).toBeGreaterThan(0.97 * Math.sqrt(Math.max(0.14, 1 - lateral ** 2 * 0.86)));
          samples++;
        }
      }
      // 리젠트의 앞머리는 길이를 늘려도 정수리 뒤로 넘어간다.
      if (style === "quiff") expect(samples).toBe(0);
      else expect(samples).toBeGreaterThan(0);
    }
  });

  it("귀 옆의 뿌리를 고정한 채 길이·굵기·볼륨과 앞머리 조절이 실제 경로를 바꾼다", () => {
    const fit = head(1, 1);
    const sample = (patch: Partial<AvatarForgeHairParams>) => fitAvatarForgeHairParts(parts(style, patch), fit);
    const original = sample({});
    const short = sample({ length: 0.55 });
    const long = sample({ length: 1.35 });
    const nape = (locks: typeof original) => locks.find(lock => lock.part.id === style + "-nape")!.spine!;
    expect(nape(short).points[0]).toEqual(nape(long).points[0]);
    expect(nape(short).points.at(-1)!.y).toBeGreaterThan(nape(long).points.at(-1)!.y);
    expect(nape(sample({ strandWidth: 1.4 })).halfWidth).toBeGreaterThan(nape(original).halfWidth);
    expect(nape(sample({ volume: 1.42 })).points[12]).not.toEqual(nape(original).points[12]);
    const fringe = (locks: typeof original) => locks.find(lock => lock.part.role === "bang")!.spine!.points;
    expect(fringe(sample({ fringe: 1.1 }))[12]).not.toEqual(fringe(original)[12]);
  });

  it("생성 VRM에 굽는 목덜미 가닥과 작업실의 중심선은 일치한다", () => {
    const fit = head(1, 1);
    const part = byId(parts(style), style + "-nape");
    const placement = { translation: fit.center, scale: part.scale, rotation: eulerXyzMatrix(...part.rotation) };
    const generated = fitStudioVrmGeneratedHairLock(part, placement, fit, true);
    if (!generated) throw new Error("생성 VRM에 넣을 헤어가 없습니다.");
    const points = fitAvatarForgeHairParts([part], fit)[0].spine!.points;
    for (const index of [0, 12, 24]) expect(generated.spineAt(index / 24)).toEqual(points[index].toArray());
    const builder = new SurfaceBuilder();
    generated.write(builder, () => [[0, 1]], FULL_UV_RECT);
    expect(builder.build().indices.length).toBeGreaterThan(0);
  });
});

it("정면은 쉼표의 굽힘·크롭의 짧은 끝·뒤로 넘긴 리젠트로, 후면은 목덜미 길이로 구별된다", () => {
  const fit = head(1, 1);
  const at = (style: ShortHairStyle, name: string) =>
    fitAvatarForgeHairParts(parts(style), fit).find(({ part }) => part.id === style + "-" + name)!.spine!.points;
  const hook = at("comma", "hook");
  expect(hook[12].x - hook.at(-1)!.x).toBeGreaterThan(0.08 * fit.radiusX);
  expect(at("crop", "middle").at(-1)!.y - hook.at(-1)!.y).toBeGreaterThan(0.15 * fit.radiusY);
  const crest = at("quiff", "crest");
  expect(Math.max(...crest.map(p => p.y))).toBeGreaterThan(fit.center[1] + fit.radiusY * 1.19);
  expect(crest.at(-1)!.z).toBeLessThan(fit.center[2]);
  const ends = cuts.map(style => at(style, "nape").at(-1)!.y);
  expect(ends[0]).toBeLessThan(ends[2]);
  expect(ends[2]).toBeLessThan(ends[1]);
  expect(new Set(cuts.map(style => SHORT_HAIR_RECIPES[style].bangStyle)).size).toBe(3);
});
