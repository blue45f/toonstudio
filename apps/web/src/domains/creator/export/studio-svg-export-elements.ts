import { hasActiveImageFilters } from "../render/studio-konva-filter-fields";
import { explicitStudioFrameClipTarget } from "@toonstudio/studio-project-model/frame-clip";
import {
  planStudioFocusLineSegments,
  planStudioSpeedLineSegments,
  STUDIO_FOCUS_LINE_DEFAULTS,
  STUDIO_SPEED_LINE_DEFAULTS,
  type StudioLineSegment,
} from "../render/studio-radial-line-geometry";
import { placedBox } from "../workspace/placed-box";

import { addSkip, shadowFilterDef } from "./studio-svg-export-defs";
import {
  att,
  escapeXml,
  fmt,
  nodeTransform,
  pointsAttr,
} from "./studio-svg-export-geometry";
import { nextId } from "./studio-svg-export-png";
import { textBlockMarkup } from "./studio-svg-text-block";

import type {
  ExportCtx,
  SvgExportEl,
  SvgExportSkipLabel,
  SvgExportTheme,
  SvgFocusLinesElLike,
  SvgFrameElLike,
  SvgImageElLike,
  SvgSpeedLinesElLike,
  SvgStickerElLike,
} from "./studio-svg-export-types";

/** 프레임(패널) 테마 파라미터 — StudioPage FramePanel 분기 포트. */
export function frameThemeParams(el: SvgFrameElLike, theme: SvgExportTheme) {
  let stroke = el.stroke ?? "#16100c";
  let strokeW = el.strokeWidth ?? 3;
  let radius = 4;
  let shadow: { color: string; blur: number; offsetX: number; offsetY: number; opacity: number } | null = null;
  if (theme === "soft") {
    stroke = el.stroke ?? "#222222";
    strokeW = el.strokeWidth ?? 1.8;
    radius = 0;
  } else if (theme === "vivid") {
    stroke = el.stroke ?? "#3a3a3a";
    strokeW = el.strokeWidth ?? 1.2;
    radius = 6;
    shadow = { color: "black", blur: 5, offsetX: 1, offsetY: 2, opacity: 0.08 };
  }
  return { stroke, strokeW, radius, shadow };
}

export function serializeFrame(ctx: ExportCtx, el: SvgFrameElLike): string {
  const { stroke, strokeW, radius, shadow } = frameThemeParams(el, ctx.theme);
  const poly = el.points && el.points.length >= 6 ? el.points : null;
  const clipId = nextId(ctx, "sc");
  ctx.defs.push(
    `<clipPath id="${clipId}">${
      poly ? `<polygon points="${pointsAttr(poly)}"/>` : `<rect width="${fmt(el.width)}" height="${fmt(el.height)}"/>`
    }</clipPath>`
  );

  const parts: string[] = [];
  // 배경 채움(폴리곤이면 폴리곤 그대로).
  const bgFill = el.bgColor ?? "#ffffff";
  parts.push(
    poly
      ? `<polygon points="${pointsAttr(poly)}" fill="${escapeXml(bgFill)}"/>`
      : `<rect width="${fmt(el.width)}" height="${fmt(el.height)}" fill="${escapeXml(bgFill)}"/>`
  );
  // 배경 이미지 — cover-fit 은 preserveAspectRatio slice 로 동일 재현.
  if (el.bg) {
    if (!el.bg.startsWith("data:")) {
      addSkip(ctx, el, "approximated", "프레임 배경 이미지가 외부 주소라 SVG에 데이터로 담기지 않았어요.");
    }
    parts.push(
      `<image href="${escapeXml(el.bg)}" width="${fmt(el.width)}" height="${fmt(el.height)}" preserveAspectRatio="xMidYMid slice"/>`
    );
  }
  // 테두리 — 캔버스와 동일하게 클립 안쪽에서 절반 인셋으로 그린다.
  if (strokeW > 0) {
    const dashAttr = el.dashStyle === "dashed" ? att("stroke-dasharray", "10 5") : "";
    const filterAttr = shadow ? att("filter", shadowFilterDef(ctx, shadow)) : "";
    if (poly) {
      parts.push(
        `<polygon points="${pointsAttr(poly)}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${fmt(strokeW)}"${dashAttr}${filterAttr}/>`
      );
    } else {
      const inset = strokeW / 2;
      parts.push(
        `<rect x="${fmt(inset)}" y="${fmt(inset)}" width="${fmt(Math.max(0, el.width - strokeW))}" height="${fmt(Math.max(0, el.height - strokeW))}"${Math.max(0, radius - inset) > 0 ? att("rx", Math.max(0, radius - inset)) : ""} fill="none" stroke="${escapeXml(stroke)}" stroke-width="${fmt(strokeW)}"${dashAttr}${filterAttr}/>`
      );
    }
  }
  const transform = nodeTransform(el.x, el.y);
  return `<g${transform ? att("transform", transform) : ""} clip-path="url(#${clipId})">${parts.join("")}</g>`;
}

/** 지우개 마스크 뒤 배경 레이어에 보존할 불투명 패널 용지 바탕 마크업을 직렬화한다. */
export function serializeFramePaperBackdrop(el: SvgFrameElLike): string {
  const poly = el.points && el.points.length >= 6 ? el.points : null;
  const bgFill = el.bgColor ?? "#ffffff";
  const transform = nodeTransform(el.x, el.y);
  const shape = poly
    ? `<polygon points="${pointsAttr(poly)}" fill="${escapeXml(bgFill)}"/>`
    : `<rect width="${fmt(el.width)}" height="${fmt(el.height)}" fill="${escapeXml(bgFill)}"/>`;
  return transform ? `<g${att("transform", transform)}>${shape}</g>` : shape;
}

export function serializeImage(ctx: ExportCtx, el: SvgImageElLike): string {
  if (!el.src.startsWith("data:")) {
    addSkip(ctx, el, "approximated", "이미지가 외부 주소라 SVG에 데이터로 담기지 않았어요(오프라인에서 안 보일 수 있음).");
  }
  if (hasActiveImageFilters(el)) {
    addSkip(ctx, el, "approximated", "픽셀 필터·색보정은 SVG에 적용되지 않아 원본 이미지로 표시돼요.");
  }
  const transform = nodeTransform(el.x, el.y, el.rotation, el);
  const opacity = el.opacity ?? 1;
  const attrs: string[] = [];
  // 둥근 모서리 — 로컬 좌표 둥근 사각형 클립.
  if ((el.cornerRadius ?? 0) > 0) {
    const clipId = nextId(ctx, "sc");
    const rx = Math.min(el.cornerRadius ?? 0, Math.min(el.width, el.height) / 2);
    ctx.defs.push(`<clipPath id="${clipId}"><rect width="${fmt(el.width)}" height="${fmt(el.height)}" rx="${fmt(rx)}"/></clipPath>`);
    attrs.push(` clip-path="url(#${clipId})"`);
  }
  // 좌우/상하 반전 — 캔버스는 비트맵을 미리 뒤집는다. SVG 는 로컬 반전 변환으로 동일 결과.
  let flip = "";
  if (el.flipped || el.flippedY) {
    const sx = el.flipped ? -1 : 1;
    const sy = el.flippedY ? -1 : 1;
    flip = ` transform="translate(${fmt(el.flipped ? el.width : 0)} ${fmt(el.flippedY ? el.height : 0)}) scale(${sx} ${sy})"`;
  }
  const image = `<image href="${escapeXml(el.src)}" width="${fmt(el.width)}" height="${fmt(el.height)}" preserveAspectRatio="none"${flip}/>`;
  const placed = `<g${transform ? att("transform", transform) : ""}${opacity !== 1 ? att("opacity", opacity) : ""}${attrs.join("")}>${image}</g>`;
  if (!el.shadowColor) return placed;
  // 캔버스는 이미지를 둥글리고 돌린 뒤에 그림자를 붙인다. 한 묶음에 함께 달면 SVG는 그림자까지 잘라 내고 그림자를 함께 돌린다.
  const filter = shadowFilterDef(ctx, {
    color: el.shadowColor, blur: el.shadowBlur ?? 0, offsetX: el.shadowOffsetX ?? 0, offsetY: el.shadowOffsetY ?? 0, opacity: el.shadowOpacity ?? 1,
  }, placedBox(el, { x: 0, y: 0, width: el.width, height: el.height }));
  return `<g${att("filter", filter)}>${placed}</g>`;
}

export function serializeSticker(ctx: ExportCtx, el: SvgStickerElLike): string {
  ctx.fonts.add("Arial");
  const transform = nodeTransform(el.x, el.y, el.rotation, el);
  const opacity = el.opacity ?? 1;
  const block = textBlockMarkup({
    text: el.text,
    x: 0,
    y: 0,
    boxWidth: 0,
    fontSize: el.fontSize,
    lineHeight: 1,
    letterSpacing: 0,
    align: "left",
    fontFamily: "Arial",
    fontStyle: "normal",
    fill: "black",
  });
  return `<g${transform ? att("transform", transform) : ""}${opacity !== 1 ? att("opacity", opacity) : ""}>${block}</g>`;
}

/** 요소-로컬 세그먼트 + 노드 변환 → 집중선/속도선 `<g><path/></g>` 직렬화(두 종류 공통). */
export function serializeLineSegments(
  el: SvgFocusLinesElLike | SvgSpeedLinesElLike,
  segments: readonly StudioLineSegment[],
  fallbackStroke: string,
  fallbackStrokeWidth: number,
): string {
  const segs = segments.map(
    (s) => `M ${fmt(s.x1)} ${fmt(s.y1)} L ${fmt(s.x2)} ${fmt(s.y2)}`,
  );
  const transform = nodeTransform(el.x, el.y, el.rotation ?? 0);
  const opacity = el.opacity ?? 1;
  return `<g${transform ? att("transform", transform) : ""}${opacity !== 1 ? att("opacity", opacity) : ""}><path d="${segs.join(" ")}" fill="none" stroke="${escapeXml(el.stroke ?? fallbackStroke)}" stroke-width="${fmt(el.strokeWidth ?? fallbackStrokeWidth)}"/></g>`;
}

export function serializeFocusLines(el: SvgFocusLinesElLike): string {
  return serializeLineSegments(
    el,
    planStudioFocusLineSegments(el),
    STUDIO_FOCUS_LINE_DEFAULTS.stroke,
    STUDIO_FOCUS_LINE_DEFAULTS.strokeWidth,
  );
}

export function serializeSpeedLines(el: SvgSpeedLinesElLike): string {
  return serializeLineSegments(
    el,
    planStudioSpeedLineSegments(el),
    STUDIO_SPEED_LINE_DEFAULTS.stroke,
    STUDIO_SPEED_LINE_DEFAULTS.strokeWidth,
  );
}

// ---------------------------------------------------------------------------
// 패널 클리핑·혼합 모드 래핑 — StudioPage wrapClip 규약 포트
// ---------------------------------------------------------------------------

/** 요소 대략 bbox(StudioPage elBounds 포트) — 패널 소속 판정용. */
export function elBounds(el: SvgExportEl): { x: number; y: number; w: number; h: number } {
  if (el.type === "draw") {
    let minX = el.points[0] ?? 0;
    let minY = el.points[1] ?? 0;
    let maxX = minX;
    let maxY = minY;
    for (let i = 2; i + 1 < el.points.length; i += 2) {
      const x = el.points[i];
      const y = el.points[i + 1];
      if (x < minX) minX = x;
      else if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      else if (y > maxY) maxY = y;
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  if (el.type === "text") return { x: el.x, y: el.y, w: el.width, h: el.fontSize * 1.4 };
  if (el.type === "sticker") return { x: el.x, y: el.y, w: el.fontSize, h: el.fontSize };
  return { x: el.x, y: el.y, w: el.width, h: el.height };
}

/** 요소가 들어가야 할 패널(StudioPage containingPanel 포트) — 없으면 null. */
export function containingPanel(el: SvgExportEl, all: readonly SvgExportEl[]): SvgFrameElLike | null {
  if (el.type === "frame") return null;
  if (el.frameClipId !== undefined) {
    const explicit = explicitStudioFrameClipTarget(el.frameClipId, all.filter((value): value is SvgFrameElLike => value.type === "frame"));
    if (!explicit) throw new Error("원고에 연결된 컷을 찾을 수 없어요. 컷 연결을 확인한 뒤 내보내세요.");
    return explicit;
  }
  const b = elBounds(el);
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  let best: SvgFrameElLike | null = null;
  let bestArea = Infinity;
  for (const f of all) {
    if (f.type !== "frame" || f.hidden) continue;
    if (cx < f.x || cx > f.x + f.width || cy < f.y || cy > f.y + f.height) continue;
    if (b.w > f.width * 1.4 || b.h > f.height * 1.4) continue;
    const area = f.width * f.height;
    if (area < bestArea) {
      bestArea = area;
      best = f;
    }
  }
  return best;
}

// CSS mix-blend-mode 로 그대로 표현 가능한 합성 모드(레이어 인스펙터 선택지 전부 포함, lighter 는 아래 함수가 옮김).
export const CSS_BLEND_MODES = new Set([
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "color-dodge",
  "color-burn",
  "hard-light",
  "soft-light",
  "difference",
  "exclusion",
  "hue",
  "saturation",
  "color",
  "luminosity",
]);

/**
 * 요소 합성 값 → CSS mix-blend-mode. `lighter`(더하기(발광), Canvas `lighter`)는 CSS Compositing Level 2 의
 * `plus-lighter` 로 옮긴다. CSS 로 표현할 수 없는 값은 null.
 */
export function studioSvgCssBlendMode(blend: string): string | null {
  if (blend === "lighter") return "plus-lighter";
  return CSS_BLEND_MODES.has(blend) ? blend : null;
}

/** CSS 에 없는 합성 모드와 대신 쓸 모드. 바탕과 색이 고르게 퍼져 있을 때 결과의 평균 차이가 가장 작은 것이다. 나누기는 가까운 것이 없다. */
const NEAREST_CSS_BLEND_MODES: ReadonlyMap<string, string> = new Map([
  ["linear-dodge", "plus-lighter"],
  ["linear-burn", "multiply"],
  ["vivid-light", "hard-light"],
  ["linear-light", "hard-light"],
  ["pin-light", "hard-light"],
  ["hard-mix", "hard-light"],
  ["darker-color", "darken"],
  ["lighter-color", "lighten"],
  ["subtract", "difference"],
]);

export interface StudioSvgBlend {
  readonly css: string | null;
  readonly notice: SvgExportSkipLabel | null;
  /** 색은 버리고 모양만 흰색으로 얹는지. 반전이 그렇다. */
  readonly whitens?: true;
}

/** 다른 모드로 바꿔 옮겨서 색이 화면과 조금 다를 수 있다는 알림. */
export const studioSvgApproximatedBlend = (blend: string): SvgExportSkipLabel => ({ code: "blendModeApproximated", params: { blend } });

/** 요소나 합성 폴더에 걸 CSS 합성 모드와, 그대로 옮기지 못했으면 알릴 말. 보통 합성이면 둘 다 null 이다. */
export function studioSvgBlend(blend: string | undefined): StudioSvgBlend {
  if (!blend || blend === "source-over" || blend === "normal") return { css: null, notice: null };
  // CSS 에 반전은 없지만, 흰색을 차이로 얹으면 아래에 보이는 색이 그대로 뒤집힌다.
  if (blend === "invert") return { css: "difference", notice: null, whitens: true };
  const exact = studioSvgCssBlendMode(blend);
  if (exact) return { css: exact, notice: null };
  const css = NEAREST_CSS_BLEND_MODES.get(blend) ?? null;
  return { css, notice: css ? studioSvgApproximatedBlend(blend) : { code: "blendModeUnsupported", params: { blend } } };
}
