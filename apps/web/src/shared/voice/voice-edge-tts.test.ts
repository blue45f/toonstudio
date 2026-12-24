// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { GenerativeAiOffError, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";

import {
  EDGE_TTS_ENGLISH_VOICES,
  EDGE_TTS_KOREAN_VOICES,
  isEdgeTtsAvailable,
  isEdgeTtsExperimentEnabled,
  setEdgeTtsExperimentEnabled,
  synthesizeWithEdgeTts,
} from "./voice-edge-tts";

describe("voice-edge-tts", () => {
  it("한국어 신경망 음성 목록이 있다", () => {
    expect(EDGE_TTS_KOREAN_VOICES.length).toBeGreaterThan(0);
    expect(EDGE_TTS_KOREAN_VOICES[0].locale).toBe("ko-KR");
    expect(EDGE_TTS_KOREAN_VOICES.some((v) => v.shortName === "ko-KR-SunHiNeural")).toBe(true);
  });

  it("영어 폴백 음성 목록이 있다", () => {
    expect(EDGE_TTS_ENGLISH_VOICES.length).toBeGreaterThan(0);
  });

  it("WebSocket 환경에서 사용 가능하다", () => {
    expect(isEdgeTtsAvailable()).toBe(true);
  });

  it("실험 플래그는 기본 off이며 명시적으로 켤 수 있다", () => {
    localStorage.clear();
    expect(isEdgeTtsExperimentEnabled()).toBe(false);
    setEdgeTtsExperimentEnabled(true);
    expect(isEdgeTtsExperimentEnabled()).toBe(true);
    setEdgeTtsExperimentEnabled(false);
    expect(isEdgeTtsExperimentEnabled()).toBe(false);
  });
});

describe("생성형 AI를 꺼 두었을 때의 Edge TTS", () => {
  const sockets: { close: ReturnType<typeof vi.fn>; onopen?: () => void }[] = [];
  afterEach(() => { setGenerativeAiOn(true); vi.unstubAllGlobals(); sockets.length = 0; });
  function countSockets() {
    vi.stubGlobal("WebSocket", class { close = vi.fn(); send = vi.fn(); constructor() { sockets.push(this); } });
  }

  it("음성 서버에 연결하지 않고 꺼 두었다고 답한다", async () => {
    countSockets(); setGenerativeAiOn(false);
    await expect(synthesizeWithEdgeTts({ ssml: "<speak/>" })).rejects.toBeInstanceOf(GenerativeAiOffError);
    expect(sockets).toHaveLength(0);
  });

  it("음성을 받는 중에 끄면 연결을 끊는다", async () => {
    countSockets();
    const waiting = expect(synthesizeWithEdgeTts({ ssml: "<speak/>" })).rejects.toBeInstanceOf(GenerativeAiOffError);
    setGenerativeAiOn(false); await waiting;
    expect(sockets).toHaveLength(1); expect(sockets[0]?.close).toHaveBeenCalledOnce();
  });
});
