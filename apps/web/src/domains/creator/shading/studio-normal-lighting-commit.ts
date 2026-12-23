import { hasActiveImageFilters } from "../render/studio-konva-filter-fields";
import { isEffectivelyLocked } from "../layer/layers";
import { studioClipNodeElements, studioElementClipTree } from "../layer/studio-clip-base";
import { isNormalLightingSettings, isStudioNormalLightingDocument } from "./studio-normal-lighting-document";

import type { El, ImageEl } from "../studio-element-model";
import type { StudioNormalLightingCommitAttachment, StudioNormalLightingDocument } from "./studio-normal-lighting-document";
import type { StudioShadingCommitContext, StudioShadingCommitPlan, StudioShadingCommitRequest } from "./studio-shading-layer-commit-plan";

type Plan = (elements: readonly El[], request: StudioShadingCommitRequest, context: StudioShadingCommitContext) => StudioShadingCommitPlan;
function reference(elements: readonly El[], ownerId: string, expected: { readonly id: string; readonly src: string } | null, role: "source" | "normal"): boolean {
  if (!expected) return true;
  const found = elements.find((element) => element.id === expected.id);
  return found?.type === "image" && found.src === expected.src
    && found.normalLightingAttachment?.ownerId === ownerId && found.normalLightingAttachment.role === role;
}
function hiddenReference(target: ImageEl, id: string, src: string, role: "source" | "normal"): Extract<El, { type: "image" }> {
  return { id, type: "image", src, x: target.x, y: target.y, width: target.width, height: target.height,
    rotation: target.rotation, hidden: true, locked: true,
    name: role === "source" ? "조명 편집 원본" : "조명 노멀맵",
    normalLightingAttachment: { ownerId: target.id, role } };
}
/** 레시피·참조·출력은 기존 계획을 감싸는 한 명령으로 저장한다. 재적용도 같은 원본을 쓰며 이전 출력만 교체한다. */
export function planStudioNormalLightingCommit(
  elements: readonly El[], request: StudioShadingCommitRequest, attachment: StudioNormalLightingCommitAttachment,
  context: StudioShadingCommitContext, plan: Plan,
): StudioShadingCommitPlan {
  const target = elements.find((element) => element.id === request.targetId);
  if (!target) return { ok: false, reason: "missing" };
  if (target.type !== "image") return { ok: false, reason: "notImage" };
  if (isEffectivelyLocked(target, [...context.groups])) return { ok: false, reason: "locked" };
  if (!isNormalLightingSettings(attachment.settings) || !attachment.sourceSrc
    || !reference(elements, target.id, attachment.expectedSource, "source")
    || !reference(elements, target.id, attachment.expectedNormal, "normal")
    || (target.normalLighting !== undefined && !isStudioNormalLightingDocument(target.normalLighting))) return { ok: false, reason: "changed" };
  if (request.kind === "layers" && (!request.light || request.shadow.blendMode !== "multiply")) return { ok: false, reason: "changed" };
  if (target.normalLightingAttachment) return { ok: false, reason: "changed" };
  const previous = target.normalLighting;
  if (attachment.sourceSrc !== (attachment.expectedSource?.src ?? target.src)) return { ok: false, reason: "changed" };
  if (previous && (attachment.expectedSource?.id !== previous.sourceLayerId
    || (previous.normalLayerId !== null && attachment.expectedNormal?.id !== previous.normalLayerId))) return { ok: false, reason: "changed" };
  if (request.kind === "layers" && (hasActiveImageFilters(target) || (target.opacity ?? 1) !== 1
    || (target.maskSrc && target.maskEnabled !== false)
    || (target.blendMode && target.blendMode !== "source-over"))) return { ok: false, reason: "changed" };
  const previousOutputs = new Set(previous?.outputLayerIds ?? []);
  // 사용자가 출력 레이어 연결을 바꿨으면 삭제하지 않고 재선택을 요청한다.
  if ([...previousOutputs].some((id) => {
    const entry = elements.find((element) => element.id === id);
    return !entry || entry.type !== "image" || entry.normalLightingAttachment?.ownerId !== target.id
      || (entry.normalLightingAttachment.role !== "shadow" && entry.normalLightingAttachment.role !== "light");
  })) return { ok: false, reason: "changed" };
  // 지울 출력 레이어를 기준으로 잘린 다른 레이어가 있으면, 지우는 순간 그 레이어의 기준이 바뀐다.
  if (studioElementClipTree(elements, context.groups).items.some(({ index, base }) => base !== null
    && !previousOutputs.has(elements[index]?.id ?? "")
    && studioClipNodeElements(base, elements).every(({ id }) => previousOutputs.has(id)))) return { ok: false, reason: "changed" };
  if (elements.some((element) => previousOutputs.has(element.id) && isEffectivelyLocked(element, [...context.groups]))) {
    return { ok: false, reason: "locked" };
  }
  const allocatedIds = new Set(elements.map((element) => element.id));
  let invalidId = false;
  const allocateId = () => {
    const id = context.newId();
    if (!id || allocatedIds.has(id)) invalidId = true;
    allocatedIds.add(id); return id;
  };
  const baseElements = elements.filter((element) => !previousOutputs.has(element.id));
  const { normalLighting: _normalLighting, ...baseRequest } = request;
  const outputIds: string[] = [];
  const planned = plan(baseElements, baseRequest, { ...context, newId: () => {
    const id = allocateId(); outputIds.push(id); return id;
  } });
  if (!planned.ok) return planned;
  const next = [...planned.elements];
  const sourceLayerId = previous?.sourceLayerId ?? allocateId();
  if (!previous) next.unshift(hiddenReference(target, sourceLayerId, attachment.sourceSrc, "source"));
  let normalLayerId: string | null = previous?.normalLayerId ?? null;
  if (attachment.normalSrc) {
    normalLayerId ??= allocateId();
    const normal = hiddenReference(target, normalLayerId, attachment.normalSrc, "normal");
    const index = next.findIndex((element) => element.id === normalLayerId);
    if (index < 0) next.unshift(normal); else next[index] = normal;
  } else if (normalLayerId) {
    const index = next.findIndex((element) => element.id === normalLayerId);
    if (index >= 0) next.splice(index, 1);
    normalLayerId = null;
  }
  if (invalidId) return { ok: false, reason: "changed" };
  const document: StudioNormalLightingDocument = {
    kind: "studio-normal-lighting", version: 1, settings: attachment.settings, sourceLayerId, normalLayerId,
    outputLayerIds: request.kind === "layers" ? outputIds : [], output: request.kind,
  };
  return { ...planned, elements: next.map((element) => {
    if (element.type !== "image") return element;
    if (element.id === target.id) return { ...element, normalLighting: document,
      ...(request.kind === "layers" ? { src: attachment.sourceSrc } : {}) };
    const outputIndex = outputIds.indexOf(element.id);
    return outputIndex < 0 ? element : { ...element,
      normalLightingAttachment: { ownerId: target.id, role: outputIndex === 0 ? "shadow" as const : "light" as const } };
  }) };
}
