import {
  Studio3DAtmosphereEngine,
  type Studio3DAtmospherePreset,
  type WeatherPresetId,
} from "../scene-3d/studio-3d-atmosphere-weather";
import { applyStudio3dLightingSettings, patchStudio3dSceneBackground } from "./studio-bg3d-grade-plates";
import {
  normalizeStudioBg3dLightDirection,
  studioBg3dLightAnglesToDirection,
  studioBg3dLightDirectionToAngles,
} from "./studio-bg3d-light-direction";
import {
  parseStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument,
  type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";

export type StudioBg3dAtmosphereCommand =
  | { readonly kind: "preset"; readonly id: string }
  | { readonly kind: "sun"; readonly azimuthDeg: number; readonly elevationDeg: number };

/** 기존 renderer가 읽는 조명·단색 배경·거리 안개만 적용한다. 강수·구름·높이 안개는 포함하지 않는다. */
function applyPreset(document: StudioBg3dSceneDocument, preset: Studio3DAtmospherePreset): StudioBg3dSceneDocument {
  const preserveTransparent = document.background.mode === "transparent" || document.output.transparentBackground;
  const background = patchStudio3dSceneBackground(document, {
    mode: "color",
    color: preset.lighting.ambientSkyColorHex,
  });
  const lighting = applyStudio3dLightingSettings(background, {
    ambientColor: preset.lighting.ambientSkyColorHex,
    ambientIntensity: preset.lighting.ambientIntensity,
    key: {
      ...document.lighting.key,
      color: preset.lighting.sunColorHex,
      direction: normalizeStudioBg3dLightDirection(preset.lighting.sunDirection),
      intensity: preset.lighting.sunIntensity,
    },
  });
  return {
    ...lighting,
    background: {
      ...lighting.background,
      fogEnabled: preset.fog.enabled,
      fogColor: preset.fog.colorHex,
      fogNear: preset.fog.near,
      fogFar: preset.fog.far,
    },
    render: { ...lighting.render, exposure: preset.lighting.exposure },
    output: { ...lighting.output, transparentBackground: preserveTransparent },
  };
}

/** 카탈로그의 0~360도 방위를 기존 정본의 -180~180도 변환으로 읽고 쓴다. */
export function readStudioBg3dAtmosphereSun(document: StudioBg3dSceneDocument) {
  const angles = studioBg3dLightDirectionToAngles(document.lighting.key.direction);
  return { azimuthDeg: (angles.azimuthDeg + 360) % 360, elevationDeg: angles.elevationDeg };
}

export function resolveStudioBg3dAtmospherePreset(document: StudioBg3dSceneDocument): WeatherPresetId | null {
  const close = (left: number, right: number) => Math.abs(left - right) <= 1e-9;
  return Studio3DAtmosphereEngine.getAllPresets().find((preset) => {
    const direction = normalizeStudioBg3dLightDirection(preset.lighting.sunDirection);
    return (document.background.mode === "color" || document.background.mode === "transparent")
      && document.background.color === preset.lighting.ambientSkyColorHex.toLowerCase()
      && document.background.fogEnabled === preset.fog.enabled
      && document.background.fogColor === preset.fog.colorHex.toLowerCase()
      && document.background.fogNear === preset.fog.near && document.background.fogFar === preset.fog.far
      && document.lighting.ambientColor === preset.lighting.ambientSkyColorHex.toLowerCase()
      && close(document.lighting.ambientIntensity, preset.lighting.ambientIntensity)
      && document.lighting.key.color === preset.lighting.sunColorHex.toLowerCase()
      && close(document.lighting.key.intensity, preset.lighting.sunIntensity)
      && direction.every((component, index) => close(component, document.lighting.key.direction[index] ?? Number.NaN))
      && close(document.render.exposure, preset.lighting.exposure);
  })?.id ?? null;
}

/** 완전한 정본만 받아 현재 컷까지 한 번에 반영한다. 카메라·선택·객체·출력 스타일은 보존한다. */
export function applyStudioBg3dAtmosphere(
  document: unknown,
  command: StudioBg3dAtmosphereCommand,
): StudioBg3dSceneDocument | null {
  const encoded = serializeStudioBg3dSceneDocument(document);
  const canonical = encoded ? parseStudioBg3dSceneDocument(encoded) : null;
  if (!canonical) return null;
  let next: StudioBg3dSceneDocument;
  if (command.kind === "preset") {
    const preset = Studio3DAtmosphereEngine.getAllPresets().find(({ id }) => id === command.id);
    if (!preset) return null;
    next = applyPreset(canonical, preset);
  } else if (command.kind === "sun") {
    if (!Number.isFinite(command.azimuthDeg) || command.azimuthDeg < 0 || command.azimuthDeg > 360
      || !Number.isFinite(command.elevationDeg) || command.elevationDeg < -90 || command.elevationDeg > 90) return null;
    const azimuthDeg = command.azimuthDeg > 180 ? command.azimuthDeg - 360 : command.azimuthDeg;
    next = applyStudio3dLightingSettings(canonical, { key: {
      ...canonical.lighting.key,
      direction: studioBg3dLightAnglesToDirection({ azimuthDeg, elevationDeg: command.elevationDeg }),
    } });
  } else return null;
  const candidate: StudioBg3dSceneDocument = {
    ...next,
    ...(next.shots ? { shots: next.shots.map((shot) => shot.id !== next.activeShotId ? shot : {
      ...shot,
      ...(command.kind === "preset" ? {
        background: { ...shot.background, ...next.background },
        render: { ...shot.render, exposure: next.render.exposure },
        output: { ...shot.output, transparentBackground: next.output.transparentBackground },
        lighting: { ...shot.lighting, ambientColor: next.lighting.ambientColor,
          ambientIntensity: next.lighting.ambientIntensity, key: { ...next.lighting.key } },
      } : { lighting: { ...shot.lighting, key: { ...shot.lighting?.key, direction: next.lighting.key.direction } } }),
    }) } : {}),
  };
  const serialized = serializeStudioBg3dSceneDocument(candidate);
  return serialized ? parseStudioBg3dSceneDocument(serialized) : null;
}
