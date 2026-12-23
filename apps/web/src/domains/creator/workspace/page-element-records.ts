/**
 * 페이지가 요소의 ID를 열쇠로 적어 둔 기록: 레이어 콤프, 대사 번역과 검수 상태, 타임라인 트랙.
 *
 * 요소에 새 ID를 주면 이 기록도 새 ID로 옮겨야 한다. 옛 열쇠로 남은 번역과 움직임은 어느 요소에도 쓰이지 않는다.
 */
import { remapStudioLayerComps } from "../layer/studio-layer-comps-document";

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
