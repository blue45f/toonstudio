/**
 * 내장 모션 클립 섹션의 ko/en 사전. 섹션이 평가될 때 동기 등록한다.
 *
 * 클립 이름과 설명의 한국어 정본은 프리셋의 `labelKo`·`toneKo`다. 영어는 기계 번역의 원문으로도 올려 나머지 언어가
 * 영어에서 번역되게 하고, 번역이 없으면 영어, 영어도 없으면 한국어가 보인다.
 */
import {
  registerI18nEnglishSourceEntries,
  registerI18nLocaleEntries,
} from "@/shared/lib/i18n";

import { STUDIO_VRMA_MOTION_CLIP_PRESETS } from "./studio-vrm-motion-clips";

export function studioVrmMotionClipTextKey(clipId: string, field: "name" | "description"): string {
  return `studio.vrmMotionClip.clips.${clipId}.${field}`;
}

registerI18nLocaleEntries("ko", {
  "studio.vrmMotionClip.title": "내장 .vrma 모션 클립 프리셋",
  "studio.vrmMotionClip.mirror": "좌우 대칭(미러)",
  "studio.vrmMotionClip.keyframe": "키프레임 컷",
  "studio.vrmMotionClip.cut": "{cut}컷",
  "studio.vrmMotionClip.applied": "{clip} · 컷 {cut}/{total} ({details})",
  "studio.vrmMotionClip.joints": "{count}개 관절",
  "studio.vrmMotionClip.grounded": "지면 접지 완료",
  "studio.vrmMotionClip.mirrored": "좌우 미러",
  ...Object.fromEntries(STUDIO_VRMA_MOTION_CLIP_PRESETS.flatMap((clip) => [
    [studioVrmMotionClipTextKey(clip.id, "name"), clip.labelKo],
    [studioVrmMotionClipTextKey(clip.id, "description"), clip.toneKo],
  ])),
});

registerI18nEnglishSourceEntries({
  "studio.vrmMotionClip.title": "Built-in .vrma motion clips",
  "studio.vrmMotionClip.mirror": "Mirror left and right",
  "studio.vrmMotionClip.keyframe": "Keyframe",
  "studio.vrmMotionClip.cut": "Frame {cut}",
  "studio.vrmMotionClip.applied": "{clip} · Frame {cut}/{total} ({details})",
  "studio.vrmMotionClip.joints": "{count} joints",
  "studio.vrmMotionClip.grounded": "Feet on the ground",
  "studio.vrmMotionClip.mirrored": "Mirrored",
  "studio.vrmMotionClip.clips.vrma-greeting-wave.name": "Friendly wave",
  "studio.vrmMotionClip.clips.vrma-greeting-wave.description": "Right hand raised and waving · Upper body leaning in",
  "studio.vrmMotionClip.clips.vrma-sprint-dash.name": "Full sprint",
  "studio.vrmMotionClip.clips.vrma-sprint-dash.description": "Opposite arm and leg swinging · Body leaning forward",
  "studio.vrmMotionClip.clips.vrma-sword-slash.name": "Swift sword slash",
  "studio.vrmMotionClip.clips.vrma-sword-slash.description": "Shoulders twisting · Diagonal downward cut",
  "studio.vrmMotionClip.clips.vrma-cheer-jump.name": "Cheering jump",
  "studio.vrmMotionClip.clips.vrma-cheer-jump.description": "Both arms up · Energetic leap",
  "studio.vrmMotionClip.clips.vrma-dramatic-turn.name": "Dramatic look back",
  "studio.vrmMotionClip.clips.vrma-dramatic-turn.description": "Glance over the shoulder · Tense, frozen moment",
  "studio.vrmMotionClip.clips.vrma-wall-lean.name": "Leaning on a wall",
  "studio.vrmMotionClip.clips.vrma-wall-lean.description": "Weight on one side · Good for conversation scenes",
});
