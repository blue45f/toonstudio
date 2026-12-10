import { parseStudioProceduralSvgSource, type StudioProceduralSvgSource } from "@toonstudio/contracts/studio-procedural-svg";
import type { StudioEngineVectorGeometryArtifact } from "../render/studio-engine-vector-geometry-provider";
import { buildSmartCharacterSvgAsset } from "./studio-smart-character-svg";
import { buildSmartEditorBubbleAsset, type StudioSmartEditorAsset } from "./studio-smart-editor-insertion";
import { generateEdProceduralSpeechBubbleSvgPath } from "./studio-smart-editor-magic-suite";
import { transformStudioProceduralSvgPath } from "./studio-procedural-svg-transform";

/** 생성 원본만 사용한다. src나 임의 SVG를 해석해 편집 원본을 추정하지 않는다. */
export async function buildStudioProceduralSvgAsset(source: StudioProceduralSvgSource): Promise<StudioSmartEditorAsset> {
  const admitted = parseStudioProceduralSvgSource(source);
  if (!admitted) throw new Error("지원하지 않거나 올바르지 않은 벡터 편집 원본이에요.");
  if (admitted.kind === "bubble") return buildSmartEditorBubbleAsset(admitted.params);
  if (admitted.kind === "character") return buildSmartCharacterSvgAsset(admitted.state);
  const { createStudioEngineVectorGeometryProvider } = await import("../render/studio-engine-vector-geometry-provider");
  const provider = createStudioEngineVectorGeometryProvider();
  let merged: StudioEngineVectorGeometryArtifact | undefined;
  try {
    for (const part of admitted.parts) {
      const generated = generateEdProceduralSpeechBubbleSvgPath(part.params);
      for (const path of [generated.bodyPathD, generated.tailPathD]) {
        if (!path) continue;
        // Paper의 arc 정규화 후 아핀 변환하므로 회전·반전에서도 곡선과 폐곡선이 유지된다.
        const parsed = await provider.execute({ operation: "parse", pathData: path });
        if (!parsed.ok) throw new Error("말풍선 경로를 읽지 못했어요.");
        const transformed = transformStudioProceduralSvgPath(parsed.artifact.pathData, part.matrix);
        const result = merged
          ? await provider.execute({ operation: "boolean", operator: "unite", leftPathData: merged.pathData, rightPathData: transformed })
          : await provider.execute({ operation: "parse", pathData: transformed });
        if (!result.ok) throw new Error("말풍선 합집합을 계산하지 못했어요. 모양이나 크기를 조정해 주세요.");
        merged = result.artifact;
      }
    }
    if (!merged || merged.empty || !merged.contours.every((contour) => contour.closed)) {
      throw new Error("병합 결과에 닫힌 말풍선 영역이 없어요.");
    }
    // 외곽선 반경 1.25px를 포함해 바깥으로 올림한다. 뷰박스와 고유 크기는 같은 비율이다.
    const x = Math.floor((merged.bounds.minX - 2) * 1000) / 1000;
    const y = Math.floor((merged.bounds.minY - 2) * 1000) / 1000;
    const width = Math.ceil((merged.bounds.maxX + 2 - x) * 1000) / 1000;
    const height = Math.ceil((merged.bounds.maxY + 2 - y) * 1000) / 1000;
    const first = admitted.parts[0];
    if (!first) throw new Error("병합 원본이 비어 있어요.");
    const { strokeDasharray } = generateEdProceduralSpeechBubbleSvgPath(first.params);
    const dash = strokeDasharray ? ` stroke-dasharray="${strokeDasharray}"` : "";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}"><path d="${merged.pathData}" fill="#ffffff" stroke="#18181b" stroke-width="2.5" stroke-linejoin="round"${dash}/></svg>`;
    return { svg, width, height, label: `연결 말풍선 ${admitted.parts.length}개`, proceduralSvg: admitted };
  } finally {
    provider.dispose();
  }
}
