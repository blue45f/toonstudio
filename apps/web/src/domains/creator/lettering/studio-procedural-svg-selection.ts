import { parseStudioProceduralSvgSource, type StudioProceduralSvgSource } from "@toonstudio/contracts/studio-procedural-svg";
import type { El } from "../studio-element-model";
import type { StudioSmartEditorAsset } from "./studio-smart-editor-insertion";
import { buildStudioProceduralSvgAsset } from "./studio-procedural-svg-render";
import { composeStudioProceduralSvgMatrices, readStudioProceduralSvgViewBox, studioProceduralImageMatrix } from "./studio-procedural-svg-transform";

export type StudioSelectedProceduralBubbleMergePlan =
  | { readonly ok: true; readonly survivorId: string; readonly removedIds: readonly string[];
      readonly asset: StudioSmartEditorAsset;
      readonly placement: { readonly x: number; readonly y: number; readonly width: number; readonly height: number;
        readonly rotation: 0; readonly flipped: false; readonly flippedY: false } }
  | { readonly ok: false; readonly reason: string };

// 순수 기하·공통 레이어 배치만 병합한다. 새 보정 필드와 출처·lineage도 기본적으로 보존 대상으로 취급한다.
const MERGE_FIELDS = new Set(["id", "type", "src", "proceduralSvg", "x", "y", "width", "height", "rotation",
  "flipped", "flippedY", "opacity", "blendMode", "name", "hidden", "locked", "groupId", "frameClipId", "noClip", "lockAspect", "alphaLocked"]);

/** 원고를 변경하지 않는다. 호출자는 완료 직전 최신 선택·잠금·원고 ticket을 다시 확인해야 한다. */
export async function planStudioSelectedProceduralBubbleMerge(selection: readonly El[]): Promise<StudioSelectedProceduralBubbleMergePlan> {
  if (selection.length < 2 || selection.length > 5) return { ok: false, reason: "편집 원본이 있는 말풍선 2~5개를 선택해 주세요." };
  const first = selection[0];
  if (!first || new Set(selection.map((element) => element.id)).size !== selection.length) {
    return { ok: false, reason: "말풍선 선택을 다시 확인해 주세요." };
  }
  const parts: Extract<StudioProceduralSvgSource, { kind: "merged-bubble" }>["parts"][number][] = [];
  try {
    for (const element of selection) {
      const source = parseStudioProceduralSvgSource(Reflect.get(element, "proceduralSvg"));
      if (element.type !== "image" || !source || source.kind === "character") {
        return { ok: false, reason: "이 도구로 만든 말풍선만 함께 병합할 수 있어요. 일반 SVG는 원본을 추정하지 않아요." };
      }
      if (element.locked || element.hidden || element.alphaLocked) return { ok: false, reason: "잠겼거나 숨겨진 말풍선은 병합할 수 없어요." };
      if (element.groupId !== first.groupId || element.frameClipId !== first.frameClipId || element.noClip !== first.noClip
        || (element.opacity ?? 1) !== 1 || (element.blendMode ?? "normal") !== "normal"
        || Object.entries(element).some(([key, value]) => !MERGE_FIELDS.has(key)
          && value !== undefined && value !== null && value !== false && value !== 0 && value !== "")) {
        return { ok: false, reason: "같은 그룹·컷에 있고 보정·마스크·별도 출처 메타데이터가 없는 불투명 말풍선을 선택해 주세요." };
      }
      if (![element.x, element.y, element.width, element.height, element.rotation].every(Number.isFinite)
        || element.width <= 0 || element.height <= 0) return { ok: false, reason: "말풍선 위치와 크기를 확인해 주세요." };
      const asset = await buildStudioProceduralSvgAsset(source);
      const matrix = studioProceduralImageMatrix(element, readStudioProceduralSvgViewBox(asset.svg), asset);
      if (source.kind === "bubble") parts.push({ params: source.params, matrix });
      else for (const part of source.parts) parts.push({ params: part.params, matrix: composeStudioProceduralSvgMatrices(matrix, part.matrix) });
      if (parts.length > 5) return { ok: false, reason: "연결 말풍선 안의 원본을 포함해 최대 5개까지 병합할 수 있어요." };
    }
    const source = parseStudioProceduralSvgSource({ version: 1, generatorVersion: 1, kind: "merged-bubble", parts });
    if (!source) return { ok: false, reason: "말풍선의 크기·좌표가 저장 가능한 범위를 벗어났어요." };
    const asset = await buildStudioProceduralSvgAsset(source);
    const bounds = readStudioProceduralSvgViewBox(asset.svg);
    return { ok: true, survivorId: first.id, removedIds: selection.slice(1).map((element) => element.id), asset,
      placement: { x: bounds.x, y: bounds.y, width: asset.width, height: asset.height, rotation: 0, flipped: false, flippedY: false } };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "선택한 말풍선을 병합하지 못했어요." };
  }
}
