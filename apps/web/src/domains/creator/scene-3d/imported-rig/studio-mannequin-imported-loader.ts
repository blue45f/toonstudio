import type { WebGLRenderer } from "three";

import { resolveDeviceQuality } from "../../bg3d/studio-bg3d-editor-derivations";
import { importVerifiedBg3dModelsAtomicallyV12, admitStoredBg3dModelForRenderingV12, createStudioBg3dModelAttachment, getStoredBg3dModelByHashV12 } from "../../bg3d/studio-bg3d-model-library-loader";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "../../bg3d/studio-bg3d-scene-document";
import { deriveStudioBg3dSessionGlbValidationPolicy } from "../../bg3d/studio-bg3d-session-glb-policy";
import { loadVerifiedStudioBg3dGlbWithThree } from "../../workspace/background-3d-model";
import { createStudioMannequinImportedCandidate } from "./studio-mannequin-imported-candidate";
import type { StudioMannequinImportedActorState } from "./studio-mannequin-imported-state";

export interface StudioMannequinImportedLoadOptions {
  readonly host: HTMLElement | null;
  readonly renderer?: WebGLRenderer;
  readonly signal: AbortSignal;
  readonly cumulativeUsedBytes?: number;
  readonly onStage?: (stage: "converting" | "storing" | "verifying" | "loading") => void;
}
function current(options: StudioMannequinImportedLoadOptions) {
  if (options.signal.aborted) throw new DOMException("Imported mannequin load was cancelled.", "AbortError");
}
function policy(options: StudioMannequinImportedLoadOptions) {
  const document = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
  return deriveStudioBg3dSessionGlbValidationPolicy(document, resolveDeviceQuality(document, options.host));
}
async function loadStored(
  record: NonNullable<Awaited<ReturnType<typeof getStoredBg3dModelByHashV12>>>,
  options: StudioMannequinImportedLoadOptions,
  attachmentId?: string,
) {
  current(options);
  const validation = policy(options);
  const used = options.cumulativeUsedBytes ?? 0;
  if (!Number.isSafeInteger(used) || used < 0
    || used + record.byteSize > validation.budgets[validation.profile].complexity.maxModelBytes) {
    throw new Error("The mannequin models exceed this device's scene model budget.");
  }
  options.onStage?.("verifying");
  const verification = await admitStoredBg3dModelForRenderingV12(record.id, {
    profile: validation.profile, budgets: validation.budgets, signal: options.signal,
  });
  current(options);
  // 문서의 권리 정보를 신뢰하지 않고 저장 레코드의 정본으로 공개 attachment를 다시 만든다.
  const model = await createStudioBg3dModelAttachment(record, attachmentId ? { attachmentId } : {});
  current(options); options.onStage?.("loading");
  const loaded = await loadVerifiedStudioBg3dGlbWithThree(verification, validation.budgets[validation.profile], {
    renderer: options.renderer,
  });
  if (!loaded.ok) throw new Error(loaded.message);
  if (options.signal.aborted) { loaded.dispose(); current(options); }
  return createStudioMannequinImportedCandidate({ root: loaded.root, model, dispose: loaded.dispose,
    maximumModelBytes: validation.budgets[validation.profile].complexity.maxModelBytes });
}

/** 선택 파일은 기존 worker 변환 → 검증 저장 → 저장 blob 재검증을 모두 통과한다. */
export async function importStudioMannequinModelFiles(files: readonly File[], options: StudioMannequinImportedLoadOptions) {
  current(options);
  const primary = files.filter(file => /\.(?:glb|fbx)$/iu.test(file.name));
  if (primary.length !== 1 || files.some(file => !/\.(?:glb|fbx|bin|png|jpe?g|webp)$/iu.test(file.name))) {
    throw new Error("Select one GLB or FBX humanoid and its local texture files.");
  }
  const validation = policy(options);
  options.onStage?.("converting");
  // 기존 동적 진입 경계를 유지하고 chunk를 읽는 동안 취소된 요청은 실행하지 않는다.
  const { convertStudioBg3dModelFilesToGlb } = await import("../../bg3d/studio-bg3d-model-import");
  current(options);
  const converted = await convertStudioBg3dModelFilesToGlb([...files], {
    profile: validation.profile, budgets: validation.budgets, signal: options.signal,
  });
  current(options);
  if (converted.length !== 1) throw new Error("A single imported humanoid model is required.");
  options.onStage?.("storing");
  const records = await importVerifiedBg3dModelsAtomicallyV12(converted.map(file => ({ file })), {
    profile: validation.profile, budgets: validation.budgets, signal: options.signal,
  });
  current(options);
  const record = records[0];
  if (records.length !== 1 || !record) throw new Error("The verified humanoid model could not be stored.");
  return loadStored(record, options);
}

/** JSON의 내부 key/URL을 받지 않고 정본 hash로 저장 자산을 재검증해 복원한다. */
export async function restoreStudioMannequinImportedModel(state: StudioMannequinImportedActorState, options: StudioMannequinImportedLoadOptions) {
  current(options);
  const record = await getStoredBg3dModelByHashV12(state.model.hash, { signal: options.signal });
  current(options);
  if (!record || record.contentHash !== state.model.hash || record.byteSize !== state.model.byteSize) {
    throw new Error("The stored model for this pose is unavailable. Import the original model again.");
  }
  return loadStored(record, options, state.model.id);
}
