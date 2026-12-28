import { Box3, Euler, Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { makeGeometry, type BgPrimitive } from "../studio-background-3d-primitives";
import { summarizeStudioBg3dHiddenWalls } from "./studio-bg3d-build-notice";
import { STUDIO_BG3D_REA_COMPETITOR_PROFILES } from "./studio-bg3d-rea-primitives";
import { acceptStudioBg3dWallOpenings } from "./studio-bg3d-room-builder";
import { tintStudioBg3dSetParts } from "./studio-bg3d-set-direction";
import {
  instantiateStudioBg3dWebtoonWorld,
  STUDIO_BG3D_MOOD_IDS,
  STUDIO_BG3D_MOOD_PALETTES,
} from "./studio-bg3d-webtoon-world-sculpt";

const universeId = "daily-cafe-street";
const isBar = (part: BgPrimitive) => part.tags?.includes("prop-cafe-counter");
const isPendant = (part: BgPrimitive) => part.name?.startsWith("천장 펜던트 조명");

function find(parts: readonly BgPrimitive[], name: string) {
  const part = parts.find((item) => item.name === name);
  if (!part) throw new Error(`${name} 도형이 없습니다.`);
  return part;
}

/** 반구의 원점과 회전한 캡슐, 원기둥의 실제 지름까지 장면과 같은 도형으로 잰다. */
function bounds(part: BgPrimitive): Box3 {
  const geometry = makeGeometry(part.kind);
  try {
    geometry.applyMatrix4(new Matrix4().compose(
      new Vector3(...part.position),
      new Quaternion().setFromEuler(new Euler(...part.rotation)),
      new Vector3(...part.scale),
    ));
    geometry.computeBoundingBox();
    if (!geometry.boundingBox) throw new Error(`${part.name} 경계를 계산할 수 없습니다.`);
    return geometry.boundingBox.clone();
  } finally {
    geometry.dispose();
  }
}

describe("베이커리 카페 배치", () => {
  it.each([
    { widthScale: 1, depthScale: 1, ceilingScale: 1, propScale: 1 },
    { widthScale: 0.6, depthScale: 0.6, ceilingScale: 0.75, propScale: 1.4 },
    { widthScale: 0.6, depthScale: 1.8, ceilingScale: 1.6, propScale: 0.7 },
    { widthScale: 1.8, depthScale: 0.6, ceilingScale: 1.6, propScale: 1.4 },
    { widthScale: 1.8, depthScale: 1.8, ceilingScale: 0.75, propScale: 1.4 },
    { widthScale: 1, depthScale: 1, ceilingScale: 1, propScale: 1.4 },
  ])("배율 %o에서 창과 출입구, 2인석, 바의 간격과 접지를 지킨다", (sliders) => {
    let id = 0;
    const world = instantiateStudioBg3dWebtoonWorld({
      universeId, existingCount: 3, sliders: { ...sliders, furnitureDensity: 1, windowDensity: 1 },
    }, () => `part-${++id}`);
    const { roomSpec, primitives, anchorX } = world;
    const { width, depth, wallHeight, wallThickness } = roomSpec;
    const south = roomSpec.openings.filter(({ wall }) => wall === "south");
    const openings = acceptStudioBg3dWallOpenings(width, wallHeight, south);
    expect(openings.map(({ opening }) => opening.type)).toEqual(["window", "door"]);
    const door = openings.find(({ opening }) => opening.type === "door");
    if (!door) throw new Error("카페 출입구가 없습니다.");
    const entry = new Box3(
      new Vector3(anchorX - door.right, 0, depth / 2 - 0.79),
      new Vector3(anchorX - door.left, door.top, depth / 2),
    );
    const bar = primitives.filter(isBar);
    expect(bar.map(({ id }) => id)).toEqual(world.varcoPropPrimitiveIds);
    const box = (name: string) => bounds(find(bar, name));
    const meter = box("크림색 석재 상판").getSize(new Vector3()).x / 2.84;
    if (sliders.widthScale === 1 && sliders.depthScale === 1) expect(meter).toBeCloseTo(sliders.propScale, 3);
    const all = bar.reduce((result, part) => result.union(bounds(part)), new Box3());
    expect(all.min.y).toBeCloseTo(0, 3);
    expect(all.max.y).toBeCloseTo(wallHeight, 3);
    expect(all.min.z).toBeGreaterThan(-(depth - wallThickness) / 2 + 0.09);
    expect(all.max.z).toBeLessThan(-0.65);
    expect(all.min.x).toBeGreaterThan(anchorX - (width - wallThickness) / 2);
    expect(all.max.x).toBeLessThan(anchorX + (width - wallThickness) / 2);
    expect(box("카스텔라 시트").getSize(new Vector3()).x).toBeCloseTo(0.43 * meter, 3);
    expect(box("머신 물받이").min.y).toBeCloseTo(box("크림색 석재 상판").max.y, 3);
    expect(box("에스프레소 잔").min.y).toBeCloseTo(box("머신 물받이").max.y, 3);
    expect(box("잔에 담긴 커피").max.y).toBeLessThan(box("황동 추출구").min.y);
    expect(box("그라인더 받침").min.y).toBeCloseTo(box("크림색 석재 상판").max.y, 3);
    expect(box("쇼케이스 받침").min.y).toBeCloseTo(box("크림색 석재 상판").max.y, 3);
    expect(box("케이크 접시").min.y).toBeCloseTo(box("쇼케이스 받침").max.y, 3);
    expect(box("딸기 1").max.y).toBeLessThan(box("쇼케이스 조명").min.y);
    expect(box("케이크 접시").max.z).toBeLessThan(box("디저트 유리 쇼케이스").min.z);
    expect(find(bar, "디저트 유리 쇼케이스").materialOverride?.opacityMultiplier).toBeLessThan(0.4);
    for (const side of ["좌", "우"]) {
      const name = `천장 펜던트 조명 ${side}`;
      const cap = box(`${name} 고정판`);
      const cord = box(`${name} 전선`);
      expect(cap.max.y).toBeCloseTo(wallHeight, 3);
      expect(cap.min.y).toBeCloseTo(cord.max.y, 3);
      expect(cord.min.y).toBeCloseTo(box(name).max.y, 3);
      expect(box(`${name} 유리갓`).min.y).toBeGreaterThan(box("에스프레소 머신").max.y);
    }

    expect(roomSpec.furniture.map(({ kind }) => kind)).toEqual(["table", "chair", "chair"]);
    const table = bounds(find(primitives, "테이블 상판"));
    const furniture = primitives.filter((part) => /^(테이블|의자) /u.test(part.name ?? ""));
    for (const part of furniture) {
      const shape = bounds(part);
      expect(shape.intersectsBox(entry)).toBe(false);
      expect(shape.intersectsBox(all)).toBe(false);
      expect(shape.max.x < anchorX - 0.94 || shape.min.x > anchorX + 0.94).toBe(true);
      expect(shape.max.z).toBeLessThan((depth - wallThickness) / 2);
      if (part.name === "의자 등받이") expect(shape.intersectsBox(table)).toBe(false);
    }
  });

  it("창가 좌석보다 좁은 공간만 남으면 중앙 통로에 가구를 밀어 넣지 않는다", () => {
    const { roomSpec, primitives } = instantiateStudioBg3dWebtoonWorld({
      universeId, sliders: { widthScale: 0.6, aisleRatio: 0.6, furnitureDensity: 1 },
    });
    expect(roomSpec.furniture).toEqual([]);
    expect(primitives.some(isBar)).toBe(true);
  });

  it("여섯 무드에서 원목과 갓의 색을 따라가며 유리와 상판은 구별한다", () => {
    for (const moodId of STUDIO_BG3D_MOOD_IDS) {
      const { primitives } = instantiateStudioBg3dWebtoonWorld({ universeId, moodId });
      const mood = STUDIO_BG3D_MOOD_PALETTES[moodId];
      expect(find(primitives, "원목 문짝 1").color).toBe(mood.propPrimaryColor);
      expect(find(primitives, "천장 펜던트 조명 좌").color).toBe(mood.propAccentColor);
      expect(find(primitives, "디저트 유리 쇼케이스").color).not.toBe(find(primitives, "크림색 석재 상판").color);
    }
  });

  it("열린 연출에는 펜던트가 없고 단면에서는 지지대와 갓을 천장과 함께 숨기고 복구한다", () => {
    for (const style of STUDIO_BG3D_REA_COMPETITOR_PROFILES) {
      const { primitives } = instantiateStudioBg3dWebtoonWorld({
        universeId, direction: { style, view: { position: [0, 10, 2], target: [0, 1, 0] }, autoCutaway: true },
      });
      const tinted = tintStudioBg3dSetParts(primitives, style);
      const lights = tinted.filter(isPendant);
      expect(lights).toHaveLength(style.architecturalDressingFlags.ceilingLightGrid ? 8 : 0);
      const hidden = summarizeStudioBg3dHiddenWalls(tinted);
      for (const light of lights) expect(hidden.ids).toContain(light.id);
      expect(tinted.filter((part) => isBar(part) && !isPendant(part)).every((part) => part.visible !== false)).toBe(true);
      if (style.set.saturation === 0) {
        for (const { color } of tinted.filter(isBar)) {
          expect(color.slice(1, 3)).toBe(color.slice(3, 5));
          expect(color.slice(3, 5)).toBe(color.slice(5, 7));
        }
      }
    }
  });
});
