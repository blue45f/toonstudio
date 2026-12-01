/**
 * 자동 명암 "AI 입체"의 깊이 읽기 상태(REA 9회차).
 *
 * idle → (메모리가 적은 기기면 confirm) → download → session → infer → ready / failed / cancelled.
 * - 깊이는 [형태 읽기]를 누를 때만 읽는다. 워커 클라이언트는 그때 동적 import로 불러오고(ONNX Runtime·모델은 워커 청크에만
 *   있다), 서버 AI 경로는 쓰지 않는다. 그림은 정사각형으로 늘린 픽셀만 워커로 넘긴다.
 * - 깊이 캐시: 키 [대상 id, src, 입력 크기], 최근 2개(페이지 세션 한정). 키는 문자열로 이어 붙이지 않고 필드끼리 비교한다
 *   (data URL src를 렌더마다 복사하지 않고, 캐시는 문서가 이미 가진 src 문자열을 가리키기만 한다). AI 입체가 아니면 비교하지
 *   않는다. src가 바뀌면 그 깊이는 쓰지 않고 stale로 알린다(다시 읽어야 한다).
 * - 작업 래스터(work)는 그 래스터를 디코드한 src(workSrc)가 지금 src와 같을 때만 쓴다(디코드가 늦게 끝나 이전 그림 픽셀을
 *   새 src의 깊이로 저장하는 일을 막는다).
 * - 형태 필드: 앞 단계(깊이 되돌리기·정규화·팽창)는 깊이·그림이 바뀔 때만, 뒤 단계(둥글기·입체감·매끄럽게)는 슬라이더가
 *   150ms 멈춘 뒤 다시 만든다. 광원·강도는 형태 필드와 무관하다.
 * - 기기 등급은 업로드 디코드 상한과 같은 규칙(거친 포인터 또는 deviceMemory ≤ 4)이다.
 * - (REA 10회차) 선화 참조의 선 벽(barrier, work와 같은 크기)이 있으면 앞 단계에 넘겨 부위 팽창을 만들고, 부위 나누기 세기는
 *   형태 슬라이더와 함께 뒤 단계에서 쓴다. 깊이 입력은 바꾸지 않는다(대상 레이어만).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { isStudioDepthError, type StudioDepthErrorCode } from "../onnx-depth/studio-depth-worker-protocol";
import {
  planStudioDepthInput,
  STUDIO_DEPTH_ANYTHING_BYTE_LENGTH,
  STUDIO_DEPTH_INPUT_SIZE,
  type StudioDepthDeviceClass,
} from "../onnx-depth/studio-onnx-depth-anything";
import { SHADING_ASSIST_MAX_PIXELS } from "../studio-shading-assist";
import { selectStudioUploadDecodedPixelLimit, STUDIO_UPLOAD_MOBILE_MAX_DECODED_PIXELS } from "../studio-upload-image-safety";

import {
  finishStudioShadingGeometry,
  prepareStudioShadingGeometry,
  resampleStudioShadingImage,
  type StudioShadingDepthMap,
  type StudioShadingGeometryField,
  type StudioShadingShape,
} from "./studio-shading-depth-geometry";

import type { StudioImageDataLike } from "../studio-filters";

export type StudioShadingDepthPhase = "idle" | "confirm" | "download" | "session" | "infer" | "ready" | "failed" | "cancelled";
export type StudioShadingDepthFailure = StudioDepthErrorCode | "tooElongated" | "tooLarge" | "unreadable";

/** 실패 문구(키, 한국어 기본 문구). modelLoad에 HTTP 상태가 있으면 modelLoadStatus를 쓴다. */
export const STUDIO_SHADING_DEPTH_ERROR_COPY: Readonly<Record<StudioShadingDepthFailure | "modelLoadStatus", readonly [key: string, ko: string]>> = {
  modelLoad: ["studio.shadingDepth.error.modelLoad", "모델을 받지 못했어요. 인터넷 연결을 확인한 뒤 다시 눌러 주세요."],
  modelLoadStatus: ["studio.shadingDepth.error.modelLoadStatus", "모델을 받지 못했어요(HTTP {status}). 잠시 뒤 다시 눌러 주세요."],
  modelIntegrity: ["studio.shadingDepth.error.modelIntegrity", "모델 파일이 등록 정보와 달라요. 페이지를 새로고침한 뒤 다시 눌러 주세요."],
  session: ["studio.shadingDepth.error.session", "이 브라우저에서 AI를 준비하지 못했어요. 브라우저를 최신으로 바꾸거나 '실루엣'을 선택해 주세요."],
  inference: ["studio.shadingDepth.error.inference", "형태를 읽지 못했어요. 다시 눌러 주세요."],
  busy: ["studio.shadingDepth.error.inference", "형태를 읽지 못했어요. 다시 눌러 주세요."],
  memory: ["studio.shadingDepth.error.memory", "기기 메모리가 부족해 끝내지 못했어요. 다른 탭을 닫고 다시 누르거나 '실루엣'을 선택해 주세요."],
  timeout: ["studio.shadingDepth.error.timeout", "시간이 너무 오래 걸려 멈췄어요. '실루엣'을 선택하거나 다시 눌러 주세요."],
  worker: ["studio.shadingDepth.error.worker", "이 브라우저에서는 AI 입체를 쓸 수 없어요. '실루엣'을 선택해 주세요."],
  tooElongated: ["studio.shadingDepth.error.tooElongated", "긴 변이 짧은 변의 2배를 넘는 그림은 형태를 읽을 수 없어요. 컷 자동 감지로 나눈 뒤 써 주세요."],
  tooLarge: ["studio.shadingDepth.error.tooLarge", "그림이 너무 커서 형태를 읽을 수 없어요. 그림을 줄이거나 나눈 뒤 써 주세요."],
  unreadable: ["studio.shadingDepth.error.unreadable", "그림 픽셀을 읽지 못했어요. 그림 파일을 다시 올려 주세요."],
};

/** 모델 크기(MB, 소수 첫째 자리) — 카드의 "처음 한 번 약 {mb}MB" 문구. */
export const STUDIO_SHADING_DEPTH_MODEL_MB = Math.round(STUDIO_DEPTH_ANYTHING_BYTE_LENGTH / 100_000) / 10;

interface CachedDepth {
  readonly depth: StudioShadingDepthMap;
  readonly seconds: number;
}

interface DepthKey {
  readonly targetId: string;
  readonly src: string;
  readonly size: number;
}

const DEPTH_CACHE: Array<{ readonly key: DepthKey; readonly value: CachedDepth }> = [];
const DEPTH_CACHE_LIMIT = 2;

function sameKey(key: DepthKey, targetId: string, src: string | null, size: number): boolean {
  return src !== null && key.targetId === targetId && key.size === size && key.src === src;
}

function lookup(key: DepthKey): CachedDepth | null {
  return DEPTH_CACHE.find((item) => sameKey(item.key, key.targetId, key.src, key.size))?.value ?? null;
}

function remember(key: DepthKey, value: CachedDepth): void {
  const existing = DEPTH_CACHE.findIndex((item) => sameKey(item.key, key.targetId, key.src, key.size));
  if (existing >= 0) DEPTH_CACHE.splice(existing, 1);
  DEPTH_CACHE.push({ key, value });
  while (DEPTH_CACHE.length > DEPTH_CACHE_LIMIT) DEPTH_CACHE.shift();
}

/** 시험용: 깊이 캐시를 비운다. */
export function resetStudioShadingDepthCacheForTest(): void {
  DEPTH_CACHE.length = 0;
}

/** 업로드 디코드 상한과 같은 규칙으로 기기 등급을 정한다. */
export function studioShadingDepthDeviceClass(): StudioDepthDeviceClass {
  const navigatorWithMemory = globalThis.navigator as (Navigator & { readonly deviceMemory?: number }) | undefined;
  const limit = selectStudioUploadDecodedPixelLimit({
    coarsePointer: globalThis.matchMedia?.("(pointer: coarse)").matches ?? false,
    deviceMemoryGb: navigatorWithMemory?.deviceMemory,
  });
  return limit < SHADING_ASSIST_MAX_PIXELS ? "constrained" : "standard";
}

export interface UseStudioShadingDepthInput {
  /** AI 입체를 고른 상태인지(아니면 형태 필드를 만들지 않는다). */
  readonly active: boolean;
  readonly targetId: string;
  readonly src: string | null;
  /** 작업 해상도 RGBA(긴 변 ≤ 1024, 휴대 768). 디코드 전이면 null. */
  readonly work: StudioImageDataLike | null;
  /** work를 디코드한 src. 지금 src와 다르면(디코드가 아직 끝나지 않음) work를 쓰지 않는다. */
  readonly workSrc: string | null;
  /** 디코드한 원본 크기(입력 계획의 픽셀 상한 검사). */
  readonly natural: { readonly width: number; readonly height: number } | null;
  readonly shape: StudioShadingShape;
  /** 선화 참조의 선 벽(1 = 선, work와 같은 크기). 없으면 null. */
  readonly barrier?: Uint8Array | null;
  /** 부위 나누기 세기 β 0..1(선 벽이 있을 때만 쓴다). */
  readonly partStrength?: number;
}

export interface StudioShadingDepthState {
  readonly deviceClass: StudioDepthDeviceClass;
  readonly phase: StudioShadingDepthPhase;
  /** 내려받기 진행률 0..1. */
  readonly fraction: number | null;
  readonly seconds: number | null;
  readonly failure: { readonly code: StudioShadingDepthFailure; readonly status?: number } | null;
  /** "AI 없이 실루엣 입체"를 보고 있는지. */
  readonly noAi: boolean;
  /** 이 그림의 지금 src로 읽은 깊이가 있는지. */
  readonly depthReady: boolean;
  /** 같은 레이어를 읽은 뒤 src가 바뀌었는지(다시 읽어야 한다). */
  readonly stale: boolean;
  readonly geometry: StudioShadingGeometryField | null;
  readonly start: () => void;
  readonly confirm: () => void;
  readonly cancel: () => void;
  readonly showWithoutAi: () => void;
}

type DepthClientModule = typeof import("../onnx-depth/studio-depth-worker-client");

export function useStudioShadingDepth(input: UseStudioShadingDepthInput): StudioShadingDepthState {
  const { active, targetId, src } = input;
  const barrier = input.barrier ?? null;
  const partStrength = input.partStrength;
  const shape = useMemo(() => ({ ...input.shape, partStrength }), [input.shape, partStrength]);
  const fresh = src !== null && input.workSrc === src;
  const work = fresh ? input.work : null;
  const natural = fresh ? input.natural : null;
  const [deviceClass] = useState(studioShadingDepthDeviceClass);
  const size = STUDIO_DEPTH_INPUT_SIZE[deviceClass];
  const [phase, setPhase] = useState<StudioShadingDepthPhase>("idle");
  const [fraction, setFraction] = useState<number | null>(null);
  const [failure, setFailure] = useState<StudioShadingDepthState["failure"]>(null);
  const [noAi, setNoAi] = useState(false);
  const [entry, setEntry] = useState<{ readonly key: DepthKey; readonly value: CachedDepth } | null>(null);
  const [debouncedShape, setDebouncedShape] = useState(shape);
  const controllerRef = useRef<AbortController | null>(null);
  const clientRef = useRef<DepthClientModule | null>(null);
  const confirmedRef = useRef(false);
  const mountedRef = useRef(true);

  const depthReady = active && entry !== null && sameKey(entry.key, targetId, src, size);
  const stale = active && entry !== null && !depthReady && entry.key.targetId === targetId;

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedShape(shape), 150);
    return () => clearTimeout(timer);
  }, [shape]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
      // 패널이 닫히면 워커를 끝내 WASM 힙을 돌려받는다(불러온 적이 있을 때만).
      clientRef.current?.disposeStudioDepthWorker();
    };
  }, []);

  const fail = useCallback((code: StudioShadingDepthFailure, status?: number) => {
    setFailure(status === undefined ? { code } : { code, status });
    setPhase("failed");
  }, []);

  const run = useCallback(async () => {
    if (!src || !work) {
      fail("unreadable");
      return;
    }
    const key: DepthKey = { targetId, src, size };
    const controller = new AbortController();
    controllerRef.current = controller;
    setFailure(null);
    setFraction(0);
    setPhase("download");
    try {
      const rgba = resampleStudioShadingImage(work, size, size).data;
      const client = clientRef.current ?? (await import("../onnx-depth/studio-depth-worker-client"));
      clientRef.current = client;
      const estimate = await client.estimateStudioDepth({
        rgba,
        size,
        signal: controller.signal,
        constrained: deviceClass === "constrained",
        onProgress: (progress) => {
          if (!mountedRef.current) return;
          setPhase(progress.stage);
          if (progress.fraction !== undefined) setFraction(progress.fraction);
        },
      });
      const value = { depth: { data: estimate.depth, size }, seconds: Math.round(estimate.ms / 100) / 10 };
      remember(key, value);
      if (!mountedRef.current) return;
      setEntry({ key, value });
      setNoAi(false);
      setPhase("ready");
    } catch (cause) {
      if (!mountedRef.current) return;
      if (cause instanceof DOMException && cause.name === "AbortError") {
        setPhase("cancelled");
        return;
      }
      if (isStudioDepthError(cause)) {
        fail(cause.code, cause.status);
        return;
      }
      // 워커 청크를 불러오지 못한 경우(동적 import 실패)도 이 브라우저에서 AI 입체를 쓸 수 없는 것으로 알린다.
      fail(clientRef.current ? "inference" : "worker");
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, [deviceClass, fail, size, src, targetId, work]);

  const decodePending = src !== null && !fresh && input.work !== null;
  const start = useCallback(() => {
    // 새 src를 아직 디코드하는 중이면(이전 그림 픽셀만 있음) 읽지 않는다. 디코드는 곧 끝나므로 다시 누르면 된다.
    if (decodePending) return;
    if (!src || !work || !natural) {
      fail("unreadable");
      return;
    }
    // 엔진 상한(16,777,216)과 이 기기의 디코드 상한(휴대 8,388,608) 중 작은 값.
    const pixelLimit = deviceClass === "constrained" ? STUDIO_UPLOAD_MOBILE_MAX_DECODED_PIXELS : SHADING_ASSIST_MAX_PIXELS;
    const plan = planStudioDepthInput(natural.width, natural.height, deviceClass, pixelLimit);
    if (!plan.ok) {
      fail(plan.reason === "empty" ? "unreadable" : plan.reason);
      return;
    }
    const key: DepthKey = { targetId, src, size };
    const cached = lookup(key);
    if (cached) {
      remember(key, cached);
      setEntry({ key, value: cached });
      setNoAi(false);
      setFailure(null);
      setPhase("ready");
      return;
    }
    if (deviceClass === "constrained" && !confirmedRef.current) {
      setPhase("confirm");
      return;
    }
    void run();
  }, [decodePending, deviceClass, fail, natural, run, size, src, targetId, work]);

  const confirm = useCallback(() => {
    confirmedRef.current = true;
    void run();
  }, [run]);

  const cancel = useCallback(() => {
    if (controllerRef.current) {
      controllerRef.current.abort();
      return;
    }
    setPhase("idle");
  }, []);

  const showWithoutAi = useCallback(() => {
    controllerRef.current?.abort();
    setNoAi(true);
    setFailure(null);
    setPhase("idle");
  }, []);

  const base = useMemo(() => {
    if (!active || !work) return null;
    const walls = barrier && barrier.length === work.width * work.height ? barrier : null;
    if (depthReady && entry) return prepareStudioShadingGeometry(work, entry.value.depth, walls);
    return noAi ? prepareStudioShadingGeometry(work, null, walls) : null;
  }, [active, barrier, depthReady, entry, noAi, work]);
  const geometry = useMemo(() => (base ? finishStudioShadingGeometry(base, debouncedShape) : null), [base, debouncedShape]);

  return {
    deviceClass,
    // 다른 src를 읽은 깊이는 ready로 보이지 않고, 캐시로 되돌아온 깊이는 ready로 보인다.
    phase: phase === "ready" && !depthReady ? "idle" : phase === "idle" && depthReady ? "ready" : phase,
    fraction,
    seconds: depthReady && entry ? entry.value.seconds : null,
    failure,
    noAi: noAi && !depthReady,
    depthReady,
    stale,
    geometry,
    start,
    confirm,
    cancel,
    showWithoutAi,
  };
}
