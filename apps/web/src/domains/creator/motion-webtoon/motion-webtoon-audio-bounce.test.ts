import { describe, expect, it } from "vitest";

import { inspectWavHeader } from "../export/shorts-webcodecs-mp4/shorts-pcm-wav-synth";
import {
  motionAudioWavFileName,
  synthesizeMotionEpisodeAudio,
} from "./motion-webtoon-audio-bounce";
import { defaultCutDirection, type MotionEpisode } from "./motion-webtoon-model";

describe("synthesizeMotionEpisodeAudio", () => {
  it("회차 BGM·덕킹·효과음을 표준 16-bit RIFF/WAVE 및 타임스탬프 패킷으로 결정적 합성한다", () => {
    const episode: MotionEpisode = {
      id: "ep-bounce",
      titleKo: "황궁 서고",
      titleEn: "Royal Archive",
      characters: [{ id: "c1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }],
      cuts: [
        {
          id: "cut-1",
          imageUrl: "https://example.test/1.png",
          altKo: "컷 1",
          altEn: "Cut 1",
          direction: { ...defaultCutDirection(), durationSeconds: 2 },
          transitionIn: "flash",
          bgm: { sceneMood: "tension", crossfadeSeconds: 0.5, duckingDb: -9 },
          dialogues: [{ id: "d1", text: "조심해!", characterId: "c1", startOffsetSeconds: 0.2 }],
          sfxCues: [{ kind: "impact", atSeconds: 0.05 }],
        },
      ],
    };

    const bounced = synthesizeMotionEpisodeAudio(episode, { sampleRate: 22050, channels: 1 });
    const header = inspectWavHeader(bounced.wavBytes);
    expect(header.isValid).toBe(true);
    expect(header.sampleRate).toBe(22050);
    expect(header.channels).toBe(1);
    expect(bounced.durationSec).toBeCloseTo(2, 2);
    expect(bounced.peakAmplitude).toBeGreaterThan(0.05);
    expect(bounced.packets.length).toBeGreaterThanOrEqual(19);
    expect(motionAudioWavFileName("황궁 서고")).toBe("황궁 서고-motion-audio.wav");
  });
});
