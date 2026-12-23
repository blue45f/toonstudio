import type { El } from "../studio-element-model";
import { isEffectivelyHidden, isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import { studioCompositePathOf } from "../layer/studio-clip-base";
import { planStudioFreeLayerEditNewLayer } from "../ai/studio-free-image-layer-edit-plan";

export type StudioCleanPenImageTarget = Extract<El, { type: "image" }>;
export type StudioCleanPenImageRefusal = "locked" | "clipped" | "animated" | "composite" | "stale";

export interface StudioCleanPenImageContext {
  readonly key: string | null;
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly selectedId: string | null;
  readonly sourceWorkId: string | null;
  readonly blocked: boolean;
}

export interface StudioCleanPenImageBasis {
  readonly context: StudioCleanPenImageContext;
  readonly source: StudioCleanPenImageTarget;
  readonly src: string;
}

export function studioCleanPenImageAdmission(context: StudioCleanPenImageContext):
  { readonly status: "ready"; readonly basis: StudioCleanPenImageBasis }
  | { readonly status: "refused"; readonly reason: StudioCleanPenImageRefusal } {
  const source = context.elements.find(element => element.id === context.selectedId);
  const groups = [...context.groups];
  if (!context.key || context.blocked || source?.type !== "image" || !source.src
    || isEffectivelyHidden(source, groups) || isEffectivelyLocked(source, groups)) {
    return { status: "refused", reason: "locked" };
  }
  if (new Set(context.elements.map(element => element.id)).size !== context.elements.length) {
    return { status: "refused", reason: "stale" };
  }
  if (source.isAnimatedGif || source.frames?.length || /^data:image\/gif[;,]/iu.test(source.src)) {
    return { status: "refused", reason: "animated" };
  }
  if (source.filterPageComposite || source.adjustmentLayer || source.borderEffect
    || (source.colorizeMask && source.colorizeMaskEnabled !== false)) {
    return { status: "refused", reason: "composite" };
  }
  // 그룹을 포함한 알파 연결 순서를 별도 추정하지 않는다. 최초 범위는 요소에도 합성 폴더에도 클리핑이 없는 원고로 제한한다.
  if (context.elements.some(element => element.clipBelow)
    || groups.some(group => studioCompositePathOf(group)?.some(folder => folder.clipBelow))) {
    return { status: "refused", reason: "clipped" };
  }
  return { status: "ready", basis: { context, source, src: source.src } };
}

export function isStudioCleanPenImageBasisCurrent(
  basis: StudioCleanPenImageBasis,
  context: StudioCleanPenImageContext,
): boolean {
  if (basis.context.key !== context.key || basis.context.elements !== context.elements
    || basis.context.groups !== context.groups || basis.context.selectedId !== context.selectedId
    || basis.context.sourceWorkId !== context.sourceWorkId || context.blocked) return false;
  const admission = studioCleanPenImageAdmission(context);
  return admission.status === "ready" && admission.basis.source === basis.source && admission.basis.src === basis.src;
}

/** PNG 결과와 원본 보존을 같은 문서 commit 배열로 만든다. 미리보기에서는 호출하지 않는다. */
export function planStudioCleanPenImageApply(input: {
  readonly basis: StudioCleanPenImageBasis;
  readonly context: StudioCleanPenImageContext;
  readonly src: string;
  readonly id: string;
  readonly name: string;
}): El[] | null {
  const { basis, context, src, id, name } = input;
  if (!isStudioCleanPenImageBasisCurrent(basis, context) || !src.startsWith("data:image/png;base64,")
    || !id || context.elements.some(element => element.id === id)) return null;
  // 새 픽셀은 원본의 조명/노멀 출력 관계를 대표하지 않는다. 원본의 메타데이터는 그대로 보존한다.
  const { normalLighting: _lighting, normalLightingAttachment: _normal, ...snapshot } = basis.source;
  const next = planStudioFreeLayerEditNewLayer({
    elements: context.elements, groups: context.groups, targetId: basis.source.id,
    snapshot, src, id, name,
  });
  return next.map(element => element.id === basis.source.id ? { ...element, hidden: true } : element);
}
