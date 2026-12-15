import { parseStudioBg3dSectionPlanes, type StudioBg3dSectionPlane } from "../contracts/studio-bg3d-section-planes";
import { getSkyPreset, normalizePanoramaRotationDegrees } from "../workspace/background-3d-sky";
import { normalizeStudioBg3dEnvironmentSettings } from "./studio-bg3d-hdri-environment";
import { getStudioBg3dHdriEnvironmentAsset, isStudioBg3dHdriEnvironmentAssetId, resolveStudioBg3dHdriEnvironmentLocalUrl } from "./studio-bg3d-hdri-environment-assets";
import type { StudioBg3dEnvironmentSettings } from "./studio-bg3d-hdri-environment";
import type { StudioBg3dHdriFileTier } from "./studio-bg3d-hdri-environment-assets";
import type { StudioBg3dSkyPresetId } from "./studio-bg3d-scene-document-types";
import { parseStudioBg3dBackplateSettings, type StudioBg3dBackplateSettings } from "../contracts/studio-bg3d-scenery-settings";
import { parseStudioBg3dLocalLights, type StudioBg3dLocalLight } from "../contracts/studio-bg3d-local-lights";
import { parseStudioBg3dRenderEffects, type StudioBg3dRenderEffects } from "../contracts/studio-bg3d-render-effects";
import { parseStudioBg3dOutputObjectScope, type StudioBg3dOutputObjectScope } from "../contracts/studio-bg3d-output-object-scope";

export type StudioBg3dCaptureEnvironmentOwner = "hdri" | "panorama" | "backplate" | "color" | "none";
export type StudioBg3dCaptureEnvironmentProducerOwner = StudioBg3dCaptureEnvironmentOwner | "local-lights" | "render-effects" | "object-scope" | "section-planes";
export interface StudioBg3dCaptureEnvironmentIntentInput {
  readonly settings: StudioBg3dEnvironmentSettings;
  readonly fileTier: StudioBg3dHdriFileTier;
  readonly skyPresetId: StudioBg3dSkyPresetId;
  readonly panoramaRotationDegrees: number;
  readonly immersiveAr: boolean;
  /** 투명 배경 모드에서는 IBL 조명은 유지하되 보이는 장면 배경(scene.background)만 비운다. */
  readonly transparentBackground?: boolean;
  readonly backplate?: StudioBg3dBackplateSettings | null;
  readonly backplateColor?: string;
  readonly localLights?: readonly StudioBg3dLocalLight[];
  readonly renderEffects?: StudioBg3dRenderEffects | null;
  readonly objectScope?: StudioBg3dOutputObjectScope | null;
  readonly sectionPlanes?: readonly StudioBg3dSectionPlane[];
  /** 명시한 단색 배경은 IBL을 유지하면서 파노라마·HDRI의 보이는 배경보다 우선한다. */
  readonly backgroundColor?: string;
}
export interface StudioBg3dCaptureEnvironmentIntent extends StudioBg3dCaptureEnvironmentIntentInput {
  readonly fingerprint: string;
  readonly environment: StudioBg3dCaptureEnvironmentOwner;
  readonly background: StudioBg3dCaptureEnvironmentOwner;
  readonly hdriUrl: string | null;
}

/** 문서/렌더 요청만 사용한다. 실제 Scene 포인터나 로딩 중 표시값을 기대값으로 역추론하지 않는다. */
export function createStudioBg3dCaptureEnvironmentIntent(input: StudioBg3dCaptureEnvironmentIntentInput): StudioBg3dCaptureEnvironmentIntent {
  const settings = input.settings;
  if ((input.fileTier !== "1k" && input.fileTier !== "2k") || typeof input.immersiveAr !== "boolean"
    || (input.transparentBackground !== undefined && typeof input.transparentBackground !== "boolean")
    || (input.backgroundColor !== undefined && (typeof input.backgroundColor !== "string" || !/^#[0-9a-f]{6}$/iu.test(input.backgroundColor)))
    || !Number.isFinite(input.panoramaRotationDegrees) || getSkyPreset(input.skyPresetId).id !== input.skyPresetId
    || !settings || (settings.source !== "hdri" && settings.source !== "procedural")
    || !Number.isFinite(settings.intensity) || settings.intensity < 0 || settings.intensity > 4
    || !Number.isFinite(settings.rotationDegrees) || typeof settings.useAsBackground !== "boolean"
    || (settings.source === "hdri" ? !isStudioBg3dHdriEnvironmentAssetId(settings.assetId) : settings.assetId !== null)) {
    throw new TypeError("캡처 환경의 정본 요청을 확인하지 못했어요.");
  }
  const copied = Object.freeze(normalizeStudioBg3dEnvironmentSettings(settings));
  const localLights = input.localLights === undefined ? undefined : parseStudioBg3dLocalLights(input.localLights);
  const sectionPlanes = input.sectionPlanes === undefined ? [] : parseStudioBg3dSectionPlanes(input.sectionPlanes);
  const renderEffects = input.renderEffects === undefined ? null : parseStudioBg3dRenderEffects(input.renderEffects);
  const objectScope = parseStudioBg3dOutputObjectScope(input.objectScope);
  const transparentBackground = input.transparentBackground === true;
  const backplate = input.backplate ? parseStudioBg3dBackplateSettings(input.backplate) : null;
  const visibleBackplate = backplate?.enabled && !input.immersiveAr && !transparentBackground ? backplate : null;
  const backplateColor = input.backplateColor ?? "#ffffff";
  if (visibleBackplate && !/^#[0-9a-f]{6}$/u.test(backplateColor)) throw new TypeError("배경 이미지의 바탕색을 확인하지 못했어요.");
  const backgroundColor = input.immersiveAr || transparentBackground || visibleBackplate ? undefined : input.backgroundColor?.toLowerCase();
  const environment = input.immersiveAr ? "none" : copied.source === "hdri" ? "hdri" : "panorama";
  const background = input.immersiveAr || transparentBackground
    ? "none"
    : visibleBackplate ? "backplate" : backgroundColor !== undefined ? "color" : copied.source === "hdri" && copied.useAsBackground ? "hdri" : "panorama";
  const asset = copied.source === "hdri" ? getStudioBg3dHdriEnvironmentAsset(copied.assetId) : undefined;
  const hdriUrl = asset && !input.immersiveAr ? resolveStudioBg3dHdriEnvironmentLocalUrl(asset, input.fileTier) : null;
  const value: Omit<StudioBg3dCaptureEnvironmentIntent, "fingerprint"> = { settings: copied, fileTier: input.fileTier, skyPresetId: input.skyPresetId,
    panoramaRotationDegrees: normalizePanoramaRotationDegrees(input.panoramaRotationDegrees),
    immersiveAr: input.immersiveAr, ...(transparentBackground ? { transparentBackground: true } : {}),
    ...(backgroundColor !== undefined ? { backgroundColor } : {}),
    ...(visibleBackplate ? { backplate: visibleBackplate, backplateColor } : {}), ...(localLights ? { localLights } : {}), ...(renderEffects ? { renderEffects } : {}), ...(objectScope ? { objectScope } : {}), ...(sectionPlanes.length ? { sectionPlanes } : {}), environment, background, hdriUrl };
  // 키 순서를 고정한다. 0 intensity도 실제 HDRI 요청이며 임의 none/품질 저하로 바꾸지 않는다.
  const fingerprint = JSON.stringify({ version: 1, source: copied.source, assetId: copied.assetId,
    intensity: copied.intensity, rotationDegrees: copied.rotationDegrees, useAsBackground: copied.useAsBackground,
    fileTier: value.fileTier, skyPresetId: value.skyPresetId, panoramaRotationDegrees: value.panoramaRotationDegrees,
    immersiveAr: value.immersiveAr, ...(transparentBackground ? { transparentBackground: true } : {}),
    ...(backgroundColor !== undefined ? { backgroundColor } : {}),
    ...(visibleBackplate ? { backplate: visibleBackplate, backplateColor } : {}), ...(localLights ? { localLights } : {}), ...(renderEffects ? { renderEffects } : {}), ...(objectScope ? { objectScope } : {}), ...(sectionPlanes.length ? { sectionPlanes } : {}), environment, background, hdriUrl });
  return Object.freeze({ ...value, fingerprint });
}
