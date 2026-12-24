"use no memo";

/**
 * VRM 포저 내장 `.vrma` 모션 클립 프리셋 · 컷 키프레임 · 좌우 미러 적용 섹션.
 *
 * 맨 위 지시문은 React Compiler가 번역 결과를 `t`에만 묶어 기억하지 못하게 한다. `t`는 언어가 같으면 그대로라서, 켜 두면
 * 기계 번역이 늦게 도착해도 처음 그린 영어가 남는다.
 */
import { FlipHorizontal2 } from "lucide-react";
import { useState } from "react";

import { useT } from "@/shared/lib/i18n";

import { studioVrmMotionClipTextKey } from "./studio-vrm-motion-clip-i18n";
import {
  STUDIO_VRMA_MOTION_CLIP_PRESETS,
  evaluateStudioVrmaPresetToPose,
  type StudioVrmaMotionClipPreset,
  type StudioVrmaMotionPoseResult,
} from "./studio-vrm-motion-clips";
import { CONTROL_BUTTON } from "./StudioVrmPoserTypes";
import { cx } from "./studio-vrm-poser-helpers";

const CUT_STEPS = [0, 1, 2, 3] as const;

/** 문구가 아니라 값을 기억해, 언어를 바꾸면 이미 뜬 안내도 함께 바뀐다. */
interface AppliedClip extends Pick<StudioVrmaMotionPoseResult, "clip" | "cutIndex" | "boneCount" | "clearanceM"> {
  readonly mirrored: boolean;
}

export interface StudioVrmMotionClipSectionProps {
  readonly disabled: boolean;
  readonly onApplyVrmaPreset: (result: StudioVrmaMotionPoseResult) => void;
}

export function StudioVrmMotionClipSection({
  disabled,
  onApplyVrmaPreset,
}: StudioVrmMotionClipSectionProps) {
  const t = useT();
  const [selectedClipId, setSelectedClipId] = useState<string>(STUDIO_VRMA_MOTION_CLIP_PRESETS[0]!.id);
  const [cutIndex, setCutIndex] = useState<number>(1);
  const [mirrorPose, setMirrorPose] = useState<boolean>(false);
  const [applied, setApplied] = useState<AppliedClip | null>(null);

  const clipName = (clip: StudioVrmaMotionClipPreset) => t(studioVrmMotionClipTextKey(clip.id, "name"), clip.labelKo);

  const applyClip = (nextClipId: string, nextCutIdx: number, nextMirror: boolean) => {
    if (disabled) return;
    const evaluated = evaluateStudioVrmaPresetToPose({
      clipId: nextClipId,
      cutIndex: nextCutIdx,
      targetCutCount: CUT_STEPS.length,
      mirrorPose: nextMirror,
    });
    onApplyVrmaPreset(evaluated);
    const { clip, cutIndex: appliedCut, boneCount, clearanceM } = evaluated;
    setApplied({ clip, cutIndex: appliedCut, boneCount, clearanceM, mirrored: nextMirror });
  };

  return (
    <div className="mt-3 space-y-2 border-t border-line/50 pt-3 [word-break:keep-all]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-fg">{t("studio.vrmMotionClip.title")}</span>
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
          <span>{t("studio.vrmMotionClip.mirror")}</span>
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
              title={t(studioVrmMotionClipTextKey(clip.id, "description"), clip.toneKo)}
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
              <span className="truncate">{clipName(clip)}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1.5">
        <span className="shrink-0 text-[11px] font-medium text-fg-3">{t("studio.vrmMotionClip.keyframe")}</span>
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
              {t("studio.vrmMotionClip.cut", { cut: idx + 1 })}
            </button>
          ))}
        </div>
      </div>

      {applied ? (
        <p
          role="status"
          aria-live="polite"
          data-testid="vrm-vrma-clip-status"
          className="rounded-lg border border-accent/30 bg-card/70 px-2.5 py-1.5 text-[11px] leading-relaxed tabular-nums text-fg-2"
        >
          {t("studio.vrmMotionClip.applied", {
            clip: clipName(applied.clip),
            cut: applied.cutIndex + 1,
            total: CUT_STEPS.length,
            details: [
              t("studio.vrmMotionClip.joints", { count: applied.boneCount }),
              applied.clearanceM === 0 && t("studio.vrmMotionClip.grounded"),
              applied.mirrored && t("studio.vrmMotionClip.mirrored"),
            ].filter(Boolean).join(" · "),
          })}
        </p>
      ) : null}
    </div>
  );
}
