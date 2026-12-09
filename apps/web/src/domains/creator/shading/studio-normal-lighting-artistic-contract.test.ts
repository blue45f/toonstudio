import { isNormalLightingSettings, isStudioNormalLightingDocument } from "@toonstudio/contracts/studio-normal-lighting";
import { parseStudioWorkAssetDescriptor, parseStudioWorkAssetStructuredEditValue, serializeStudioWorkAssetDescriptorCanonical } from "@toonstudio/contracts/studio-work-asset-contract";
import { describe, expect, it } from "vitest";

import { createNormalLightingLight, DEFAULT_NORMAL_LIGHTING } from "./studio-normal-lighting";

import type { NormalLightingSettings } from "./studio-normal-lighting";

function document(settings: NormalLightingSettings) {
  return { kind: "studio-normal-lighting" as const, version: 1 as const, settings,
    sourceLayerId: "original", normalLayerId: "normal", outputLayerIds: [], output: "bake" as const };
}
function descriptor(settings: NormalLightingSettings) {
  return { version: 1 as const, element: { id: "art", type: "image" as const, x: 0, y: 0, width: 80, height: 60, rotation: 0, normalLighting: document(settings) } };
}

describe("후면광·림광 공유 저장 계약", () => {
  it("새 필드가 없는 옛 문서는 값 추가 없이 스키마·자산 경계로 왕복한다", () => {
    const { backlightStrength: _back, rimStrength: _rim, rimPower: _power, ...light } = createNormalLightingLight("key");
    const legacy = { ...DEFAULT_NORMAL_LIGHTING, lights: [light] };
    const value = document(legacy);
    expect(isStudioNormalLightingDocument(value)).toBe(true);
    const restored = parseStudioWorkAssetStructuredEditValue("normalLighting", value);
    expect(restored).toEqual(value);
    expect(restored).not.toBe(value);
    const parsed = parseStudioWorkAssetDescriptor(descriptor(legacy), { assetId: "art", elementType: "image" });
    expect(parsed.element.normalLighting).toEqual(value);
    expect(serializeStudioWorkAssetDescriptorCanonical(parsed)).not.toContain("rimStrength");
    expect(serializeStudioWorkAssetDescriptorCanonical(parsed)).not.toContain("backlightStrength");
  });
  it("새 효과·뒤쪽 위치를 복제하여 JSON·자산 계약에 보존한다", () => {
    const settings = { ...DEFAULT_NORMAL_LIGHTING, lights: [{ ...createNormalLightingLight("back"), elevation: -60, height: -100, backlightStrength: 0.8, rimStrength: 0.7, rimPower: 6 }] };
    const value = document(settings), restored = parseStudioWorkAssetStructuredEditValue("normalLighting", JSON.parse(JSON.stringify(value)));
    expect(restored).toEqual(value);
    expect(restored).not.toBe(value);
    expect(parseStudioWorkAssetStructuredEditValue("normalLighting", value)).toEqual(value);
    expect(parseStudioWorkAssetDescriptor(descriptor(settings), { assetId: "art", elementType: "image" }).element.normalLighting).toEqual(value);
  });
  it.each([
    { backlightStrength: undefined }, { backlightStrength: -0.1 }, { backlightStrength: 2.01 },
    { rimStrength: Number.NaN }, { rimStrength: "1" }, { rimPower: 0 }, { rimPower: 16.1 },
    { elevation: -91 }, { height: -201 }, { unexpectedArtisticField: 1 },
  ])("손상된 새 필드는 저장·복구 경계가 거절한다", (patch) => {
    const settings = { ...DEFAULT_NORMAL_LIGHTING, lights: [{ ...createNormalLightingLight("back"), ...patch }] };
    const value = { ...document(DEFAULT_NORMAL_LIGHTING), settings };
    expect(isNormalLightingSettings(settings)).toBe(false);
    expect(() => parseStudioWorkAssetStructuredEditValue("normalLighting", value)).toThrow();
  });
});
