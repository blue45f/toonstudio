/**
 * 자동 명암 "선화 참조" 상태(REA 10회차).
 *
 * off → loading → ready / failed. 실루엣·AI 입체에서만 읽는다(평면은 부위가 의미 없다).
 * - 후보·기본값은 studio-shading-lineart-reference가 정한다. 사용자는 목록에서 바꾸거나 끌 수 있고, 고른 레이어가 숨겨지거나
 *   지워지면 선화 없이 계산하며 gone으로 알린다.
 * - 읽기: 대상(지금 src)과 참조 둘만 담은 목록을 고급 채우기의 composeStudioFillReferenceImage로 대상 픽셀 공간에 합성하고
 *   (회전·반전·배율·위치가 달라도 맞는다), 디코드한 뒤 작업 해상도(형태 필드와 같은 크기)로 줄여 선 벽을 만든다. 네트워크
 *   요청은 없다(문서가 가진 data URL·blob만 디코드한다).
 * - 키가 바뀌면 200ms 뒤 다시 읽고 이전 읽기는 AbortController로 취소한다. 결과는 키가 지금 키와 같을 때만 쓴다.
 * - 캐시: 키 [대상·참조 필드 튜플, 작업 크기], 최근 2개(페이지 세션 한정). 형태 슬라이더·광원만 바뀌면 다시 읽지 않는다.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { composeStudioFillReferenceImage } from "../studio-fill-reference";

import { buildStudioShadingLineBarrier, studioShadingAlphaMask, type StudioShadingLineBarrierResult } from "./studio-shading-lineart-barrier";
import {
  collectStudioShadingLineArtCandidates,
  pickDefaultStudioShadingLineArt,
  sameStudioShadingLineArtKey,
  studioShadingLineArtKey,
  toStudioFillReferenceLayer,
  type StudioShadingImageElement,
  type StudioShadingLayerContext,
  type StudioShadingLineArtCandidate,
  type StudioShadingLineArtKey,
} from "./studio-shading-lineart-reference";
import { resampleStudioShadingImage } from "./studio-shading-depth-geometry";
import { fitStudioShadingRaster } from "./studio-shading-raster";

import type { StudioImageDataLike } from "../studio-filters";
import type { StudioShadingLineWalls } from "../studio-shading-assist";

export type StudioShadingLineArtPhase = "off" | "loading" | "ready" | "failed";
export type StudioShadingLineArtFailure =
  | { readonly code: "notLineArt"; readonly percent: number }
  | { readonly code: "noOverlap" }
  | { readonly code: "read"; readonly message?: string };

type Outcome = StudioShadingLineBarrierResult | { readonly status: "failed"; readonly message?: string };

interface CacheKey {
  readonly key: StudioShadingLineArtKey;
  readonly width: number;
  readonly height: number;
}

const LINE_ART_CACHE: Array<{ readonly key: CacheKey; readonly value: Outcome }> = [];
const LINE_ART_CACHE_LIMIT = 2;
const READ_DEBOUNCE_MS = 200;

function sameCacheKey(a: CacheKey, b: CacheKey): boolean {
  return a.width === b.width && a.height === b.height && sameStudioShadingLineArtKey(a.key, b.key);
}

function lookup(key: CacheKey): Outcome | null {
  return LINE_ART_CACHE.find((item) => sameCacheKey(item.key, key))?.value ?? null;
}

function remember(key: CacheKey, value: Outcome): void {
  const existing = LINE_ART_CACHE.findIndex((item) => sameCacheKey(item.key, key));
  if (existing >= 0) LINE_ART_CACHE.splice(existing, 1);
  LINE_ART_CACHE.push({ key, value });
  while (LINE_ART_CACHE.length > LINE_ART_CACHE_LIMIT) LINE_ART_CACHE.shift();
}

/** 시험용: 선화 캐시를 비운다. */
export function resetStudioShadingLineArtCacheForTest(): void {
  LINE_ART_CACHE.length = 0;
}

export interface UseStudioShadingLineArtInput {
  readonly context: StudioShadingLayerContext | null | undefined;
  readonly target: StudioShadingImageElement;
  /** 대상을 읽는 지금 src(readableImageSrc ?? src). */
  readonly src: string | null;
  /** 대상의 작업 해상도 RGBA(형태 필드와 같은 크기). 마스크와 벽 크기를 정한다. */
  readonly work: StudioImageDataLike | null;
  /** work를 디코드한 src(지금 src와 다르면 쓰지 않는다). */
  readonly workSrc: string | null;
  /** 실루엣·AI 입체일 때만 true. */
  readonly active: boolean;
  readonly decodeSource: (src: string) => Promise<StudioImageDataLike>;
  /** 시험용 주입. */
  readonly compose?: typeof composeStudioFillReferenceImage;
}

export interface StudioShadingLineArtState {
  readonly candidates: readonly StudioShadingLineArtCandidate[];
  /** 지금 쓰는 선화 레이어(없으면 null). */
  readonly selectedId: string | null;
  readonly selectedName: string | null;
  /** 사용자가 끄기를 눌렀는지. */
  readonly disabled: boolean;
  /** 고른 레이어가 숨겨지거나 지워졌는지. */
  readonly gone: boolean;
  readonly active: boolean;
  readonly phase: StudioShadingLineArtPhase;
  readonly failure: StudioShadingLineArtFailure | null;
  readonly partCount: number;
  /** 준비된 선 벽(부위 나누기 세기 포함, 작업 해상도). */
  readonly walls: StudioShadingLineWalls | null;
  /** 부위 나누기 세기 0..100. */
  readonly partStrength: number;
  readonly showWalls: boolean;
  /** id를 고르거나 null로 끈다. */
  readonly select: (id: string | null) => void;
  /** 끈 것을 되돌려 기본 선화(참조 → 위쪽 선화 역할)를 쓴다. */
  readonly restoreDefault: () => void;
  readonly setPartStrength: (value: number) => void;
  readonly setShowWalls: (value: boolean) => void;
  /** 커밋 직전: 미리보기를 만든 선 벽이 지금 문서의 선 벽과 같은지. */
  readonly isCurrent: (walls: StudioShadingLineWalls | null) => boolean;
}

type Choice = { readonly kind: "auto" } | { readonly kind: "off" } | { readonly kind: "layer"; readonly id: string };

export function useStudioShadingLineArt(input: UseStudioShadingLineArtInput): StudioShadingLineArtState {
  const { context, target, src, active, decodeSource } = input;
  const compose = input.compose ?? composeStudioFillReferenceImage;
  const work = src !== null && input.workSrc === src ? input.work : null;
  const [choice, setChoice] = useState<Choice>({ kind: "auto" });
  const [partStrength, setPartStrengthState] = useState(50);
  const [showWalls, setShowWalls] = useState(false);

  const elements = context?.elements;
  const groups = context?.groups;
  const candidates = useMemo(
    () => (elements && groups ? collectStudioShadingLineArtCandidates({ elements, groups, masterEditMode: context?.masterEditMode }, target.id) : []),
    [elements, groups, context?.masterEditMode, target.id],
  );
  const gone = choice.kind === "layer" && !candidates.some((candidate) => candidate.id === choice.id);
  const selectedId = choice.kind === "off" ? null : choice.kind === "layer" ? (gone ? null : choice.id) : pickDefaultStudioShadingLineArt(candidates);
  const selectedName = candidates.find((candidate) => candidate.id === selectedId)?.name ?? null;
  const layerElement = useMemo(() => {
    const found = selectedId ? elements?.find((element) => element.id === selectedId) : undefined;
    return found?.type === "image" ? found : null;
  }, [elements, selectedId]);

  // 키는 필드 튜플이라 렌더마다 새 배열이다. 내용이 같으면 앞 키를 그대로 써서 읽기 효과가 다시 돌지 않게 한다.
  const freshKey = useMemo(() => {
    if (!active || !layerElement || !src || !groups) return null;
    return studioShadingLineArtKey({ ...toStudioFillReferenceLayer(target, groups), src }, toStudioFillReferenceLayer(layerElement, groups));
  }, [active, layerElement, src, groups, target]);
  const [key, setKey] = useState<StudioShadingLineArtKey | null>(freshKey);
  if (!sameStudioShadingLineArtKey(key, freshKey) && (key !== null || freshKey !== null)) setKey(freshKey);

  const [entry, setEntry] = useState<{ readonly key: CacheKey; readonly value: Outcome } | null>(null);
  const cacheKey = useMemo<CacheKey | null>(() => (key && work ? { key, width: work.width, height: work.height } : null), [key, work]);
  const current = entry && cacheKey && sameCacheKey(entry.key, cacheKey) ? entry.value : null;

  // 읽기 효과는 키(cacheKey)가 바뀔 때만 돈다. 키가 대상 src·참조 필드·작업 크기를 모두 담으므로 나머지 입력은 최신 값을 참조로 읽는다.
  const readInputsRef = useRef({ work, layerElement, src, groups, target, compose, decodeSource });
  useLayoutEffect(() => {
    readInputsRef.current = { work, layerElement, src, groups, target, compose, decodeSource };
  });
  useEffect(() => {
    const inputs = readInputsRef.current;
    const { work: raster, layerElement: layer, src: targetSrc, groups: layerGroups, target: targetElement } = inputs;
    if (!cacheKey || !raster || !layer || !targetSrc || !layerGroups) return;
    const cached = lookup(cacheKey);
    if (cached) {
      remember(cacheKey, cached);
      setEntry({ key: cacheKey, value: cached });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        let value: Outcome;
        try {
          const targetLayer = { ...toStudioFillReferenceLayer(targetElement, layerGroups), src: targetSrc, hidden: false, fillReference: false };
          const referenceLayer = { ...toStudioFillReferenceLayer(layer, layerGroups), hidden: false, fillReference: true };
          const composed = await inputs.compose([targetLayer, referenceLayer], targetElement.id, "reference", undefined, controller.signal);
          const decoded = await inputs.decodeSource(composed.dataUrl);
          if (controller.signal.aborted) return;
          const fitted = fitStudioShadingRaster(decoded, Math.max(raster.width, raster.height));
          const reference = fitted.width === raster.width && fitted.height === raster.height ? fitted : resampleStudioShadingImage(fitted, raster.width, raster.height);
          value = buildStudioShadingLineBarrier({ reference, mask: studioShadingAlphaMask(raster) });
        } catch (cause) {
          if (controller.signal.aborted || (cause instanceof DOMException && cause.name === "AbortError")) return;
          // 크기 초과는 고급 채우기와 같은 문구(RangeError 메시지)를 그대로 보인다.
          value = cause instanceof RangeError ? { status: "failed", message: cause.message } : { status: "failed" };
        }
        remember(cacheKey, value);
        setEntry({ key: cacheKey, value });
      })();
    }, READ_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [cacheKey]);

  const readyBarrier = current?.status === "ready" ? current : null;
  const walls = useMemo<StudioShadingLineWalls | null>(
    () => (readyBarrier ? { data: readyBarrier.barrier, width: readyBarrier.width, height: readyBarrier.height, strength: partStrength / 100 } : null),
    [readyBarrier, partStrength],
  );
  const latestDataRef = useRef<Uint8Array | null>(null);
  useLayoutEffect(() => {
    latestDataRef.current = walls?.data ?? null;
  });

  const phase: StudioShadingLineArtPhase = !key ? "off" : !current ? "loading" : current.status === "ready" ? "ready" : "failed";
  const failure: StudioShadingLineArtFailure | null = !current || current.status === "ready"
    ? null
    : current.status === "failed"
      ? current.message ? { code: "read", message: current.message } : { code: "read" }
      : current.reason === "notLineArt"
        ? { code: "notLineArt", percent: Math.round(current.lineRatio * 100) }
        : { code: "noOverlap" };

  const select = useCallback((id: string | null) => setChoice(id === null ? { kind: "off" } : { kind: "layer", id }), []);
  const restoreDefault = useCallback(() => setChoice({ kind: "auto" }), []);
  const setPartStrength = useCallback((value: number) => setPartStrengthState(Math.min(100, Math.max(0, Math.round(value)))), []);
  const isCurrent = useCallback((captured: StudioShadingLineWalls | null) => (captured?.data ?? null) === latestDataRef.current, []);

  return {
    candidates,
    selectedId,
    selectedName,
    disabled: choice.kind === "off",
    gone,
    active,
    phase,
    failure,
    partCount: readyBarrier?.partCount ?? 0,
    walls: active ? walls : null,
    partStrength,
    showWalls,
    select,
    restoreDefault,
    setPartStrength,
    setShowWalls,
    isCurrent,
  };
}
