/**
 * 컷을 나눌 때 두 컷에 한 장씩 둔 같은 그림을 다시 찾는다.
 *
 * 합친 컷에서는 두 장이 한자리에 겹쳐 반투명한 그림이 진해진다. 나눈 뒤로 고치지 않은 것만, 한 장으로 모아도 보이는 모습이 같을 때만 찾는다.
 */
import { isStudioAutoColorLayerPair, studioAutoColorLayerPairOutputSlots } from "@toonstudio/contracts/studio-auto-color-layer-pair";

import { readStudioPageLayout, type StudioShownBox } from "../page/studio-page-layout";
import { createStudioPanelResolver } from "../workspace/element-geometry";
import { findsCutByPlace } from "./studio-keep-clips";

import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";
import type { StudioCutElement } from "./studio-cut-merge-gate";

/** 한 장 더 만들 때 새로 적히는 것. */
const IDENTITY: ReadonlySet<string> = new Set(["id", "layerId", "frameClipId", "bg3dLtBundleId", "autoColorLayerPair"]);

/** 새로 적히는 번호만 다르고 나머지가 모두 같은지. 다시 고칠 수 있게 남긴 원래 획과 움직임의 장면에도 번호가 적혀 있다. */
function isSame(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, index) => isSame(value, b[index]));
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => IDENTITY.has(key) || isSame(Reflect.get(a, key), Reflect.get(b, key)));
}

const crosses = (a: StudioShownBox | null, b: StudioShownBox | null): boolean =>
  a !== null && b !== null && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** 한 그림을 나눈 것들의 번호: 3D 장면의 톤과 선, 자동 채색의 원본과 색과 선. */
function familiesOf(elements: readonly El[]): ReadonlyMap<string, string> {
  return new Map(elements.flatMap((element) => {
    if (element.type !== "image") return [];
    const { bg3dLtBundleId, autoColorLayerPair: pair } = element;
    if (bg3dLtBundleId !== undefined) return [[element.id, bg3dLtBundleId] as const];
    if (!isStudioAutoColorLayerPair(pair)) return [];
    return [pair.sourceLayerId, ...studioAutoColorLayerPairOutputSlots(pair).map(({ layerId }) => layerId)].map((id) => [id, pair.baseLayerId] as const);
  }));
}

/** 빼도 되는 그림의 번호와, 그 대신 남는 같은 그림의 번호. */
export function findStudioSplitTwins(page: PageState, first: StudioCutElement, second: StudioCutElement): ReadonlyMap<string, string> {
  const { elements } = page, groups = page.groups ?? [];
  const panelOf = createStudioPanelResolver(elements), { shownBox } = readStudioPageLayout(elements, groups);
  const families = familiesOf(elements);
  // 3D 배경의 기록이 가리키는 그림을 없애면 그 장면을 다시 열 수 없다.
  const recorded = JSON.stringify([page.shared3dStage, page.linked3dRender, page.bg3dLtBundles]);
  const isRecorded = (element: El): boolean => [element.id, families.get(element.id)].some((id) => id !== undefined && recorded.includes(JSON.stringify(id)));
  /** 요소마다, 합칠 두 컷 가운데 담긴 컷. */
  const held = elements.map((element) => {
    const id = element.frameClipId ?? (findsCutByPlace(element) ? panelOf(element)?.id : undefined);
    return !element.noClip && (id === first.id || id === second.id) ? id : null;
  });
  const isSamePicture = (a: El, b: El): boolean => isSame(a, b) && isSame(page.animTimeline?.tracks[a.id], page.animTimeline?.tracks[b.id])
    && (page.layerComps ?? []).every(({ layerStates }) => isSame(layerStates[a.id], layerStates[b.id]));

  const pairUp = (kept: ReadonlySet<string>): Map<string, string> => {
    const twins = new Map<string, string>(), taken = new Set<string>();
    elements.forEach((extra, at) => {
      const cut = held[at], family = families.get(extra.id);
      if (!cut || isRecorded(extra) || (family !== undefined && kept.has(family))) return;
      const from = elements.findIndex((element, index) => index < at && held[index] && held[index] !== cut
        && !taken.has(element.id) && !twins.has(element.id) && isSamePicture(element, extra));
      const original = elements[from];
      if (!original) return;
      // 두 장 사이에 놓인 것은 앞 장에 가려져 있다. 앞 장을 빼면 드러난다. 앞 장이 클리핑한 그림을 고쳤을 때도 그 그림이 사이에 있다.
      const isCovering = elements.some((element, index) => index > from && index < at && element !== first && element !== second && !twins.has(element.id)
        && (!held[index] || held[index] === cut) && crosses(shownBox(element), shownBox(extra)));
      if (isCovering) return;
      twins.set(extra.id, original.id);
      taken.add(original.id);
    });
    return twins;
  };

  // 한 그림을 나눈 것은 한 장이라도 남으면 모두 남긴다. 일부만 빼면 남은 것이 짝을 잃는다.
  const kept = new Set<string>();
  for (;;) {
    const twins = pairUp(kept);
    const torn = [...new Set(families.values())].find((family) => {
      const members = elements.filter(({ id }) => families.get(id) === family), joined = members.filter(({ id }) => twins.has(id));
      const partners = new Set(joined.map(({ id }) => families.get(twins.get(id) ?? "")));
      return joined.length > 0 && (joined.length < members.length || partners.size > 1);
    });
    if (torn === undefined) return twins;
    kept.add(torn);
  }
}
