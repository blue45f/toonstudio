/**
 * 머리 모델 불러오기 — 공개 에셋 URL을 내려받아 파일 가져오기 경로에 넘긴다.
 *
 * 가져오기(`importModelFiles`, 에디터 호스트의 `importMarketplaceModelFiles`)는
 * 검증·저장·장면 배치·선택까지 맡으므로, 성공하면 페인트 패널이 곧바로 그
 * 모델을 대상으로 연다. 내려받기나 가져오기가 실패하면 false를 돌려주고
 * 장면은 바꾸지 않는다.
 *
 * 권리는 호출자가 넘긴다(에디터는 `DEFAULT_BG3D_MODEL_RIGHTS`를 쓴다). 이
 * 모듈은 런타임 의존성을 두지 않아 sparse worktree에서도 테스트가 돈다.
 */

import type { Bg3dModelImportItem } from "./bg3d-model-library";
import type { StudioBg3dHeadPaintModel } from "./studio-bg3d-head-paint-models";

export type StudioBg3dHeadPaintModelImporter = (
  files: readonly File[],
  rights: NonNullable<Bg3dModelImportItem["rights"]>,
) => Promise<boolean>;

export interface StudioBg3dHeadPaintModelLoadDeps {
  /** 주입하지 않으면 전역 fetch로 같은 경로 GLB를 내려받는다. */
  readonly fetchModel?: (url: string) => Promise<Blob>;
  readonly importModelFiles: StudioBg3dHeadPaintModelImporter;
  readonly rights: NonNullable<Bg3dModelImportItem["rights"]>;
}

export async function loadStudioBg3dHeadPaintModel(
  model: StudioBg3dHeadPaintModel,
  deps: StudioBg3dHeadPaintModelLoadDeps,
): Promise<boolean> {
  const fetchModel = deps.fetchModel ?? (async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error("head-paint-model-fetch-failed");
    return response.blob();
  });
  let blob: Blob;
  try {
    blob = await fetchModel(model.assetUrl);
  } catch {
    return false;
  }
  const file = new File([blob], model.fileName, { type: "model/gltf-binary" });
  try {
    return await deps.importModelFiles([file], deps.rights);
  } catch {
    return false;
  }
}
