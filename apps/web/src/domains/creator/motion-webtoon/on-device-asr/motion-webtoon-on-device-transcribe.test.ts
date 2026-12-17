import { describe, expect, it, vi } from "vitest";

import {
  disposeMotionWebtoonOnDeviceTranscription,
  transcribeMotionWebtoonAudioOnDevice,
  type MotionWebtoonOnDeviceStage,
} from "./motion-webtoon-on-device-transcribe";
import { MotionWebtoonAudioError } from "./motion-webtoon-transcription-audio";
import { disposeMotionWebtoonWhisperWorker, type MotionWebtoonWhisperRunInput } from "./motion-webtoon-whisper-worker-client";
import { MotionWebtoonWhisperError } from "./motion-webtoon-whisper-worker-protocol";

const TIMINGS = { downloadMs: 1_200, sessionMs: 800, transcribeMs: 3_000 };

function audioFile(name = "voice.mp3", bytes = 4): File {
  return new File([new Uint8Array(bytes)], name, { type: "audio/mpeg" });
}

function setup(options: { readonly abortAfterDecode?: boolean } = {}) {
  const controller = new AbortController();
  const stages: MotionWebtoonOnDeviceStage[] = [];
  const samples = new Float32Array(48_000).fill(0.1);
  const decode = vi.fn(async () => {
    if (options.abortAfterDecode) controller.abort();
    return { samples, durationSeconds: 3 };
  });
  const runs: MotionWebtoonWhisperRunInput[] = [];
  const transcribe = vi.fn(async (input: MotionWebtoonWhisperRunInput) => {
    runs.push(input);
    input.onProgress?.({ stage: "download", loaded: 0, total: 200 });
    input.onProgress?.({ stage: "download", loaded: 50, total: 200 });
    input.onProgress?.({ stage: "session" });
    input.onProgress?.({ stage: "transcribe", done: 0, total: 1 });
    input.onProgress?.({ stage: "transcribe", done: 1, total: 1 });
    return {
      text: " 안녕하세요. ♪ 반가워요.",
      chunks: [
        { start: 0, end: 1.2, text: " 안녕하세요." },
        { start: 1.2, end: 1.5, text: " ♪" },
        { start: 1.5, end: null, text: " 반가워요." },
      ],
      timings: TIMINGS,
      threads: 4,
    };
  });
  const input = {
    file: audioFile(),
    language: "ko" as const,
    deviceClass: "standard" as const,
    signal: controller.signal,
    onStage: (stage: MotionWebtoonOnDeviceStage) => stages.push(stage),
  };
  return { controller, stages, samples, decode, transcribe, runs, input };
}

describe("모션 웹툰 기기 안 전사 조율", () => {
  it("decode → download(받은 비율) → session → transcribe 순서로 알리고 구간을 매핑해 돌려준다", async () => {
    const { stages, samples, decode, transcribe, runs, input } = setup();
    const output = await transcribeMotionWebtoonAudioOnDevice(input, { decode, transcribe });

    expect(decode).toHaveBeenCalledWith(input.file, "standard");
    expect(runs).toHaveLength(1);
    expect(runs[0]?.samples).toBe(samples);
    expect(runs[0]?.language).toBe("ko");
    expect(runs[0]?.deviceClass).toBe("standard");
    expect(runs[0]?.signal).toBe(input.signal);
    expect(stages).toEqual([
      { kind: "decode" },
      { kind: "download", fraction: 0 },
      { kind: "download", fraction: 0.25 },
      { kind: "session" },
      { kind: "transcribe", done: 0, total: 1 },
      { kind: "transcribe", done: 1, total: 1 },
    ]);
    expect(output).toEqual({
      segments: [
        { index: 0, startSeconds: 0, endSeconds: 1.2, text: "안녕하세요." },
        { index: 1, startSeconds: 1.5, endSeconds: 3, text: "반가워요." },
      ],
      filteredCount: 1,
      durationSeconds: 3,
      timings: TIMINGS,
      threads: 4,
    });
  });

  it("검증 오류는 디코드 전에 던진다", async () => {
    const { decode, transcribe, stages, input } = setup();
    const rejected = transcribeMotionWebtoonAudioOnDevice({ ...input, file: audioFile("notes.txt") }, { decode, transcribe });
    await expect(rejected).rejects.toBeInstanceOf(MotionWebtoonAudioError);
    await expect(rejected).rejects.toMatchObject({ code: "unsupported-format" });
    const empty = transcribeMotionWebtoonAudioOnDevice({ ...input, file: audioFile("empty.wav", 0) }, { decode, transcribe });
    await expect(empty).rejects.toMatchObject({ code: "empty-file" });
    expect(decode).not.toHaveBeenCalled();
    expect(transcribe).not.toHaveBeenCalled();
    expect(stages).toEqual([]);
  });

  it("디코드하는 동안 취소되면 워커를 부르지 않고 AbortError로 끝난다", async () => {
    const { decode, transcribe, input } = setup({ abortAfterDecode: true });
    await expect(transcribeMotionWebtoonAudioOnDevice(input, { decode, transcribe })).rejects.toMatchObject({ name: "AbortError" });
    expect(decode).toHaveBeenCalledTimes(1);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("이미 취소된 신호면 디코드하지 않는다", async () => {
    const { controller, decode, transcribe, input } = setup();
    controller.abort();
    await expect(transcribeMotionWebtoonAudioOnDevice(input, { decode, transcribe })).rejects.toMatchObject({ name: "AbortError" });
    expect(decode).not.toHaveBeenCalled();
  });

  it("디코드·워커 실패는 그대로 전한다", async () => {
    const { input, transcribe } = setup();
    const decodeFailure = vi.fn(async () => {
      throw new MotionWebtoonAudioError("silent");
    });
    await expect(transcribeMotionWebtoonAudioOnDevice(input, { decode: decodeFailure, transcribe })).rejects.toMatchObject({ code: "silent" });
    const { decode } = setup();
    const workerFailure = vi.fn(async () => {
      throw new MotionWebtoonWhisperError("modelLoad", 404);
    });
    await expect(transcribeMotionWebtoonAudioOnDevice(input, { decode, transcribe: workerFailure })).rejects.toMatchObject({
      code: "modelLoad",
      status: 404,
    });
  });

  it("정리 함수는 공유 워커 정리와 같다", () => {
    expect(disposeMotionWebtoonOnDeviceTranscription).toBe(disposeMotionWebtoonWhisperWorker);
  });
});
