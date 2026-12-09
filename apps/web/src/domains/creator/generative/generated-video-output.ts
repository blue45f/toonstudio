import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { GENERATED_VIDEO_LIMITS } from "./generated-video-edit";

export type GeneratedVideoAspectRatio = "16:9" | "9:16" | "1:1";
export type GeneratedVideoResolution = "720p" | "1080p";
/** 설정을 저장하지 않은 이전 프로젝트/API의 실제 832×480 출력을 구분한다. */
export type GeneratedVideoOutputSettings =
  | { readonly mode: "compatibility" }
  | { readonly mode: "preset"; readonly aspectRatio: GeneratedVideoAspectRatio; readonly resolution: GeneratedVideoResolution };

export const DEFAULT_GENERATED_VIDEO_OUTPUT: GeneratedVideoOutputSettings = Object.freeze({ mode: "preset", aspectRatio: "16:9", resolution: "720p" });
export const COMPATIBLE_GENERATED_VIDEO_OUTPUT: GeneratedVideoOutputSettings = Object.freeze({ mode: "compatibility" });
export const GENERATED_VIDEO_OUTPUT_LIMITS = Object.freeze({
  maxDimension: 1920,
  maxPixels: 1920 * 1080,
  maxRgbaBytes: 64 * 1024 * 1024,
  maxManagedBytes: 1024 * 1024 * 1024,
  maxEncoderQueue: 4,
  muxOverheadBytes: 4 * 1024 * 1024,
  maxCodecDescriptionBytes: 1024 * 1024,
});
const t = (ko: string, en: string) => translateBilingualPair("studio.generative.output", ko, en);

export function normalizeGeneratedVideoOutput(input?: unknown): GeneratedVideoOutputSettings {
  if (input === undefined) return COMPATIBLE_GENERATED_VIDEO_OUTPUT;
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError(t("영상 출력 설정을 확인해 주세요.", "Check the video output settings."));
  if ("mode" in input && input.mode === "compatibility" && Object.keys(input).length === 1 && Object.keys(input)[0] === "mode") return COMPATIBLE_GENERATED_VIDEO_OUTPUT;
  if ("mode" in input && input.mode === "preset" && "aspectRatio" in input && "resolution" in input && Object.keys(input).length === 3 && Object.keys(input).every((key) => key === "mode" || key === "aspectRatio" || key === "resolution")
    && (input.aspectRatio === "16:9" || input.aspectRatio === "9:16" || input.aspectRatio === "1:1")
    && (input.resolution === "720p" || input.resolution === "1080p")) {
    return Object.freeze({ mode: "preset", aspectRatio: input.aspectRatio, resolution: input.resolution });
  }
  throw new TypeError(t("지원하지 않는 영상 비율·해상도예요. 설정을 자동 변경하지 않았어요.", "This video aspect ratio or resolution is unsupported. The settings were not changed automatically."));
}

export interface GeneratedVideoOutputFrame {
  readonly width: number;
  readonly height: number;
  readonly bitrate: number;
}
export function generatedVideoOutputFrame(settings?: GeneratedVideoOutputSettings): GeneratedVideoOutputFrame {
  const value = normalizeGeneratedVideoOutput(settings);
  if (value.mode === "compatibility") return { width: GENERATED_VIDEO_LIMITS.width, height: GENERATED_VIDEO_LIMITS.height, bitrate: 6_000_000 };
  const short = value.resolution === "720p" ? 720 : 1080;
  const long = short * 16 / 9;
  return {
    width: value.aspectRatio === "16:9" ? long : short,
    height: value.aspectRatio === "9:16" ? long : short,
    bitrate: value.resolution === "720p" ? 6_000_000 : 8_000_000,
  };
}

/** 앱이 소유하는 세 Canvas와 큐의 RGBA 프레임을 할당 전에 예약한다. */
export function generatedVideoRgbaBudget(frame: Pick<GeneratedVideoOutputFrame, "width" | "height">, encoderQueue = 0): number {
  const { width, height } = frame;
  if (![width, height, encoderQueue].every(Number.isSafeInteger) || width < 1 || height < 1 || width > GENERATED_VIDEO_OUTPUT_LIMITS.maxDimension
    || height > GENERATED_VIDEO_OUTPUT_LIMITS.maxDimension || width * height > GENERATED_VIDEO_OUTPUT_LIMITS.maxPixels
    || encoderQueue < 0 || encoderQueue > GENERATED_VIDEO_OUTPUT_LIMITS.maxEncoderQueue) {
    throw new RangeError(t("출력 Canvas의 크기나 프레임 큐가 지원 범위를 벗어났어요.", "The output canvas dimensions or frame queue exceed the supported limits."));
  }
  const surfaces = 3 + (encoderQueue ? encoderQueue + 1 : 0);
  const bytes = width * height * 4 * surfaces;
  if (bytes > GENERATED_VIDEO_OUTPUT_LIMITS.maxRgbaBytes) throw new RangeError(t("출력 프레임 버퍼가 64MiB 한도를 넘어요. 해상도를 낮춰 주세요.", "The output frame buffers exceed 64 MiB. Choose a lower resolution."));
  return bytes;
}

export interface GeneratedVideoContainRect { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
/** 원본 전체를 보존하는 동일 배치식이다. 미리보기·파일 출력 모두 이 좌표로 그린다. */
export function generatedVideoContainRect(sourceWidth: number, sourceHeight: number, output: Pick<GeneratedVideoOutputFrame, "width" | "height">): GeneratedVideoContainRect {
  generatedVideoRgbaBudget(output);
  if (![sourceWidth, sourceHeight].every(Number.isSafeInteger) || sourceWidth <= 0 || sourceHeight <= 0 || sourceWidth > 8192 || sourceHeight > 8192 || sourceWidth * sourceHeight > 16_777_216) throw new RangeError(t("해독한 원본 영상의 크기가 올바르지 않아요.", "The decoded source video dimensions are invalid."));
  const scale = Math.min(output.width / sourceWidth, output.height / sourceHeight);
  const width = sourceWidth * scale; const height = sourceHeight * scale;
  return { x: (output.width - width) / 2, y: (output.height - height) / 2, width, height };
}

export interface GeneratedVideoExportBuffers {
  readonly originalBytes: number;
  readonly decodedAudioBytes: number;
  readonly mixedAudioBytes: number;
  readonly encodedAudioBytes: number;
}
/** 브라우저 내부 메모리의 추정치가 아니라 앱 보유 입력/PCM/프레임/파일 복사의 상한이다. */
export function assertGeneratedVideoExportBudget(frame: GeneratedVideoOutputFrame, buffers: GeneratedVideoExportBuffers, encodedVideoBytes = 0): void {
  const values = [...Object.values(buffers), encodedVideoBytes];
  if (values.some((value) => !Number.isSafeInteger(value) || value < 0)) throw new RangeError(t("출력 버퍼 크기를 확인할 수 없어요.", "The output buffer sizes could not be verified."));
  const payload = encodedVideoBytes + buffers.encodedAudioBytes;
  const fileReservation = payload + GENERATED_VIDEO_OUTPUT_LIMITS.muxOverheadBytes;
  if (fileReservation > GENERATED_VIDEO_LIMITS.maxOutputBytes) throw new RangeError(t("편집 영상과 오디오가 출력 파일 256MiB 한도를 넘어요. 길이나 해상도를 줄여 주세요.", "The edited video and audio exceed the 256 MiB output limit. Reduce the duration or resolution."));
  // 입력 조각·컨테이너 조립·완성 Uint8Array·Blob 복사 네 세대를 함께 예약한다.
  const bytes = buffers.originalBytes + buffers.decodedAudioBytes + buffers.mixedAudioBytes
    + generatedVideoRgbaBudget(frame, GENERATED_VIDEO_OUTPUT_LIMITS.maxEncoderQueue) + fileReservation * 4;
  if (bytes > GENERATED_VIDEO_OUTPUT_LIMITS.maxManagedBytes) throw new RangeError(t("앱이 관리하는 출력 버퍼가 1GiB 한도를 넘어요. 원본을 보존했으니 길이·해상도를 줄여 다시 시도해 주세요.", "The app-managed output buffers exceed 1 GiB. The originals are preserved; reduce the duration or resolution and retry."));
}
