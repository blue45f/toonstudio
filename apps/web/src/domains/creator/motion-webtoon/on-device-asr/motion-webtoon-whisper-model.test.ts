import { describe, expect, it } from "vitest";

import {
  MOTION_WEBTOON_WHISPER_ENGINE_BYTES,
  MOTION_WEBTOON_WHISPER_ENGINE_MB,
  MOTION_WEBTOON_WHISPER_FILES,
  MOTION_WEBTOON_WHISPER_MAX_SAMPLES,
  MOTION_WEBTOON_WHISPER_MODEL_MB,
  MOTION_WEBTOON_WHISPER_TOTAL_BYTES,
  motionWebtoonWhisperRequestPath,
  motionWebtoonWhisperWindowCount,
} from "./motion-webtoon-whisper-model";

describe("모션 웹툰 음성 인식 모델 등록 정보", () => {
  it("파일 7개의 id와 원본 경로가 겹치지 않고 SHA-256이 소문자 hex 64자다", () => {
    expect(MOTION_WEBTOON_WHISPER_FILES).toHaveLength(7);
    expect(new Set(MOTION_WEBTOON_WHISPER_FILES.map((spec) => spec.id)).size).toBe(7);
    expect(new Set(MOTION_WEBTOON_WHISPER_FILES.map((spec) => spec.hubPath)).size).toBe(7);
    for (const spec of MOTION_WEBTOON_WHISPER_FILES) {
      expect(spec.sha256, spec.id).toMatch(/^[0-9a-f]{64}$/u);
      expect(Number.isSafeInteger(spec.bytes) && spec.bytes > 0, spec.id).toBe(true);
      // JSON만 메모리에 두고 다시 쓴다. ONNX는 매번 받는다(HTTP 캐시에 맡긴다).
      expect(spec.keepInMemory, spec.id).toBe(spec.contentType === "application/json");
    }
    expect(Object.isFrozen(MOTION_WEBTOON_WHISPER_FILES)).toBe(true);
  });

  it("합계 바이트와 화면에 보이는 MB가 등록 정보와 맞는다", () => {
    const total = MOTION_WEBTOON_WHISPER_FILES.reduce((sum, spec) => sum + spec.bytes, 0);
    expect(total).toBe(79_664_191);
    expect(MOTION_WEBTOON_WHISPER_TOTAL_BYTES).toBe(total);
    expect(MOTION_WEBTOON_WHISPER_MODEL_MB).toBe(79.7);
    expect(MOTION_WEBTOON_WHISPER_MODEL_MB).toBe(Math.round(total / 100_000) / 10);
    expect(MOTION_WEBTOON_WHISPER_ENGINE_MB).toBe(29.5);
    expect(MOTION_WEBTOON_WHISPER_ENGINE_MB).toBe(Math.round(MOTION_WEBTOON_WHISPER_ENGINE_BYTES / 100_000) / 10);
    expect(MOTION_WEBTOON_WHISPER_MAX_SAMPLES).toBe(9_600_000);
  });

  it("transformers.js가 요청하는 가상 경로를 만든다", () => {
    const encoder = MOTION_WEBTOON_WHISPER_FILES.find((spec) => spec.id === "encoder");
    expect(encoder && motionWebtoonWhisperRequestPath(encoder)).toBe(
      "/__toonstudio-whisper__/whisper-base/onnx/encoder_model_quantized.onnx",
    );
    expect(motionWebtoonWhisperRequestPath({ hubPath: "config.json" })).toBe("/__toonstudio-whisper__/whisper-base/config.json");
  });

  it("30초 창·5초 겹침의 창 수를 transformers.js 반복과 같게 센다", () => {
    const cases: readonly (readonly [number, number])[] = [
      [0, 0],
      [1, 1],
      [480_000, 1],
      [480_001, 2],
      [800_000, 2],
      [800_001, 3],
      [4_800_000, 15],
      [9_600_000, 30],
    ];
    for (const [samples, windows] of cases) expect(motionWebtoonWhisperWindowCount(samples), String(samples)).toBe(windows);
    expect(motionWebtoonWhisperWindowCount(-1)).toBe(0);
    expect(motionWebtoonWhisperWindowCount(1.5)).toBe(0);
    expect(motionWebtoonWhisperWindowCount(Number.NaN)).toBe(0);
  });
});
