/**
 * Studio Page Thumbnails — 페이지 스트립 "실내용" 미니 썸네일 + HTML5 드래그 재배열 훅.
 *
 * 썸네일은 studio-page-thumbs 의 순수 프록시 스펙(ThumbNode)을 SVG 로 그린다 —
 * 페이지마다 Konva Stage 를 띄우지 않는 경량 미리보기(PPT 사이드바 방식).
 * 페이지 색보정(그레이드)은 CSS filter + 비네트 오버레이로 캔버스 미리보기와 동일하게 근사.
 *
 * 재배열은 useStudioPageDnd 가 드래그 상태(원본 index·드롭 슬롯)만 관리하고,
 * 실제 순서 변경은 호출 측이 studio-pages.reorderPages 순수 함수로 수행한다.
 * 키보드/터치 대체 수단은 기존 이동 버튼(위/아래/맨위/맨아래)을 그대로 유지한다(a11y).
 */
import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactElement, type RefObject } from "react";
import { studioPageCanvasWidth } from "./canvas/studio-page-canvas-size";
import {
  isDefaultPageGrade,
  normalizePageGrade,
  pageGradeToCssFilter,
  vignetteCss,
  type PageGrade,
} from "./project/page-grade";
import {
  buildThumbNodes,
  type ThumbNode,
  type ThumbPageLike,
} from "./studio-page-thumbs";
import { THUMB_SHADOW_REGION, type ThumbGradient } from "./render/studio-thumbnail-paint";
import { THUMB_MASK_KEEP, thumbMaskStrokes, type ThumbTree } from "./render/studio-thumbnail-erasure";
import { studioThumbnailNativeBlends, type StudioThumbnailNativeBlend } from "./render/studio-thumbnail-native-blend";
import { useStudioThumbnailPixelScale } from "./render/use-studio-thumbnail-pixel-scale";
import { useStudioRasterSourcePresentation } from "./render/use-studio-raster-source-presentation";
import { useStudioFontEpoch } from "./workspace/studio-font-epoch";

import { parseStudioWorkAssetSourceUri } from "@/shared/lib/studio-work-asset-contract";
import { cn } from "@/shared/lib/utils";

export type { StudioPageDnd, StudioPageDndItemProps } from "./project/page-dnd";

// ── 썸네일 ──────────────────────────────────────────────────────────────────────────

type StudioThumbImageNode = Extract<ThumbNode, { readonly kind: "image" }>;

function StudioThumbImage({ node, pixelScale, nativeBlend }: { readonly node: StudioThumbImageNode; readonly pixelScale: number | null; readonly nativeBlend?: StudioThumbnailNativeBlend }): ReactElement {
  const width = pixelScale === null ? null : Math.max(1, Math.ceil(node.w * pixelScale));
  const height = pixelScale === null ? null : Math.max(1, Math.ceil(node.h * pixelScale));
  const acquire = useMemo(() => width === null || height === null ? undefined :
    async (source: string, options: import("./render/studio-raster-source-lease").StudioRasterSourceLeaseOptions) => {
      if (source.startsWith("procedural-svg:")) return (await import("./render/studio-raster-source-lease")).acquireStudioRasterSourceLease(source, options);
      const { acquireStudioRasterThumbnailSourceLease } = await import("./render/studio-raster-thumbnail-source");
      return await acquireStudioRasterThumbnailSourceLease(source, { ...options, displayWidth: width, displayHeight: height });
    }, [width, height]);
  const unsupportedBlend = nativeBlend?.css === null;
  const reserved = node.src.startsWith("studio-opfs-cas:") || node.src.startsWith("bg3d-lt-artifact:") || node.src.startsWith("procedural-svg:");
  const presentation = useStudioRasterSourcePresentation(unsupportedBlend || (reserved && !acquire) ? null : node.src, { acquire,
    consumer: "studio-page-thumbnail",
  });
  const transform = node.transform ?? undefined;
  if (unsupportedBlend || parseStudioWorkAssetSourceUri(node.src) || presentation.src === null) {
    return (
      <g
        data-raster-source-placeholder="true"
        data-raster-source-error={presentation.error ? "true" : undefined}
        data-raster-blend-unsupported={unsupportedBlend ? nativeBlend?.mode : undefined}
        data-work-asset-placeholder={parseStudioWorkAssetSourceUri(node.src) ? "true" : undefined}
        transform={transform}
        opacity={node.opacity}
      >
        <title>{unsupportedBlend
          ? "이 레이어의 합성은 원고 캔버스에서 확인해 주세요."
          : presentation.error
            ? "이미지를 불러오지 못했어요. 원고 캔버스에서 확인해 주세요."
            : r3c07StatusText("studio.panelStatus.r3c07.pageThumbnails.loadingImageBytes", "이미지를 불러오는 중이에요")}</title>
        <rect
          x={node.x}
          y={node.y}
          width={node.w}
          height={node.h}
          rx={10}
          fill="var(--color-accent)"
          fillOpacity={0.08}
          stroke="var(--color-accent)"
          strokeOpacity={0.55}
          strokeWidth={3}
          strokeDasharray="12 8"
        />
        <path
          d={`M ${node.x + node.w * 0.2} ${node.y + node.h * 0.62} L ${node.x + node.w * 0.42} ${node.y + node.h * 0.4} L ${node.x + node.w * 0.56} ${node.y + node.h * 0.54} L ${node.x + node.w * 0.78} ${node.y + node.h * 0.3}`}
          fill="none"
          stroke="var(--color-accent)"
          strokeOpacity={0.7}
          strokeWidth={Math.max(3, Math.min(node.w, node.h) * 0.025)}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    );
  }
  return (
    <image
      href={presentation.src}
      x={node.x}
      y={node.y}
      width={node.w}
      height={node.h}
      preserveAspectRatio={node.cover ? "xMidYMid slice" : "none"}
      style={node.filterCss || nativeBlend?.css ? { filter: node.filterCss ?? undefined, mixBlendMode: nativeBlend?.css ?? undefined } : undefined}
      transform={transform}
      opacity={node.opacity}
    />
  );
}

function renderThumbNode(node: ThumbNode, pixelScale: number | null, nativeBlend?: StudioThumbnailNativeBlend): ReactElement {
  const transform = node.transform ?? undefined;
  switch (node.kind) {
    case "rect":
      return (
        <rect
          key={node.key}
          x={node.x}
          y={node.y}
          width={node.w}
          height={node.h}
          rx={node.rx || undefined}
          fill={node.fill ?? "none"}
          fillOpacity={node.fillOpacity !== 1 ? node.fillOpacity : undefined}
          stroke={node.stroke ?? undefined}
          strokeWidth={node.stroke ? node.strokeWidth : undefined}
          strokeDasharray={node.dash?.join(" ") ?? (node.dashed ? "10 5" : undefined)}
          transform={transform}
          opacity={node.opacity}
        />
      );
    case "ellipse":
      return (
        <ellipse
          data-element-id={node.key}
          key={node.key}
          cx={node.cx}
          cy={node.cy}
          rx={node.rx}
          ry={node.ry}
          fill={node.fill ?? "none"}
          stroke={node.stroke ?? undefined}
          strokeWidth={node.stroke ? node.strokeWidth : undefined}
          transform={transform}
          opacity={node.opacity}
        />
      );
    case "polygon":
      return (
        <polygon
          key={node.key}
          points={node.points}
          fill={node.fill ?? "none"}
          stroke={node.stroke ?? undefined}
          strokeWidth={node.stroke ? node.strokeWidth : undefined}
          strokeLinejoin="round"
          transform={transform}
          opacity={node.opacity}
        />
      );
    case "polyline":
      return (
        <polyline
          data-element-id={node.key}
          key={node.key}
          points={node.points}
          fill="none"
          stroke={node.stroke}
          strokeWidth={node.strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          transform={transform}
          opacity={node.opacity}
        />
      );
    case "path":
      return (
        <path
          data-element-id={node.key}
          key={node.key}
          d={node.d}
          fill={node.fill ?? "none"}
          fillRule={node.fillRule}
          stroke={node.stroke ?? undefined}
          strokeWidth={node.stroke ? node.strokeWidth : undefined}
          strokeDasharray={node.dash?.join(" ") ?? (node.dashed ? "8 5" : undefined)}
          strokeLinejoin="round"
          transform={transform}
          opacity={node.opacity}
        />
      );
    case "image":
      return <StudioThumbImage key={node.key} node={node} pixelScale={pixelScale} nativeBlend={nativeBlend} />;
    case "text":
      return (
        <text
          key={node.key}
          x={node.x}
          y={node.y}
          textAnchor={node.anchor}
          fontSize={node.fontSize}
          fontFamily={node.font}
          fontWeight={node.bold ? 700 : 400}
          fill={node.fill}
          stroke={node.stroke ?? undefined}
          strokeWidth={node.stroke ? node.strokeWidth : undefined}
          style={node.stroke ? { paintOrder: "stroke" } : undefined}
          transform={transform}
          opacity={node.opacity}
        >
          {node.lines.map((line, i) => (
            // 줄 순서 고정 배열(재정렬 없음)이라 index key 안전.
            <tspan key={i} x={node.x} dy={i === 0 ? 0 : node.lineStep}>
              {line}
            </tspan>
          ))}
        </text>
      );
  }
}

function ThumbGradientDef({ id, gradient: { stops, line, circle } }: { readonly id: string; readonly gradient: ThumbGradient }): ReactElement {
  const colors = stops.map(({ offset, color }) => <stop key={`${offset}-${color}`} offset={offset} stopColor={color} />);
  return line
    ? <linearGradient id={id} gradientUnits="userSpaceOnUse" {...line}>{colors}</linearGradient>
    : <radialGradient id={id} gradientUnits="userSpaceOnUse" {...circle}>{colors}</radialGradient>;
}

function useStudioThumbnailPresentationWindow(): {
  readonly nearViewport: boolean;
  readonly rootRef: RefObject<HTMLDivElement | null>;
} {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [nearViewport, setNearViewport] = useState(
    () => typeof globalThis.IntersectionObserver !== "function",
  );
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof globalThis.IntersectionObserver !== "function") {
      return;
    }
    const observer = new globalThis.IntersectionObserver((entries) => {
      setNearViewport(entries.some((entry) => entry.isIntersecting));
    }, { rootMargin: "320px 0px" });
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  return { nearViewport, rootRef };
}

/**
 * 페이지 실내용 미니 썸네일 — 요소들을 축소 SVG 프록시로 렌더한다.
 * page 객체 동일성이 유지되면 React Compiler 메모이제이션으로 재렌더를 건너뛴다
 * (StudioPage 의 commit 계열은 변경된 페이지만 새 객체로 만든다).
 */
export function StudioPageThumbnail({
  page,
  className,
  localImagesOnly = false,
}: {
  page: ThumbPageLike;
  localImagesOnly?: boolean;
  className?: string;
}): ReactElement {
  const { nearViewport, rootRef } = useStudioThumbnailPresentationWindow();
  const { tree, clips, skipped } = buildThumbNodes(page, { fontEpoch: useStudioFontEpoch(nearViewport) });
  const nativeBlends = studioThumbnailNativeBlends(page.elements);
  const grade = normalizePageGrade(page.grade as Partial<PageGrade> | undefined);
  const gradeFilter = pageGradeToCssFilter(grade);
  const hasGrade = !isDefaultPageGrade(grade);
  const canvasH = page.canvasH > 0 ? page.canvasH : 1080;
  const pixelScale = useStudioThumbnailPixelScale(rootRef, studioPageCanvasWidth(page), canvasH);
  const hasGradient = Array.isArray(page.bgGrad) && page.bgGrad.length >= 2;
  // 같은 페이지가 한 화면에 여러 번 나온다. url(#…)이 다른 그림의 것을 가리키지 않게 그림마다 다른 이름을 쓰고, 괄호 같은 특수문자는 뺀다.
  const scope = `studio-page-thumb-${page.id}-${useId()}`.replace(/[^\w-]/gu, "");
  const gradientId = `${scope}-grad`;
  const clipIds = new Map(clips.map(({ frameId }, index) => [frameId, `${scope}-clip-${index}`]));
  const drawNode = (node: ThumbNode): ReactElement | null => {
    if (node.kind === "image" && (!nearViewport || (localImagesOnly && !/^(?:data:image\/|blob:|studio-opfs-cas:|procedural-svg:)/u.test(node.src)))) return null;
    const nativeBlend = nativeBlends.get(node.key);
    // 묶음으로 감싸면 그 안에서만 섞인다. 아래 그림과 섞을 그림은 감싸지 않는다.
    const { clip, shadow, gradient } = node;
    if (nativeBlend || (!clip && !shadow && !gradient)) return renderThumbNode(node, pixelScale, nativeBlend);
    const name = node.key.replace(/[^\w-]/gu, "_");
    const [fillId, shadowId] = [`${scope}-fill-${name}`, `${scope}-shadow-${name}`];
    return (
      <g key={node.key} clipPath={clip && `url(#${clipIds.get(clip.frameId)})`} filter={shadow && `url(#${shadowId})`}>
        {gradient ? <ThumbGradientDef id={fillId} gradient={gradient} /> : null}
        {shadow ? (
          <filter id={shadowId} {...THUMB_SHADOW_REGION}>
            {/* 캔버스의 번짐은 표준편차의 두 배다. */}
            <feDropShadow dx={shadow.offsetX} dy={shadow.offsetY} stdDeviation={shadow.blur / 2} floodColor={shadow.color} floodOpacity={shadow.opacity} />
          </filter>
        ) : null}
        {renderThumbNode(gradient ? { ...node, fill: `url(#${fillId})` } as ThumbNode : node, pixelScale)}
      </g>
    );
  };
  const canvasW = studioPageCanvasWidth(page);
  const drawTree = (items: ThumbTree): (ReactElement | null)[] => items.map((item) => {
    if (item.kind !== "sheet") return drawNode(item);
    const id = `${scope}-${item.key}`;
    return (
      <Fragment key={item.key}>
        <mask id={id} maskUnits="userSpaceOnUse" x={0} y={0} width={canvasW} height={canvasH}>
          <rect width={canvasW} height={canvasH} fill={THUMB_MASK_KEEP} />
          {thumbMaskStrokes(item).map(drawNode)}
        </mask>
        <g mask={`url(#${id})`}>{drawTree(item.children)}</g>
      </Fragment>
    );
  });

  return (
    <div
      ref={rootRef}
      className={cn("relative h-24 overflow-hidden rounded border border-line/60 bg-raised/40", className)}
    >
      <svg
        viewBox={`0 0 ${studioPageCanvasWidth(page)} ${canvasH}`}
        preserveAspectRatio="xMidYMid meet"
        className="h-full w-full"
        aria-hidden="true"
        focusable="false"
        style={nativeBlends.size > 0 || (hasGrade && gradeFilter) ? { filter: hasGrade && gradeFilter ? gradeFilter : undefined, isolation: nativeBlends.size > 0 ? "isolate" : undefined } : undefined}
      >
        {hasGradient || clips.length > 0 ? (
          <defs>
            {hasGradient ? (
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={page.bgGrad?.[0]} />
                <stop offset="1" stopColor={page.bgGrad?.[1]} />
              </linearGradient>
            ) : null}
            {clips.map(({ frameId, d }) => <clipPath key={frameId} id={clipIds.get(frameId)}><path d={d} /></clipPath>)}
          </defs>
        ) : null}
        <rect x={0} y={0} width={canvasW} height={canvasH} fill={hasGradient ? `url(#${gradientId})` : page.bg} />
        {drawTree(tree)}
      </svg>
      {hasGrade && grade.vignette > 0 ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ background: vignetteCss(grade.vignette) }}
        />
      ) : null}
      {skipped > 0 ? (
        <span
          className="absolute bottom-0.5 right-1 rounded bg-scrim/55 px-1 text-xs font-semibold leading-3 text-on-scrim"
          title={`요소 ${skipped}개는 경량 미리보기에서 생략됨`}
        >
          +{skipped}
        </span>
      ) : null}
    </div>
  );
}
