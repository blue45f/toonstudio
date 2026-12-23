import { studioBrushTipAlphaMapAt } from "../brush/studio-brush-deferred-alpha-map";
import { STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION } from "../brush/studio-brush-soft-falloff-stamp";

import {
  escapeXml,
  fmtCoverageNumber,
  fmtDabOpacity,
} from "./studio-svg-export-geometry";
import {
  svgAlphaMapTextureAsset,
  svgSoftFalloffTextureAsset,
} from "./studio-svg-export-png";
import { serializeStudioTexturedStroke } from "./studio-svg-export-textured-stroke";
import { StudioSvgMarkupChunks } from "./studio-svg-markup-chunks";
import {
  STUDIO_SVG_R8_STREAMING_RGBA_BYTE_BUDGET,
  visitStudioSvgR8StreamingCoverage,
  type StudioSvgR8DabVariation,
  type StudioSvgR8StreamingCoverageMark,
} from "./studio-svg-r8-streaming-export";

import type { NormalizedStudioBrushDynamicsSettings } from "../brush/studio-brush-dynamics";
import type { StudioBrushTipAlphaMap } from "../brush/studio-brush-tip-stamp";
import type { StudioDynamicBrushMaterialIdentity } from "../brush/studio-dry-media-dynamic-bridge";
import type { StudioDynamicBrushCoverageMark } from "../studio-dynamic-brush-coverage-renderer";
import type { ExportCtx } from "./studio-svg-export-types";

/**
 * 도장끼리 나눠 쓰는 질감을 한 쪽에 싣는 한도(글자 4Mi개, 약 4MB). 굵은 분필 한 획이 13MB라서, 한도가 없으면 두 획만으로
 * SVG를 거치는 채우기·페이지 필터·픽셀 선택이 멈춘다.
 */
const SHARED_TEXTURE_UTF16_BYTE_LIMIT = 8 * 1_024 * 1_024;
/** 질감 PNG는 압축하지 않은 RGBA라 텍셀마다 4바이트고, base64 글자는 2바이트로 센다. */
const UTF16_BYTES_PER_TEXEL = 4 * (4 / 3) * 2;

/** 이 칸 수까지는 도장의 크기와 상관없이 한 그림을 나눠 쓴다. */
const ALWAYS_SHARED_SIDE = 128;

/**
 * 도장이 읽을 촉 그림. 큰 촉으로 작게 찍은 도장에 256칸을 그대로 실으면 파일이 커지고, SVG를 그리는 쪽이 칸을 건너뛰어 무늬가
 * 거칠어진다. 문서 1px에 두 칸이 남는 만큼만 줄인다.
 */
function svgStampAlphaMap(alphaMap: StudioBrushTipAlphaMap, radiusX: number, radiusY: number): StudioBrushTipAlphaMap {
  if (alphaMap.size <= ALWAYS_SHARED_SIDE || alphaMap.deferred || alphaMap.revision === undefined) return alphaMap;
  let size = alphaMap.size;
  while (Math.ceil(size / 2) >= Math.max(32, 4 * Math.max(radiusX, radiusY))) size = Math.ceil(size / 2);
  return studioBrushTipAlphaMapAt(alphaMap, size);
}

function svgMaterialAttributes(materialIdentity: StudioDynamicBrushMaterialIdentity | undefined): string {
  if (!materialIdentity) return "";
  return (materialIdentity.dryMediaPresetId === "pastel" ? ` data-brush-carrier="soft-pigment-fiber"` : "")
    + ` data-brush-material="${escapeXml(materialIdentity.brushId)}"`;
}

export function serializeStudioDynamicCoverageMark(
  ctx: ExportCtx,
  mark: StudioDynamicBrushCoverageMark | StudioSvgR8StreamingCoverageMark,
  strokeOpacity: number,
  boundedFlow: boolean,
  retainAlphaMapIdentity = true,
  materialIdentity?: StudioDynamicBrushMaterialIdentity,
): string | null {
  const opacity = Math.min(
    1,
    Math.max(0, mark.alpha * (boundedFlow ? 1 : strokeOpacity)),
  );
  const angleDegrees = mark.angleRadians * 180 / Math.PI;
  const transform = `rotate(${fmtCoverageNumber(angleDegrees)} ${fmtCoverageNumber(mark.x)} ${fmtCoverageNumber(mark.y)})`;
  const materialAttributes = svgMaterialAttributes(materialIdentity);

  if (
    "ribbon" in mark
    && (
      mark.ribbon?.kind === "flat-nib-ribbon-polygon"
      || mark.ribbon?.kind === "paint-roller-ribbon-polygon"
      || mark.ribbon?.kind === "dry-media-union-ribbon-polygon"
      || mark.ribbon?.kind === "professional-shelf-ribbon-polygon"
      || mark.ribbon?.kind === "competitor-specialty-ribbon-polygon"
    )
  ) {
    if (
      mark.ribbon.kind === "competitor-specialty-ribbon-polygon"
      && mark.ribbon.contourStyles
    ) {
      let contours = "";
      let contourIndex = 0;
      while (contourIndex < mark.ribbon.polygons.length) {
        const style = mark.ribbon.contourStyles[contourIndex];
        if (!style) return null;
        let contourPath = "";
        do {
          const points = mark.ribbon.polygons[contourIndex]!;
          const [firstX, firstY, ...remaining] = points;
          if (firstX === undefined || firstY === undefined) return null;
          contourPath +=
            `M${fmtCoverageNumber(firstX)} ${fmtCoverageNumber(firstY)}`;
          for (let index = 0; index < remaining.length; index += 2) {
            const x = remaining[index];
            const y = remaining[index + 1];
            if (x === undefined || y === undefined) return null;
            contourPath += `L${fmtCoverageNumber(x)} ${fmtCoverageNumber(y)}`;
          }
          contourPath += "Z";
          contourIndex += 1;
        } while (
          contourIndex < mark.ribbon.polygons.length
          && mark.ribbon.contourStyles[contourIndex]?.role === style.role
          && mark.ribbon.contourStyles[contourIndex]?.color === style.color
          && mark.ribbon.contourStyles[contourIndex]?.alphaMultiplier
            === style.alphaMultiplier
        );
        contours += (
          `<path data-brush-contour-role="${escapeXml(style.role)}"`
          + ` d="${contourPath}" fill="${escapeXml(style.color)}"`
          + ` opacity="${fmtDabOpacity(Math.min(
            1,
            Math.max(0, opacity * style.alphaMultiplier),
          ))}"/>`
        );
      }
      return (
        `<g data-brush-coverage="competitor-specialty-ribbon"${materialAttributes}`
        + ` data-brush-material-profile="${escapeXml(mark.ribbon.semanticProfile)}">`
        + `${contours}</g>`
      );
    }
    let path = "";
    for (const points of mark.ribbon.polygons) {
      const [firstX, firstY, ...remaining] = points;
      if (firstX === undefined || firstY === undefined) return null;
      path += `M${fmtCoverageNumber(firstX)} ${fmtCoverageNumber(firstY)}`;
      for (let index = 0; index < remaining.length; index += 2) {
        const x = remaining[index];
        const y = remaining[index + 1];
        if (x === undefined || y === undefined) return null;
        path += `L${fmtCoverageNumber(x)} ${fmtCoverageNumber(y)}`;
      }
      path += "Z";
    }
    return (
      `<path data-brush-coverage="${
        mark.ribbon.kind === "paint-roller-ribbon-polygon"
          ? "paint-roller-ribbon"
          : mark.ribbon.kind === "dry-media-union-ribbon-polygon"
            ? "dry-media-union-ribbon"
            : mark.ribbon.kind === "professional-shelf-ribbon-polygon"
              ? "professional-shelf-ribbon"
              : mark.ribbon.kind === "competitor-specialty-ribbon-polygon"
                ? "competitor-specialty-ribbon"
              : "flat-nib-ribbon"
      }"${materialAttributes}${
        mark.ribbon.kind === "professional-shelf-ribbon-polygon"
        || mark.ribbon.kind === "competitor-specialty-ribbon-polygon"
          ? ` data-brush-material-profile="${escapeXml(mark.ribbon.semanticProfile)}"`
          : ""
      } d="${path}"`
      + ` fill="${escapeXml(mark.color)}" opacity="${fmtDabOpacity(opacity)}"/>`
    );
  }

  // 집계는 그림을 쓰지 않는다. 도장마다 질감 PNG를 만들면 굵은 획 몇 개로 몇 초가 걸리고 용량 한도를 넘는다.
  if (mark.texture?.kind === "alpha-map" && !ctx.census) {
    const asset = svgAlphaMapTextureAsset(
      ctx,
      svgStampAlphaMap(mark.texture.alphaMap, mark.radiusX, mark.radiusY),
      retainAlphaMapIdentity,
    );
    if (!asset) return null;
    return (
      `<use data-brush-coverage="alpha-map"${materialAttributes} href="#${asset.symbolId}"`
        + ` x="${fmtCoverageNumber(mark.x - mark.radiusX)}"`
        + ` y="${fmtCoverageNumber(mark.y - mark.radiusY)}"`
        + ` width="${fmtCoverageNumber(mark.radiusX * 2)}"`
        + ` height="${fmtCoverageNumber(mark.radiusY * 2)}"`
        + ` preserveAspectRatio="none" color="${escapeXml(mark.color)}"`
        + ` opacity="${fmtDabOpacity(opacity)}" transform="${transform}"/>`
    );
  }

  if ("falloff" in mark && mark.falloff?.kind === "analytic-radial") {
    const asset = svgSoftFalloffTextureAsset(
      ctx,
      mark.falloff.exponent,
      mark.falloff.tone,
    );
    if (!asset) return null;
    const overscan = asset.size / STUDIO_BRUSH_SOFT_FALLOFF_STAMP_RESOLUTION;
    const radiusX = mark.radiusX * overscan;
    const radiusY = mark.radiusY * overscan;
    // 톤은 마크 단위로 왕복 직렬화한다 — 핀 스트로크의 문서는 어떤 램프로 스커트를 쌓았는지
    // 자체 기술하고, 톤 없는 레거시 마크는 오늘의 마크업과 바이트 단위로 같아야 한다.
    const toneAttribute = mark.falloff.tone === undefined
      ? ""
      : ` data-brush-falloff-tone="${escapeXml(mark.falloff.tone)}"`;
    return (
      `<use data-brush-coverage="analytic-radial"${toneAttribute}${materialAttributes} href="#${asset.symbolId}"`
        + ` x="${fmtCoverageNumber(mark.x - radiusX)}"`
        + ` y="${fmtCoverageNumber(mark.y - radiusY)}"`
        + ` width="${fmtCoverageNumber(radiusX * 2)}"`
        + ` height="${fmtCoverageNumber(radiusY * 2)}"`
        + ` preserveAspectRatio="none" color="${escapeXml(mark.color)}"`
        + ` opacity="${fmtDabOpacity(opacity)}" transform="${transform}"/>`
    );
  }

  // 솔리드 타원 커버리지도 리본·알파맵·해석적 falloff 분기와 같은 재질 주석을 남긴다 —
  // data-brush-material/data-brush-carrier는 내보낸 문서에서 질감 정체성을 추적하는
  // 시맨틱 메타데이터라 지오메트리가 가장 단순한 분기에서도 생략하지 않는다.
  // 위치 계약: 재질 속성은 ry 뒤에 둔다. Canvas↔SVG 교차 검증 파서는
  // `data-brush-coverage="ellipse" cx=…` 인접성을 전제하므로 지오메트리 앞에 끼워 넣지 않는다.
  return (
    `<ellipse data-brush-coverage="ellipse"`
      + ` cx="${fmtCoverageNumber(mark.x)}" cy="${fmtCoverageNumber(mark.y)}"`
      + ` rx="${fmtCoverageNumber(mark.radiusX)}" ry="${fmtCoverageNumber(mark.radiusY)}"`
      + `${materialAttributes}`
      + ` fill="${escapeXml(mark.color)}" opacity="${fmtDabOpacity(opacity)}"`
      + ` transform="${transform}"/>`
  );
}

/**
 * 이 획까지 도장별 질감으로 실으면 한 쪽에 싣는 그림이 한도를 넘는가. 도장마다 질감이 다른 획(`deferred`)은 나눠 쓸 것이
 * 없으므로 늘 그렇다. 새로 싣는 질감만 센다.
 */
function exceedsSharedTextures(ctx: ExportCtx, marks: readonly StudioDynamicBrushCoverageMark[]): boolean {
  const fresh = new Map<unknown, number>();
  let deferred = false;
  for (const { texture, radiusX, radiusY } of marks) {
    if (!texture) return false;
    const alphaMap = svgStampAlphaMap(texture.alphaMap, radiusX, radiusY);
    deferred ||= alphaMap.deferred === true;
    if (!ctx.brushTextureAssetsByAlphaMap.has(alphaMap)) fresh.set(alphaMap.revision ?? alphaMap, alphaMap.size ** 2);
  }
  let texels = 0;
  for (const count of fresh.values()) texels += count;
  return deferred || ctx.brushTextureSerializedUtf16Bytes + texels * UTF16_BYTES_PER_TEXEL > SHARED_TEXTURE_UTF16_BYTE_LIMIT;
}

export function serializeStudioDynamicCoverageMarks(
  ctx: ExportCtx,
  marks: readonly StudioDynamicBrushCoverageMark[],
  strokeOpacity: number,
  boundedFlow: boolean,
  materialIdentity: StudioDynamicBrushMaterialIdentity | undefined,
): string | null {
  if (marks.length === 0) return null;
  // 섞을 수 없는 색 표기면 null이다. 그런 획은 아래에서 도장마다 싣는다.
  const flattened = !ctx.census && exceedsSharedTextures(ctx, marks)
    ? serializeStudioTexturedStroke(ctx, marks, strokeOpacity, boundedFlow, svgMaterialAttributes(materialIdentity))
    : null;
  if (flattened) return flattened;
  const initialDefsLength = ctx.defs.length;
  const initialSequence = ctx.seq;
  const initialAssetKeys = new Set(ctx.brushTextureAssets.keys());
  const initialAlphaMapKeys = new Set(ctx.brushTextureAssetsByAlphaMap.keys());
  const initialSerializedUtf16Bytes = ctx.brushTextureSerializedUtf16Bytes;
  const rollbackAssets = (): null => {
    ctx.defs.length = initialDefsLength;
    ctx.seq = initialSequence;
    ctx.brushTextureSerializedUtf16Bytes = initialSerializedUtf16Bytes;
    for (const key of ctx.brushTextureAssets.keys()) {
      if (!initialAssetKeys.has(key)) ctx.brushTextureAssets.delete(key);
    }
    for (const key of ctx.brushTextureAssetsByAlphaMap.keys()) {
      if (!initialAlphaMapKeys.has(key)) {
        ctx.brushTextureAssetsByAlphaMap.delete(key);
      }
    }
    return null;
  };
  const markup = new StudioSvgMarkupChunks();
  try {
    for (const mark of marks) {
      const serialized = serializeStudioDynamicCoverageMark(
        ctx,
        mark,
        strokeOpacity,
        boundedFlow,
        true,
        materialIdentity,
      );
      if (serialized === null) return rollbackAssets();
      markup.append(serialized);
    }
  } catch (error) {
    // 예산 초과를 무질감 타원이나 누락된 획으로 바꾸지 않는다. 부분 자산을 돌려놓고
    // 전체 작업에 실패를 전달해야 원고와 다른 파일이 성공으로 다운로드되지 않는다.
    rollbackAssets();
    throw error;
  }

  return boundedFlow
    ? `<g opacity="${fmtDabOpacity(strokeOpacity)}">${markup.finish()}</g>`
    : `<g>${markup.finish()}</g>`;
}

/**
 * Encodes verified R8 paper one dab at a time. Unlike the retained Canvas plan, this path never
 * stores the per-dab Float32 alpha maps in `brushTextureAssetsByAlphaMap`; only the deterministic
 * PNG definition string and its tiny content-addressed cache record survive each callback.
 */
export function serializeStudioR8DynamicCoverageMarks(
  ctx: ExportCtx,
  input: Readonly<{
    dabVariations: readonly StudioSvgR8DabVariation[];
    dynamics: NormalizedStudioBrushDynamicsSettings;
    materialIdentity?: StudioDynamicBrushMaterialIdentity;
    dynamicSeed: number;
    stroke: string;
    markBudget: number;
  }>,
  strokeOpacity: number,
  boundedFlow: boolean,
): readonly string[] | null {
  const initialDefsLength = ctx.defs.length;
  const initialSequence = ctx.seq;
  const initialAssetKeys = new Set(ctx.brushTextureAssets.keys());
  const initialAlphaMapKeys = new Set(ctx.brushTextureAssetsByAlphaMap.keys());
  const initialR8EmbeddedRgbaBytes = ctx.r8EmbeddedRgbaBytes;
  const initialSerializedUtf16Bytes = ctx.brushTextureSerializedUtf16Bytes;
  const rollbackAssets = (): null => {
    ctx.defs.length = initialDefsLength;
    ctx.seq = initialSequence;
    ctx.r8EmbeddedRgbaBytes = initialR8EmbeddedRgbaBytes;
    ctx.brushTextureSerializedUtf16Bytes = initialSerializedUtf16Bytes;
    for (const key of ctx.brushTextureAssets.keys()) {
      if (!initialAssetKeys.has(key)) ctx.brushTextureAssets.delete(key);
    }
    for (const key of ctx.brushTextureAssetsByAlphaMap.keys()) {
      if (!initialAlphaMapKeys.has(key)) {
        ctx.brushTextureAssetsByAlphaMap.delete(key);
      }
    }
    return null;
  };
  const markupByVariation = input.dabVariations.map(() => new StudioSvgMarkupChunks());
  const remainingRgbaByteBudget =
    STUDIO_SVG_R8_STREAMING_RGBA_BYTE_BUDGET - initialR8EmbeddedRgbaBytes;
  if (remainingRgbaByteBudget <= 0) return rollbackAssets();
  let streamed: ReturnType<typeof visitStudioSvgR8StreamingCoverage>;
  try {
    streamed = visitStudioSvgR8StreamingCoverage(
      {
        ...input,
        rgbaByteBudget: remainingRgbaByteBudget,
      },
      (mark, variationIndex) => {
        const serialized = serializeStudioDynamicCoverageMark(
          ctx,
          mark,
          strokeOpacity,
          boundedFlow,
          false,
        );
        if (serialized === null) return false;
        markupByVariation[variationIndex]!.append(serialized);
        return true;
      },
    );
  } catch (error) {
    rollbackAssets();
    throw error;
  }
  if (!streamed.ok) return rollbackAssets();
  if (streamed.totalMarks === 0) return rollbackAssets();
  ctx.r8EmbeddedRgbaBytes =
    initialR8EmbeddedRgbaBytes + streamed.embeddedRgbaBytes;
  return markupByVariation.map((markup) => (
    boundedFlow
      ? `<g opacity="${fmtDabOpacity(strokeOpacity)}">${markup.finish()}</g>`
      : `<g>${markup.finish()}</g>`
  ));
}
