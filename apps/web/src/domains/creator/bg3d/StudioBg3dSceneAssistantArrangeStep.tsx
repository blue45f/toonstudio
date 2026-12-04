"use no memo";
import { CircleUserRound, Copy, Cuboid, Focus, Layers3, Maximize2, Move3d, Rotate3d, Scaling, Trash2 } from "lucide-react";

import { arrangeCharactersFaceToFaceOnHost } from "./studio-stage-actor-spawner";
import { STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS, type StudioBg3dAssistantGoal } from "./studio-bg3d-scene-assistant";
import { STUDIO_STAGE_ACTING_POSE_PRESETS, buildStagePoseJointOverrides } from "./studio-stage-pose-presets";

import type { StudioBg3dSceneAssistantHost } from "./StudioBg3dSceneAssistantWorkspace";

const TRANSFORM_ACTIONS = Object.freeze([
  { id: "translate", label: STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS.translate, icon: Move3d },
  { id: "rotate", label: STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS.rotate, icon: Rotate3d },
  { id: "scale", label: STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS.scale, icon: Scaling },
] as const);

interface SceneAssistantArrangeStepProps {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly selectedCount: number;
  readonly objectCount: number;
  readonly placementActive: boolean;
  readonly busy: boolean;
  readonly onReturnToChoose: (goal: StudioBg3dAssistantGoal) => void;
}

/** 장면 도우미 2단계: 선택한 오브젝트·캐릭터 위치·방향·크기·빠른 연기 포즈 조정. */
export function SceneAssistantArrangeStep({
  h,
  selectedCount,
  objectCount,
  placementActive,
  busy,
  onReturnToChoose,
}: SceneAssistantArrangeStepProps) {
  return (
    <div className="scene-assistant__step-body" data-step="arrange">
      <section className="scene-assistant__status-card" data-active={placementActive || undefined}>
        <span className="scene-assistant__status-icon">
          {placementActive ? <Move3d size={20} aria-hidden /> : <Layers3 size={20} aria-hidden />}
        </span>
        <div>
          <p>{placementActive ? "배치 위치를 정하는 중" : `${objectCount}개 항목으로 장면 구성됨`}</p>
          <strong>
            {placementActive
              ? "화면에서 원하는 바닥이나 표면을 누르세요."
              : selectedCount > 0
                ? `${selectedCount}개 항목을 선택했어요.`
                : "화면의 물체를 눌러 바로 조정하세요."}
          </strong>
        </div>
      </section>

      {selectedCount > 0 ? (
        <section aria-labelledby="scene-assistant-transform-title">
          <div className="scene-assistant__section-title compact">
            <h4 id="scene-assistant-transform-title">선택 항목 조정</h4>
          </div>
          <div className="scene-assistant__action-grid three">
            {TRANSFORM_ACTIONS.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.id}
                  type="button"
                  aria-pressed={h.transformMode === action.id}
                  disabled={busy}
                  onClick={() => h.setTransformMode(action.id)}
                >
                  <Icon size={18} aria-hidden /><span>{action.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}
      {selectedCount > 0 ? (
        <div className="scene-assistant__quick-actions">
          {!h.groundSelectionDisabledReason ? (
            <button type="button" disabled={busy} onClick={h.groundSelectedEntity}>
              <Maximize2 size={15} aria-hidden /> 바닥에 놓기
            </button>
          ) : null}
          {!h.focusSelectionDisabledReason ? (
            <button type="button" disabled={busy} onClick={h.focusSelectedEntity}>
              <Focus size={15} aria-hidden /> 선택 항목 보기
            </button>
          ) : null}
          <button type="button" disabled={busy} onClick={h.duplicateSelected}>
            <Copy size={15} aria-hidden /> 복제
          </button>
          <button className="danger" type="button" disabled={busy} onClick={h.deleteSelected}>
            <Trash2 size={15} aria-hidden /> 삭제
          </button>
        </div>
      ) : null}

      {selectedCount > 0 && (h.selectedModelJoints?.length ?? 0) > 0 ? (
        <section aria-label="선택 캐릭터 빠른 연기 포즈" className="space-y-1.5">
          <div className="scene-assistant__section-title compact">
            <h4>선택 인물 빠른 포즈</h4>
            <span>배경 위에서 즉시 변경</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {STUDIO_STAGE_ACTING_POSE_PRESETS.slice(0, 6).map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={busy}
                onClick={() => {
                  const model = h.selectedCustomModel;
                  const joints = h.selectedModelJoints ?? [];
                  if (!model || typeof h.updateCustomModelPose !== "function") return;
                  const overrides = buildStagePoseJointOverrides(joints, preset);
                  if (overrides.length > 0) {
                    h.updateCustomModelPose(model.id, () => ({ joints: overrides }));
                  }
                }}
                className="min-h-10 rounded-lg border border-line bg-card px-2.5 py-1.5 text-left text-xs font-semibold text-fg transition-colors hover:border-accent/55 hover:bg-raised [word-break:keep-all]"
              >
                {preset.labelKo}
              </button>
            ))}
          </div>
        </section>
      ) : null}
      {(h.customModels?.length ?? 0) >= 2 ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => arrangeCharactersFaceToFaceOnHost(h, 1.3)}
          className="min-h-10 w-full rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/55 hover:text-fg [word-break:keep-all]"
        >
          두 인물 마주 보게 정렬 (1.3m 대화 구도)
        </button>
      ) : null}

      <section aria-labelledby="scene-assistant-add-title">
        <div className="scene-assistant__section-title compact">
          <h4 id="scene-assistant-add-title">장면에 더하기</h4>
          <span>필요한 것만 추가하세요</span>
        </div>
        <div className="scene-assistant__add-grid">
          <button type="button" onClick={() => onReturnToChoose("background")}>
            <Layers3 size={20} aria-hidden /><span><strong>배경 바꾸기</strong><small>장소 프리셋 선택</small></span>
          </button>
          <button type="button" onClick={() => onReturnToChoose("character")}>
            <CircleUserRound size={20} aria-hidden /><span><strong>인물·포즈</strong><small>캐릭터 소재 선택</small></span>
          </button>
          <button type="button" onClick={() => onReturnToChoose("props")}>
            <Cuboid size={20} aria-hidden /><span><strong>소품</strong><small>가구·물건 선택</small></span>
          </button>
        </div>
      </section>

      <details className="scene-assistant__details">
        <summary>간단한 도형 직접 추가</summary>
        <div className="scene-assistant__primitive-row">
          <button type="button" disabled={busy} onClick={() => h.addPrimitive("box")}>상자</button>
          <button type="button" disabled={busy} onClick={() => h.addPrimitive("cylinder")}>원기둥</button>
          <button type="button" disabled={busy} onClick={() => h.addPrimitive("plane")}>평면</button>
          <button type="button" disabled={busy} onClick={() => h.addPrimitive("sphere")}>구</button>
        </div>
      </details>
    </div>
  );
}
