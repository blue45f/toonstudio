/**
 * 모션 웹툰 자막 패널의 기기 안 전사 상태(REA 15회차).
 *
 * idle → (메모리가 적은 기기면 confirm) → decode → download → session → transcribe → done / empty / failed / cancelled.
 * - 조율 모듈(오디오 디코드·워커 클라이언트)은 실행할 때 동적 import한다. 모델과 ONNX Runtime은 워커 청크에만 있다.
 * - 메모리가 적은 기기(업로드 디코드 상한과 같은 규칙)는 실행할 때마다 계속할지 묻는다.
 * - 결과는 실행이 끝난 시점의 최신 회차에 넣는다. 고른 화자가 그사이 지워졌으면 첫 캐릭터에게 맡긴다. 기존 대사는 지우지
 *   않는다(applyTranscriptionSegments).
 * - 취소하면 곧바로 cancelled가 되고, 그 실행의 늦은 결과·오류는 버린다. 패널이 닫히면 실행을 끊고 워커를 끝낸다.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { selectStudioUploadDecodedPixelLimit, STUDIO_UPLOAD_MOBILE_MAX_DECODED_PIXELS } from "../../studio-upload-image-safety";
import { applyTranscriptionSegments } from "../motion-webtoon-transcription";

import {
  isMotionWebtoonAudioError,
  type MotionWebtoonAsrDeviceClass,
  type MotionWebtoonAudioErrorDetail,
  type MotionWebtoonAudioFailure,
} from "./motion-webtoon-transcription-audio";
import { isMotionWebtoonWhisperError, type MotionWebtoonWhisperClientErrorCode } from "./motion-webtoon-whisper-worker-protocol";

import type { MotionEpisode } from "../motion-webtoon-model";
import type { MotionWebtoonOnDeviceStage } from "./motion-webtoon-on-device-transcribe";
import type { MotionWebtoonWhisperLanguage } from "./motion-webtoon-whisper-model";

export type MotionWebtoonAsrFailure = MotionWebtoonAudioFailure | MotionWebtoonWhisperClientErrorCode | "speaker-missing";

export type MotionWebtoonAsrState =
  | { readonly phase: "idle" }
  | { readonly phase: "confirm" }
  | { readonly phase: "decode" }
  | { readonly phase: "download"; readonly fraction: number }
  | { readonly phase: "session" }
  | { readonly phase: "transcribe"; readonly done: number; readonly total: number }
  | { readonly phase: "done"; readonly applied: number; readonly skipped: number; readonly filtered: number; readonly seconds: number }
  | { readonly phase: "empty"; readonly filtered: number }
  | {
      readonly phase: "failed";
      readonly failure: MotionWebtoonAsrFailure;
      readonly status?: number;
      readonly detail?: MotionWebtoonAudioErrorDetail;
    }
  | { readonly phase: "cancelled" };

/** 실패 문구(키, 한국어 기본 문구). modelLoad에 HTTP 상태가 있으면 modelLoadStatus를 쓴다. */
export const MOTION_WEBTOON_ASR_ERROR_COPY: Readonly<Record<MotionWebtoonAsrFailure | "modelLoadStatus", readonly [key: string, ko: string]>> = {
  "unsupported-format": ["studio.motionWebtoonAsr.error.unsupportedFormat", "지원하지 않는 오디오 형식이에요. flac, mp3, mp4, mpeg, mpga, m4a, ogg, wav, webm 파일을 다시 골라 주세요."],
  "empty-file": ["studio.motionWebtoonAsr.error.emptyFile", "오디오 파일이 비어 있어요. 다른 파일을 다시 골라 주세요."],
  "too-large": ["studio.motionWebtoonAsr.error.tooLarge", "이 기기에서는 오디오 파일을 {mb}MB까지만 전사할 수 있어요. 파일을 나누거나 압축한 뒤 다시 골라 주세요."],
  "too-long": ["studio.motionWebtoonAsr.error.tooLong", "이 기기에서는 {minutes}분까지만 전사할 수 있어요(이 파일은 {actual}분). 오디오를 나눈 뒤 다시 골라 주세요."],
  decode: ["studio.motionWebtoonAsr.error.decode", "이 브라우저가 이 오디오를 읽지 못했어요. WAV나 MP3로 바꾼 뒤 다시 골라 주세요. 기존 대사는 그대로예요."],
  silent: ["studio.motionWebtoonAsr.error.silent", "오디오에서 소리를 찾지 못했어요. 녹음이 들어 있는 파일인지 확인해 주세요."],
  modelLoad: ["studio.motionWebtoonAsr.error.modelLoad", "음성 인식 모델을 받지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요."],
  modelLoadStatus: ["studio.motionWebtoonAsr.error.modelLoadStatus", "음성 인식 모델을 받지 못했어요(HTTP {status}). 잠시 뒤 다시 시도해 주세요."],
  modelIntegrity: ["studio.motionWebtoonAsr.error.modelIntegrity", "받은 모델 파일이 등록 정보와 달라 쓰지 않았어요. 페이지를 새로고침한 뒤 다시 시도해 주세요."],
  session: ["studio.motionWebtoonAsr.error.session", "이 브라우저에서 음성 인식을 시작하지 못했어요. 다른 탭을 닫고 다시 시도해 주세요."],
  inference: ["studio.motionWebtoonAsr.error.inference", "음성을 글로 옮기다 멈췄어요. 다시 시도해 주세요. 기존 대사는 그대로예요."],
  memory: ["studio.motionWebtoonAsr.error.memory", "기기 메모리가 부족해 전사를 끝내지 못했어요. 다른 탭을 닫거나 오디오를 짧게 나눈 뒤 다시 시도해 주세요."],
  timeout: ["studio.motionWebtoonAsr.error.timeout", "전사가 너무 오래 걸려 멈췄어요. 오디오를 짧게 나눈 뒤 다시 시도해 주세요."],
  worker: ["studio.motionWebtoonAsr.error.worker", "이 브라우저에서 전사 작업을 시작하지 못했어요. 페이지를 새로고침한 뒤 다시 시도해 주세요."],
  busy: ["studio.motionWebtoonAsr.error.busy", "이미 전사하고 있어요. 끝날 때까지 기다리거나 취소한 뒤 다시 눌러 주세요."],
  "speaker-missing": ["studio.motionWebtoonAsr.error.speakerMissing", "전사는 끝났지만 대사를 맡길 캐릭터가 없어요. 캐릭터를 추가한 뒤 다시 시도해 주세요."],
};

/** 업로드 디코드 상한과 같은 규칙(거친 포인터 또는 deviceMemory ≤ 4)으로 기기 등급을 정한다. */
export function motionWebtoonAsrDeviceClass(): MotionWebtoonAsrDeviceClass {
  const navigatorWithMemory = globalThis.navigator as (Navigator & { readonly deviceMemory?: number }) | undefined;
  const limit = selectStudioUploadDecodedPixelLimit({
    coarsePointer: globalThis.matchMedia?.("(pointer: coarse)").matches ?? false,
    deviceMemoryGb: navigatorWithMemory?.deviceMemory,
  });
  return limit === STUDIO_UPLOAD_MOBILE_MAX_DECODED_PIXELS ? "constrained" : "standard";
}

export interface MotionWebtoonAsrRequest {
  readonly file: File;
  readonly language: MotionWebtoonWhisperLanguage;
  readonly speakerId: string;
}

export interface UseMotionWebtoonOnDeviceTranscriptionInput {
  readonly episode: MotionEpisode;
  readonly onEpisodeChange: (episode: MotionEpisode) => void;
}

export interface MotionWebtoonOnDeviceTranscriptionControls {
  readonly state: MotionWebtoonAsrState;
  readonly busy: boolean;
  readonly deviceClass: MotionWebtoonAsrDeviceClass;
  start(request: MotionWebtoonAsrRequest): void;
  confirm(): void;
  cancel(): void;
  reset(): void;
}

type OnDeviceModule = typeof import("./motion-webtoon-on-device-transcribe");

const BUSY_PHASES: ReadonlySet<MotionWebtoonAsrState["phase"]> = new Set(["confirm", "decode", "download", "session", "transcribe"]);

function stageState(stage: MotionWebtoonOnDeviceStage): MotionWebtoonAsrState {
  switch (stage.kind) {
    case "decode":
      return { phase: "decode" };
    case "download":
      return { phase: "download", fraction: stage.fraction };
    case "session":
      return { phase: "session" };
    case "transcribe":
      return { phase: "transcribe", done: stage.done, total: stage.total };
  }
}

export function useMotionWebtoonOnDeviceTranscription(
  input: UseMotionWebtoonOnDeviceTranscriptionInput,
): MotionWebtoonOnDeviceTranscriptionControls {
  const [deviceClass] = useState(motionWebtoonAsrDeviceClass);
  const [state, setState] = useState<MotionWebtoonAsrState>({ phase: "idle" });
  const episodeRef = useRef(input.episode);
  const onEpisodeChangeRef = useRef(input.onEpisodeChange);
  const mountedRef = useRef(true);
  /** 실행 번호. 취소·새 실행·언마운트 때 올려 이전 실행의 늦은 결과를 버린다. */
  const runRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const pendingRef = useRef<MotionWebtoonAsrRequest | null>(null);
  const moduleRef = useRef<OnDeviceModule | null>(null);

  // 결과는 실행이 끝난 시점의 회차에 넣는다(실행 중에 사용자가 대사를 고칠 수 있다).
  useEffect(() => {
    episodeRef.current = input.episode;
    onEpisodeChangeRef.current = input.onEpisodeChange;
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      runRef.current += 1;
      controllerRef.current?.abort();
      controllerRef.current = null;
      // 패널이 닫히면 워커를 끝내 WASM 힙을 돌려받는다(불러온 적이 있을 때만).
      moduleRef.current?.disposeMotionWebtoonOnDeviceTranscription();
    };
  }, []);

  const execute = useCallback(async (request: MotionWebtoonAsrRequest) => {
    runRef.current += 1;
    const runId = runRef.current;
    const isCurrent = () => mountedRef.current && runRef.current === runId;
    const controller = new AbortController();
    controllerRef.current = controller;
    const startedAt = performance.now();
    setState({ phase: "decode" });
    try {
      const mod = moduleRef.current ?? (await import("./motion-webtoon-on-device-transcribe"));
      moduleRef.current = mod;
      if (!isCurrent()) return;
      const output = await mod.transcribeMotionWebtoonAudioOnDevice({
        file: request.file,
        language: request.language,
        deviceClass,
        signal: controller.signal,
        onStage: (stage) => {
          if (isCurrent()) setState(stageState(stage));
        },
      });
      if (!isCurrent()) return;
      const latest = episodeRef.current;
      const speakerId = latest.characters.some((character) => character.id === request.speakerId)
        ? request.speakerId
        : latest.characters[0]?.id;
      if (!speakerId) {
        setState({ phase: "failed", failure: "speaker-missing" });
        return;
      }
      if (output.segments.length === 0) {
        setState({ phase: "empty", filtered: output.filteredCount });
        return;
      }
      const applied = applyTranscriptionSegments(latest, output.segments, speakerId);
      if (applied.appliedCount > 0) onEpisodeChangeRef.current(applied.episode);
      setState({
        phase: "done",
        applied: applied.appliedCount,
        skipped: applied.skippedCount,
        filtered: output.filteredCount,
        seconds: Math.max(1, Math.round((performance.now() - startedAt) / 1000)),
      });
    } catch (cause) {
      // 취소·새 실행·언마운트 뒤의 늦은 오류는 버린다(취소는 cancel()이 이미 알렸다).
      if (!isCurrent()) return;
      if (isMotionWebtoonAudioError(cause)) {
        setState(cause.detail ? { phase: "failed", failure: cause.code, detail: cause.detail } : { phase: "failed", failure: cause.code });
        return;
      }
      if (isMotionWebtoonWhisperError(cause)) {
        setState(cause.status === undefined ? { phase: "failed", failure: cause.code } : { phase: "failed", failure: cause.code, status: cause.status });
        return;
      }
      // 조율 청크를 불러오지 못했으면(배포가 바뀐 뒤 등) 새로고침을 안내한다. 나머지(사용자가 누르지 않은 중단 포함)는 전사 실패다.
      setState({ phase: "failed", failure: moduleRef.current ? "inference" : "worker" });
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, [deviceClass]);

  const busy = BUSY_PHASES.has(state.phase);

  const start = useCallback((request: MotionWebtoonAsrRequest) => {
    if (busy) return;
    if (deviceClass === "constrained") {
      pendingRef.current = request;
      setState({ phase: "confirm" });
      return;
    }
    void execute(request);
  }, [busy, deviceClass, execute]);

  const confirm = useCallback(() => {
    const request = pendingRef.current;
    pendingRef.current = null;
    if (request) void execute(request);
  }, [execute]);

  const cancel = useCallback(() => {
    pendingRef.current = null;
    const controller = controllerRef.current;
    if (!controller) {
      setState({ phase: "idle" });
      return;
    }
    runRef.current += 1;
    controllerRef.current = null;
    controller.abort();
    setState({ phase: "cancelled" });
  }, []);

  const reset = useCallback(() => {
    if (controllerRef.current) return;
    pendingRef.current = null;
    setState({ phase: "idle" });
  }, []);

  return { state, busy, deviceClass, start, confirm, cancel, reset };
}
