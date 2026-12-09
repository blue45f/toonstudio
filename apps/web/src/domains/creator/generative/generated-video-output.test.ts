import { describe, expect, it } from "vitest";
import {
  COMPATIBLE_GENERATED_VIDEO_OUTPUT, DEFAULT_GENERATED_VIDEO_OUTPUT, GENERATED_VIDEO_OUTPUT_LIMITS,
  assertGeneratedVideoExportBudget, generatedVideoContainRect, generatedVideoOutputFrame,
  generatedVideoRgbaBudget, normalizeGeneratedVideoOutput, type GeneratedVideoOutputSettings,
} from "./generated-video-output";

const PRESETS: readonly [GeneratedVideoOutputSettings, number, number][] = [
  [{ mode: "preset", aspectRatio: "16:9", resolution: "720p" }, 1280, 720],
  [{ mode: "preset", aspectRatio: "9:16", resolution: "720p" }, 720, 1280],
  [{ mode: "preset", aspectRatio: "1:1", resolution: "720p" }, 720, 720],
  [{ mode: "preset", aspectRatio: "16:9", resolution: "1080p" }, 1920, 1080],
  [{ mode: "preset", aspectRatio: "9:16", resolution: "1080p" }, 1080, 1920],
  [{ mode: "preset", aspectRatio: "1:1", resolution: "1080p" }, 1080, 1080],
];
const EMPTY_BUFFERS = { originalBytes: 0, decodedAudioBytes: 0, mixedAudioBytes: 0, encodedAudioBytes: 0 };

describe("최종 영상 크기와 배치", () => {
  it.each(PRESETS)("선택한 설정 %j을 실제 %d×%d 픽셀로 보낸다", (settings, width, height) => {
    const frame = generatedVideoOutputFrame(settings);
    expect(frame).toMatchObject({ width, height });
    expect(width % 2).toBe(0); expect(height % 2).toBe(0);
    expect(generatedVideoRgbaBudget(frame, GENERATED_VIDEO_OUTPUT_LIMITS.maxEncoderQueue)).toBeLessThanOrEqual(64 * 1024 * 1024);
  });

  it("생략한 기존 API와 새 프로젝트의 기본 해상도를 구분한다", () => {
    expect(normalizeGeneratedVideoOutput()).toEqual(COMPATIBLE_GENERATED_VIDEO_OUTPUT);
    expect(generatedVideoOutputFrame()).toEqual({ width: 832, height: 480, bitrate: 6_000_000 });
    expect(generatedVideoOutputFrame(DEFAULT_GENERATED_VIDEO_OUTPUT)).toEqual({ width: 1280, height: 720, bitrate: 6_000_000 });
  });

  it.each([null, [], {}, { mode: "preset", aspectRatio: "4:3", resolution: "720p" },
    { mode: "preset", aspectRatio: "9:16", resolution: "4k" }, { mode: "compatibility", width: 1920 },
    { mode: "preset", aspectRatio: "16:9", resolution: "1080p", crop: true },
  ])("알 수 없는 설정 %j은 기본값으로 바꾸지 않고 거부한다", (input) => {
    expect(() => normalizeGeneratedVideoOutput(input)).toThrow();
  });

  it("설정 스냅샷과 가로·세로·정사각형 contain 좌표를 원본 손실 없이 계산한다", () => {
    const mutable: { mode: "preset"; aspectRatio: "16:9" | "9:16"; resolution: "720p" | "1080p" } = { mode: "preset", aspectRatio: "9:16", resolution: "720p" };
    const snapshot = normalizeGeneratedVideoOutput(mutable); mutable.resolution = "1080p";
    const portrait = generatedVideoOutputFrame(snapshot);
    expect(generatedVideoContainRect(320, 180, portrait)).toEqual({ x: 0, y: 437.5, width: 720, height: 405 });
    expect(generatedVideoContainRect(1080, 1920, { width: 1920, height: 1080 })).toEqual({ x: 656.25, y: 0, width: 607.5, height: 1080 });
    for (const [settings] of PRESETS) for (const [sourceWidth, sourceHeight] of [[320, 180], [180, 320], [240, 240]]) {
      if (sourceWidth === undefined || sourceHeight === undefined) throw new Error("배치 fixture 누락");
      const frame = generatedVideoOutputFrame(settings); const rect = generatedVideoContainRect(sourceWidth, sourceHeight, frame);
      expect(rect.width / rect.height).toBeCloseTo(sourceWidth / sourceHeight);
      expect(rect.x).toBeGreaterThanOrEqual(0); expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x * 2 + rect.width).toBeCloseTo(frame.width); expect(rect.y * 2 + rect.height).toBeCloseTo(frame.height);
    }
  });
});

describe("출력 할당과 실제 누적 바이트의 상한", () => {
  it("너무 큰 Canvas·큐·잘못된 숫자는 할당 전에 거절한다", () => {
    for (const [width, height] of [[1920, 1920], [1921, 1080], [0, 720], [Number.NaN, 720]]) {
      if (width === undefined || height === undefined) throw new Error("크기 fixture 누락");
      expect(() => generatedVideoRgbaBudget({ width, height })).toThrow();
    }
    expect(() => generatedVideoRgbaBudget({ width: 1920, height: 1080 }, 5)).toThrow();
    for (const sourceWidth of [0, Number.NaN, 0.00001, 8193]) expect(() => generatedVideoContainRect(sourceWidth, 180, { width: 1280, height: 720 })).toThrow();
  });

  it("오디오·컨테이너 예약을 포함해 256MiB를 넘는 실제 chunk는 복사 전에 거절한다", () => {
    const frame = generatedVideoOutputFrame(DEFAULT_GENERATED_VIDEO_OUTPUT);
    const audio = 8 * 1024 * 1024;
    const video = 256 * 1024 * 1024 - audio - GENERATED_VIDEO_OUTPUT_LIMITS.muxOverheadBytes + 1;
    expect(() => assertGeneratedVideoExportBudget(frame, { ...EMPTY_BUFFERS, encodedAudioBytes: audio }, video)).toThrow("256MiB");
  });

  it("파일이 256MiB 미만이어도 입력·PCM·프레임·mux 복사를 포함한 1GiB 초과를 거절한다", () => {
    const frame = generatedVideoOutputFrame({ mode: "preset", aspectRatio: "16:9", resolution: "1080p" });
    const buffers = { originalBytes: 512 * 1024 * 1024, decodedAudioBytes: 128 * 1024 * 1024, mixedAudioBytes: 44 * 1024 * 1024, encodedAudioBytes: 4 * 1024 * 1024 };
    expect(() => assertGeneratedVideoExportBudget(frame, buffers, 96 * 1024 * 1024)).toThrow("1GiB");
    expect(() => assertGeneratedVideoExportBudget(frame, EMPTY_BUFFERS, 1024)).not.toThrow();
    expect(() => assertGeneratedVideoExportBudget(frame, { ...EMPTY_BUFFERS, mixedAudioBytes: Number.NaN })).toThrow();
  });
});
