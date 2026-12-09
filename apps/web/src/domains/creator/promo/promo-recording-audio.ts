import { PROMO_FPS, promoFrameCount, promoMixer, promoMusicGain, promoVoiceGain } from "./promo-model";

import type { PromoProject } from "./promo-model";

type PromoRecordingGain = Pick<AudioParam, "cancelScheduledValues" | "setValueAtTime" | "linearRampToValueAtTime">;

/** Schedule the whole envelope on the audio clock, not the UI/rendering thread.
 * Linear ramps preserve the frame-based mix while avoiding zipper noise or a
 * missed narration duck when canvas work temporarily delays animation frames.
 */
export function schedulePromoRecordingGains(project: PromoProject, music: PromoRecordingGain | null, voice: PromoRecordingGain | null, startAt: number): void {
  const narration = project.voiceover;
  if (voice && narration?.generation) {
    // 프레임 간 선형 보간도 마지막 1프레임을 감쇠하므로 오디오 시각에 직접 켜고 끈다.
    voice.cancelScheduledValues(startAt);
    voice.setValueAtTime(0, startAt);
    const end = Math.min(project.seconds, narration.startSec + narration.durationSec);
    if (narration.startSec < end) {
      voice.setValueAtTime(narration.volume * promoMixer(project).masterVolume, startAt + narration.startSec);
      voice.setValueAtTime(0, startAt + end);
    }
  }
  const tracks = [
    { param: music, gain: promoMusicGain },
    { param: narration?.generation ? null : voice, gain: promoVoiceGain },
  ];
  for (const { param, gain } of tracks) {
    if (!param) continue;
    param.cancelScheduledValues(startAt);
    param.setValueAtTime(gain(project, 0), startAt);
    for (let frame = 1; frame <= promoFrameCount(project); frame += 1) {
      param.linearRampToValueAtTime(gain(project, frame), startAt + frame / PROMO_FPS);
    }
  }
}
