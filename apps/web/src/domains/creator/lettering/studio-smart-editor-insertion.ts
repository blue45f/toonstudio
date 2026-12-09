import {
  buildEdEditableCutSvgPath,
  buildEdSpeechBubbleExportSvg,
  generateEdProceduralSpeechBubbleSvgPath,
  mergeEdSpeechBubbles,
  type EdProceduralBubbleParams,
} from "./studio-smart-editor-magic-suite";

/** 기존 벡터 소재 삽입 명령이 원고와 히스토리에 함께 보관하는 입력이다. */
export interface StudioSmartEditorAsset {
  readonly svg: string;
  readonly width: number;
  readonly height: number;
  readonly label: string;
}

export type StudioSmartEditorInsert = (asset: StudioSmartEditorAsset) => boolean;

function assertBubbleDimensions(params: EdProceduralBubbleParams): void {
  const numbers = [params.width, params.height, params.numPoints, params.sharpness,
    params.radiusVariance, params.angleVariance, params.normalSpacing, params.innerRatio,
    params.normalLength, params.lengthVariance, params.taperWidth, params.numCurves,
    params.convexity, params.exponent, params.tailThickness, ...params.tailTipOffset];
  if (numbers.some((value) => !Number.isFinite(value) || Math.abs(value) > 8192)
    || params.width < 24 || params.height < 24 || params.width > 4096 || params.height > 4096) {
    throw new Error("말풍선 크기와 모양 값이 올바르지 않아요.");
  }
}

function readSvgSize(svg: string): { width: number; height: number } {
  const root = svg.match(/^<svg\b[^>]*>/u)?.[0] ?? "";
  const width = Number(root.match(/\bwidth="([\d.]+)"/u)?.[1]);
  const height = Number(root.match(/\bheight="([\d.]+)"/u)?.[1]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error("SVG 요소의 크기를 확인할 수 없어요.");
  }
  return { width, height };
}

export function buildSmartEditorBubbleAsset(params: EdProceduralBubbleParams): StudioSmartEditorAsset {
  assertBubbleDimensions(params);
  const svg = buildEdSpeechBubbleExportSvg(params, { transparentBackground: true });
  return { svg, ...readSvgSize(svg), label: "맞춤 말풍선" };
}

/** 실제 기하 공급자의 합집합 결과를 기존 SVG 삽입 명령에 넘긴다. */
export async function buildSmartEditorMergedBubbleAsset(
  params: EdProceduralBubbleParams,
  count: number,
): Promise<StudioSmartEditorAsset> {
  assertBubbleDimensions(params);
  if (!Number.isInteger(count) || count < 2 || count > 5) {
    throw new Error("연결할 말풍선은 2개부터 5개까지 선택할 수 있어요.");
  }
  const result = await mergeEdSpeechBubbles(Array.from({ length: count }, (_, index) => ({
    id: `bubble-${index + 1}`, params, offsetX: index * params.width * 0.4, offsetY: index * params.height * 0.13,
  })));
  if (!result.merged) throw new Error(result.reasonKo || "말풍선을 연결하지 못했어요.");
  const single = buildSmartEditorBubbleAsset(params);
  const viewBox = single.svg.match(/\bviewBox="([^"]+)"/u)?.[1]?.split(" ").map(Number);
  if (!viewBox || viewBox.length !== 4 || viewBox.some((value) => !Number.isFinite(value))) {
    throw new Error("말풍선 출력 영역을 확인할 수 없어요.");
  }
  const width = Math.ceil(viewBox[2] + (count - 1) * params.width * 0.4);
  const height = Math.ceil(viewBox[3] + (count - 1) * params.height * 0.13);
  const { strokeDasharray } = generateEdProceduralSpeechBubbleSvgPath(params);
  const dash = strokeDasharray ? ` stroke-dasharray="${strokeDasharray}"` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox[0]} ${viewBox[1]} ${width} ${height}"><path d="${result.compoundSvgPathD}" fill="#ffffff" stroke="#18181b" stroke-width="2.5" stroke-linejoin="round"${dash}/></svg>`;
  return { svg, width, height, label: `연결 말풍선 ${count}개` };
}

export function buildSmartEditorCutAsset(cornerRadius: number): StudioSmartEditorAsset {
  if (!Number.isFinite(cornerRadius)) throw new Error("컷 모서리 값이 올바르지 않아요.");
  const path = buildEdEditableCutSvgPath([
    { x: 20, y: 15, cornerRadius }, { x: 670, y: 40, cornerRadius },
    { x: 660, y: 420, cornerRadius }, { x: 15, y: 390, cornerRadius },
  ]);
  if (!path) throw new Error("컷 테두리를 만들 수 없어요.");
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="450" viewBox="0 0 700 450"><path d="${path}" fill="none" stroke="#18181b" stroke-width="4" stroke-linejoin="round"/></svg>`,
    width: 700, height: 450, label: "둥근 다각형 컷 테두리",
  };
}
