/**
 * 필터 갤러리 대화상자 안의 결과 미리보기 창. 계산 계획·실행 순서·상태 문구는 studio-filter-gallery-preview.ts 에, 문구는
 * studio-filter-gallery-preview-copy.ts 에 있다.
 *
 * 원본은 요소 src 를 문서 크기로 그린 스냅샷이다(캔버스 이미지 노드처럼 뒤집기를 먼저 굽는다). 결과는 이미지 필터 Worker 의
 * 상주 세션으로 계산해 캔버스 미리보기와 같은 필드·같은 픽셀 크기의 결과를 보인다. Worker 를 쓸 수 없는 브라우저에서는 같은
 * 세션의 direct 모드로 돌리고, direct 로 허용되지 않는 무거운 작업은 그 사실을 알린다.
 *
 * - 메모리: 전체 크기 사본이 여러 벌 겹치지 않게 한다. 스냅샷은 잠깐 쓰는 CPU 캔버스로 읽고 바로 비우며, 결과·원본은 복사
 *   없이 칠하고, 원본 캔버스는 "원본 보기"를 켠 동안에만 채운다.
 * - 낭독기: 값을 바꿀 때마다 오가는 "계산 중"·"결과" 캡션은 알리지 않는다. 실패·계산 불가·스택 빠짐처럼 결과를 믿을 수 없게
 *   되는 상태만 상태 영역으로 알리고, 계산하는 동안은 화면 영역에 aria-busy 를 둔다.
 * - 보기: 맞춤은 창에 맞춰 줄이기만 한다(작은 이미지를 늘려 흐리게 하지 않는다). 실제 크기는 1 문서 px 을 1 CSS px 로, 고밀도
 *   화면에서도 가장 가까운 화소로 늘려(pixelated) 보이고, 창보다 작으면 가운데 둔다.
 */
import { History, Maximize2, Minimize2, TriangleAlert } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { hasActiveImageFilters } from "../../render/studio-konva-filter-fields";
import { applyFilterMaskToPixels, computeFilterMaskCoverage, filterMaskRenderKey, shouldApplyFilterMask } from "../studio-filter-mask";

import { createStudioFilterGalleryPreviewScheduler, studioFilterGalleryPreviewStatus } from "./studio-filter-gallery-preview";
import { studioFilterGalleryPreviewCopy } from "./studio-filter-gallery-preview-copy";

import type { StudioFilterGalleryPreviewPlan, StudioFilterGalleryPreviewScheduler } from "./studio-filter-gallery-preview";
import type { ImageFilterFields } from "../../render/studio-konva-filter-fields";
import type { StudioImageFilterResidentWorkerSession } from "../../studio-image-filter-worker-client";
import type { StudioImageDataLike } from "../../studio-filters";
import type { FilterMaskCoverage, FilterMaskLike } from "../studio-filter-mask";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

export interface StudioFilterGalleryPreviewProps {
  readonly src: string | null | undefined;
  readonly plan: StudioFilterGalleryPreviewPlan;
  readonly flipped: boolean;
  readonly flippedY: boolean;
  /** 캔버스 미리보기와 같은 필드(요소 필드 위에 초안 스택). */
  readonly fields: ImageFilterFields;
  /** 필터 계산 뒤 원본과 합성하는 기존 이미지 마스크. */
  readonly filterMask?: FilterMaskLike;
  /** 캔버스 미리보기가 켜져 있는지. 꺼져 있고 캔버스로 보라는 안내를 보일 때 켜는 단추를 함께 보인다. */
  readonly canvasPreviewEnabled?: boolean;
  readonly onEnableCanvasPreview?: () => void;
  /**
   * 미리보기 그림을 누르거나 끌 때 그림 사각형과 포인터 자리를 넘긴다(효과 중심 옮기기, studio-filter-gallery-center-pick).
   * 없으면 미리보기는 보기 전용이다.
   */
  readonly onPickPoint?: (rect: DOMRect, clientX: number, clientY: number, phase: "start" | "move") => void;
  /** 대화상자 격자 안 배치. */
  readonly className?: string;
}

type SourceState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string }
  | {
      readonly status: "ready";
      readonly pixels: Uint8ClampedArray;
      readonly width: number;
      readonly height: number;
      readonly revision: number;
      readonly identity: string;
    };

type MaskState =
  | { readonly src: string; readonly key: string; readonly status: "ready"; readonly coverage: FilterMaskCoverage }
  | { readonly src: string; readonly key: string; readonly status: "error" }
  | null;

const CHECKER_STYLE = {
  backgroundImage: "conic-gradient(from 90deg at 1px 1px, oklch(0.24 0.011 64) 25%, oklch(0.19 0.009 68) 0)",
  backgroundSize: "16px 16px",
} as const;

let nextSourceRevision = 0;

/** data:·blob: 이 아닌 다른 출처 주소는 CORS 로 받아야 픽셀을 읽을 수 있다(캔버스 필터와 같은 조건). */
function needsCors(src: string): boolean {
  if (/^(?:data|blob):/iu.test(src)) return false;
  try {
    return new URL(src, globalThis.location?.href).origin !== globalThis.location?.origin;
  } catch {
    return false;
  }
}

/** 픽셀 배열을 복사하지 않고 ImageData 로 감싼다(공유 버퍼일 때만 복사한다). */
function toImageData(pixels: StudioImageDataLike): ImageData {
  const { data } = pixels;
  const owned: Uint8ClampedArray<ArrayBuffer> = data.buffer instanceof ArrayBuffer
    ? new Uint8ClampedArray(data.buffer, data.byteOffset, data.length)
    : new Uint8ClampedArray(data);
  return new ImageData(owned, pixels.width, pixels.height);
}

function paintPixels(canvas: HTMLCanvasElement | null, pixels: StudioImageDataLike): void {
  if (!canvas) return;
  if (canvas.width !== pixels.width) canvas.width = pixels.width;
  if (canvas.height !== pixels.height) canvas.height = pixels.height;
  canvas.getContext("2d")?.putImageData(toImageData(pixels), 0, 0);
}

/** 캔버스의 비트맵을 놓는다(0×0). */
function releaseCanvas(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

/** 요소 src 를 문서 크기로 그린(뒤집기를 먼저 구운) 픽셀. 잠깐 쓰는 CPU 캔버스로 읽고 바로 비운다. 2D 문맥이 없으면 null. */
function snapshotPixels(
  image: HTMLImageElement,
  width: number,
  height: number,
  flipped: boolean,
  flippedY: boolean,
): Uint8ClampedArray | null {
  const canvas = document.createElement("canvas");
  try {
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.translate(flipped ? width : 0, flippedY ? height : 0);
    context.scale(flipped ? -1 : 1, flippedY ? -1 : 1);
    context.drawImage(image, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  } finally {
    releaseCanvas(canvas);
  }
}

function errorName(error: unknown): string | undefined {
  const name = typeof error === "object" && error !== null ? (error as { readonly name?: unknown }).name : undefined;
  return typeof name === "string" ? name : undefined;
}

function errorText(error: unknown): string {
  return studioFilterGalleryPreviewCopy(/WorkerRequired/u.test(errorName(error) ?? "") ? "workerRequired" : "computeFailed");
}

export function StudioFilterGalleryPreview({
  src,
  plan,
  flipped,
  flippedY,
  fields,
  filterMask,
  canvasPreviewEnabled = false,
  onEnableCanvasPreview,
  onPickPoint,
  className,
}: StudioFilterGalleryPreviewProps): ReactElement {
  const headingId = useId();
  const resultCanvasRef = useRef<HTMLCanvasElement>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement>(null);
  const schedulerRef = useRef<StudioFilterGalleryPreviewScheduler<ImageFilterFields> | null>(null);
  const fieldsRef = useRef(fields);
  const currentPreviewRef = useRef<string | null>(null);
  const [source, setSource] = useState<SourceState>({ status: "idle" });
  const [mask, setMask] = useState<MaskState>(null);
  const [paintedIdentity, setPaintedIdentity] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [actualSize, setActualSize] = useState(false);
  const width = plan.kind === "ready" ? plan.width : 0;
  const height = plan.kind === "ready" ? plan.height : 0;
  const sourceIdentity = JSON.stringify([src, width, height, flipped, flippedY]);
  const maskRequested = hasActiveImageFilters(fields) && filterMask !== undefined && shouldApplyFilterMask(filterMask);
  const maskSrc = maskRequested ? filterMask?.filterMaskSrc : undefined;
  const maskKey = maskRequested && filterMask ? filterMaskRenderKey(filterMask) : "";
  const currentMask = mask && mask.src === maskSrc && mask.key === maskKey ? mask : null;
  const activeMask = currentMask?.status === "ready" ? currentMask.coverage : null;
  const maskBlocked = maskRequested && !activeMask;
  const previewIdentity = JSON.stringify([sourceIdentity, maskKey, maskSrc]);
  const sourceCurrent = source.status === "ready" && source.identity === sourceIdentity;

  // props가 바뀐 커밋부터 이전 비동기 출력은 폐기한다(수동 effect 정리 전의 완료도 포함).
  useLayoutEffect(() => {
    currentPreviewRef.current = previewIdentity;
    return () => { currentPreviewRef.current = null; };
  }, [previewIdentity]);

  useEffect(() => {
    fieldsRef.current = fields;
  }, [fields]);

  useEffect(() => {
    if (!maskSrc) {
      setMask(null);
      return;
    }
    let cancelled = false;
    const image = new Image();
    const fail = () => {
      if (!cancelled) setMask({ src: maskSrc, key: maskKey, status: "error" });
    };
    if (needsCors(maskSrc)) image.crossOrigin = "anonymous";
    image.onload = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth || image.width;
        canvas.height = image.naturalHeight || image.height;
        const context = canvas.getContext("2d");
        if (!context) { fail(); return; }
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
        const coverage = computeFilterMaskCoverage(pixels.data, canvas.width, canvas.height);
        if (!coverage) { fail(); return; }
        setMask({ src: maskSrc, key: maskKey, status: "ready", coverage });
      } catch {
        fail();
      }
    };
    image.onerror = fail;
    image.src = maskSrc;
    return () => {
      cancelled = true;
      image.onload = null;
      image.onerror = null;
    };
  }, [maskSrc, maskKey]);

  // 원본 스냅샷: src·문서 크기·뒤집기가 바뀔 때만 다시 만든다.
  useEffect(() => {
    if (!src || width === 0 || height === 0) {
      setSource({ status: "idle" });
      return;
    }
    let cancelled = false;
    // 다 쓰면 놓아, 정리 함수가 디코딩한 이미지를 다음 원본까지 붙잡지 않게 한다.
    let image: HTMLImageElement | null = new Image();
    const release = () => {
      if (!image) return;
      image.onload = null;
      image.onerror = null;
      image = null;
    };
    setSource({ status: "loading" });
    image.decoding = "async";
    if (needsCors(src)) image.crossOrigin = "anonymous";
    image.onload = () => {
      const loaded = image;
      release();
      if (cancelled || !loaded) return;
      try {
        const pixels = snapshotPixels(loaded, width, height, flipped, flippedY);
        if (!pixels) {
          setSource({ status: "error", message: studioFilterGalleryPreviewCopy("canvasUnavailable") });
          return;
        }
        nextSourceRevision += 1;
        setSource({ status: "ready", pixels, width, height, revision: nextSourceRevision, identity: sourceIdentity });
      } catch (error) {
        // 출처 제한(SecurityError)만 따로 알리고, 나머지(큰 버퍼 할당 실패 등)는 묶는다.
        const message = errorName(error) === "SecurityError" ? "sourceOrigin" : "sourcePrepare";
        setSource({ status: "error", message: studioFilterGalleryPreviewCopy(message) });
      }
    };
    image.onerror = () => {
      release();
      if (!cancelled) setSource({ status: "error", message: studioFilterGalleryPreviewCopy("sourceLoadFailed") });
    };
    image.src = src;
    return () => {
      cancelled = true;
      release();
    };
  }, [src, width, height, flipped, flippedY, sourceIdentity]);

  // 원본이 준비되면 상주 세션과 실행 순서를 만든다. 원본이 바뀌면 둘 다 새로 만든다.
  useEffect(() => {
    if (source.status !== "ready" || !sourceCurrent || maskBlocked) return;
    let session: StudioImageFilterResidentWorkerSession | null = null;
    let disposed = false;
    const request = { data: source.pixels, width: source.width, height: source.height };
    setRunError(null);
    const scheduler = createStudioFilterGalleryPreviewScheduler<ImageFilterFields, StudioImageDataLike>({
      run: async (el, signal) => {
        const client = await import("../../studio-image-filter-worker-client");
        if (disposed) throw Object.assign(new Error("disposed"), { name: "AbortError" });
        session ??= client.createStudioImageFilterResidentWorkerSession({
          executionMode: typeof Worker === "function" ? "worker" : "direct",
        });
        const result = await session.run({ imageData: request, el }, { signal, sourceRevision: source.revision });
        return result.imageData;
      },
      onResult: (imageData) => {
        if (currentPreviewRef.current !== previewIdentity) return;
        if (activeMask) {
          applyFilterMaskToPixels({
            target: imageData.data, original: source.pixels,
            width: source.width, height: source.height, coverage: activeMask,
            transform: { flipX: flipped, flipY: flippedY },
          });
        }
        setRunError(null);
        paintPixels(resultCanvasRef.current, imageData);
        setPaintedIdentity(previewIdentity);
      },
      onError: (error) => {
        if (currentPreviewRef.current === previewIdentity) setRunError(errorText(error));
      },
      onBusyChange: (next) => {
        setBusy(next);
        // 새 계산을 기다리기 시작하면 지난 실패 문구를 지운다.
        if (next) setRunError(null);
      },
    });
    schedulerRef.current = scheduler;
    scheduler.request(fieldsRef.current);
    return () => {
      disposed = true;
      schedulerRef.current = null;
      scheduler.dispose();
      session?.dispose();
      setBusy(false);
    };
  }, [source, sourceCurrent, maskBlocked, activeMask, previewIdentity, flipped, flippedY]);

  useEffect(() => {
    schedulerRef.current?.request(fields);
  }, [fields]);

  // 원본 캔버스는 원본을 보는 동안에만 채운다(전체 크기 비트맵을 숨긴 채 들고 있지 않는다).
  useEffect(() => {
    const canvas = sourceCanvasRef.current;
    if (compare && source.status === "ready" && sourceCurrent) {
      paintPixels(canvas, { data: source.pixels, width: source.width, height: source.height });
      return;
    }
    releaseCanvas(canvas);
  }, [compare, source, sourceCurrent]);

  const status = studioFilterGalleryPreviewStatus({
    plan,
    hasSrc: Boolean(src),
    mask: maskBlocked ? (currentMask?.status === "error" ? "error" : "loading") : "none",
    source: source.status === "ready" && !sourceCurrent ? "loading" : source.status,
    ...(source.status === "error" ? { sourceError: source.message } : {}),
    runError,
    busy,
    compare,
  });
  const showCanvas = plan.kind === "ready" && Boolean(src) && sourceCurrent && !maskBlocked;
  const painted = paintedIdentity === previewIdentity;
  // 계산이 실패하면 지난 결과는 흐리게 두고 최신이 아니라고 이름을 바꾼다.
  const stale = painted && runError !== null;
  const offerCanvasPreview = status.suggestCanvasPreview && !canvasPreviewEnabled && onEnableCanvasPreview !== undefined;

  return (
    <section aria-labelledby={headingId} className={cn("flex min-h-0 flex-col gap-2 border-b border-line p-3 lg:border-b-0 lg:border-r", className)}>
      <div className="flex items-center justify-between gap-2">
        <h3 id={headingId} className="text-xs font-bold text-fg">{studioFilterGalleryPreviewCopy("title")}</h3>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-pressed={compare}
            disabled={!showCanvas}
            onClick={() => setCompare((current) => !current)}
            className={buttonClass({ variant: "ghost", className: "min-h-9 gap-1 px-2 text-[0.7rem]" })}
          >
            <History size={13} aria-hidden /> {studioFilterGalleryPreviewCopy("showOriginal")}
          </button>
          <button
            type="button"
            aria-pressed={actualSize}
            disabled={!showCanvas}
            onClick={() => setActualSize((current) => !current)}
            className={buttonClass({ variant: "ghost", className: "min-h-9 gap-1 px-2 text-[0.7rem]" })}
          >
            {actualSize ? <Minimize2 size={13} aria-hidden /> : <Maximize2 size={13} aria-hidden />} {studioFilterGalleryPreviewCopy("actualSize")}
          </button>
        </div>
      </div>
      <div
        data-gallery-preview-surface="true"
        className={cn(
          "relative min-h-0 flex-1 rounded-xl border border-line",
          actualSize ? "overflow-auto overscroll-contain [scrollbar-width:thin]" : "overflow-hidden",
          STUDIO_FOCUS_RING,
        )}
        style={CHECKER_STYLE}
        tabIndex={actualSize && showCanvas ? 0 : -1}
        aria-label={actualSize ? studioFilterGalleryPreviewCopy("actualSizeRegion") : undefined}
        aria-busy={busy || undefined}
        role={actualSize ? "region" : undefined}
      >
        {/* 캔버스는 보기를 바꿔도 다시 만들지 않는다(비트맵을 잃지 않게 같은 자리에 둔다). */}
        <div className={actualSize ? "grid min-h-full w-max min-w-full place-items-center" : "absolute inset-0"}>
          {[resultCanvasRef, sourceCanvasRef].map((ref, index) => {
            const isSource = index === 1;
            const visible = showCanvas && compare === isSource && (isSource || painted);
            return (
              <canvas
                key={isSource ? "source" : "result"}
                ref={ref}
                data-gallery-preview-canvas={isSource ? "source" : "result"}
                role="img"
                aria-label={studioFilterGalleryPreviewCopy(isSource ? "original" : stale ? "staleResultImage" : "resultImage")}
                aria-hidden={visible ? undefined : true}
                onPointerDown={onPickPoint ? (event) => {
                  if (event.button !== 0) return;
                  event.currentTarget.setPointerCapture?.(event.pointerId);
                  onPickPoint(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY, "start");
                } : undefined}
                onPointerMove={onPickPoint ? (event) => {
                  if (!event.currentTarget.hasPointerCapture?.(event.pointerId)) return;
                  onPickPoint(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY, "move");
                } : undefined}
                className={cn(
                  onPickPoint && "cursor-crosshair touch-none",
                  // 맞춤은 줄이기만 한다: 가운데 두고 창을 넘는 쪽만 비율을 지켜 줄인다.
                  actualSize ? "block max-w-none [image-rendering:pixelated]" : "absolute inset-0 m-auto max-h-full max-w-full",
                  !isSource && stale && "opacity-40",
                  !visible && "hidden",
                )}
              />
            );
          })}
        </div>
      </div>
      <div className="flex min-h-4 flex-wrap items-center gap-x-2 gap-y-1">
        {/* 결과를 믿을 수 없게 되는 상태만 알린다. 계산 중·결과 캡션은 알리지 않는 따로 둔 문단이다. */}
        <p role="status" className="flex items-start gap-1 text-[0.7rem] leading-snug text-warn">
          {status.tone === "warn" ? (
            <>
              <TriangleAlert size={12} aria-hidden className="mt-px shrink-0" />
              <span>{status.caption}</span>
            </>
          ) : null}
        </p>
        {onPickPoint && showCanvas ? (
          <p data-gallery-preview-pick-hint="true" className="text-[0.62rem] leading-snug text-fg-3">
            {studioFilterGalleryPreviewCopy("pickCenterHint")}
          </p>
        ) : null}
        {status.tone === "info" ? (
          <p data-gallery-preview-caption="true" className="text-[0.62rem] leading-snug text-fg-3">{status.caption}</p>
        ) : null}
        {offerCanvasPreview ? (
          <button
            type="button"
            onClick={onEnableCanvasPreview}
            className={buttonClass({ variant: "ghost", className: "min-h-8 px-2 text-[0.7rem]" })}
          >
            {studioFilterGalleryPreviewCopy("enableCanvasPreview")}
          </button>
        ) : null}
      </div>
    </section>
  );
}
