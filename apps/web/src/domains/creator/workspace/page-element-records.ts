/**
 * 페이지가 요소의 ID를 열쇠로 적어 둔 기록: 레이어 콤프, 대사 번역과 검수 상태, 타임라인 트랙.
 *
 * 요소에 새 ID를 주면 이 기록도 새 ID로 옮겨야 한다. 옛 열쇠로 남은 번역과 움직임은 어느 요소에도 쓰이지 않는다.
 */
import { remapStudioLayerComps } from "../layer/studio-layer-comps-document";
import { duplicateAnimationTracks, removeTrack } from "../timeline/anim-tracks";

import type { PageState } from "../project/page-state";

type ElementRecord = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is ElementRecord => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 요소의 ID를 `idMap`대로 바꾼 페이지의 기록을 함께 옮긴다. 새 ID가 없는 요소의 기록은 그 요소가 그대로 있는 페이지(`keepsOthers`)에서만
 * 남기고, 요소를 모두 새로 만든 페이지에서는 지운다.
 */
export function followStudioPageRecords<P extends object>(page: P, idMap: ReadonlyMap<string, string>, keepsOthers: boolean): P {
  const next = { ...page };
  const rename = (record: ElementRecord): ElementRecord => Object.fromEntries(Object.entries(record).flatMap(([id, value]) => {
    const nextId = idMap.get(id) ?? (keepsOthers ? id : undefined);
    return nextId === undefined ? [] : [[nextId, value]];
  }));
  for (const key of ["dialogueI18n", "dialogueReview"]) {
    const record: unknown = Reflect.get(page, key);
    if (isRecord(record)) Reflect.set(next, key, rename(record));
  }
  const timeline: unknown = Reflect.get(page, "animTimeline");
  if (isRecord(timeline) && isRecord(timeline.tracks)) Reflect.set(next, "animTimeline", { ...timeline, tracks: rename(timeline.tracks) });
  const saved: unknown = Reflect.get(page, "layerComps");
  if (saved !== undefined) {
    const comps = remapStudioLayerComps(saved, idMap, keepsOthers);
    if (comps) Reflect.set(next, "layerComps", comps);
    else if (!keepsOthers) Reflect.deleteProperty(next, "layerComps");
  }
  return next;
}

/** 요소 하나가 어떻게 움직이고 보이는지 적은 기록. */
export type StudioElementRecords = Pick<PageState, "animTimeline" | "layerComps">;

type LayerView = NonNullable<PageState["layerComps"]>[number];

/**
 * 한 페이지 안에서 요소를 한 장 더 두거나 없앨 때 타임라인의 움직임과 저장한 레이어 보기를 맞춘다. 새 요소는 원래 요소의 것을 따르고
 * (`copies`: 원래 ID, 새 ID), 없어진 요소의 것은 지운다. 달라진 기록만 돌려준다.
 */
export function replaceStudioElementRecords(
  { animTimeline, layerComps }: StudioElementRecords, copies: readonly (readonly [string, string])[], removed: ReadonlySet<string>, makeId: () => string,
): StudioElementRecords {
  const timeline = animTimeline && [...removed].reduce(removeTrack, copies.reduce((doc, copy) => duplicateAnimationTracks(doc, new Map([copy]), makeId), animTimeline));
  const comps = layerComps?.map((comp): LayerView => {
    const states = Object.entries(comp.layerStates), stateOf = new Map(states);
    const added = copies.flatMap(([from, to]) => { const state = stateOf.get(from); return state ? [[to, { ...state, layerId: to }] as const] : []; });
    const kept = states.filter(([id]) => !removed.has(id));
    return added.length === 0 && kept.length === states.length ? comp : { ...comp, layerStates: Object.fromEntries([...kept, ...added]) };
  });
  return {
    ...(timeline !== animTimeline ? { animTimeline: timeline } : {}),
    ...(comps?.some((comp, index) => comp !== layerComps?.[index]) ? { layerComps: comps } : {}),
  };
}
