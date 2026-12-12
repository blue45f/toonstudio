import "../localization/creator-media-i18n";
import { createGeneratedVideoComposition } from "./generated-video-composition";
import { GENERATED_VIDEO_LIMITS, validateGeneratedVideoSequence } from "./generated-video-edit";
import { validateGeneratedVideoAudioTracks, type GeneratedVideoAudioTrack } from "./generated-video-audio";
import { validateGeneratedVideoCaptions, type GeneratedVideoCaption } from "./generated-video-captions";
import { generatedVideoProjectFingerprint, snapshotGeneratedVideoProject, type GeneratedVideoProject } from "./generated-video-project";

export class GeneratedVideoGapError extends Error {
  constructor(readonly code: "invalidDuration" | "missingClip" | "crossfade" | "invalidId" | "changed") {
    super(`creatorMedia.videoGap.${code}`); this.name = "GeneratedVideoGapError";
  }
}

/** 기존 미디어를 재인코딩하지 않고 선택 구간 앞에 빈 프레임·무음을 넣는다. */
export function insertGeneratedVideoGap(
  input: GeneratedVideoProject,
  clipId: string,
  seconds: number,
  createId: () => string = () => crypto.randomUUID(),
): GeneratedVideoProject {
  if (!Number.isFinite(seconds) || seconds < 1 / GENERATED_VIDEO_LIMITS.framesPerSecond || seconds > GENERATED_VIDEO_LIMITS.maxOutputSeconds) {
    throw new GeneratedVideoGapError("invalidDuration");
  }
  return growGeneratedVideoGap(input, clipId, seconds, createId);
}

function growGeneratedVideoGap(input: GeneratedVideoProject, clipId: string, seconds: number, createId: () => string): GeneratedVideoProject {
  const project = snapshotGeneratedVideoProject(input);
  const before = createGeneratedVideoComposition(project.clips);
  validateGeneratedVideoAudioTracks(project.audioTracks, before.outputDurationSec);
  validateGeneratedVideoCaptions(project.captions, before.outputDurationSec);
  const target = before.segments.find((segment) => segment.clip.id === clipId);
  if (!target) throw new GeneratedVideoGapError("missingClip");
  // 겹친 프레임의 의미를 임의로 바꾸지 않는다. 기존 전환 컨트롤에서 컷으로 바꾼 뒤 삽입한다.
  if (target.transitionInSec > 0) throw new GeneratedVideoGapError("crossfade");
  const at = target.startSec;
  const ids = new Set([...project.clips, ...project.audioTracks, ...project.captions].map((entry) => entry.id));
  const nextId = () => {
    const id = createId();
    if (!id.trim() || id.length > 240 || ids.has(id)) throw new GeneratedVideoGapError("invalidId");
    ids.add(id); return id;
  };
  const clips = project.clips.map((clip) => clip.id === clipId
    ? { ...clip, edit: { ...clip.edit, gapBeforeSec: (clip.edit.gapBeforeSec ?? 0) + seconds } } : clip);
  const audioTracks: GeneratedVideoAudioTrack[] = project.audioTracks.flatMap((track) => {
    const end = track.timelineStartSec + track.sourceEndSec - track.sourceStartSec;
    if (end <= at) return [track];
    if (track.timelineStartSec >= at) return [{ ...track, timelineStartSec: track.timelineStartSec + seconds }];
    const sourceSplit = track.sourceStartSec + at - track.timelineStartSec;
    return [{ ...track, sourceEndSec: sourceSplit }, {
      ...track, id: nextId(), timelineStartSec: at + seconds, sourceStartSec: sourceSplit,
    }];
  });
  const captions: GeneratedVideoCaption[] = project.captions.flatMap((cue) => {
    if (cue.endSec <= at) return [cue];
    if (cue.startSec >= at) return [{ ...cue, startSec: cue.startSec + seconds, endSec: cue.endSec + seconds }];
    return [{ ...cue, endSec: at }, { ...cue, id: nextId(), startSec: at + seconds, endSec: cue.endSec + seconds }];
  });
  const duration = validateGeneratedVideoSequence(clips);
  const output = Math.round(Math.ceil(duration * GENERATED_VIDEO_LIMITS.framesPerSecond - 0.000001) * 1_000_000 / GENERATED_VIDEO_LIMITS.framesPerSecond) / 1_000_000;
  validateGeneratedVideoAudioTracks(audioTracks, output);
  validateGeneratedVideoCaptions(captions, output);
  return snapshotGeneratedVideoProject({ ...project, clips, audioTracks, captions });
}

/** 기존 빈 시간의 뒷부분을 줄이며 그 안의 오디오·자막만 자른다. 원본 바이트는 유지한다. */
export function setGeneratedVideoGap(
  input: GeneratedVideoProject,
  clipId: string,
  seconds: number,
  createId: () => string = () => crypto.randomUUID(),
): GeneratedVideoProject {
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > GENERATED_VIDEO_LIMITS.maxOutputSeconds
    || seconds > 0 && seconds < 1 / GENERATED_VIDEO_LIMITS.framesPerSecond) throw new GeneratedVideoGapError("invalidDuration");
  const project = snapshotGeneratedVideoProject(input);
  const before = createGeneratedVideoComposition(project.clips);
  validateGeneratedVideoAudioTracks(project.audioTracks, before.outputDurationSec);
  validateGeneratedVideoCaptions(project.captions, before.outputDurationSec);
  const target = before.segments.find((segment) => segment.clip.id === clipId);
  if (!target) throw new GeneratedVideoGapError("missingClip");
  const previous = target.clip.edit.gapBeforeSec ?? 0;
  if (seconds === previous) return project;
  if (seconds > previous) return growGeneratedVideoGap(project, clipId, seconds - previous, createId);
  const removed = previous - seconds; const start = target.startSec - removed; const end = target.startSec;
  const ids = new Set([...project.clips, ...project.audioTracks, ...project.captions].map((entry) => entry.id));
  const nextId = () => {
    const id = createId();
    if (!id.trim() || id.length > 240 || ids.has(id)) throw new GeneratedVideoGapError("invalidId");
    ids.add(id); return id;
  };
  const clips = project.clips.map((clip) => clip.id === clipId ? { ...clip, edit: { ...clip.edit, gapBeforeSec: seconds } } : clip);
  const audioTracks: GeneratedVideoAudioTrack[] = project.audioTracks.flatMap((track) => {
    const trackEnd = track.timelineStartSec + track.sourceEndSec - track.sourceStartSec;
    if (trackEnd <= start) return [track];
    if (track.timelineStartSec >= end) return [{ ...track, timelineStartSec: track.timelineStartSec - removed }];
    const pieces: GeneratedVideoAudioTrack[] = [];
    if (track.timelineStartSec < start) pieces.push({ ...track, sourceEndSec: track.sourceStartSec + start - track.timelineStartSec });
    if (trackEnd > end) pieces.push({ ...track, id: pieces.length ? nextId() : track.id,
      timelineStartSec: start, sourceStartSec: track.sourceStartSec + end - track.timelineStartSec });
    return pieces;
  });
  const captions: GeneratedVideoCaption[] = project.captions.flatMap((cue) => {
    if (cue.endSec <= start) return [cue];
    if (cue.startSec >= end) return [{ ...cue, startSec: cue.startSec - removed, endSec: cue.endSec - removed }];
    const pieces: GeneratedVideoCaption[] = [];
    if (cue.startSec < start) pieces.push({ ...cue, endSec: start });
    if (cue.endSec > end) pieces.push({ ...cue, id: pieces.length ? nextId() : cue.id, startSec: start, endSec: cue.endSec - removed });
    return pieces;
  });
  const after = createGeneratedVideoComposition(clips);
  validateGeneratedVideoAudioTracks(audioTracks, after.outputDurationSec);
  validateGeneratedVideoCaptions(captions, after.outputDurationSec);
  return snapshotGeneratedVideoProject({ ...project, clips, audioTracks, captions });
}

export interface GeneratedVideoGapChange {
  readonly before: GeneratedVideoProject;
  readonly after: GeneratedVideoProject;
  readonly afterFingerprint: string;
}

export function captureGeneratedVideoGapChange(before: GeneratedVideoProject, after: GeneratedVideoProject): GeneratedVideoGapChange {
  const original = snapshotGeneratedVideoProject(before); const changed = snapshotGeneratedVideoProject(after);
  return { before: original, after: changed, afterFingerprint: generatedVideoProjectFingerprint(changed) };
}

export function canUndoGeneratedVideoGap(current: GeneratedVideoProject, change: GeneratedVideoGapChange): boolean {
  return generatedVideoProjectFingerprint(current) === change.afterFingerprint
    && current.audioTracks.length === change.after.audioTracks.length
    && current.audioTracks.every((track, index) => {
      const previous = change.after.audioTracks[index];
      return previous && track.channels.length === previous.channels.length && track.channels.every((channel, channelIndex) => channel === previous.channels[channelIndex]);
    });
}

/** 메타데이터·원본 Blob·해독 PCM이 다른 편집이면 이전 원고로 덮어쓰지 않는다. */
export function undoGeneratedVideoGap(current: GeneratedVideoProject, change: GeneratedVideoGapChange): GeneratedVideoProject {
  if (!canUndoGeneratedVideoGap(current, change)) throw new GeneratedVideoGapError("changed");
  return snapshotGeneratedVideoProject(change.before);
}
