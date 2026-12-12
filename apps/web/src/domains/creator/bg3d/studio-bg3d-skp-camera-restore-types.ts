import type { Object3D } from "three";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document-types";
import type { StudioBg3dSkpSceneSource } from "./studio-bg3d-skp-scene-source";
import type { StudioBg3dSkpSourceReadHost } from "./studio-bg3d-skp-source-read-command";
import type { StudioBg3dThreeHierarchyEntity } from "./studio-bg3d-three-hierarchy";

export interface StudioBg3dSkpCameraRequest {
  readonly scopeKey: string;
  readonly pageKey: string;
  /** 원근 카메라의 FOV를 세로 화각 기준으로 해석해 추정 적용할 때 true. 기본값 false(원본 계약 유지). */
  readonly allowPerspectiveVerticalFovEstimate?: boolean;
}

export type StudioBg3dSkpCameraResult =
  | { readonly ok: true; readonly camera: StudioBg3dCameraSettings; readonly pageName: string }
  | { readonly ok: false; readonly code: "unavailable" | "selection-changed" | "source-unavailable" | "unsupported-camera" | "unsupported-transform" | "invalid-camera" | "commit-rejected"; readonly messageKo: string };

export type StudioBg3dApplySkpSourceCamera = (request: StudioBg3dSkpCameraRequest) => Promise<StudioBg3dSkpCameraResult>;

export interface StudioBg3dSkpShotImportRequest extends Omit<StudioBg3dSkpCameraRequest, "pageKey"> {
  readonly pageKeys: readonly string[];
  /** 화면에 표시한 원본과의 비교에만 사용한다. 실제 카메라는 현재 캐시에서 읽는다. */
  readonly expectedSource?: StudioBg3dSkpSceneSource;
}

export type StudioBg3dSkpShotImportResult =
  | { readonly ok: true; readonly added: number; readonly skipped: number; readonly estimated: number; readonly shotIds: readonly string[] }
  | Extract<StudioBg3dSkpCameraResult, { readonly ok: false }>
  | { readonly ok: false; readonly code: "invalid-request" | "no-new-shots" | "budget-exceeded" | "scene-changed"; readonly messageKo: string };

export type StudioBg3dImportSkpSourceShots = (request: StudioBg3dSkpShotImportRequest) => Promise<StudioBg3dSkpShotImportResult>;

/** 실제 선택·정본 계층·렌더 캐시를 읽고 기존 렌즈 명령 한 번으로 확정한다. */
export interface StudioBg3dSkpCameraRestoreHost extends Omit<StudioBg3dSkpSourceReadHost, "physicsRuntimeSourceRef" | "modelRootCacheRef"> {
  readonly physicsRuntimeSourceRef?: { readonly current: {
    readonly customModels: readonly (StudioBg3dThreeHierarchyEntity & { readonly modelId: string; readonly name?: string })[];
    readonly primitives: readonly StudioBg3dThreeHierarchyEntity[];
  } };
  readonly modelRootCacheRef?: { readonly current: ReadonlyMap<string, { readonly root: Object3D; readonly runtimeVariant: string; readonly record: { readonly id: string } }> };
  readonly viewportApiRef?: { readonly current: { readView(): StudioBg3dCameraSettings } | null };
  readonly cameraLensInteractionLocked?: () => boolean;
  readonly updateCameraLens?: (patch: (view: StudioBg3dCameraSettings) => Partial<StudioBg3dCameraSettings>) => boolean;
}
