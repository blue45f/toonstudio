import type { DrawEl, El } from "../../studio-element-model";
import type { StudioImageTraceResult } from "../../studio-image-trace";
import { readCreativeReference } from "./creative-input";

export const CREATIVE_LINEART_LIMITS = Object.freeze({ pieces: 512, points: 65_536, svgCharacters: 2_000_000 });
export interface CreativeLineartTrace {
  readonly elements: readonly DrawEl[];
  readonly svg: string;
  readonly width: number;
  readonly height: number;
  readonly sampledWidth: number;
  readonly sampledHeight: number;
}

/** 기존 트레이싱 엔진의 출력도 문서 명령에 넘기기 전에 유한 geometry와 전체 예산을 확인한다. */
export function validateCreativeLineartTrace(result: StudioImageTraceResult, width: number, height: number): CreativeLineartTrace {
  if (![width, height].every((n) => Number.isSafeInteger(n) && n > 0 && n <= 8192)
    || !result.elements.length || result.elements.length > CREATIVE_LINEART_LIMITS.pieces
    || !result.svg.includes("<path") || result.svg.length > CREATIVE_LINEART_LIMITS.svgCharacters
    || /<(?:image|script|foreignObject)\b|(?:href|\bon\w+)\s*=|data:/iu.test(result.svg)) {
    throw new Error("편집 가능한 선화 결과의 크기 또는 형식을 확인하지 못했어요.");
  }
  let points = 0;
  const elements = result.elements.map((element): DrawEl => {
    points += element.points.length / 2;
    if (element.type !== "draw" || element.kind !== "freehand" || element.points.length < 6
      || element.points.length % 2 !== 0 || points > CREATIVE_LINEART_LIMITS.points
      || element.points.some((n, i) => !Number.isFinite(n) || n < -1 || n > (i % 2 ? height : width) + 1)
      || !Number.isFinite(element.strokeWidth) || element.strokeWidth <= 0 || element.strokeWidth > 8192
      || !/^#[0-9a-f]{6}$/iu.test(element.stroke) || !element.fill || !/^#[0-9a-f]{6}$/iu.test(element.fill)
      || (element.opacity !== undefined && (!Number.isFinite(element.opacity) || element.opacity < 0 || element.opacity > 1))) {
      throw new Error("선화가 너무 복잡하거나 편집 가능한 점 정보를 확인하지 못했어요.");
    }
    // 렌더러가 지원하는 선화 필드만 전달한다. 원본 이미지나 별도 벡터 정본을 문서에 숨기지 않는다.
    return { id: element.id, type: "draw", kind: "freehand", mode: "pen", points: [...element.points],
      stroke: element.stroke, strokeWidth: element.strokeWidth, fill: element.fill,
      opacity: element.opacity ?? 1, sampleSpacing: 0.5 };
  });
  return { elements, svg: result.svg, width, height, sampledWidth: result.sampledWidth, sampledHeight: result.sampledHeight };
}

/** 네트워크 생성 없이 기존 Worker와 기본 선택 런타임의 단색 선화 프리셋을 실행한다. */
export async function traceCreativeLineart(blob: Blob, name: string, signal: AbortSignal): Promise<CreativeLineartTrace> {
  signal.throwIfAborted();
  const source = await readCreativeReference(new File([blob], name, { type: blob.type }), "source", signal);
  if (source.kind !== "image" || !source.width || !source.height) throw new Error("PNG·JPEG·WebP 이미지가 필요해요.");
  signal.throwIfAborted();
  const { traceStudioRasterImageViaWorker } = await import("../../workspace/image-trace-browser");
  signal.throwIfAborted();
  const image: Extract<El, { type: "image" }> = { id: source.id, type: "image", src: source.dataUrl, x: 0, y: 0,
    width: source.width, height: source.height, rotation: 0, opacity: 1, name: name.slice(0, 160) };
  const result = await traceStudioRasterImageViaWorker(source.dataUrl, image, "lineart", { signal,
    geometryBudget: { maxContours: CREATIVE_LINEART_LIMITS.pieces, maxPoints: CREATIVE_LINEART_LIMITS.points } });
  signal.throwIfAborted();
  return validateCreativeLineartTrace(result, source.width, source.height);
}

/** 페이지 중앙에 맞추되 확대하지 않는다. 원본과 보관한 트레이싱 좌표는 변경하지 않는다. */
export function placeCreativeLineart(trace: CreativeLineartTrace, id: string, name: string, width: number, height: number): DrawEl[] {
  if (![width, height].every((n) => Number.isFinite(n) && n > 0)) throw new Error("추가할 페이지의 크기를 확인해 주세요.");
  const scale = Math.min(1, width * 0.8 / trace.width, height * 0.8 / trace.height);
  const x = (width - trace.width * scale) / 2; const y = (height - trace.height * scale) / 2;
  return trace.elements.map((element, index) => ({ ...element, id: `creative-lineart-${id}-${index}`,
    name: `${name.slice(0, 120)} · 선화 ${index + 1}`, strokeWidth: element.strokeWidth * scale,
    points: element.points.map((point, coordinate) => point * scale + (coordinate % 2 ? y : x)) }));
}
