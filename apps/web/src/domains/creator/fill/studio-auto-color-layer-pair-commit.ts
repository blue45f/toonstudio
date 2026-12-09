import type { El } from "../studio-element-model";
import type { StudioAutoColorLayerPairOutput } from "./studio-auto-color-layer-pair";

export type StudioAutoColorPairImage = Extract<El, { type: "image" }>;

/** src 픽셀만으로 재현할 수 없는 상태는 조용히 버리지 않고 명시적으로 거절한다. */
export function studioAutoColorLayerPairUnsupportedReason(source: StudioAutoColorPairImage, hasActiveFilters: boolean): string | null {
  if (![source.x, source.y, source.width, source.height, source.rotation ?? 0, source.skewX ?? 0, source.skewY ?? 0].every(Number.isFinite)
    || source.width <= 0 || source.height <= 0) return "레이어의 위치와 크기를 확인해 주세요.";
  if ((source.opacity ?? 1) !== 1) return "두 레이어 분리는 원본 불투명도 100%에서 사용할 수 있어요. 합성 불투명도를 바꾸지 않도록 현재는 적용하지 않아요.";
  if (source.blendMode && !["normal", "source-over"].includes(source.blendMode)) return "두 레이어 분리는 일반 혼합 모드에서 사용할 수 있어요.";
  if (source.clipBelow || (source.maskSrc && source.maskEnabled !== false)
    || ((source.filterMaskSrc || source.filterMaskSurfaceId) && source.filterMaskEnabled !== false)
    || (source.colorizeMask && source.colorizeMaskEnabled !== false)) return "마스크와 아래 레이어 클리핑을 해제한 뒤 두 레이어로 분리해 주세요.";
  if (hasActiveFilters || source.normalLighting || source.normalLightingAttachment || source.filterPageComposite
    || source.adjustmentLayer || source.borderEffect || (source.cornerRadius ?? 0) !== 0
    || ((source.shadowOpacity ?? 0) > 0 && source.shadowColor)) return "필터·효과가 적용된 레이어는 먼저 결과를 래스터로 확정한 뒤 분리해 주세요.";
  if (source.frames?.length || source.isAnimatedGif || /^data:image\/gif[;,]/i.test(source.src)) return "움직이는 이미지는 정지 이미지로 만든 뒤 분리해 주세요.";
  return null;
}

/** 아래→위: 숨긴 원본, 밑색, 투명 선화. 전체 배열을 문서 commit 한 번으로 적용한다. */
export function buildStudioAutoColorLayerPairCommit(input: {
  readonly elements: readonly El[];
  readonly source: StudioAutoColorPairImage;
  readonly output: StudioAutoColorLayerPairOutput;
  readonly makeId: () => string;
}): { elements: El[]; selectedId: string } | null {
  const { elements, source, output, makeId } = input;
  const index = elements.findIndex(element => element === source);
  if (index < 0 || studioAutoColorLayerPairUnsupportedReason(source, false) || elements[index + 1]?.clipBelow
    || !Number.isInteger(output.width) || !Number.isInteger(output.height) || output.width < 1 || output.height < 1
    || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(output.baseDataUrl)
    || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(output.lineDataUrl)) return null;
  const baseId = makeId();
  const lineId = makeId();
  if (!baseId || !lineId || baseId === lineId || elements.some(element => element.id === baseId || element.id === lineId)) return null;
  const geometry = {
    type: "image" as const, x: source.x, y: source.y, width: source.width, height: source.height, rotation: source.rotation ?? 0,
    flipped: source.flipped, flippedY: source.flippedY, skewX: source.skewX, skewY: source.skewY,
    opacity: 1, blendMode: "source-over", groupId: source.groupId, frameClipId: source.frameClipId,
    noClip: source.noClip, lockAspect: source.lockAspect, layerColor: source.layerColor,
    psdGroupId: source.psdGroupId, psdFolderPath: source.psdFolderPath,
    sourceRights: source.sourceRights, aiProvenance: source.aiProvenance,
    stockImageCredit: source.stockImageCredit, communityAssetCredit: source.communityAssetCredit,
    bundleSourceCredit: source.bundleSourceCredit,
  };
  const prefix = source.name ? source.name + " · " : "";
  const base: El = { ...geometry, id: baseId, src: output.baseDataUrl, name: prefix + "밑색", layerRole: "color" };
  const line: El = { ...geometry, id: lineId, src: output.lineDataUrl, name: prefix + "투명 선화", layerRole: "lineart", fillReference: true };
  const next = elements.slice();
  next.splice(index, 1, { ...source, hidden: true }, base, line);
  return { elements: next, selectedId: baseId };
}
