import { getLang } from "@/shared/lib/i18n";
import { readStudioBg3dObjectWorldBounds } from "./studio-bg3d-camera-application";
import { studioBg3dPositionAtContact } from "./studio-bg3d-import-placement";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import { StudioBg3dModelPlacementAdmissionError } from "./studio-bg3d-model-placement-admission";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import type { StudioStageInitialCamera } from "./studio-bg3d-stage-import";

export type StudioBg3dGlbImportMode = "library" | "spread";
type Context = Pick<StudioBg3dModelImportActionsContext,
  | "primitiveObjectsRef" | "genericModelClassifications" | "physicsRuntimeSourceRef"
  | "captureInFlightRef" | "isRestoringScene" | "sceneRestoreAbortRef" | "isPropLayoutBlocked"
  | "placementSessionRef" | "destructiveMutationGuardRef">;
type Bounds = ReturnType<typeof measureStudioBg3dPlacementAsset>;
const copy = (ko: string, en: string) => getLang() === "en" ? en : ko;

function refuse(ko: string, en: string): never {
  throw new StudioBg3dModelPlacementAdmissionError("invalid-placement-budget", copy(ko, en));
}

export function assertStudioBg3dGlbSelection(files: readonly File[], mode: StudioBg3dGlbImportMode) {
  if (files.some(file => !/\.glb$/iu.test(file.name))) {
    refuse("연결 파일이 없는 GLB만 선택해 주세요. 다른 형식은 일반 가져오기를 이용해 주세요.",
      "Select self-contained GLB files only. Use the standard import for other formats.");
  }
  if (mode === "spread" && files.length < 2) {
    refuse("함께 펼쳐 놓을 GLB 소품을 두 개 이상 선택해 주세요.", "Choose at least two GLB props to lay out together.");
  }
}

export function studioBg3dGlbImportNotice(mode: StudioBg3dGlbImportMode, count: number) {
  return mode === "library"
    ? copy(`GLB ${count}개를 기기 보관함에서 사용할 수 있어요. 장면은 그대로예요.`,
      `${count} GLB files are available in your device library. The scene is unchanged.`)
    : copy(`소품 ${count}개를 펼쳐 놓았어요. 실행 취소해도 보관함에는 남아요.`,
      `Laid out ${count} props. Undo keeps the files in your library.`);
}

/** 기존 장면은 움직이지 않는다. 원본의 중심이 원점에서 멀거나 모델마다 바닥 높이가 달라도 실측 경계로 맞춘다. */
export function createStudioBg3dPropImportLayout(ctx: Context) {
  const scene = ctx.physicsRuntimeSourceRef.current;
  const measurements = new Map<string, Bounds>();
  const isCurrent = () => ctx.physicsRuntimeSourceRef.current === scene
    && !ctx.captureInFlightRef.current && !ctx.isRestoringScene && !ctx.sceneRestoreAbortRef.current
    && !ctx.destructiveMutationGuardRef.current.blocksClose && ctx.placementSessionRef.current.phase !== "preview"
    && !ctx.isPropLayoutBlocked?.();
  const assertReady = (distinctCount?: number) => {
    if (!isCurrent()) refuse("장면이 바뀌었거나 다른 작업이 진행 중이에요. 장면을 확인한 뒤 다시 배치해 주세요.",
      "The scene changed or is busy. Check the scene and try again.");
    if (distinctCount !== undefined && distinctCount < 2) {
      refuse("같은 GLB는 보관함에 한 번만 담았어요. 서로 다른 소품을 두 개 이상 골라 주세요.",
        "Identical GLBs are stored once. Choose at least two different props.");
    }
  };
  const measure = (entry: StudioBg3dModelRootCacheEntry, imageCharacter: boolean) => {
    const id = entry.record.id;
    const role = ctx.genericModelClassifications.get(id);
    if (imageCharacter || role === "character" || role === "creature" || entry.metrics.skins || entry.joints.length) {
      refuse("보관함에 저장했어요. 인물이나 뼈대가 있는 모델은 따로 배치해 주세요.",
        "Saved to your library. Place characters and rigged models separately.");
    }
    measurements.set(id, measureStudioBg3dPlacementAsset(entry.root));
  };

  // 가져오기 도중 만든 인스턴스만 수정한다. 장면 이력·첨부·카메라는 기존 커밋 경계에서 한 번에 반영한다.
  function arrange(models: BgCustomModelInstance[]): StudioStageInitialCamera | undefined {
    assertReady(models.length);
    const items = models.map(model => {
      const bounds = measurements.get(model.modelId);
      if (!bounds) refuse("소품 크기를 확인하지 못했어요.", "Could not measure the props.");
      const [w, h, d] = bounds.size, scale = model.scale[0];
      return { model, foot: bounds.localInsertionPoint, width: w * scale, height: h * scale, depth: d * scale };
    }).sort((a, b) => b.height - a.height);
    const columns = Math.ceil(Math.sqrt(items.length));
    const gap = Math.max(0.05, Math.min(0.5, Math.max(...items.map(item => item.width)) * 0.12));
    const rows = [];
    for (let i = 0; i < items.length; i += columns) {
      const cells = items.slice(i, i + columns);
      rows.push({ cells, depth: Math.max(...cells.map(item => item.depth)),
        width: cells.reduce((sum, item) => sum + item.width, 0) + (cells.length - 1) * gap });
    }
    const width = Math.max(...rows.map(row => row.width));
    const depth = rows.reduce((sum, row) => sum + row.depth, 0) + (rows.length - 1) * gap;
    const height = Math.max(...items.map(item => item.height));
    let center = 0;
    for (const { id } of [...scene.primitives, ...scene.customModels]) {
      const bounds = readStudioBg3dObjectWorldBounds(ctx.primitiveObjectsRef?.current.get(id));
      if (!bounds) refuse("기존 물체의 위치를 확인하지 못했어요. 장면이 다 보이면 다시 시도해 주세요.",
        "Could not measure existing objects. Try again when the scene is ready.");
      center = Math.max(center, bounds.max[0] + gap + width / 2);
    }
    let z = -depth / 2;
    for (const row of rows) {
      let x = center - row.width / 2;
      for (const item of row.cells) {
        const position = studioBg3dPositionAtContact([x + item.width / 2, 0, z + row.depth / 2],
          item.foot, 0, item.model.scale[0]);
        if (!position.every(v => Number.isFinite(v) && Math.abs(v) <= 10_000)) {
          refuse("바닥에 펼칠 공간이 부족해요. 소품을 나눠서 가져와 주세요.", "Not enough room. Import fewer props at a time.");
        }
        item.model.position = position;
        x += item.width + gap;
      }
      z += row.depth + gap;
    }
    if (scene.primitives.length || scene.customModels.length) return;
    // 빈 장면의 첫 구도만 제안한다. 사용자가 건드린 구도는 공통 카메라 검사에서 유지된다.
    const eye = Math.max(0.4, Math.hypot(width, height, depth) * 1.2);
    return { target: [0, height / 2, 0], position: [0, height / 2 + eye, eye], fovDegrees: 40 };
  }
  return { measure, arrange, isCurrent, assertReady };
}
