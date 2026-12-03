import { matchesStudioVrmCutPerformance } from "../../vrm/studio-vrm-linked-cut-frame";
import {
  migrateStudioVrmSceneDocument, parseStudioVrmLegacyFragment, serializeStudioVrmSceneDocument,
} from "../../vrm/studio-vrm-scene-document";
import { SAMPLE_VRMS } from "../../vrm/vrm-library";
import { StudioProjectArchiveError } from "./studio-project-archive-primitives";

/** 포저 PNG를 ZIP의 래스터와 재편집 가능한 장면으로 분리한다. */
export function archiveStudioVrmImageFragment(
  src: string, existingScene: unknown, metadata: Record<string, unknown>, pointer: string,
) {
  const fragment = parseStudioVrmLegacyFragment(src, { bundledModels: SAMPLE_VRMS });
  if (!fragment) throw new StudioProjectArchiveError("PROJECT_INVALID", "legacyFigureFragmentParseFailed", { pointer });

  if (existingScene !== undefined) {
    // 포저가 같은 프레임에서 만든 정규 원고와 PNG인 경우에만 두 출처를 합친다.
    const scene = migrateStudioVrmSceneDocument(existingScene);
    const sameModel = scene?.model.source === "bundled"
      ? fragment.status === "resolved" && metadata.modelId === scene.model.id
      : fragment.status === "unresolved-model" && Boolean(fragment.modelId) && fragment.modelName === scene?.model.name;
    if (!scene || metadata.tool !== "vrm-poser" || metadata.version !== 3
      || !sameModel || !matchesStudioVrmCutPerformance(scene, metadata)) {
      throw new StudioProjectArchiveError("PROJECT_INVALID", "legacyFigureFragmentParseFailed", { pointer });
    }
    const selection = !scene.presetSelection && fragment.status === "resolved" ? fragment.document.presetSelection : undefined;
    const selected = selection && migrateStudioVrmSceneDocument({ ...scene, presetSelection: selection });
    return { src: fragment.rasterSrc, vrmScene: selected ? structuredClone(selected) : existingScene };
  }

  if (fragment.status === "unresolved-model") {
    throw new StudioProjectArchiveError("PROJECT_INVALID", "legacyVrmReopenRequired", { pointer });
  }
  const serialized = serializeStudioVrmSceneDocument(fragment.document);
  if (!serialized) throw new StudioProjectArchiveError("PROJECT_INVALID", "legacyFigureSceneNotCanonical", { pointer });
  return { src: fragment.rasterSrc, vrmScene: JSON.parse(serialized) as unknown };
}
