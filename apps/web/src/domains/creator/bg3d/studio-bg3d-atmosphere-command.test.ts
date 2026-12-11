import { DEFAULT_STUDIO_BG3D_RENDER_EFFECTS } from "../contracts/studio-bg3d-render-effects";
import { describe, expect, it } from "vitest";
import { Studio3DAtmosphereEngine } from "../scene-3d/studio-3d-atmosphere-weather";
import {
  applyStudioBg3dAtmosphere, readStudioBg3dAtmosphereSun, resolveStudioBg3dAtmospherePreset,
} from "./studio-bg3d-atmosphere-command";
import {
  applyStudioBg3dShot, captureStudioBg3dShot, createDefaultStudioBg3dSceneDocument,
  parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { resolveStudioBg3dSceneFog } from "./studio-bg3d-scene-fog";

function scene() {
  const first = captureStudioBg3dShot(createDefaultStudioBg3dSceneDocument(), { id: "shot-a", name: "첫 컷" });
  if (!first) throw new Error("첫 검증 컷을 만들지 못했습니다.");
  const second = captureStudioBg3dShot(first, { id: "shot-b", name: "현재 컷" });
  if (!second) throw new Error("현재 검증 컷을 만들지 못했습니다.");
  return second;
}

describe("기상 패널의 정본 변경", () => {
  it.each(Studio3DAtmosphereEngine.getAllPresets().map(({ id }) => id))("%s의 실제 조명·거리 안개만 저장하고 다시 읽는다", (id) => {
    const before = scene(), original = JSON.stringify(before);
    const next = applyStudioBg3dAtmosphere(before, { kind: "preset", id });
    if (!next) throw new Error("기상 정본 변경 실패");
    const preset = Studio3DAtmosphereEngine.getPreset(id);
    expect(next.camera).toEqual(before.camera);
    expect(next.output).toEqual(before.output);
    expect(next.nodes).toEqual(before.nodes);
    expect(next.attachments).toEqual(before.attachments);
    expect(next.lighting.fill).toEqual(before.lighting.fill);
    expect(next.lighting.environment).toEqual(before.lighting.environment);
    expect(next.render).toEqual({ ...before.render, exposure: preset.lighting.exposure });
    expect(next.lighting.key.color).toBe(preset.lighting.sunColorHex.toLowerCase());
    expect(next.background.mode).toBe("color");
    expect(resolveStudioBg3dSceneFog(next.background)).toEqual(preset.fog.enabled
      ? { color: preset.fog.colorHex.toLowerCase(), near: preset.fog.near, far: preset.fog.far } : null);
    expect(resolveStudioBg3dAtmospherePreset(next)).toBe(id);
    expect(JSON.stringify(before)).toBe(original);
    const encoded = serializeStudioBg3dSceneDocument(next);
    if (!encoded) throw new Error("기상 정본 저장 실패");
    const reopened = parseStudioBg3dSceneDocument(encoded);
    expect(reopened).toEqual(next);
    expect(reopened).not.toHaveProperty("precipitation");
    expect(reopened?.background).not.toHaveProperty("heightFalloff");
    expect(reopened?.shots?.[0]).toEqual(before.shots?.[0]);
    const applied = applyStudioBg3dShot(reopened, "shot-b");
    expect(applied?.lighting).toEqual(next.lighting);
    expect(applied?.background).toEqual(next.background);
    expect(applied?.render.exposure).toBe(preset.lighting.exposure);
  });

  it("태양 변경은 방향만 바꾸고 다른 설정과 다른 컷을 유지한다", () => {
    const before = applyStudioBg3dAtmosphere(scene(), { kind: "preset", id: "golden-hour" });
    if (!before) throw new Error("기상 초기값 준비 실패");
    const next = applyStudioBg3dAtmosphere(before, { kind: "sun", azimuthDeg: 270, elevationDeg: 14 });
    if (!next) throw new Error("태양 방향 변경 실패");
    expect(readStudioBg3dAtmosphereSun(next).azimuthDeg).toBeCloseTo(270);
    expect(readStudioBg3dAtmosphereSun(next).elevationDeg).toBeCloseTo(14);
    expect(next.lighting.key.direction[0]).toBeLessThan(0);
    expect(next.lighting.key.direction[1]).toBeGreaterThan(0);
    expect({ ...next.lighting.key, direction: before.lighting.key.direction }).toEqual(before.lighting.key);
    expect(next.background).toEqual(before.background);
    expect(next.render).toEqual(before.render);
    expect(next.camera).toEqual(before.camera);
    expect(next.shots?.[0]).toEqual(before.shots?.[0]);
    expect(next.shots?.[1]?.lighting?.key?.direction).toEqual(next.lighting.key.direction);
    expect(resolveStudioBg3dAtmospherePreset(next)).toBeNull();
  });

  it.each([false, true])("기존 투명 배경(output=%s)과 블룸은 기상 프리셋을 적용해도 유지한다", (transparentBackground) => {
    const base = createDefaultStudioBg3dSceneDocument();
    const next = applyStudioBg3dAtmosphere({ ...base,
      background: { ...base.background, mode: "transparent" },
      output: { ...base.output, transparentBackground },
      render: { ...base.render, effects: { ...DEFAULT_STUDIO_BG3D_RENDER_EFFECTS, bloom: { enabled: true, intensity: 1, threshold: 1, radiusPx: 6 } } },
    }, { kind: "preset", id: "rainy-drizzle" });
    expect(next?.background.mode).toBe("color");
    expect(next?.output.transparentBackground).toBe(true);
    expect(next?.render.effects?.bloom).toMatchObject({ enabled: true, intensity: 1, threshold: 1, radiusPx: 6 });
  });

  it("불완전한 문서·알 수 없는 프리셋·범위 밖 수치를 기본값으로 대체하지 않는다", () => {
    expect(applyStudioBg3dAtmosphere({ kind: "studio-bg3d-scene", version: 3 }, { kind: "preset", id: "clear-noon" })).toBeNull();
    expect(applyStudioBg3dAtmosphere(scene(), { kind: "preset", id: "missing" })).toBeNull();
    for (const azimuthDeg of [Number.NaN, -1, 361]) {
      expect(applyStudioBg3dAtmosphere(scene(), { kind: "sun", azimuthDeg, elevationDeg: 10 })).toBeNull();
    }
    for (const elevationDeg of [Number.NaN, -91, 91]) {
      expect(applyStudioBg3dAtmosphere(scene(), { kind: "sun", azimuthDeg: 10, elevationDeg })).toBeNull();
    }
  });

  it("유효한 각도가 있어도 알 수 없는 명령 종류는 적용하지 않는다", () => {
    const result: unknown = Reflect.apply(applyStudioBg3dAtmosphere, undefined, [scene(), {
      kind: "unknown", azimuthDeg: 90, elevationDeg: 30,
    }]);
    expect(result).toBeNull();
  });
});
