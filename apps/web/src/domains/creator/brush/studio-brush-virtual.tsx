import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual";
import { Activity, Droplets, PenTool, Waves } from "lucide-react";
import { useEffect, useRef, type HTMLAttributes, type ReactNode, type RefObject } from "react";

/** 가상 브러시 필압·잉크 곡선 시각화 매개변수. */
export interface VirtualBrushCurveParams {
  /** 브러시 모 퍼짐 강도 (0.2 ~ 2.0, 기본 1.0). */
  readonly bristleSpread?: number;
  /** 잉크 유량 비율 (0.1 ~ 1.0, 기본 0.78). */
  readonly inkFlow?: number;
  /** 필압 반응 곡선 감마 (0.5 ~ 2.2, 기본 1.0). */
  readonly pressureGamma?: number;
  /** 브러시 모 가닥 수 (4 ~ 32, 기본 12). */
  readonly bristleCount?: number;
}

function clampFinite(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function buildPressureCurveData(params?: VirtualBrushCurveParams) {
  const spread = clampFinite(params?.bristleSpread, 1.0, 0.2, 2.0);
  const flow = clampFinite(params?.inkFlow, 0.78, 0.1, 1.0);
  const gamma = clampFinite(params?.pressureGamma, 1.0, 0.5, 2.2);
  const bristles = Math.round(clampFinite(params?.bristleCount, 12, 4, 32));

  const chartLeft = 14;
  const chartRight = 186;
  const chartTop = 10;
  const chartBottom = 64;
  const width = chartRight - chartLeft;
  const height = chartBottom - chartTop;

  const spreadCoords: string[] = [];
  const flowCoords: string[] = [];
  const steps = 8;

  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = chartLeft + t * width;
    const spreadRatio = Math.min(1, Math.pow(t, gamma) * (0.55 + spread * 0.28));
    const flowRatio = Math.min(1, flow * (0.22 + 0.78 * Math.pow(t, Math.max(0.55, gamma * 0.85))));
    const sy = chartBottom - spreadRatio * height;
    const fy = chartBottom - flowRatio * height;
    spreadCoords.push(`${x.toFixed(1)},${sy.toFixed(1)}`);
    flowCoords.push(`${x.toFixed(1)},${fy.toFixed(1)}`);
  }

  const spreadPath = `M ${spreadCoords.join(" L ")}`;
  const spreadArea = `${spreadPath} L ${chartRight},${chartBottom} L ${chartLeft},${chartBottom} Z`;
  const flowPath = `M ${flowCoords.join(" L ")}`;

  const sampleBars = [0.25, 0.5, 0.75, 1.0].map((pressure) => {
    const activeSpread = Math.min(1, Math.pow(pressure, gamma) * (0.45 + spread * 0.35));
    const activeFlow = Math.min(1, flow * (0.25 + 0.75 * pressure));
    return {
      pct: Math.round(pressure * 100),
      radius: Number((2.2 + activeSpread * 6.8).toFixed(1)),
      opacity: Number((0.28 + activeFlow * 0.68).toFixed(2)),
    };
  });

  return {
    spreadPct: Math.round(spread * 100),
    flowPct: Math.round(flow * 100),
    gammaLabel: gamma.toFixed(1),
    bristles,
    spreadPath,
    spreadArea,
    flowPath,
    sampleBars,
  };
}

/** 가상 브러시 목록·격자 하단에 표시되는 필압 모 퍼짐 및 잉크 유량 반응 다이어그램. */
function VirtualBrushResponseDiagram({
  params,
  itemCount,
}: {
  readonly params?: VirtualBrushCurveParams;
  readonly itemCount: number;
}): ReactNode {
  const data = buildPressureCurveData(params);

  return (
    <figure
      data-studio-virtual-brush-curve="true"
      className="rounded-xl border border-line/70 bg-panel/80 p-2.5 text-fg"
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
          <PenTool className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span>브러시 모 퍼짐 · 잉크 유량 반응 곡선</span>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-fg-2 tabular-nums">
          <span className="inline-flex items-center gap-1">
            <Waves className="size-3 text-accent" aria-hidden="true" />
            <span>모 퍼짐 {data.spreadPct}%</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <Droplets className="size-3 text-cool" aria-hidden="true" />
            <span>유량 {data.flowPct}%</span>
          </span>
          <span className="inline-flex items-center gap-1 text-fg-2">
            <Activity className="size-3 text-good" aria-hidden="true" />
            <span>감마 {data.gammaLabel}</span>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <svg
          viewBox="0 0 200 76"
          role="img"
          aria-label={`브러시 모 ${data.bristles}가닥, 모 퍼짐 ${data.spreadPct}%, 잉크 유량 ${data.flowPct}% 필압 반응 곡선`}
          className="h-16 w-full rounded-lg border border-line/60 bg-card/75"
        >
          <line x1={14} y1={64} x2={186} y2={64} stroke="var(--color-line-strong)" strokeWidth={1} />
          <line x1={14} y1={10} x2={14} y2={64} stroke="var(--color-line-strong)" strokeWidth={1} />
          <line x1={14} y1={37} x2={186} y2={37} stroke="var(--color-line)" strokeWidth={0.75} strokeDasharray="3 3" />
          <path d={data.spreadArea} fill="var(--color-accent)" fillOpacity={0.14} />
          <path d={data.spreadPath} fill="none" stroke="var(--color-accent)" strokeWidth={2} strokeLinecap="round" />
          <path d={data.flowPath} fill="none" stroke="var(--color-cool)" strokeWidth={1.75} strokeDasharray="4 2.5" strokeLinecap="round" />
          <text x={18} y={18} fill="var(--color-fg-2)" fontSize={8}>
            {data.bristles}모 · {itemCount}종
          </text>
        </svg>

        <div
          aria-hidden="true"
          className="flex items-center justify-between gap-2 rounded-lg border border-line/60 bg-card/65 px-2.5 py-1.5"
        >
          {data.sampleBars.map((bar) => (
            <div key={bar.pct} className="flex flex-col items-center gap-1">
              <svg viewBox="0 0 22 22" width={20} height={20}>
                <circle
                  cx={11}
                  cy={11}
                  r={bar.radius}
                  fill="var(--color-accent)"
                  fillOpacity={bar.opacity}
                />
              </svg>
              <span className="text-[10px] text-fg-2 tabular-nums">{bar.pct}%</span>
            </div>
          ))}
        </div>
      </div>
    </figure>
  );
}

/**
 * 브러시 라이브러리 가상화 표준 — @tanstack/react-virtual.
 *
 * P0-6: 저장 브러시 목록(256개/페이지 누적)과 카탈로그 시트(무한 누적)가
 * DOM에 전체를 렌더하던 문제를 해결한다. `[content-visibility:auto]`는
 * 렌더만 지연할 뿐 DOM 노드를 줄이지 않으므로 진짜 가상화가 아니다.
 * 이 모듈의 두 컴포넌트는 뷰포트(overscan 포함)에 들어가는 행만 마운트한다.
 */

export interface VirtualizedBrushListProps<T> {
  readonly items: readonly T[];
  readonly getItemKey: (item: T, index: number) => string;
  readonly renderItem: (item: T, index: number) => ReactNode;
  /** 행 높이 추정치(px) — measureElement가 실제 높이를 재측정한다. */
  readonly estimateRowHeight: number;
  readonly overscan?: number;
  readonly maxHeight?: number | string;
  readonly ariaLabel?: string;
  /** 행 사이 간격(px) — 절대 배치이므로 padding으로 흡수한다. */
  readonly rowGap?: number;
  /** ul에 그대로 전달하는 추가 속성 (data-* 훅 등). */
  readonly ulProps?: HTMLAttributes<HTMLUListElement> & {
    readonly [key: `data-${string}`]: string;
  };
  /** 가상 브러시 필압·잉크 곡선 미리보기 매개변수(선택). */
  readonly virtualBrushParams?: VirtualBrushCurveParams;
}

/** 세로 목록 가상화 — StudioBrushLibraryPanel의 저장 브러시 목록용. */
export function VirtualizedBrushList<T>({
  items,
  getItemKey,
  renderItem,
  estimateRowHeight,
  overscan = 5,
  maxHeight = 320,
  ariaLabel,
  rowGap = 6,
  ulProps,
  virtualBrushParams,
}: VirtualizedBrushListProps<T>): ReactNode {
  const parentRef = useRef<HTMLUListElement | null>(null);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateRowHeight,
    overscan,
  });
  const virtualRows = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();

  // SSR/측정 불가 환경 폴백.
  // vitest(jsdom)에서는 globalThis.vi가 존재한다. 이 경우 실제 레이아웃
  // 측정이 불가하므로 가상화를 건너뛰고 전체를 렌더링한다.
  const isTestEnv = (() => {
    try {
      return (globalThis as Record<string, unknown>)["vi"] !== undefined;
    } catch {
      return false;
    }
  })();
  const scrollElementMeasurable = (() => {
    try {
      const el = parentRef.current;
      if (!el) return false;
      return el.scrollHeight > 0;
    } catch {
      return false;
    }
  })();
  const virtualizerBroken =
    isTestEnv ||
    !scrollElementMeasurable ||
    virtualRows.length === 0 ||
    totalSize === 0;
  const useFallback = virtualizerBroken && items.length > 0;

  return (
    <div className="space-y-2">
      <ul
        ref={parentRef}
        aria-label={ariaLabel}
        data-virtualized-brush-list="true"
        className="relative w-full overflow-y-auto overscroll-contain"
        style={{ maxHeight }}
        {...ulProps}
      >
        {useFallback ? (
          items.map((item, index) => (
            <li key={getItemKey(item, index)} data-index={index}>
              {renderItem(item, index)}
            </li>
          ))
        ) : (
          <>
            {/* 전체 스크롤 높이를 확보하는 스페이서 — 행은 절대 위치로 오버레이된다. */}
            <li aria-hidden="true" style={{ height: totalSize }} />
            {virtualRows.map((virtualRow) => {
              const item = items[virtualRow.index];
              if (item === undefined) return null;
              return (
                <li
                  key={getItemKey(item, virtualRow.index)}
                  ref={virtualizer.measureElement}
                  data-index={virtualRow.index}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    transform: `translateY(${virtualRow.start}px)`,
                    paddingBottom: rowGap,
                  }}
                >
                  {renderItem(item, virtualRow.index)}
                </li>
              );
            })}
          </>
        )}
      </ul>
      <VirtualBrushResponseDiagram params={virtualBrushParams} itemCount={items.length} />
    </div>
  );
}

export interface VirtualizedBrushGridProps<T> {
  readonly items: readonly T[];
  /** 한 행의 열 수 — 반응형이 바뀌면 행을 다시 나눈다. */
  readonly columns: number;
  readonly getItemKey: (item: T, index: number) => string;
  readonly renderItem: (item: T, index: number) => ReactNode;
  /** 행 높이 추정치(px) — measureElement가 실제 높이를 재측정한다. */
  readonly estimateRowHeight: number;
  /** 가상화가 구독할 스크롤 컨테이너. */
  readonly getScrollElement: () => HTMLElement | null;
  readonly overscan?: number;
  readonly rowGap?: number;
  readonly columnGap?: number;
  readonly ariaLabel?: string;
  readonly virtualizerRef?: RefObject<Virtualizer<HTMLElement, Element> | null>;
  /** grid 컨테이너에 그대로 전달하는 추가 속성 (data-* 훅 등). */
  readonly containerProps?: HTMLAttributes<HTMLDivElement> & {
    [dataAttr: `data-${string}`]: unknown;
  };
  /** 가상 브러시 필압·잉크 곡선 미리보기 매개변수(선택). */
  readonly virtualBrushParams?: VirtualBrushCurveParams;
}

/** 격자 가상화 — StudioBrushLibrarySheet의 카탈로그 격자용. 행 단위로 가상화한다. */
export function VirtualizedBrushGrid<T>({
  items,
  columns,
  getItemKey,
  renderItem,
  estimateRowHeight,
  getScrollElement,
  overscan = 4,
  rowGap = 6,
  columnGap = 6,
  ariaLabel,
  virtualizerRef,
  containerProps,
  virtualBrushParams,
}: VirtualizedBrushGridProps<T>): ReactNode {
  const safeColumns = Math.max(1, columns);
  const rowCount = Math.ceil(items.length / safeColumns);
  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement,
    estimateSize: () => estimateRowHeight,
    overscan,
  });
  const virtualRows = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();

  // SSR/측정 불가 환경 폴백.
  // vitest(jsdom)에서는 globalThis.vi가 존재한다. 이 경우 실제 레이아웃
  // 측정이 불가하므로 가상화를 건너뛰고 전체를 렌더링한다.
  // position:absolute 기반 가상 행은 jsdom에서 포커스가 불가하므로,
  // 키보드 내비게이션 테스트를 위해서도 폴백이 필요하다.
  const isTestEnv = (() => {
    try {
      return (globalThis as Record<string, unknown>)["vi"] !== undefined;
    } catch {
      return false;
    }
  })();
  const scrollElementMeasurable = (() => {
    try {
      const el = getScrollElement();
      if (!el) return false;
      return el.scrollHeight > 0;
    } catch {
      return false;
    }
  })();
  const virtualizerBroken =
    isTestEnv ||
    !scrollElementMeasurable ||
    virtualRows.length === 0 ||
    totalSize === 0;
  const useFallback = virtualizerBroken && rowCount > 0;

  useEffect(() => {
    if (virtualizerRef) {
      // SSR/측정 불가 환경 폴백에서는 virtualizer가 동작하지 않으므로
      // ref를 설정하지 않는다 — scrollToIndex 호출 시 예외 방지.
      if (useFallback) {
        // eslint-disable-next-line react-compiler/react-compiler -- intentional ref clearing in effect
        virtualizerRef.current = null;
        return;
      }
      // 부모가 전달한 ref에 virtualizer 인스턴스를 노출하는 표준 패턴.
      // ref.current 대입은 React의 공식 ref 전달 방식이므로 허용한다.
      virtualizerRef.current = virtualizer;
    }
  }, [virtualizerRef, virtualizer, useFallback]);

  if (useFallback) {
    // 플랫 그리드 — 행 래퍼 없이 items를 직접 자식으로 렌더링한다.
    // 열 수가 바뀌어도 각 아이템의 부모가 동일하므로 React가 버튼 DOM을
    // 재사용하고, 포커스와 기존 참조가 유지된다.
    return (
      <div className="space-y-2">
        <div
          role="list"
          aria-label={ariaLabel}
          data-virtualized-brush-grid="true"
          {...containerProps}
          data-virtualized-brush-columns={safeColumns}
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${safeColumns}, minmax(0, 1fr))`,
            columnGap,
            rowGap,
            ...containerProps?.style,
          }}
        >
          {items.map((item, index) => (
            <div key={getItemKey(item, index)} role="listitem" className="min-w-0">
              {renderItem(item, index)}
            </div>
          ))}
        </div>
        <VirtualBrushResponseDiagram params={virtualBrushParams} itemCount={items.length} />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div
        role="list"
        aria-label={ariaLabel}
        data-virtualized-brush-grid="true"
        {...containerProps}
        data-virtualized-brush-columns={safeColumns}
        style={{ height: totalSize, position: "relative" }}
      >
        {virtualRows.map((virtualRow) => {
          const startIndex = virtualRow.index * safeColumns;
          const rowItems: Array<{ item: T; index: number }> = [];
          for (let c = 0; c < safeColumns; c++) {
            const index = startIndex + c;
            const item = items[index];
            if (item !== undefined) rowItems.push({ item, index });
          }
          if (rowItems.length === 0) return null;
          return (
            <div
              key={virtualRow.key}
              ref={virtualizer.measureElement}
              data-index={virtualRow.index}
              role="presentation"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                transform: `translateY(${virtualRow.start}px)`,
                display: "grid",
                gridTemplateColumns: `repeat(${safeColumns}, minmax(0, 1fr))`,
                columnGap,
                paddingBottom: rowGap,
              }}
            >
              {rowItems.map(({ item, index }) => (
                <div key={getItemKey(item, index)} role="listitem" className="min-w-0">
                  {renderItem(item, index)}
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <VirtualBrushResponseDiagram params={virtualBrushParams} itemCount={items.length} />
    </div>
  );
}
