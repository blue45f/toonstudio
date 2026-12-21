// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import { resolveSiteBgmExperience } from "@/shared/lib/site-background-music";

import { inspectWavHeader } from "../export/shorts-webcodecs-mp4/shorts-pcm-wav-synth";
import { synthesizeMotionEpisodeAudio } from "./motion-webtoon-audio-bounce";
import {
  buildMotionEpisodeFlowMusicPrompt,
  computeSha256Hex,
  detectAudioSignature,
  FLOW_MUSIC_MAX_BYTES,
  importFlowMusicAudioFile,
  validateFlowMusicAudioFile,
  type AudioBufferLike,
} from "./motion-webtoon-flow-music";
import { defaultCutDirection, type MotionEpisode } from "./motion-webtoon-model";

function sampleEpisode(): MotionEpisode {
  return {
    id: "ep-flow-score",
    titleKo: "폭풍 전야",
    titleEn: "Before the Storm",
    characters: [{ id: "c1", nameKo: "시온", nameEn: "Sion", presetId: "narrator" }],
    cuts: [
      {
        id: "cut-1",
        imageUrl: "https://example.test/1.png",
        altKo: "컷 1",
        altEn: "Cut 1",
        direction: { ...defaultCutDirection(), durationSeconds: 4 },
        transitionIn: "fade",
        bgm: { sceneMood: "tension", crossfadeSeconds: 0.5, duckingDb: -12 },
        dialogues: [{ id: "d1", text: "지금 문이 열리고 있어.", characterId: "c1", startOffsetSeconds: 0.2 }],
        sfxCues: [],
      },
      {
        id: "cut-2",
        imageUrl: "https://example.test/2.png",
        altKo: "컷 2",
        altEn: "Cut 2",
        direction: { ...defaultCutDirection(), durationSeconds: 4 },
        transitionIn: "cut",
        bgm: { sceneMood: "tension", crossfadeSeconds: 0.5, duckingDb: 0 },
        dialogues: [],
        sfxCues: [],
      },
    ],
  };
}

function makeFakeWavBytes(): Uint8Array {
  const bytes = new Uint8Array(64);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  bytes.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
  return bytes;
}

describe("motion-webtoon-flow-music", () => {
  it("builds a tailored Lyria 4 scene-score prompt from episode cuts, moods, and dialogue ducking windows", () => {
    const prompt = buildMotionEpisodeFlowMusicPrompt(sampleEpisode());
    expect(prompt.dominantMood).toBe("tension");
    expect(prompt.totalDurationSec).toBe(8);
    expect(prompt.duckingWindows).toHaveLength(1);
    expect(prompt.arcSegments).toHaveLength(4);
    expect(prompt.promptEn).toContain("Lyria 4");
    expect(prompt.promptEn).toContain("폭풍 전야");
    expect(prompt.promptEn).toContain("300Hz-2.5kHz");
    expect(prompt.ffmpegMasteringCommand).toContain("loudnorm=I=-14");
    expect(prompt.executionMode).toBe("plan-only");
    expect(prompt.accountVerified).toBe(false);
  });

  it("detects valid MP3/WAV/OGG/M4A magic headers and rejects spoofed or oversized files", () => {
    expect(detectAudioSignature(makeFakeWavBytes())).toBe("wav");
    expect(detectAudioSignature(new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe("mp3");
    expect(detectAudioSignature(new Uint8Array([0xff, 0xfb, 0x90, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe("mp3");
    expect(detectAudioSignature(new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe("ogg");
    expect(detectAudioSignature(new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]))).toBe("m4a");
    expect(detectAudioSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).toBeNull();

    const spoofed = validateFlowMusicAudioFile(
      { name: "fake.mp3", type: "audio/mpeg", size: 1024 },
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
    );
    expect(spoofed.ok).toBe(false);

    const oversized = validateFlowMusicAudioFile(
      { name: "huge.wav", type: "audio/wav", size: FLOW_MUSIC_MAX_BYTES + 1 },
      makeFakeWavBytes(),
    );
    expect(oversized.ok).toBe(false);

    const valid = validateFlowMusicAudioFile(
      { name: "../scores/ep01_lyria.wav", type: "audio/wav", size: 2048 },
      makeFakeWavBytes(),
    );
    expect(valid).toEqual({
      ok: true,
      fileName: "ep01_lyria.wav",
      mimeType: "audio/wav",
      byteLength: 2048,
      detectedFormat: "wav",
    });
  });

  it("computes standard FIPS 180-4 SHA-256 hex", async () => {
    const digest = await computeSha256Hex(new TextEncoder().encode("abc"));
    expect(digest).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("오른쪽에만 있는 BGM을 모노 WAV에 합치고 스테레오 위치와 길이를 보존한다", async () => {
    const sampleRate = 22050;
    const silence = new Float32Array(sampleRate);
    const tone = Float32Array.from(silence, (_, i) => Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5);
    const imported = await importFlowMusicAudioFile(
      new File([new Uint8Array(makeFakeWavBytes())], "right-only.wav", { type: "audio/wav" }),
      { decodeAudioData: async () => ({
        sampleRate, duration: 1, numberOfChannels: 2,
        getChannelData: (channel) => channel === 1 ? tone : silence,
      }) },
    );
    const customBgmAudio = { ...imported, fadeInSec: 0, fadeOutSec: 0, gain: 1 };
    const episode = sampleEpisode();
    const mono = synthesizeMotionEpisodeAudio(episode, { sampleRate, customBgmAudio });
    const stereo = synthesizeMotionEpisodeAudio(episode, { sampleRate, channels: 2, customBgmAudio });
    const rms = (wav: Uint8Array, channelCount: number, channel: number): number => {
      const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
      let sum = 0;
      for (let i = sampleRate * 5; i < sampleRate * 6; i += 1) {
        sum += (view.getInt16(44 + (i * channelCount + channel) * 2, true) / 32768) ** 2;
      }
      return Math.sqrt(sum / sampleRate);
    };

    expect(inspectWavHeader(mono.wavBytes).channels).toBe(1);
    expect(inspectWavHeader(stereo.wavBytes).channels).toBe(2);
    expect(mono.wavBytes.length).toBe(44 + sampleRate * 8 * 2);
    expect(stereo.wavBytes.length).toBe(44 + sampleRate * 8 * 4);
    expect(rms(stereo.wavBytes, 2, 0)).toBe(0);
    expect(rms(stereo.wavBytes, 2, 1)).toBeGreaterThan(0.1);
    expect(rms(mono.wavBytes, 1, 0)).toBeGreaterThan(0.1);
    // 소프트 리미터 앞에서 평균을 내므로, 진폭을 절반으로 낮춘 모노 입력과 같다.
    const reference = synthesizeMotionEpisodeAudio(episode, {
      sampleRate,
      customBgmAudio: { ...customBgmAudio, samples: tone.map((sample) => sample * 0.5), rightSamples: undefined },
    });
    expect(mono.wavBytes).toEqual(reference.wavBytes);
  });

  it("imports audio into session memory with Rights BOM receipt and mixes under voiceover ducking in synthesizeMotionEpisodeAudio", async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const wavBytes = new Uint8Array(makeFakeWavBytes());
    const file = new File([wavBytes], "lyria-storm.wav", { type: "audio/wav" });

    // 2초짜리 440Hz 일정 진폭 테스트 사인파 (에피소드 8초 동안 심리스 루프 + 덕킹 검증)
    const sampleRate = 22050;
    const pcmLen = sampleRate * 2;
    const tone = new Float32Array(pcmLen);
    for (let i = 0; i < pcmLen; i += 1) {
      tone[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.8;
    }
    const mockDecode = async (): Promise<AudioBufferLike> => ({
      sampleRate,
      duration: 2,
      numberOfChannels: 1,
      getChannelData: () => tone,
    });

    const imported = await importFlowMusicAudioFile(file, {
      decodeAudioData: mockDecode,
      nowIso: "2026-12-20T00:00:00.000Z",
    });

    expect(imported.receipt.provider).toBe("google-flow-music");
    expect(imported.receipt.model).toBe("lyria-4");
    expect(imported.receipt.requiresCommercialRightsCheck).toBe(true);
    expect(imported.receipt.storageScope).toBe("session-memory-only");
    expect(imported.receipt.sha256Hex).toMatch(/^[a-f0-9]{64}$/u);
    expect(setItemSpy).not.toHaveBeenCalled();

    // 300초 초과 오디오 거부 확인
    await expect(
      importFlowMusicAudioFile(file, {
        decodeAudioData: async () => ({
          sampleRate,
          duration: 301,
          numberOfChannels: 1,
          getChannelData: () => tone,
        }),
      }),
    ).rejects.toThrow(/300초/u);

    const episode = sampleEpisode();
    const bounced = synthesizeMotionEpisodeAudio(episode, {
      sampleRate: 22050,
      channels: 1,
      customBgmAudio: { ...imported, fadeInSec: 0, fadeOutSec: 0, gain: 0.7 },
    });

    expect(inspectWavHeader(bounced.wavBytes).isValid).toBe(true);
    expect(bounced.durationSec).toBeCloseTo(8, 1);

    // Cut 1 (1.0s~1.5s, duckingDb=-12)의 RMS가 Cut 2 (5.0s~5.5s, duckingDb=0)보다 확연히 낮아야 한다
    const view = new DataView(bounced.pcmS16Le.buffer);
    const rmsWindow = (startSec: number, endSec: number): number => {
      const start = Math.floor(startSec * sampleRate);
      const end = Math.floor(endSec * sampleRate);
      let sumSq = 0;
      for (let i = start; i < end; i += 1) {
        const s = view.getInt16(i * 2, true) / 32768;
        sumSq += s * s;
      }
      return Math.sqrt(sumSq / Math.max(1, end - start));
    };

    const duckedRms = rmsWindow(1.0, 1.5);
    const openRms = rmsWindow(5.0, 5.5);
    expect(openRms).toBeGreaterThan(0.2);
    expect(duckedRms).toBeLessThan(openRms * 0.45);
    setItemSpy.mockRestore();
  });

  it("suspends global site OST on /studio/motion-webtoon so episode audio never collides", () => {
    const exp = resolveSiteBgmExperience("/studio/motion-webtoon");
    expect(exp.suspended).toBe(true);
    expect(exp.suspensionReason.length).toBeGreaterThan(10);
  });
});
