import { isStudioAutoColorLayerPair, studioAutoColorLayerPairOutputSlots } from "@toonstudio/contracts/studio-auto-color-layer-pair";
import { remapStudioAutoColorLayerPairCopies } from "../contracts/studio-auto-color-layer-pair-copy";
import { studioBg3dSixPassCopyUnavailableReason } from "../studio-cuttoon-editor/runtime/bg3d-six-pass/studio-bg3d-six-pass-copy-guard";
import { MAX_CLIP_ELEMENTS } from "./clips";
import { elBounds } from "./element-geometry";
import { followStudioElementLinks, hasExternalStudioElementLink } from "./element-links";
import { isStudioLinked3dReservedRasterSource } from "./linked-3d-raster-edit-policy";
import { copyStudioSmartShapeSnapshot } from "./smart-shape-copy";

import type { LayerGroup } from "../layer/layers";
import type { El } from "../studio-element-model";
import { translateNow } from "@/shared/lib/i18n";
import { translateBilingual } from "@/shared/lib/i18n-bilingual-copy";

type ClipSelection = {
  readonly elements: readonly El[];
  readonly selected: Pick<El, "id"> | null;
  readonly marqueeIds: readonly string[];
  readonly groups: readonly LayerGroup[];
};
type ClipPlan = { ok: false; reason: string } | { ok: true; members: El[]; detached: boolean };

function say(ko: string, en: string) {
  return translateBilingual(translateNow, "studio.clipSelection", ko, en);
}
function invalid(): ClipPlan {
  return { ok: false, reason: say("선택한 요소를 모두 확인할 수 없어요. 다시 선택해 주세요.", "Some selected items are unavailable. Select them again.") };
}
function incomplete(): ClipPlan {
  return { ok: false, reason: say("그룹과 아래로 클리핑한 레이어는 연결된 그림을 모두 함께 선택해 주세요.", "Select the entire group, including the base layer of a clipping mask.") };
}

function needsDocument(source: unknown) {
  return typeof source === "string" && (/^(?:work-asset|blob):/iu.test(source) || isStudioLinked3dReservedRasterSource(source));
}

// 원고에 묶인 참조만 거절한다. 내장 이미지, 출처와 사용권, 편집 가능한 장면의 첨부 해시는 그대로 보관한다.
function dependent(element: El): boolean {
  if (needsDocument(element.maskSrc)) return true;
  if (element.type === "draw") return Boolean(element.linked3dCorrection);
  if (element.type !== "image") return false;
  return needsDocument(element.src) || needsDocument(element.filterMaskSrc)
    || Boolean(element.filterMaskSurfaceId || element.frames?.some((frame) => needsDocument(frame.src)));
}

function hasClipGeometry(value: unknown): value is El {
  if (!value || typeof value !== "object" || !("id" in value) || typeof value.id !== "string"
    || !value.id.trim() || !("type" in value)) return false;
  if ("groupId" in value && value.groupId !== undefined && (typeof value.groupId !== "string" || !value.groupId.trim())) return false;
  if (value.type === "draw") {
    return "points" in value && Array.isArray(value.points) && value.points.length >= 2
      && value.points.length % 2 === 0 && value.points.every(Number.isFinite);
  }
  if (!("x" in value && "y" in value) || !Number.isFinite(value.x) || !Number.isFinite(value.y)) return false;
  if (value.type === "text" || value.type === "sticker") {
    return "fontSize" in value && Number.isFinite(value.fontSize)
      && (value.type === "sticker" || ("width" in value && Number.isFinite(value.width)));
  }
  if (!("width" in value && "height" in value) || !Number.isFinite(value.width) || !Number.isFinite(value.height)) return false;
  if (value.type === "image") {
    return "src" in value && typeof value.src === "string" && value.src.trim().length > 0
      && (!("frames" in value) || value.frames === undefined || (Array.isArray(value.frames)
        && value.frames.every((frame: unknown) => frame && typeof frame === "object" && "src" in frame && typeof frame.src === "string")));
  }
  return value.type === "frame" || value.type === "bubble" || value.type === "focusLines" || value.type === "speedLines";
}

/** 복원 시에도 다시 확인한다. 원고 전체를 바꾸는 조정 레이어와 주소가 불완전한 묶음은 일부만 넣지 않는다. */
export function inspectStudioClipMembers(input: readonly unknown[]): ClipPlan {
  if (!Array.isArray(input) || !input.length || input.length > MAX_CLIP_ELEMENTS) return invalid();
  const values: unknown[] = Array.from(input);
  if (!values.every(hasClipGeometry)) return invalid();
  const ids = new Set(values.map((member) => member.id));
  if (ids.size !== values.length) return invalid();
  const sealed = studioBg3dSixPassCopyUnavailableReason(values);
  if (sealed) return { ok: false, reason: sealed };
  const bundles = new Map<string, { group: string; scenes: number }>();
  for (const [index, el] of values.entries()) {
    if (dependent(el)) return {
      ok: false,
      reason: say("원고에 연결된 원본은 클립으로 옮길 수 없어요. 독립된 복사본을 선택해 주세요.", "This source depends on the document. Select a standalone copy."),
    };
    if (el.clipBelow && index === 0) return incomplete();
    if (el.type === "image" && el.adjustmentLayer) return invalid();
    if (el.type === "image" && el.bg3dLtBundleId) {
      if (!el.groupId) return incomplete();
      const entry = bundles.get(el.bg3dLtBundleId) ?? { group: el.groupId, scenes: 0 };
      if (entry.group !== el.groupId) return incomplete();
      if (el.bg3dScene) entry.scenes++;
      bundles.set(el.bg3dLtBundleId, entry);
    }
    if (!Object.values(elBounds(el)).every(Number.isFinite)) return invalid();
  }
  if ([...bundles.values()].some((entry) => entry.scenes !== 1)) return incomplete();
  const keep = new Map(values.map((el) => [el.id, el.id]));
  const linked = values.map((el) => {
    const next = followStudioElementLinks(el, keep, false);
    return next === el ? el : copyStudioSmartShapeSnapshot(el, next);
  });
  const members = remapStudioAutoColorLayerPairCopies(linked, keep);
  let detached = values.some((el) => hasExternalStudioElementLink(el, ids));
  for (const [index, el] of values.entries()) {
    const copy = members[index];
    if (el.type !== "image" || !el.autoColorLayerPair || copy?.type !== "image" || copy.autoColorLayerPair) continue;
    const pair = el.autoColorLayerPair;
    if (!isStudioAutoColorLayerPair(pair)) return invalid();
    if (ids.has(pair.sourceLayerId) && studioAutoColorLayerPairOutputSlots(pair).every((slot) => ids.has(slot.layerId))) {
      return invalid();
    }
    detached = true;
  }
  return { ok: true, members, detached };
}

/** 단일 그룹 선택은 전체를 보관하고, 명시한 다중 선택은 캔버스 순서 그대로 정확히 그 요소만 보관한다. */
export function planStudioClipSelection({ elements, selected, marqueeIds, groups }: ClipSelection): ClipPlan {
  const single = !marqueeIds.length && selected ? elements.find((el) => el.id === selected.id) : undefined;
  const requested = single?.groupId
    ? elements.filter((el) => el.groupId === single.groupId).map((el) => el.id)
    : single ? [single.id] : marqueeIds;
  const ids = new Set(requested);
  if (ids.size === 0 || ids.size !== requested.length) return invalid();
  const members = elements.filter((el) => ids.has(el.id));
  if (members.length !== ids.size) return invalid();
  const groupIds = new Set(members.map((el) => el.groupId).filter((id) => id !== undefined));
  if (groups.some((group) => groupIds.has(group.id) && group.compositePath?.length)) {
    return { ok: false, reason: say("폴더 합성 효과를 보존하려면 먼저 한 장으로 합친 복사본을 만들어 주세요.", "Make a flattened copy to preserve folder blending.") };
  }
  for (const [index, el] of elements.entries()) {
    if (!ids.has(el.id)) {
      if (el.groupId && groupIds.has(el.groupId)) return incomplete();
      continue;
    }
    const below = elements[index - 1];
    if (el.clipBelow && (!below || !ids.has(below.id))) return incomplete();
  }
  return inspectStudioClipMembers(members);
}
