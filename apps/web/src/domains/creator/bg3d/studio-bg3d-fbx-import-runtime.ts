import type { Group } from "three";

import { disposeStudioBg3dThreeResources } from "../workspace/background-3d-model";
import type { createStudioBg3dTrackedLoadingManager } from "./studio-bg3d-import-loading-manager";
import { removeStudioBg3dFbxRuntimeTransformMetadata } from "./studio-bg3d-fbx-runtime-metadata";
import { throwIfAborted, type StudioBg3dParsedExportCandidate } from "./studio-bg3d-model-import-shared";

type TrackedLoadingManager = Awaited<ReturnType<typeof createStudioBg3dTrackedLoadingManager>>;

/** 파일 읽기 뒤 FBX 파싱·연결 자산 대기·취소와 임시 계산 정보 정리를 함께 소유한다. */
export async function parseStudioBg3dFbxImportRuntime(
  bytes: ArrayBuffer,
  tracked: TrackedLoadingManager,
  signal?: AbortSignal,
): Promise<StudioBg3dParsedExportCandidate> {
  throwIfAborted(signal);
  const { FBXLoader } = await import("three/examples/jsm/loaders/FBXLoader.js");
  throwIfAborted(signal);
  let root: Group | null = null;
  try {
    root = new FBXLoader(tracked.manager).parse(bytes, "");
    throwIfAborted(signal);
    await tracked.waitForIdle(signal);
    throwIfAborted(signal);
    removeStudioBg3dFbxRuntimeTransformMetadata(root);
    return { root, animations: root.animations };
  } catch (error) {
    if (root) disposeStudioBg3dThreeResources(root);
    throw error;
  }
}
