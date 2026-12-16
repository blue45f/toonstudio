/**
 * 프레임 애니메이션 기반 모델 (골격).
 *
 * 타임라인 자료 구조와 길이 계산, 카메라 이동 표기만 다룬다.
 * 재생·렌더링·내보내기 실행은 이 파일에 없다.
 */

export type FrameCameraMove = "static" | "pan-left" | "pan-right" | "zoom-in" | "zoom-out" | "tilt-up" | "tilt-down";

export interface AnimationFrame {
  readonly id: string;
  /** 이 그림을 몇 프레임 동안 보여 줄지(노출 수). 1 이상. */
  readonly holdFrames: number;
  readonly cameraMove: FrameCameraMove;
  readonly note: string;
}

export interface FrameAnimationTimeline {
  readonly fps: 8 | 12 | 24;
  readonly frames: readonly AnimationFrame[];
}

export function frameAnimationDurationSeconds(timeline: FrameAnimationTimeline): number {
  const totalFrames = timeline.frames.reduce(
    (sum, frame) => sum + Math.max(1, Math.trunc(frame.holdFrames) || 1),
    0,
  );
  return totalFrames / timeline.fps;
}

export interface FrameAnimationValidation {
  readonly valid: boolean;
  readonly issues: readonly string[];
}

export function validateFrameAnimationTimeline(
  timeline: FrameAnimationTimeline,
): FrameAnimationValidation {
  const issues: string[] = [];
  if (timeline.frames.length === 0) issues.push("frames-empty");
  const ids = new Set<string>();
  for (const frame of timeline.frames) {
    if (ids.has(frame.id)) issues.push(`duplicate-frame:${frame.id}`);
    ids.add(frame.id);
    if (!Number.isFinite(frame.holdFrames) || frame.holdFrames < 1) {
      issues.push(`invalid-hold:${frame.id}`);
    }
  }
  return { valid: issues.length === 0, issues };
}

/** 어니언 스킨으로 함께 보여 줄 앞뒤 프레임 id. 경계에서는 있는 쪽만 돌려준다. */
export function onionSkinFrameIds(
  timeline: FrameAnimationTimeline,
  frameId: string,
  depth = 1,
): { readonly before: readonly string[]; readonly after: readonly string[] } {
  const index = timeline.frames.findIndex((frame) => frame.id === frameId);
  if (index < 0) return { before: [], after: [] };
  const safeDepth = Math.max(0, Math.trunc(depth) || 0);
  return {
    before: timeline.frames.slice(Math.max(0, index - safeDepth), index).map((frame) => frame.id),
    after: timeline.frames.slice(index + 1, index + 1 + safeDepth).map((frame) => frame.id),
  };
}

/** 샷 길이 타이머 표시용 분:초. 가짜 진행률 대신 실제 길이를 보여 준다. */
export function formatShotDuration(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const minutes = Math.floor(safe / 60);
  const rest = Math.floor(safe % 60);
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}
