/**
 * 컷 영상 타임라인 모델 — 컷을 영상 클립으로 이어 붙이는 골격.
 *
 * - 클립은 컷 이미지에서 만든 영상(서버 변환)이나 정지 컷을 같은 모양으로
 *   담는다. 변환 자체는 서버 처리가 필요해 계획·견적·승인까지만 세우고
 *   실행하지 않는다. 가짜 진행률이나 가짜 결과는 만들지 않는다.
 * - 분할·이어 붙이기·순서 바꾸기·프레임 추출 지점 계산은 기기에서
 *   실제로 처리하는 순수 연산이다. 프레임 추출은 추출할 시각과 대상
 *   클립을 정하는 계획까지이며, 픽셀 추출은 호출자가 맡는다.
 */

export type CutClipSource = "still-cut" | "server-video-pending" | "server-video-ready";

export interface CutClip {
  readonly id: string;
  readonly cutId: string;
  readonly labelKo: string;
  readonly source: CutClipSource;
  /** 클립 길이(초). 0보다 커야 한다. */
  readonly durationSec: number;
  /** 원본 영상 안 시작 지점(초). 분할로 생긴 클립이 쓴다. */
  readonly sourceStartSec: number;
}

export interface CutVideoTimeline {
  readonly clips: readonly CutClip[];
  readonly totalDurationSec: number;
}

function validDuration(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function createCutClip(input: {
  readonly id: string;
  readonly cutId: string;
  readonly labelKo: string;
  readonly source?: CutClipSource;
  readonly durationSec: number;
  readonly sourceStartSec?: number;
}): CutClip {
  const durationSec = validDuration(input.durationSec);
  if (!input.id || !input.cutId || durationSec <= 0) {
    throw new Error("컷 클립에는 식별자와 0보다 큰 길이가 필요해요.");
  }
  return Object.freeze({
    id: input.id,
    cutId: input.cutId,
    labelKo: input.labelKo.trim() || "컷",
    source: input.source ?? "still-cut",
    durationSec,
    sourceStartSec: Math.max(0, Number.isFinite(input.sourceStartSec) ? input.sourceStartSec! : 0),
  });
}

export function buildCutVideoTimeline(clips: readonly CutClip[]): CutVideoTimeline {
  const ids = new Set<string>();
  for (const clip of clips) {
    if (ids.has(clip.id)) throw new Error("같은 클립이 두 번 들어갔어요.");
    ids.add(clip.id);
  }
  return Object.freeze({
    clips: Object.freeze([...clips]),
    totalDurationSec: clips.reduce((sum, clip) => sum + clip.durationSec, 0),
  });
}

/** 클립 시작 시각 목록. 타임라인 표시와 프레임 추출 지점 계산에 쓴다. */
export function cutClipStartTimes(timeline: CutVideoTimeline): readonly number[] {
  const starts: number[] = [];
  let cursor = 0;
  for (const clip of timeline.clips) {
    starts.push(cursor);
    cursor += clip.durationSec;
  }
  return Object.freeze(starts);
}

export function appendCutClips(
  timeline: CutVideoTimeline,
  clips: readonly CutClip[],
): CutVideoTimeline {
  return buildCutVideoTimeline([...timeline.clips, ...clips]);
}

export function moveCutClip(
  timeline: CutVideoTimeline,
  clipId: string,
  toIndex: number,
): CutVideoTimeline {
  const from = timeline.clips.findIndex((clip) => clip.id === clipId);
  if (from < 0) throw new Error("옮길 클립을 찾지 못했어요.");
  const clips = [...timeline.clips];
  const [clip] = clips.splice(from, 1);
  const target = Math.min(clips.length, Math.max(0, Math.floor(toIndex)));
  clips.splice(target, 0, clip!);
  return buildCutVideoTimeline(clips);
}

/**
 * 클립을 지점(클립 안 경과 초)에서 둘로 나눈다. 경계에 붙은 지점은
 * 나누지 않고 그대로 돌려준다.
 */
export function splitCutClip(
  timeline: CutVideoTimeline,
  clipId: string,
  atSec: number,
  nextId: (clip: CutClip) => string,
): CutVideoTimeline {
  const index = timeline.clips.findIndex((clip) => clip.id === clipId);
  if (index < 0) throw new Error("나눌 클립을 찾지 못했어요.");
  const clip = timeline.clips[index]!;
  if (!Number.isFinite(atSec) || atSec <= 0 || atSec >= clip.durationSec) return timeline;
  const head = createCutClip({
    ...clip,
    durationSec: atSec,
  });
  const tail = createCutClip({
    ...clip,
    id: nextId(clip),
    labelKo: `${clip.labelKo} (뒤)`,
    durationSec: clip.durationSec - atSec,
    sourceStartSec: clip.sourceStartSec + atSec,
  });
  return buildCutVideoTimeline([
    ...timeline.clips.slice(0, index),
    head,
    tail,
    ...timeline.clips.slice(index + 1),
  ]);
}

export interface CutFrameExtraction {
  readonly clipId: string;
  readonly cutId: string;
  /** 타임라인 기준 시각(초). */
  readonly timelineSec: number;
  /** 원본 영상 기준 시각(초). */
  readonly sourceSec: number;
  readonly summaryKo: string;
}

/** 타임라인 시각에서 프레임을 뽑을 클립과 원본 지점을 정한다. */
export function planCutFrameExtraction(
  timeline: CutVideoTimeline,
  timelineSec: number,
): CutFrameExtraction {
  if (timeline.clips.length === 0) throw new Error("타임라인에 클립이 없어요.");
  const at = Math.min(
    Math.max(0, Number.isFinite(timelineSec) ? timelineSec : 0),
    Math.max(0, timeline.totalDurationSec - Number.EPSILON),
  );
  const starts = cutClipStartTimes(timeline);
  let index = timeline.clips.length - 1;
  for (let i = 0; i < timeline.clips.length; i += 1) {
    if (at < starts[i]! + timeline.clips[i]!.durationSec) {
      index = i;
      break;
    }
  }
  const clip = timeline.clips[index]!;
  const sourceSec = clip.sourceStartSec + (at - starts[index]!);
  return Object.freeze({
    clipId: clip.id,
    cutId: clip.cutId,
    timelineSec: at,
    sourceSec,
    summaryKo: clip.source === "still-cut"
      ? "정지 컷이라 현재 이미지를 그대로 레이어로 쓸 수 있어요."
      : "영상 프레임 추출은 호출자가 이 지점으로 실행해요.",
  });
}

/* 컷 영상 변환 계획 — 서버 처리와 승인 게이트 */

export interface CutVideoConversionPlan {
  readonly clipCount: number;
  readonly totalDurationSec: number;
  /** 단가가 있을 때만 계산한다. 없으면 null — 견적을 지어내지 않는다. */
  readonly estimatedCredits: number | null;
  readonly requiresApproval: true;
  readonly execution: "server-pending";
  readonly summaryKo: string;
}

export function buildCutVideoConversionPlan(
  timeline: CutVideoTimeline,
  unitCreditPerSecond?: number | null,
): CutVideoConversionPlan {
  const unit = unitCreditPerSecond != null
    && Number.isFinite(unitCreditPerSecond) && unitCreditPerSecond > 0
    ? unitCreditPerSecond
    : null;
  const pending = timeline.clips.filter((clip) => clip.source !== "server-video-ready").length;
  return Object.freeze({
    clipCount: pending,
    totalDurationSec: timeline.totalDurationSec,
    estimatedCredits: unit === null ? null : Math.ceil(unit * timeline.totalDurationSec),
    requiresApproval: true,
    execution: "server-pending",
    summaryKo: pending === 0
      ? "변환할 컷이 없어요."
      : `컷 ${pending}개를 영상으로 바꾸는 서버 처리가 필요해요. 승인 전에는 실행하지 않아요.`,
  });
}
