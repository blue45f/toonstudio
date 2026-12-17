/**
 * 모션 웹툰 기기 안 전사의 조율(REA 15회차). 화면 훅이 실행할 때 동적 import한다(워커 클라이언트·오디오 처리를 자막 패널
 * 청크에 넣지 않는다).
 *
 * 순서: 파일 검증(동기) → 디코드 → 취소 확인 → 워커 전사(진행을 단계로 바꿔 알림) → 구간 매핑.
 * 실패는 MotionWebtoonAudioError·MotionWebtoonWhisperError, 취소는 AbortError로 끝난다.
 */
import {
  decodeMotionWebtoonAudio,
  validateMotionWebtoonAudioFile,
  type MotionWebtoonAsrDeviceClass,
} from "./motion-webtoon-transcription-audio";
import { mapMotionWebtoonWhisperChunks } from "./motion-webtoon-whisper-segments";
import { disposeMotionWebtoonWhisperWorker, transcribeWithMotionWebtoonWhisper } from "./motion-webtoon-whisper-worker-client";

import type { MotionWebtoonTranscriptSegment } from "../motion-webtoon-transcription";
import type { MotionWebtoonWhisperLanguage } from "./motion-webtoon-whisper-model";
import type { MotionWebtoonWhisperTimings } from "./motion-webtoon-whisper-worker-protocol";

export type MotionWebtoonOnDeviceStage =
  | { readonly kind: "decode" }
  | { readonly kind: "download"; readonly fraction: number }
  | { readonly kind: "session" }
  | { readonly kind: "transcribe"; readonly done: number; readonly total: number };

export interface MotionWebtoonOnDeviceTranscribeInput {
  readonly file: File;
  readonly language: MotionWebtoonWhisperLanguage;
  readonly deviceClass: MotionWebtoonAsrDeviceClass;
  readonly signal: AbortSignal;
  readonly onStage: (stage: MotionWebtoonOnDeviceStage) => void;
}

export interface MotionWebtoonOnDeviceTranscribeOutput {
  readonly segments: readonly MotionWebtoonTranscriptSegment[];
  readonly filteredCount: number;
  readonly durationSeconds: number;
  readonly timings: MotionWebtoonWhisperTimings;
  readonly threads: number;
}

/** 시험이 디코드·워커 호출을 바꿔 넣는다. */
export interface MotionWebtoonOnDeviceTranscribeDeps {
  readonly decode?: typeof decodeMotionWebtoonAudio;
  readonly transcribe?: typeof transcribeWithMotionWebtoonWhisper;
}

function abortError(): DOMException {
  return new DOMException("Aborted", "AbortError");
}

export async function transcribeMotionWebtoonAudioOnDevice(
  input: MotionWebtoonOnDeviceTranscribeInput,
  deps: MotionWebtoonOnDeviceTranscribeDeps = {},
): Promise<MotionWebtoonOnDeviceTranscribeOutput> {
  const decode = deps.decode ?? decodeMotionWebtoonAudio;
  const transcribe = deps.transcribe ?? transcribeWithMotionWebtoonWhisper;
  validateMotionWebtoonAudioFile(input.file, input.deviceClass);
  if (input.signal.aborted) throw abortError();
  input.onStage({ kind: "decode" });
  const { samples, durationSeconds } = await decode(input.file, input.deviceClass);
  // 디코드는 멈출 수 없으므로 끝난 뒤에 확인하고, 취소됐으면 워커를 부르지 않는다.
  if (input.signal.aborted) throw abortError();
  const output = await transcribe({
    samples,
    language: input.language,
    deviceClass: input.deviceClass,
    signal: input.signal,
    onProgress: (progress) => {
      if (progress.stage === "download") {
        input.onStage({ kind: "download", fraction: progress.total > 0 ? Math.min(1, progress.loaded / progress.total) : 0 });
      } else if (progress.stage === "session") {
        input.onStage({ kind: "session" });
      } else {
        input.onStage({ kind: "transcribe", done: progress.done, total: progress.total });
      }
    },
  });
  const mapped = mapMotionWebtoonWhisperChunks(output.chunks, durationSeconds);
  return {
    segments: mapped.segments,
    filteredCount: mapped.filteredCount,
    durationSeconds,
    timings: output.timings,
    threads: output.threads,
  };
}

/** 패널이 닫힐 때 워커를 끝낸다(돌고 있으면 그 요청은 AbortError로 끝난다). */
export { disposeMotionWebtoonWhisperWorker as disposeMotionWebtoonOnDeviceTranscription };
