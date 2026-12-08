/**
 * VRM 포저 내장 `.vrma` 모션 클립 프리셋 · 컷 키프레임 · 좌우 미러 적용 섹션.
 */
import { FlipHorizontal2 } from "lucide-react";
import { useState } from "react";

import {
  STUDIO_VRMA_MOTION_CLIP_PRESETS,
  evaluateStudioVrmaPresetToPose,
  type StudioVrmaMotionPoseResult,
} from "./studio-vrm-motion-clips";
import { CONTROL_BUTTON } from "./StudioVrmPoserTypes";
import { cx } from "./studio-vrm-poser-helpers";

const CUT_STEPS = [0, 1, 2, 3] as const;

export interface StudioVrmMotionClipSectionProps {
  readonly disabled: boolean;
  readonly onApplyVrmaPreset: (result: StudioVrmaMotionPoseResult) => void;
}

export function StudioVrmMotionClipSection({
  disabled,
  onApplyVrmaPreset,
}: StudioVrmMotionClipSectionProps) {
  const [selectedClipId, setSelectedClipId] = useState<string>(STUDIO_VRMA_MOTION_CLIP_PRESETS[0]!.id);
  const [cutIndex, setCutIndex] = useState<number>(1);
  const [mirrorPose, setMirrorPose] = useState<boolean>(false);
  const [appliedSummary, setAppliedSummary] = useState<string | null>(null);

  const applyClip = (nextClipId: string, nextCutIdx: number, nextMirror: boolean) => {
    if (disabled) return;
    const evaluated = evaluateStudioVrmaPresetToPose({
      clipId: nextClipId,
      cutIndex: nextCutIdx,
      targetCutCount: CUT_STEPS.length,
      mirrorPose: nextMirror,
    });
    onApplyVrmaPreset(evaluated);
    const groundingLabel = evaluated.retargetResult.allFeetGrounded ? "지면 접지 완료" : "접지 확인 필요";
    setAppliedSummary(
      `${evaluated.clip.labelKo} · 컷 ${evaluated.cutIndex + 1}/${CUT_STEPS.length} (${evaluated.boneCount}개 관절 · ${groundingLabel}${nextMirror ? " · 좌우 미러" : ""})`,
    );
  };

  return (
    <div className="mt-3 space-y-2 border-t border-line/50 pt-3 [word-break:keep-all]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-fg">내장 .vrma 모션 클립 프리셋</span>
        <button
          type="button"
          data-testid="vrm-vrma-mirror-toggle"
          aria-pressed={mirrorPose}
          disabled={disabled}
          onClick={() => {
            const next = !mirrorPose;
            setMirrorPose(next);
            applyClip(selectedClipId, cutIndex, next);
          }}
          className={cx(
            CONTROL_BUTTON,
            "min-h-11 px-2.5 text-xs font-medium",
            mirrorPose ? "border-accent/55 bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
          )}
        >
          <FlipHorizontal2 size={13} aria-hidden />
          <span>좌우 대칭(미러)</span>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {STUDIO_VRMA_MOTION_CLIP_PRESETS.map((clip) => {
          const active = selectedClipId === clip.id;
          return (
            <button
              key={clip.id}
              type="button"
              data-testid={`vrm-vrma-clip-${clip.id}`}
              aria-pressed={active}
              disabled={disabled}
              title={clip.toneKo}
              onClick={() => {
                setSelectedClipId(clip.id);
                applyClip(clip.id, cutIndex, mirrorPose);
              }}
              className={cx(
                CONTROL_BUTTON,
                "min-h-11 justify-start px-2.5 text-left text-xs font-medium",
                active ? "border-accent/55 bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              <span className="truncate">{clip.labelKo}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1.5">
        <span className="shrink-0 text-[11px] font-medium text-fg-3">키프레임 컷</span>
        <div className="grid flex-1 grid-cols-4 gap-1">
          {CUT_STEPS.map((idx) => (
            <button
              key={idx}
              type="button"
              data-testid={`vrm-vrma-cut-${idx}`}
              aria-pressed={cutIndex === idx}
              disabled={disabled}
              onClick={() => {
                setCutIndex(idx);
                applyClip(selectedClipId, idx, mirrorPose);
              }}
              className={cx(
                CONTROL_BUTTON,
                "min-h-11 px-2 text-xs font-semibold tabular-nums",
                cutIndex === idx ? "border-accent/55 bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
              )}
            >
              {idx + 1}컷
            </button>
          ))}
        </div>
      </div>

      {appliedSummary ? (
        <p
          role="status"
          aria-live="polite"
          data-testid="vrm-vrma-clip-status"
          className="rounded-lg border border-accent/30 bg-card/70 px-2.5 py-1.5 text-[11px] leading-relaxed tabular-nums text-fg-2"
        >
          {appliedSummary}
        </p>
      ) : null}
    </div>
  );
}
