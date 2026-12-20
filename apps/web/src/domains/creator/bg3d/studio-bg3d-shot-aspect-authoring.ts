import { normalizeStudioBg3dCaptureAspectRatio } from "../contracts/studio-bg3d-output-settings";
import { parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

/** 장면의 삽입 비율만 바꾼다. 선택한 컷과 다른 구도들의 원래 비율은 그대로 둔다. */
export function studioBg3dFramingOutput(
  output: StudioBg3dSceneDocument["output"],
  ratio: number | null | undefined,
): StudioBg3dSceneDocument["output"] | null {
  if (ratio === undefined || ratio === (output.exportAspectRatio ?? null)) return output;
  if (ratio !== null) {
    return normalizeStudioBg3dCaptureAspectRatio(ratio) === ratio ? { ...output, exportAspectRatio: ratio } : null;
  }
  const { exportAspectRatio: _previous, ...automatic } = output;
  return automatic;
}

export type StudioBg3dShotAspectScope = "current" | "selected" | "all";
interface StudioBg3dShotSizeOptions {
  readonly height: number;
  readonly keepShotRatios?: boolean;
}

export type StudioBg3dShotAspectCommand = (
  scope: StudioBg3dShotAspectScope,
  ratio: number | null,
  size?: StudioBg3dShotSizeOptions,
) => boolean;

/** 현재 구도와 적용 대상 컷을 한 번에 바꾼다. 이전 컷의 누락 필드는 선택하기 전까지 보존한다. */
export function editStudioBg3dShotAspect(
  document: StudioBg3dSceneDocument,
  scope: StudioBg3dShotAspectScope,
  selectedShotIds: readonly string[],
  ratio: number | null,
  size?: StudioBg3dShotSizeOptions,
): StudioBg3dSceneDocument | null {
  if (ratio !== null && normalizeStudioBg3dCaptureAspectRatio(ratio) !== ratio) return null;
  if (size && (!Number.isInteger(size.height) || size.height < 256 || size.height > 4096)) return null;
  if (scope !== "current" && scope !== "selected" && scope !== "all") return null;
  const shots = document.shots ?? [];
  const ids = new Set(scope === "current" ? document.activeShotId ? [document.activeShotId] : []
    : scope === "all" ? shots.map(shot => shot.id) : selectedShotIds);
  if (scope !== "current" && ids.size === 0) return null;
  if ([...ids].some(id => !shots.some(shot => shot.id === id))) return null;
  const updateCurrent = scope === "current" || (document.activeShotId !== undefined && ids.has(document.activeShotId));
  const keepRatios = scope !== "current" && size?.keepShotRatios;
  const { exportAspectRatio: previousRatio, ...automaticOutput } = document.output;
  const activeShot = shots.find(shot => shot.id === document.activeShotId);
  const shotRatio = (shot: typeof activeShot) => keepRatios
    ? shot?.output?.exportAspectRatio === undefined ? previousRatio ?? null : shot.output.exportAspectRatio
    : ratio;
  const outputRatio = shotRatio(activeShot);
  const output = updateCurrent ? {
    ...automaticOutput,
    ...(size ? { exportHeight: size.height } : {}),
    ...(outputRatio === null ? {} : { exportAspectRatio: outputRatio }),
  } : document.output;
  const serialized = serializeStudioBg3dSceneDocument({ ...document, output,
    ...(document.shots ? { shots: shots.map(shot => ids.has(shot.id)
      ? { ...shot, output: { ...shot.output, ...(size ? { exportHeight: size.height } : {}), exportAspectRatio: shotRatio(shot) } } : shot) } : {}),
  });
  return serialized === null ? null : parseStudioBg3dSceneDocument(serialized);
}

export function createStudioBg3dShotAspectCommand(input: {
  readonly readDocument: () => StudioBg3dSceneDocument | null;
  readonly readSelectedIds: () => readonly string[];
  readonly commit: (before: StudioBg3dSceneDocument, after: StudioBg3dSceneDocument) => void;
  readonly setError: (message: string | null) => void;
}): StudioBg3dShotAspectCommand {
  return (scope, ratio, size) => {
    const before = input.readDocument();
    if (!before) return false;
    const after = editStudioBg3dShotAspect(before, scope, input.readSelectedIds(), ratio, size);
    if (!after) { input.setError("비율을 적용할 컷과 출력 범위를 다시 확인해 주세요."); return false; }
    if (serializeStudioBg3dSceneDocument(before) !== serializeStudioBg3dSceneDocument(after)) input.commit(before, after);
    input.setError(null);
    return true;
  };
}
