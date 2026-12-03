/**
 * 자동 명암 "선화 참조" 상태(REA 10회차).
 *
 * off → loading → ready / failed, 대상 픽셀을 읽지 못하면 unavailable(막지 않음). 실루엣·AI 입체에서만 읽는다(평면은 부위가
 * 의미 없다).
 * - 후보·기본값은 studio-shading-lineart-reference가 정한다. 사용자는 목록에서 바꾸거나 끌 수 있고, 고른 레이어가 숨겨지거나
 *   지워지거나 쓸 수 없게 되면(기울임·마스크·클리핑) 선화 없이 계산하며 gone으로 알린다. 대상이 기울었으면 후보가 없다.
 * - 읽기는 두 단계다.
 *   1. 합성(무거움): 선화 레이어 하나를 대상 픽셀 공간의 작업 해상도로 바로 그려(studio-shading-lineart-compose, PNG 왕복
 *      없음) 먹선 판정과 2px 틈 닫기까지 한다. 키는 대상 변형·자연 크기와 선화 레이어(src·변형·불투명도)·작업 크기라 대상에
 *      획을 그어도 다시 하지 않는다. 키가 바뀌면 200ms 뒤 읽고 이전 읽기는 AbortController로 취소한다. 성공(닫힌 벽)만 최근
 *      2개 캐시에 넣는다(실패는 넣지 않아 다시 고르면 다시 읽는다).
 *   2. 마스크(가벼움, O(N)): 대상 작업 래스터의 알파로 마스크 밖 벽을 버리고 비율·부위를 센다. 대상 픽셀이 바뀌면 이것만 다시 한다.
 * - 네트워크 요청은 없다(문서가 가진 data URL·blob만 디코드한다).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { closeStudioShadingLineArt, maskStudioShadingLineBarrier, studioShadingAlphaMask } from "./studio-shading-lineart-barrier";
import { composeStudioShadingLineArtReference, type StudioShadingLineArtComposer } from "./studio-shading-lineart-compose";
import {
  collectStudioShadingLineArtCandidates,
  pickDefaultStudioShadingLineArt,
  sameStudioShadingLineArtKey,
  studioShadingLineArtKey,
  studioShadingLineArtTargetBlock,
  toStudioFillReferenceLayer,
  type StudioShadingImageElement,
  type StudioShadingLayerContext,
  type StudioShadingLineArtCandidate,
  type StudioShadingLineArtKey,
} from "./studio-shading-lineart-reference";

import type { StudioImageDataLike } from "../studio-filters";
import type { StudioShadingLineWalls } from "../studio-shading-assist";

/** unavailable: 대상 그림 픽셀을 읽지 못해 선화 없이 계산한다(커밋을 막지 않는다). */
export type StudioShadingLineArtPhase = "off" | "loading" | "ready" | "failed" | "unavailable";
export type StudioShadingLineArtFailure =
  | { readonly code: "notLineArt"; readonly percent: number }
  | { readonly code: "noOverlap" }
  | { readonly code: "read" };

/** 합성 단계 결과: 닫힌 벽(마스크 전, 1 = 선) 또는 읽기 실패. 실패는 캐시에 넣지 않는다. */
type Composite = { readonly status: "ready"; readonly closed: Uint8Array } | { readonly status: "failed" };

const LINE_ART_CACHE: Array<{ readonly key: StudioShadingLineArtKey; readonly closed: Uint8Array }> = [];
const LINE_ART_CACHE_LIMIT = 2;
const READ_DEBOUNCE_MS = 200;

function lookup(key: StudioShadingLineArtKey): Uint8Array | null {
  return LINE_ART_CACHE.find((item) => sameStudioShadingLineArtKey(item.key, key))?.closed ?? null;
}

function remember(key: StudioShadingLineArtKey, closed: Uint8Array): void {
  const existing = LINE_ART_CACHE.findIndex((item) => sameStudioShadingLineArtKey(item.key, key));
  if (existing >= 0) LINE_ART_CACHE.splice(existing, 1);
  LINE_ART_CACHE.push({ key, closed });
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
  /** work를 디코드한 원본의 자연 크기(합성 좌표를 정한다). */
  readonly natural: { readonly width: number; readonly height: number } | null;
  /** 지금 src의 디코드가 실패했는지(그러면 unavailable로 알리고 막지 않는다). */
  readonly workFailed?: boolean;
  /** 실루엣·AI 입체일 때만 true. */
  readonly active: boolean;
  /** 시험용 주입. */
  readonly compose?: StudioShadingLineArtComposer;
}

export interface StudioShadingLineArtState {
  readonly candidates: readonly StudioShadingLineArtCandidate[];
  /** 지금 쓰는 선화 레이어(없으면 null). */
  readonly selectedId: string | null;
  readonly selectedName: string | null;
  /** 사용자가 끄기를 눌렀는지. */
  readonly disabled: boolean;
  /** 고른 레이어가 숨겨지거나 지워지거나 쓸 수 없게 됐는지. */
  readonly gone: boolean;
  /** 대상이 기울어 선화를 맞출 수 없으면 그 이유. */
  readonly targetBlock: "skewed" | null;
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
  const { context, target, src, active, natural } = input;
  const compose = input.compose ?? composeStudioShadingLineArtReference;
  const work = src !== null && input.workSrc === src ? input.work : null;
  const workFailed = input.workFailed === true && work === null;
  const [choice, setChoice] = useState<Choice>({ kind: "auto" });
  const [partStrength, setPartStrengthState] = useState(50);
  const [showWalls, setShowWalls] = useState(false);

  const elements = context?.elements;
  const groups = context?.groups;
  const targetBlock = studioShadingLineArtTargetBlock(target);
  const candidates = useMemo(
    () => (elements && groups ? collectStudioShadingLineArtCandidates({ elements, groups, masterEditMode: context?.masterEditMode }, target.id) : []),
    // 대상의 기울임은 elements(대상 요소 포함)가 바뀌면서 함께 반영된다.
    [elements, groups, context?.masterEditMode, target.id],
  );
  const chosen = choice.kind === "layer" ? candidates.find((candidate) => candidate.id === choice.id) : undefined;
  const gone = choice.kind === "layer" && (!chosen || chosen.unavailable !== null);
  const selectedId = choice.kind === "off" ? null : choice.kind === "layer" ? (gone ? null : choice.id) : pickDefaultStudioShadingLineArt(candidates);
  const selectedName = candidates.find((candidate) => candidate.id === selectedId)?.name ?? null;
  const layerElement = useMemo(() => {
    const found = selectedId ? elements?.find((element) => element.id === selectedId) : undefined;
    return found?.type === "image" ? found : null;
  }, [elements, selectedId]);

  // 합성 키는 필드 튜플이라 렌더마다 새 배열이다. 내용이 같으면 앞 키를 그대로 써서 읽기 효과가 다시 돌지 않게 한다.
  const requested = active && layerElement !== null && groups !== undefined;
  const freshKey = useMemo(() => {
    if (!requested || !layerElement || !natural || !work) return null;
    return [...studioShadingLineArtKey(target, natural, layerElement), work.width, work.height] as StudioShadingLineArtKey;
  }, [requested, layerElement, natural, work, target]);
  const [key, setKey] = useState<StudioShadingLineArtKey | null>(freshKey);
  if (!sameStudioShadingLineArtKey(key, freshKey) && (key !== null || freshKey !== null)) setKey(freshKey);

  const [entry, setEntry] = useState<{ readonly key: StudioShadingLineArtKey; readonly value: Composite } | null>(null);
  const composite = entry && key && sameStudioShadingLineArtKey(entry.key, key) ? entry.value : null;

  // 합성 효과는 키가 바뀔 때만 돈다. 키가 대상 변형·자연 크기·선화 필드·작업 크기를 모두 담으므로 나머지 입력은 최신 값을 참조로 읽는다.
  const readInputsRef = useRef({ work, layerElement, groups, target, natural, compose });
  useLayoutEffect(() => {
    readInputsRef.current = { work, layerElement, groups, target, natural, compose };
  });
  useEffect(() => {
    const inputs = readInputsRef.current;
    const { work: raster, layerElement: layer, groups: layerGroups, target: targetElement, natural: targetNatural } = inputs;
    if (!key || !raster || !layer || !layerGroups || !targetNatural) return;
    const cached = lookup(key);
    if (cached) {
      remember(key, cached);
      setEntry({ key, value: { status: "ready", closed: cached } });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void (async () => {
        let value: Composite;
        try {
          const reference = await inputs.compose({
            target: toStudioFillReferenceLayer(targetElement, layerGroups),
            targetNatural,
            layer: toStudioFillReferenceLayer(layer, layerGroups),
            width: raster.width,
            height: raster.height,
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          if (reference.width !== raster.width || reference.height !== raster.height) throw new Error("size-mismatch");
          const closed = closeStudioShadingLineArt(reference);
          remember(key, closed);
          value = { status: "ready", closed };
        } catch (cause) {
          if (controller.signal.aborted || (cause instanceof DOMException && cause.name === "AbortError")) return;
          // 읽기 실패는 캐시하지 않는다(일시적일 수 있다). 문구는 자동 명암 키(error.read)로만 보인다.
          value = { status: "failed" };
        }
        setEntry({ key, value });
      })();
    }, READ_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key]);

  // 대상 픽셀이 바뀌면(작업 래스터가 바뀌면) 마스크 단계만 다시 한다.
  const closed = composite?.status === "ready" ? composite.closed : null;
  const barrierResult = useMemo(
    () => (closed && work && closed.length === work.width * work.height ? maskStudioShadingLineBarrier(closed, studioShadingAlphaMask(work), work.width, work.height) : null),
    [closed, work],
  );
  const readyBarrier = barrierResult?.status === "ready" ? barrierResult : null;
  const walls = useMemo<StudioShadingLineWalls | null>(
    () => (readyBarrier ? { data: readyBarrier.barrier, width: readyBarrier.width, height: readyBarrier.height, strength: partStrength / 100 } : null),
    [readyBarrier, partStrength],
  );
  const latestDataRef = useRef<Uint8Array | null>(null);
  useLayoutEffect(() => {
    latestDataRef.current = walls?.data ?? null;
  });

  const phase: StudioShadingLineArtPhase = !requested
    ? "off"
    : !key
      ? (workFailed ? "unavailable" : "loading")
      : !composite
        ? "loading"
        : composite.status === "failed" || barrierResult?.status === "refused"
          ? "failed"
          : barrierResult
            ? "ready"
            : "loading";
  const failure: StudioShadingLineArtFailure | null = phase !== "failed"
    ? null
    : composite?.status === "failed" || !barrierResult || barrierResult.status === "ready"
      ? { code: "read" }
      : barrierResult.reason === "notLineArt"
        ? { code: "notLineArt", percent: Math.round(barrierResult.lineRatio * 100) }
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
    targetBlock,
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
