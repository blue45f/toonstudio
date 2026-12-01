/**
 * 필터 갤러리 대화상자 안 결과 미리보기의 계획과 실행 순서.
 *
 * 대화상자가 넓어 뒤 캔버스(캔버스 미리보기)를 대부분 가리므로 대화상자 안에서도 결과를 보인다.
 *
 * - 캔버스와 같은 결과를 계산한다. 캔버스(Konva 캐시·이미지 필터 Worker)는 요소의 문서 크기(반올림한 width×height, 갤러리가
 *   켜지면 밀도 1) 스냅샷에 요소의 필터 필드 전체를 적용한다. 미리보기도 같은 크기·같은 필드(요소 필드 위에 초안 스택 패치)로
 *   계산한다. 커널의 크기 매개변수는 이미지 px 단위라(context.scale 을 쓰지 않는다) 축소본으로는 같은 모습이 나오지 않는다.
 * - 캔버스가 필터를 끄는 크기(인터랙티브 상한 초과)는 계산하지 않는다. 대화상자 안 미리보기가 결과를 보일 수 있으면 대화상자가
 *   캔버스 미리보기를 꺼 둔 채 열어, 같은 픽셀을 두 번 계산하지 않는다.
 * - 갤러리 작업량 상한을 넘는 스택은 캔버스처럼 엔진이 건너뛴다. 결과가 스택 없는 계산과 같으므로 미리보기는 스택 없는 필드로
 *   한 번만 계산하고(스택을 고쳐도 다시 계산하지 않는다) 스택이 빠졌다고 알린다.
 * - 실행은 한 번에 하나만 한다. 마지막 변경 뒤 잠시 기다려 모아 계산하되, 끌기처럼 변경이 쉬지 않아도 첫 변경 뒤 최대 대기
 *   시간 안에는 시작한다. 실행 중에 들어온 요청은 마지막 것 하나만 남겨 끝나는 즉시 이어 돌린다. 그래서 끌기 중에도 중간
 *   결과가 보이고 마지막 값으로 수렴한다(상주 Worker 는 취소해도 돌던 계산을 끝까지 하므로 취소로 얻는 것이 없다).
 */
import { studioFilterDraftToPatch } from "../studio-filter-menu";

import { studioFilterGalleryWork } from "./studio-filter-gallery-engine";
import { studioFilterGalleryPreviewCopy } from "./studio-filter-gallery-preview-copy";
import { STUDIO_FILTER_GALLERY_WORK_BUDGET } from "./studio-filter-gallery-types";

import type { StudioFilterGalleryStack } from "./studio-filter-gallery-types";
import type { ImageFilterFields } from "../../render/studio-konva-filter-fields";

/** 캔버스 이미지 노드가 필터를 계산하는 최대 픽셀 수(StudioKonvaImageNode 의 IMAGE_FILTER_INTERACTIVE_MAX_PIXELS 와 같은 값). */
export const STUDIO_FILTER_GALLERY_PREVIEW_MAX_PIXELS = 16 * 1024 * 1024;

/** 마지막 변경 뒤 계산을 시작하기까지 기다리는 시간(ms). 슬라이더를 끄는 동안 칸마다 계산을 쌓지 않는다. */
export const STUDIO_FILTER_GALLERY_PREVIEW_DEBOUNCE_MS = 120;

/** 변경이 쉬지 않고 들어와도(끌기) 첫 변경 뒤 이 시간(ms) 안에는 계산을 시작한다. */
export const STUDIO_FILTER_GALLERY_PREVIEW_MAX_WAIT_MS = 360;

const EMPTY_PREVIEW_STACK: StudioFilterGalleryStack = { version: 1, seed: 1, entries: [] };

export type StudioFilterGalleryPreviewPlan =
  | { readonly kind: "unsized" }
  | { readonly kind: "too-large"; readonly width: number; readonly height: number }
  | {
      readonly kind: "ready";
      readonly width: number;
      readonly height: number;
      /** 갤러리 작업량 상한을 넘어 엔진이 스택을 건너뛴다(캔버스도 같다). */
      readonly stackSkipped: boolean;
    };

/** 요소의 문서 크기와 스택으로 미리보기를 계산할지, 어떤 크기로 계산할지 정한다(캔버스 이미지 노드와 같은 반올림). */
export function planStudioFilterGalleryPreview(
  size: { readonly width?: number | undefined; readonly height?: number | undefined },
  stack: StudioFilterGalleryStack,
): StudioFilterGalleryPreviewPlan {
  const { width: rawWidth, height: rawHeight } = size;
  if (typeof rawWidth !== "number" || typeof rawHeight !== "number" || !Number.isFinite(rawWidth) || !Number.isFinite(rawHeight)) {
    return { kind: "unsized" };
  }
  if (rawWidth <= 0 || rawHeight <= 0) return { kind: "unsized" };
  const width = Math.max(1, Math.round(rawWidth));
  const height = Math.max(1, Math.round(rawHeight));
  if (width * height > STUDIO_FILTER_GALLERY_PREVIEW_MAX_PIXELS) return { kind: "too-large", width, height };
  return {
    kind: "ready",
    width,
    height,
    stackSkipped: studioFilterGalleryWork(stack, width, height) > STUDIO_FILTER_GALLERY_WORK_BUDGET,
  };
}

/**
 * 미리보기로 계산할 스택. 작업량 상한을 넘으면 엔진이 스택을 건너뛰어 결과가 스택 없는 계산과 같으므로, 늘 같은 빈 스택을
 * 돌려준다(값이 같아 스택을 고쳐도 같은 계산을 되풀이하지 않는다).
 */
export function studioFilterGalleryPreviewStack(
  plan: StudioFilterGalleryPreviewPlan,
  stack: StudioFilterGalleryStack,
): StudioFilterGalleryStack {
  return plan.kind === "ready" && plan.stackSkipped ? EMPTY_PREVIEW_STACK : stack;
}

/** 캔버스 미리보기와 같은 필드: 요소 필드 위에 초안 스택 패치를 얹는다(빈 스택이면 갤러리 필드를 지운다). */
export function studioFilterGalleryPreviewFields(
  image: ImageFilterFields,
  stack: StudioFilterGalleryStack,
): ImageFilterFields {
  return { ...image, ...studioFilterDraftToPatch({ kind: "filter-gallery", stack }) };
}

/** 미리보기 창의 상태 문구를 정하는 입력. */
export interface StudioFilterGalleryPreviewStatusInput {
  readonly plan: StudioFilterGalleryPreviewPlan;
  /** 요소 src 가 있는지. */
  readonly hasSrc: boolean;
  /** 활성 필터 마스크를 아직 쓸 수 없는 상태. 마스크가 없거나 준비됐으면 "none". */
  readonly mask: "none" | "loading" | "error";
  readonly source: "idle" | "loading" | "ready" | "error";
  /** source 가 error 일 때의 문구. */
  readonly sourceError?: string;
  readonly runError: string | null;
  readonly busy: boolean;
  readonly compare: boolean;
}

export interface StudioFilterGalleryPreviewStatus {
  readonly caption: string;
  /**
   * warn: 결과를 믿을 수 없거나 계산할 수 없는 상태. 경고 색으로 보이고 낭독기 상태 영역으로 알린다. info: 불러오는 중·계산
   * 중·결과처럼 값을 바꿀 때마다 오가는 상태라 알리지 않는다.
   */
  readonly tone: "info" | "warn";
  /** 캔버스 미리보기로 보라는 안내인지(캔버스 미리보기가 꺼져 있으면 켜는 단추를 함께 보인다). */
  readonly suggestCanvasPreview: boolean;
}

/** 미리보기 창의 상태 문구. 계산 불가 → 마스크 → 원본 → 계산 실패 → 스택 빠짐 → 계산 중·결과 순으로 정한다. */
export function studioFilterGalleryPreviewStatus(input: StudioFilterGalleryPreviewStatusInput): StudioFilterGalleryPreviewStatus {
  const warn = (caption: string, suggestCanvasPreview: boolean): StudioFilterGalleryPreviewStatus =>
    ({ caption, tone: "warn", suggestCanvasPreview });
  const info = (caption: string): StudioFilterGalleryPreviewStatus => ({ caption, tone: "info", suggestCanvasPreview: false });
  const { plan } = input;
  if (plan.kind === "unsized") return warn(studioFilterGalleryPreviewCopy("unsized"), true);
  // 캔버스도 계산하지 않는 크기라 캔버스 미리보기로 보라고 하지 않는다.
  if (plan.kind === "too-large") return warn(studioFilterGalleryPreviewCopy("tooLarge", { size: `${plan.width}×${plan.height}px` }), false);
  if (!input.hasSrc) return warn(studioFilterGalleryPreviewCopy("noSource"), true);
  if (input.mask === "error") return warn(studioFilterGalleryPreviewCopy("maskError"), true);
  if (input.mask === "loading") return info(studioFilterGalleryPreviewCopy("maskLoading"));
  if (input.source === "error") return warn(input.sourceError ?? studioFilterGalleryPreviewCopy("sourcePrepare"), true);
  if (input.source !== "ready") return info(studioFilterGalleryPreviewCopy("sourceLoading"));
  if (input.runError) return warn(input.runError, true);
  const size = `${plan.width}×${plan.height}px`;
  if (plan.stackSkipped) return warn(`${studioFilterGalleryPreviewCopy("stackSkipped")} · ${size}`, false);
  const label = input.busy ? "computing" : input.compare ? "original" : "result";
  return info(`${studioFilterGalleryPreviewCopy(label)} · ${size}`);
}

export interface StudioFilterGalleryPreviewSchedulerOptions<TRequest, TResult> {
  readonly run: (request: TRequest, signal: AbortSignal) => Promise<TResult>;
  /** latest: 이 결과를 낸 요청 뒤로 기다리는 요청이 없다. */
  readonly onResult: (result: TResult, request: TRequest, latest: boolean) => void;
  /** 계산 실패와, 결과를 처리하다(onResult) 던진 예외를 받는다. 취소(AbortError)는 알리지 않는다. */
  readonly onError: (error: unknown, request: TRequest) => void;
  /** 기다리거나 도는 요청이 있으면 true. */
  readonly onBusyChange?: (busy: boolean) => void;
  readonly debounceMs?: number;
  /** 첫 변경 뒤 계산을 시작하기까지 기다리는 최대 시간(디바운스보다 짧으면 디바운스로 올린다). */
  readonly maxWaitMs?: number;
}

export interface StudioFilterGalleryPreviewScheduler<TRequest> {
  request(request: TRequest): void;
  dispose(): void;
}

function isAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { readonly name?: unknown }).name === "AbortError";
}

/** 디바운스(최대 대기 포함) 뒤 한 번에 하나씩, 마지막 요청으로 수렴하는 실행 순서. */
export function createStudioFilterGalleryPreviewScheduler<TRequest, TResult>(
  options: StudioFilterGalleryPreviewSchedulerOptions<TRequest, TResult>,
): StudioFilterGalleryPreviewScheduler<TRequest> {
  const debounceMs = options.debounceMs ?? STUDIO_FILTER_GALLERY_PREVIEW_DEBOUNCE_MS;
  const maxWaitMs = Math.max(debounceMs, options.maxWaitMs ?? STUDIO_FILTER_GALLERY_PREVIEW_MAX_WAIT_MS);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let deadline: ReturnType<typeof setTimeout> | null = null;
  let pending: { readonly request: TRequest } | null = null;
  let running = false;
  let busy = false;
  let disposed = false;

  const setBusy = (next: boolean) => {
    if (busy === next) return;
    busy = next;
    options.onBusyChange?.(next);
  };

  const clearTimers = () => {
    if (timer !== null) clearTimeout(timer);
    if (deadline !== null) clearTimeout(deadline);
    timer = null;
    deadline = null;
  };

  const start = () => {
    clearTimers();
    if (disposed || running || !pending) return;
    const { request } = pending;
    pending = null;
    running = true;
    let task: Promise<TResult>;
    try {
      task = options.run(request, controller.signal);
    } catch (error) {
      task = Promise.reject(error);
    }
    task.then(
      (result) => {
        if (disposed) return;
        try {
          options.onResult(result, request, pending === null);
        } catch (error) {
          // 결과를 그리다 실패해도(큰 버퍼 할당 등) 처리되지 않은 거부로 새지 않고 실패로 알린다.
          options.onError(error, request);
        }
      },
      (error: unknown) => {
        if (!disposed && !isAbortError(error)) options.onError(error, request);
      },
    ).finally(() => {
      running = false;
      if (disposed) return;
      // 도는 동안 들어온 요청은 이미 이 계산만큼 기다렸으므로 디바운스 없이 바로 잇는다(끌기 중 중간 결과).
      if (pending) start();
      else setBusy(false);
    });
  };

  return {
    request(request) {
      if (disposed) return;
      pending = { request };
      setBusy(true);
      // 도는 중이면 끝나는 즉시 잇는다(finally).
      if (running) return;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(start, debounceMs);
      deadline ??= setTimeout(start, maxWaitMs);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimers();
      pending = null;
      controller.abort();
    },
  };
}
