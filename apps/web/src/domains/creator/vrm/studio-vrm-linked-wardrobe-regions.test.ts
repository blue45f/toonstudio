import { describe, expect, it } from "vitest";

import {
  createStudioVrmLinkedAppearanceProjectionPlan, inspectStudioVrmWardrobeForLinkedProjection,
} from "./studio-vrm-linked-appearance-projection-plan";
import { createStudioVrmLinkedAppearanceReadinessPlan } from "./studio-vrm-linked-appearance-readiness-plan";
import { createStudioVrmSceneDocument, type StudioVrmCanonicalData } from "./studio-vrm-scene-document";
import { VRM_WARDROBE_VERSION } from "./studio-vrm-wardrobe";

const identity = { runtimeKey: "actor", placementHash: "sha256:actor", generation: 1 };
const sleeve = "appearance.wardrobe.slots.top.regions.sleeve";
const pattern = {
  kind: "stripes", colors: ["#a9c8be"], scale: 0.75, rotation: -15,
  offset: [0.25, 0.5], projection: "uv", density: 0.2,
};

function outfit(regions: StudioVrmCanonicalData) {
  return {
    version: VRM_WARDROBE_VERSION, options: { autoHideOriginal: false },
    slots: {
      top: { itemId: "sweater", color: "#885533", fit: 1.15, fitMode: "manual", fabricId: "cotton", regions },
    },
  };
}

function projection(regions: StudioVrmCanonicalData) {
  const scene = createStudioVrmSceneDocument();
  return createStudioVrmLinkedAppearanceProjectionPlan({
    props: scene.props,
    appearance: { ...scene.appearance, wardrobe: outfit(regions) },
  });
}

describe("연결 장면의 의상 부위별 배색과 무늬", () => {
  it("키 순서와 색의 대소문자를 정규화하고 원고와 분리한 무늬까지 동결한다", () => {
    const raw = { sleeve: { pattern: { ...pattern, colors: ["#A9C8BE"] }, color: "#EBB543" } };
    const plan = projection(raw);
    if (plan.wardrobe.status !== "supported") throw new Error("소매 무늬를 전달하지 못했어요.");
    const [slot] = plan.wardrobe.slots;
    const regions = slot?.regions;
    const style = regions?.sleeve;
    expect(plan.wardrobe.autoHideOriginal).toBe(false);
    expect(slot).toMatchObject({
      slot: "top", itemId: "sweater", color: "#885533", fit: 1.15, fitMode: "manual", fabricId: "cotton",
      regions: { sleeve: { color: "#ebb543", pattern } },
    });
    for (const value of [regions, style, style?.pattern, style?.pattern?.colors, style?.pattern?.offset]) {
      expect(Object.isFrozen(value)).toBe(true);
    }
    raw.sleeve.pattern.colors[0] = "#000000";
    raw.sleeve.color = "#223344";
    expect(style?.pattern?.colors).toEqual(["#a9c8be"]);
    expect(style?.color).toBe("#ebb543");
    expect(projection({ sleeve: { color: "#ebb543", pattern } }).signature).toBe(plan.signature);
    expect(projection({ sleeve: { color: raw.sleeve.color, pattern } }).signature).not.toBe(plan.signature);
    expect(projection({ sleeve: { color: "#ebb543", pattern: { ...pattern, density: 0.45 } } }).signature).not.toBe(plan.signature);
    expect(createStudioVrmLinkedAppearanceReadinessPlan(plan, identity)).toMatchObject({
      ok: true, state: { expectedWardrobe: [{ slot: "top", itemId: "sweater" }] },
    });
  });

  it.each([
    { name: "빈 부위", regions: {}, path: "appearance.wardrobe.slots.top.regions" },
    { name: "배열", regions: [], path: "appearance.wardrobe.slots.top.regions" },
    { name: "빈 설정", regions: { sleeve: {} }, path: sleeve },
    { name: "유효하지 않은 색", regions: { sleeve: { color: "#abc", pattern } }, path: sleeve },
    { name: "알 수 없는 필드", regions: { sleeve: { color: "#bb44cc", alpha: 1 } }, path: sleeve },
    { name: "일부만 남는 무늬", regions: { sleeve: { pattern: { ...pattern, colors: ["#001122", "red"] } } }, path: sleeve },
    { name: "범위를 벗어난 굵기", regions: { sleeve: { pattern: { ...pattern, density: 2 } } }, path: sleeve },
    { name: "빈 좌표", regions: { sleeve: { pattern: { ...pattern, offset: [0.5] } } }, path: sleeve },
    { name: "사용자 이미지", regions: { sleeve: { color: "#112233", pattern: {
      ...pattern, kind: "image", colors: [], image: { mode: "tile", dataUrl: "data:image/png;base64,AAAA" },
    } } }, path: sleeve },
  ])("$name 값을 보정해 일부만 전달하지 않는다", ({ regions, path }) => {
    const result = inspectStudioVrmWardrobeForLinkedProjection({ ...outfit(null), slots: { top: { itemId: "sweater", regions } } });
    expect(result).toEqual({ status: "unsupported", reasons: [{ feature: "wardrobe", code: "malformed-document", path }] });
  });

  it.each(["sole", "missing"])("현재 옷에 없는 %s 부위가 있으면 나머지 부위도 적용하지 않는다", key => {
    const plan = projection({ sleeve: { color: "#112233" }, [key]: { color: "#778899" } });
    expect(createStudioVrmLinkedAppearanceReadinessPlan(plan, identity)).toEqual({
      ok: false, state: null,
      reasons: [{ feature: "wardrobe", code: "partial-document", path: `appearance.wardrobe.slots.top.regions.${key}` }],
    });
  });

  it("영역이 없는 옷은 기존 모양을 유지하고 옛 형식에 섞인 영역은 거절한다", () => {
    const top = { itemId: "sweater" };
    const plain = inspectStudioVrmWardrobeForLinkedProjection({ version: VRM_WARDROBE_VERSION, slots: { top } });
    if (plain.status !== "supported") throw new Error("단색 옷을 전달하지 못했어요.");
    expect(plain.slots[0]).not.toHaveProperty("regions");
    expect(inspectStudioVrmWardrobeForLinkedProjection({
      version: 1, slots: { top: { ...top, regions: { sleeve: { color: "#135792" } } } },
    })).toMatchObject({ status: "unsupported", reasons: [{ code: "partial-document" }] });
  });

  it("준비 확인 단계에서 서명 이후 배색이 바뀌었거나 부위에 별도 필드가 생긴 경우를 차단한다", () => {
    const plan = projection({ sleeve: { color: "#123456" } });
    if (plan.wardrobe.status !== "supported") throw new Error("배색이 있는 옷을 전달하지 못했어요.");
    for (const changed of [{ color: "#abcdef" }, { color: "#123456", alpha: 1 }]) {
      const slots = plan.wardrobe.slots.map(slot => ({ ...slot, regions: { sleeve: changed } }));
      const edited = { ...plan, wardrobe: { ...plan.wardrobe, slots } };
      expect(createStudioVrmLinkedAppearanceReadinessPlan(edited, identity)).toMatchObject({
        ok: false, state: null, reasons: [{ path: "projection-plan" }],
      });
    }
  });
});
