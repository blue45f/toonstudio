/**
 * 3D 워크벤치 허브의 MatCap·MToon·표면 재질 섹션과 빈 무대 1클릭 샘플 배치 빌더.
 * 선택된 물체가 없어도 재질 카탈로그를 자유롭게 탐색할 수 있고, 빈 무대에서는
 * 바닥·벽 샘플 무대를 한 번에 배치해 즉시 재질을 입힐 수 있게 안내한다.
 */
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import { StudioBg3dMatCapStudioPanel } from "./StudioBg3dMatCapStudioPanel";

function createBg3dSampleStagePrimitives(): readonly BgPrimitive[] {
  const stamp = Date.now().toString(36);
  return Object.freeze([
    {
      id: `sample-stage-floor-${stamp}`,
      name: "샘플 무대 바닥",
      kind: "box",
      position: [0, 0.05, 0],
      rotation: [0, 0, 0],
      scale: [6, 0.1, 6],
      color: "#dfd8cc",
    },
    {
      id: `sample-stage-wall-${stamp}`,
      name: "샘플 무대 뒷벽",
      kind: "box",
      position: [0, 1.55, -2.95],
      rotation: [0, 0, 0],
      scale: [6, 3, 0.1],
      color: "#ece7dd",
    },
  ]);
}

export interface StudioBg3dMatCapWorkbenchSectionProps {
  readonly disabled: boolean;
  readonly selectedMaterialId?: string | null;
  readonly applyReady?: boolean;
  readonly stageObjectCount?: number;
  readonly selectedObjectCount?: number;
  readonly onApplySurfaceMaterial?: (id: string) => boolean;
  readonly onInsertScenePrimitives?: (primitives: readonly BgPrimitive[], labelKo: string) => boolean;
  readonly onSummary: (summary: string) => void;
}

export function StudioBg3dMatCapWorkbenchSection({
  disabled,
  selectedMaterialId = null,
  applyReady = false,
  stageObjectCount,
  selectedObjectCount,
  onApplySurfaceMaterial,
  onInsertScenePrimitives,
  onSummary,
}: StudioBg3dMatCapWorkbenchSectionProps) {
  const handleInsertSampleStage = onInsertScenePrimitives
    ? () => {
        onInsertScenePrimitives(createBg3dSampleStagePrimitives(), "샘플 바닥·벽 무대");
      }
    : undefined;

  return (
    <StudioBg3dMatCapStudioPanel
      disabled={disabled}
      onApplyShader={(preset) => onSummary(`셰이더: ${preset.name}`)}
      onApplyMtoonPreset={(preset) => onSummary(`MToon LT: ${preset.label}`)}
      selectedMaterialId={selectedMaterialId}
      applyReady={applyReady}
      stageObjectCount={stageObjectCount}
      selectedObjectCount={selectedObjectCount}
      onInsertSampleStage={handleInsertSampleStage}
      onApplyCc0SurfaceMaterial={(entry) => {
        if (!disabled && onApplySurfaceMaterial?.(entry.id) === true) {
          onSummary(`${entry.provider} · ${entry.labelKo}`);
        }
      }}
    />
  );
}
