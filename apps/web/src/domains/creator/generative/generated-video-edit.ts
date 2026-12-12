import "../localization/creator-media-i18n";
import { translateNow } from "@/shared/lib/i18n";
import { studioMediaProvenanceSchema, type StudioMediaProvenance } from "../media-provenance/studio-media-provenance";

export const GENERATED_VIDEO_LIMITS = Object.freeze({
  maxSourceBytes: 64 * 1024 * 1024,
  maxSourceSeconds: 30,
  maxClips: 8,
  maxOutputSeconds: 240,
  maxOutputBytes: 256 * 1024 * 1024,
  minSpeed: 0.25,
  maxSpeed: 4,
  framesPerSecond: 24,
  width: 832,
  height: 480,
});

export interface GeneratedVideoSource {
  readonly durationSec: number;
  readonly width: number;
  readonly height: number;
  readonly mimeType: "video/mp4" | "video/webm";
}

export interface GeneratedVideoEdit {
  readonly startSec: number;
  readonly endSec: number;
  readonly speed: number;
  readonly reverse: boolean;
  readonly fadeInSec: number;
  readonly fadeOutSec: number;
  readonly transitionIn?: "cut" | "crossfade";
  readonly transitionSec?: number;
  /** 이 구간 앞의 빈 출력 시간. 이전 프로젝트는 생략하여 0초로 읽는다. */
  readonly gapBeforeSec?: number;
}

/** 기존 생성 결과도 편집 정보 없이 그대로 전달할 수 있다. */
export interface GeneratedClip {
  readonly blob: Blob;
  readonly caption: string;
  readonly edit?: GeneratedVideoEdit;
  readonly source?: GeneratedVideoSource;
  readonly provenance?: StudioMediaProvenance;
}

export interface EditableGeneratedClip extends GeneratedClip {
  readonly id: string;
  readonly name: string;
  readonly edit: GeneratedVideoEdit;
  readonly source: GeneratedVideoSource;
}

export function defaultGeneratedVideoEdit(durationSec: number): GeneratedVideoEdit {
  return { startSec: 0, endSec: durationSec, speed: 1, reverse: false, fadeInSec: 0, fadeOutSec: 0 };
}

export function generatedVideoDuration(edit: GeneratedVideoEdit): number {
  return (edit.endSec - edit.startSec) / edit.speed;
}

export function validateGeneratedVideoEdit(edit: GeneratedVideoEdit, sourceDurationSec: number): void {
  if (!Number.isFinite(sourceDurationSec) || sourceDurationSec <= 0 || sourceDurationSec > GENERATED_VIDEO_LIMITS.maxSourceSeconds + 0.001) {
    throw new RangeError("영상 원본 길이는 0초 초과, 30초 이하여야 해요.");
  }
  if (![edit.startSec, edit.endSec, edit.speed, edit.fadeInSec, edit.fadeOutSec].every(Number.isFinite) || typeof edit.reverse !== "boolean") {
    throw new TypeError("영상 구간·속도·페이드에 올바른 값을 입력해 주세요.");
  }
  if (edit.startSec < 0 || edit.endSec > sourceDurationSec + 0.001 || edit.endSec - edit.startSec < 1 / GENERATED_VIDEO_LIMITS.framesPerSecond) {
    throw new RangeError("시작·끝은 원본 안에 있어야 하고 구간은 최소 1/24초여야 해요.");
  }
  if (edit.speed < GENERATED_VIDEO_LIMITS.minSpeed || edit.speed > GENERATED_VIDEO_LIMITS.maxSpeed) {
    throw new RangeError("영상 속도는 0.25~4배 사이여야 해요.");
  }
  if (edit.gapBeforeSec !== undefined && (!Number.isFinite(edit.gapBeforeSec) || edit.gapBeforeSec < 0 || edit.gapBeforeSec > GENERATED_VIDEO_LIMITS.maxOutputSeconds)) {
    throw new RangeError(translateNow("creatorMedia.videoGap.invalidDuration"));
  }
  const duration = generatedVideoDuration(edit);
  if (duration < 1 / GENERATED_VIDEO_LIMITS.framesPerSecond) throw new RangeError("속도를 적용한 출력 구간은 최소 1/24초여야 해요.");
  if (edit.fadeInSec < 0 || edit.fadeOutSec < 0 || edit.fadeInSec > duration / 2 || edit.fadeOutSec > duration / 2) {
    throw new RangeError("각 페이드는 편집 구간 재생 길이의 절반 이하여야 해요.");
  }
  if (edit.transitionIn !== undefined && edit.transitionIn !== "cut" && edit.transitionIn !== "crossfade") throw new TypeError("영상 전환은 컷 또는 교차 페이드여야 해요.");
  if (edit.transitionSec !== undefined && (!Number.isFinite(edit.transitionSec) || edit.transitionSec < 0 || edit.transitionSec > GENERATED_VIDEO_LIMITS.maxOutputSeconds / 2)) {
    throw new RangeError("영상 전환 길이는 0~120초 사이의 정상 숫자여야 해요.");
  }
}

/** 첫 구간에는 이전 영상이 없다. 이후 교차 페이드는 인접 출력 구간의 절반까지만 겹친다. */
export function generatedVideoTransitionDuration(previous: GeneratedVideoEdit | undefined, current: GeneratedVideoEdit): number {
  if (!previous || current.transitionIn !== "crossfade") return 0;
  if ((current.gapBeforeSec ?? 0) > 0) throw new RangeError(translateNow("creatorMedia.videoGap.crossfade"));
  const seconds = current.transitionSec ?? 0;
  const maximum = Math.min(generatedVideoDuration(previous), generatedVideoDuration(current)) / 2;
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > maximum + 1e-9) throw new RangeError("교차 페이드는 0초보다 길고 양쪽 편집 구간 길이의 절반 이하여야 해요.");
  return Math.min(seconds, maximum);
}

export function validateGeneratedVideoSequence(clips: readonly EditableGeneratedClip[]): number {
  if (!clips.length || clips.length > GENERATED_VIDEO_LIMITS.maxClips) throw new RangeError("영상 편집은 1~8개 구간을 지원해요.");
  const ids = new Set<string>();
  let total = 0;
  for (const [index, clip] of clips.entries()) {
    if (ids.has(clip.id)) throw new TypeError("편집 구간 ID가 중복됐어요.");
    ids.add(clip.id);
    if (clip.blob.size <= 0 || clip.blob.size > GENERATED_VIDEO_LIMITS.maxSourceBytes) throw new RangeError("영상 원본 한 파일은 64 MiB 이하여야 해요.");
    if (clip.caption.length > 100) throw new RangeError("영상 구간 자막은 100자까지 지원해요.");
    if (clip.provenance) studioMediaProvenanceSchema.parse(clip.provenance);
    validateGeneratedVideoEdit(clip.edit, clip.source.durationSec);
    total += (clip.edit.gapBeforeSec ?? 0) + generatedVideoDuration(clip.edit) - generatedVideoTransitionDuration(clips[index - 1]?.edit, clip.edit);
  }
  if (total > GENERATED_VIDEO_LIMITS.maxOutputSeconds + 1e-9) throw new RangeError("편집한 영상의 전체 길이는 4분 이하여야 해요.");
  return total;
}

export function generatedVideoSourceTime(edit: GeneratedVideoEdit, outputSec: number): number {
  const offset = Math.max(0, Math.min(generatedVideoDuration(edit), outputSec)) * edit.speed;
  // 종료 시각은 다음 프레임/EOF를 가리키므로 역재생 첫 프레임도 구간 안에서 읽는다.
  return Math.max(edit.startSec, Math.min(edit.endSec - 0.0001, edit.reverse ? edit.endSec - offset - 0.0001 : edit.startSec + offset));
}

export function generatedVideoOpacity(edit: GeneratedVideoEdit, outputSec: number): number {
  const duration = generatedVideoDuration(edit);
  const fadeIn = edit.fadeInSec > 0 ? outputSec / edit.fadeInSec : 1;
  const fadeOut = edit.fadeOutSec > 0 ? (duration - outputSec) / edit.fadeOutSec : 1;
  return Math.max(0, Math.min(1, fadeIn, fadeOut));
}

export function splitGeneratedVideoClip(clip: EditableGeneratedClip, outputSec: number, nextId: string): readonly [EditableGeneratedClip, EditableGeneratedClip] {
  const duration = generatedVideoDuration(clip.edit);
  const minimum = Math.max(1 / GENERATED_VIDEO_LIMITS.framesPerSecond, 1 / GENERATED_VIDEO_LIMITS.framesPerSecond / clip.edit.speed);
  if (!Number.isFinite(outputSec) || outputSec < minimum || outputSec > duration - minimum || nextId === clip.id) {
    throw new RangeError("분할 지점은 구간 안에 있어야 하고 양쪽에 원본 프레임이 남아야 해요.");
  }
  const point = clip.edit.reverse ? clip.edit.endSec - outputSec * clip.edit.speed : clip.edit.startSec + outputSec * clip.edit.speed;
  const first = { ...clip.edit, ...(clip.edit.reverse ? { startSec: point } : { endSec: point }), fadeInSec: Math.min(clip.edit.fadeInSec, outputSec / 2), fadeOutSec: 0 };
  const second = { ...clip.edit, ...(clip.edit.reverse ? { endSec: point } : { startSec: point }), fadeInSec: 0, fadeOutSec: Math.min(clip.edit.fadeOutSec, (duration - outputSec) / 2), transitionIn: "cut" as const, transitionSec: 0, ...(clip.edit.gapBeforeSec === undefined ? {} : { gapBeforeSec: 0 }) };
  return [{ ...clip, edit: first }, { ...clip, id: nextId, edit: second }];
}

export function canJoinGeneratedVideoClips(first: EditableGeneratedClip, second: EditableGeneratedClip): boolean {
  return first.blob === second.blob && first.caption === second.caption && first.edit.reverse === second.edit.reverse &&
    JSON.stringify(first.provenance ? studioMediaProvenanceSchema.parse(first.provenance) : null) === JSON.stringify(second.provenance ? studioMediaProvenanceSchema.parse(second.provenance) : null) &&
    second.edit.transitionIn !== "crossfade" && (second.edit.gapBeforeSec ?? 0) === 0 &&
    first.edit.speed === second.edit.speed && Math.abs(first.edit.reverse ? first.edit.startSec - second.edit.endSec : first.edit.endSec - second.edit.startSec) < 0.0001;
}

/** 길이·순서 편집으로 짧아진 이웃에 맞춰 이미 선택한 전환만 줄인다. 원본 Blob은 유지한다. */
function fitGeneratedVideoTransitions(clips: readonly EditableGeneratedClip[]): readonly EditableGeneratedClip[] {
  return clips.map((clip, index) => {
    const previous = clips[index - 1];
    if (!previous || clip.edit.transitionIn !== "crossfade") return clip;
    const maximum = Math.min(generatedVideoDuration(previous.edit), generatedVideoDuration(clip.edit)) / 2;
    const seconds = Math.min(clip.edit.transitionSec ?? 0, maximum);
    return seconds === clip.edit.transitionSec ? clip : { ...clip, edit: { ...clip.edit, transitionSec: seconds } };
  });
}

export function moveGeneratedVideoClip(clips: readonly EditableGeneratedClip[], id: string, targetIndex: number): readonly EditableGeneratedClip[] {
  const index = clips.findIndex((clip) => clip.id === id);
  if (index < 0 || !Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex >= clips.length) throw new RangeError("이동할 영상 구간과 위치를 확인해 주세요.");
  const selected = clips[index];
  if (!selected) throw new RangeError("이동할 영상 구간이 없어요.");
  const next = clips.filter((clip) => clip.id !== id); next.splice(targetIndex, 0, selected);
  const fitted = fitGeneratedVideoTransitions(next); validateGeneratedVideoSequence(fitted); return fitted;
}

/** 표시된 시작/끝 손잡이를 출력 시간만큼 옮긴다. 역재생의 원본 경계도 같은 방향으로 잘린다. */
export function trimGeneratedVideoClip(clips: readonly EditableGeneratedClip[], id: string, edge: "start" | "end", deltaOutputSec: number): readonly EditableGeneratedClip[] {
  if (!Number.isFinite(deltaOutputSec)) throw new TypeError("트림 이동 시간은 정상 숫자여야 해요.");
  const selected = clips.find((clip) => clip.id === id);
  if (!selected) throw new RangeError("자를 영상 구간이 없어요.");
  const edit = selected.edit; const delta = deltaOutputSec * edit.speed;
  // 큰 끝 시각에서 한 프레임을 빼면 부동소수점 오차로 최소 길이보다 작아질 수 있다.
  const minimum = Math.max(1, edit.speed) / GENERATED_VIDEO_LIMITS.framesPerSecond + 1e-9;
  const atSourceStart = (edge === "start") !== edit.reverse;
  const shift = edit.reverse ? -delta : delta;
  const nextEdit = atSourceStart
    ? { ...edit, startSec: Math.max(0, Math.min(edit.endSec - minimum, edit.startSec + shift)) }
    : { ...edit, endSec: Math.min(selected.source.durationSec, Math.max(edit.startSec + minimum, edit.endSec + shift)) };
  const half = generatedVideoDuration(nextEdit) / 2;
  nextEdit.fadeInSec = Math.min(nextEdit.fadeInSec, half); nextEdit.fadeOutSec = Math.min(nextEdit.fadeOutSec, half);
  const next = fitGeneratedVideoTransitions(clips.map((clip) => clip.id === id ? { ...clip, edit: nextEdit } : clip));
  validateGeneratedVideoSequence(next); return next;
}

export function joinGeneratedVideoClips(first: EditableGeneratedClip, second: EditableGeneratedClip): EditableGeneratedClip {
  if (!canJoinGeneratedVideoClips(first, second)) throw new Error("같은 원본의 연속 구간이고 속도·방향·자막이 같을 때만 합칠 수 있어요.");
  return { ...first, edit: { ...first.edit, startSec: Math.min(first.edit.startSec, second.edit.startSec), endSec: Math.max(first.edit.endSec, second.edit.endSec), fadeOutSec: second.edit.fadeOutSec } };
}
