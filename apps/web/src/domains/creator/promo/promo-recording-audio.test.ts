import { describe, expect, it, vi } from "vitest";

import { emptyPromoProject, PROMO_FPS, promoMusicGain, promoVoiceGain } from "./promo-model";
import { schedulePromoRecordingGains } from "./promo-recording-audio";

function parameter() {
  const calls = { cancelScheduledValues: vi.fn(), setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() };
  return { calls, param: calls };
}
describe("recording audio clock", () => {
  it("생성 음성은 프레임 사이의 시작·끝에서도 전체 음량으로 재생한다", () => {
    const project = { ...emptyPromoProject(), audio: { src: "", volume: 0.5 },
      voiceover: { src: "", volume: 0.8, startSec: 0.125, durationSec: 1.28,
        generation: { version: 1 as const, clips: [{ clipId: "line-1", provider: "gemini", durationSec: 1.28 }] } } };
    const music = parameter(); const voice = parameter();
    schedulePromoRecordingGains(project, music.param, voice.param, 10);
    expect(voice.calls.setValueAtTime.mock.calls).toEqual([[0, 10], [0.8, 10.125], [0, 11.405]]);
    expect(voice.calls.linearRampToValueAtTime).not.toHaveBeenCalled();
    expect(music.calls.linearRampToValueAtTime).toHaveBeenCalledTimes(450);
  });
  it("생성 음성의 마지막 영상 프레임을 페이드로 줄이지 않는다", () => {
    const project = { ...emptyPromoProject(),
      voiceover: { src: "", volume: 0.8, startSec: 0, durationSec: 15,
        generation: { version: 1 as const, clips: [{ clipId: "line-1", provider: "gemini", durationSec: 15 }] } } };
    const voice = parameter();
    schedulePromoRecordingGains(project, null, voice.param, 10);
    expect(voice.calls.setValueAtTime.mock.calls).toEqual([[0, 10], [0.8, 10], [0, 25]]);
    expect(voice.calls.linearRampToValueAtTime).not.toHaveBeenCalled();
    expect(promoVoiceGain(project, 0)).toBe(0.8);
    expect(promoVoiceGain(project, 449)).toBe(0.8);
    expect(promoVoiceGain(project, 450)).toBe(0);
  });
  it("schedules both envelopes to the selected timeline boundary without UI ticks", () => {
    const project = { ...emptyPromoProject(), audio: { src: "", volume: 0.5 },
      voiceover: { src: "", volume: 0.8, startSec: 2, durationSec: 1 } };
    const music = parameter(); const voice = parameter();
    schedulePromoRecordingGains(project, music.param, voice.param, 10);
    for (const track of [music, voice]) {
      expect(track.calls.cancelScheduledValues).toHaveBeenCalledWith(10);
      expect(track.calls.setValueAtTime).toHaveBeenCalledWith(0, 10);
      expect(track.calls.linearRampToValueAtTime).toHaveBeenCalledTimes(450);
      expect(track.calls.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 25);
    }
    for (let frame = 1; frame <= 450; frame += 1) {
      expect(music.calls.linearRampToValueAtTime.mock.calls[frame - 1]).toEqual([promoMusicGain(project, frame), 10 + frame / PROMO_FPS]);
      expect(voice.calls.linearRampToValueAtTime.mock.calls[frame - 1]).toEqual([promoVoiceGain(project, frame), 10 + frame / PROMO_FPS]);
    }
    expect(music.calls.linearRampToValueAtTime.mock.calls[74]?.[0]).toBeCloseTo(0.14);
    expect(voice.calls.linearRampToValueAtTime.mock.calls[74]?.[0]).toBe(0.8);
  });
  it("allows silent, music-only and voice-only exports", () => {
    const project = emptyPromoProject(); const music = parameter(); const voice = parameter();
    expect(() => schedulePromoRecordingGains(project, null, null, 0)).not.toThrow();
    schedulePromoRecordingGains(project, music.param, null, 0);
    schedulePromoRecordingGains(project, null, voice.param, 0);
    expect(music.calls.linearRampToValueAtTime).toHaveBeenCalledTimes(450);
    expect(voice.calls.linearRampToValueAtTime).toHaveBeenCalledTimes(450);
  });
  it("clips narration at the selected duration and leaves muted narration unducked", () => {
    const project = { ...emptyPromoProject(), seconds: 60 as const, audio: { src: "", volume: 0.5 },
      voiceover: { src: "", volume: 0, startSec: 59, durationSec: 10 } };
    const music = parameter(); const voice = parameter();
    schedulePromoRecordingGains(project, music.param, voice.param, 5);
    expect(voice.calls.linearRampToValueAtTime).toHaveBeenCalledTimes(1800);
    expect(voice.calls.linearRampToValueAtTime.mock.calls.every(([gain]) => gain === 0)).toBe(true);
    expect(music.calls.linearRampToValueAtTime.mock.calls[1739]?.[0]).toBe(0.5);
    expect(music.calls.linearRampToValueAtTime).toHaveBeenLastCalledWith(0, 65);
  });
});
