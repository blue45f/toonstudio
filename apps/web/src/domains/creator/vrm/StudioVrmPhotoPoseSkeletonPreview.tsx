import { AlertTriangle, Check, Loader2 } from "lucide-react";

import {
  listStudioVrmPhotoPoseLowConfidenceJoints,
  type StudioVrmPhotoPoseJointKey,
} from "./studio-vrm-photo-pose-confidence";
import { usePhotoPoseJointText, usePhotoPoseText } from "./studio-vrm-photo-pose-i18n";

import type {
  StudioVrmPhotoHandDetection,
  StudioVrmPhotoHandInferenceResult,
} from "./studio-vrm-photo-hand";
import type {
  StudioVrmPhotoPoseConfidenceSummary,
  StudioVrmPhotoPoseLandmark,
} from "./studio-vrm-photo-pose";
import type { BoneEulerMap } from "./studio-vrm-pose-solver";

export interface PhotoPoseCandidate {
  readonly sourceName: string;
  readonly bones: BoneEulerMap;
  readonly landmarks: readonly StudioVrmPhotoPoseLandmark[];
  readonly worldLandmarks: readonly StudioVrmPhotoPoseLandmark[];
  readonly confidence: StudioVrmPhotoPoseConfidenceSummary;
  readonly hands: StudioVrmPhotoHandInferenceResult;
}

export type StudioVrmPhotoPoseStepStatus = "idle" | "active" | "done" | "error";

export interface StudioVrmPhotoPoseStep {
  readonly id: "upload" | "inference" | "review";
  readonly status: StudioVrmPhotoPoseStepStatus;
}

const SKELETON_CONNECTIONS = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
] as const;

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
] as const;

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value * 100));
}

export function PhotoPoseStepIndicator({
  steps,
}: {
  readonly steps: readonly StudioVrmPhotoPoseStep[];
}) {
  const text = usePhotoPoseText();
  return (
    <ol className="mb-2 flex items-center gap-1" aria-label={text("steps")}>
      {steps.map((step, index) => (
        <li
          key={step.id}
          className="flex min-w-0 flex-1 items-center gap-1"
          aria-current={step.status === "active" ? "step" : undefined}
        >
          <span
            aria-hidden
            className={`grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold ${
              step.status === "done"
                ? "bg-accent text-on-accent"
                : step.status === "active"
                  ? "bg-accent-soft text-accent"
                  : step.status === "error"
                    ? "bg-danger-soft text-danger"
                    : "bg-raised text-fg-3"
            }`}
          >
            {step.status === "done" ? (
              <Check size={11} />
            ) : step.status === "active" ? (
              <Loader2 size={11} className="animate-spin motion-reduce:animate-none" />
            ) : step.status === "error" ? (
              <AlertTriangle size={11} />
            ) : (
              index + 1
            )}
          </span>
          <span className={`truncate text-xs font-bold ${step.status === "idle" ? "text-fg-3" : "text-fg"}`}>
            {text(`step.${step.id}`)}
          </span>
          <span className="sr-only">{text(`stepStatus.${step.status}`)}</span>
          {index < steps.length - 1 ? (
            <span aria-hidden className="mx-0.5 h-px min-w-2 flex-1 bg-line" />
          ) : null}
        </li>
      ))}
    </ol>
  );
}

export function LowConfidenceJointList({
  candidate,
}: {
  readonly candidate: PhotoPoseCandidate;
}) {
  const text = usePhotoPoseText();
  const jointText = usePhotoPoseJointText();
  const joints: readonly StudioVrmPhotoPoseJointKey[] =
    listStudioVrmPhotoPoseLowConfidenceJoints(candidate.confidence);
  if (joints.length === 0) return null;
  return (
    <div className="rounded-lg border border-warning/40 bg-warning/10 p-2">
      <p className="flex items-center gap-1 text-xs font-bold text-warning">
        <AlertTriangle size={11} aria-hidden /> {text("lowJoints", { count: joints.length })}
      </p>
      <ul className="mt-1 space-y-0.5">
        {joints.map((joint) => (
          <li key={joint} className="flex items-center justify-between text-xs text-fg-2">
            <span>{jointText(joint)}</span>
            <span className="numeral">{Math.round(candidate.confidence.joints[joint] * 100)}%</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs leading-relaxed text-fg-3">
        {text("lowJointsHint")}
      </p>
    </div>
  );
}

export function HandSkeleton({ detection }: { readonly detection: StudioVrmPhotoHandDetection }) {
  const tone = detection.side === "left" ? "text-accent" : "text-warning";
  return (
    <g className={tone}>
      {HAND_CONNECTIONS.map(([fromIndex, toIndex]) => {
        const from = detection.normalizedLandmarks[fromIndex];
        const to = detection.normalizedLandmarks[toIndex];
        if (!from || !to) return null;
        return (
          <line
            key={`${detection.side}-${fromIndex}-${toIndex}`}
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.15"
            x1={clampPercent(from.x)}
            x2={clampPercent(to.x)}
            y1={clampPercent(from.y)}
            y2={clampPercent(to.y)}
          />
        );
      })}
      {detection.normalizedLandmarks.map((landmark, index) => (
        <circle
          key={`${detection.side}-${index}`}
          cx={clampPercent(landmark.x)}
          cy={clampPercent(landmark.y)}
          fill="currentColor"
          r="1.15"
        />
      ))}
    </g>
  );
}

export function SkeletonPreview({
  landmarks,
  hands,
  imageUrl,
}: {
  readonly landmarks: readonly StudioVrmPhotoPoseLandmark[];
  readonly hands: StudioVrmPhotoHandInferenceResult;
  readonly imageUrl: string;
}) {
  const text = usePhotoPoseText();
  let previewUrl: string | undefined;
  try {
    const parsed = new URL(imageUrl);
    if (parsed.protocol === "blob:" && parsed.origin === globalThis.location?.origin) previewUrl = parsed.href;
  } catch { /* 사진 선택 전에는 빈 골격만 표시한다. */ }
  return (
    <div
      aria-label={text("skeletonPreview")}
      className="relative h-32 w-full overflow-hidden rounded-lg border border-line bg-[linear-gradient(180deg,oklch(0.22_0.02_250/0.75),oklch(0.12_0.015_250/0.9))]"
      role="img"
    >
      {previewUrl ? (
        <img src={previewUrl} alt="" aria-hidden className="pointer-events-none absolute left-1/2 top-0 h-full aspect-square -translate-x-1/2 object-cover" />
      ) : null}
      <svg aria-hidden className="relative block h-full w-full" viewBox="0 0 100 100">
      {previewUrl ? <rect width="100" height="100" fill="var(--color-reader-canvas)" fillOpacity="0.28" /> : null}
      {SKELETON_CONNECTIONS.map(([fromIndex, toIndex]) => {
        const from = landmarks[fromIndex];
        const to = landmarks[toIndex];
        if (!from || !to) return null;
        const opacity = Math.max(0.2, Math.min(from.visibility ?? 1, to.visibility ?? 1));
        return (
          <line
            key={`${fromIndex}-${toIndex}`}
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.8"
            style={{ opacity }}
            x1={clampPercent(from.x)}
            x2={clampPercent(to.x)}
            y1={clampPercent(from.y)}
            y2={clampPercent(to.y)}
          />
        );
      })}
      {landmarks.map((landmark, index) => {
        if (![11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].includes(index)) return null;
        return (
          <circle
            key={index}
            cx={clampPercent(landmark.x)}
            cy={clampPercent(landmark.y)}
            fill="currentColor"
            r="2.1"
            style={{ opacity: Math.max(0.25, landmark.visibility ?? 1) }}
          />
        );
      })}
      {hands.detections.map((detection) => (
        <HandSkeleton key={detection.side} detection={detection} />
      ))}
      </svg>
    </div>
  );
}
