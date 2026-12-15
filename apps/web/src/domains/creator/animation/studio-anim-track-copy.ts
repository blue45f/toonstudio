import {
  MAX_TRACK_KEYFRAMES,
  type AnimationTimelineDoc,
  type StudioAnimKeyframe,
} from "../timeline/anim-tracks";

/**
 * 한 레이어 트랙의 키프레임을 다른 레이어 트랙으로 복사한다.
 * 같은 프레임 번호는 복사본이 이기고, 원본 트랙은 그대로 둔다.
 */
export function copyTrackKeyframes(
  doc: AnimationTimelineDoc,
  sourceTrackId: string,
  targetTrackId: string,
  createFrameId: () => string,
): AnimationTimelineDoc {
  if (!sourceTrackId || !targetTrackId || sourceTrackId === targetTrackId) return doc;
  const source = doc.tracks[sourceTrackId];
  if (!source || source.length === 0) return doc;
  const merged = new Map<number, StudioAnimKeyframe>();
  for (const keyframe of doc.tracks[targetTrackId] ?? []) merged.set(keyframe.frameIndex, keyframe);
  for (const keyframe of source) {
    if (merged.size >= MAX_TRACK_KEYFRAMES && !merged.has(keyframe.frameIndex)) continue;
    merged.set(keyframe.frameIndex, {
      ...keyframe,
      frame: { ...keyframe.frame, id: createFrameId() },
      ...(keyframe.transform ? { transform: { ...keyframe.transform } } : {}),
    });
  }
  const next = [...merged.values()].sort((a, b) => a.frameIndex - b.frameIndex);
  return { ...doc, tracks: { ...doc.tracks, [targetTrackId]: next } };
}
