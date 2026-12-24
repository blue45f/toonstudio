/**
 * 화면에서만 파란 선으로 보이게 한 레이어. 지금 보는 모습일 뿐이라 원고와 실행 취소에 남지 않고, 내보내는 그림에도 들어가지 않는다.
 *
 * 폴더에 든 것을 모두 고르면 폴더째 적어 둔다. 그러면 그 레이어에 이어 그은 획도 같은 색으로 보인다.
 */
import type { El } from "../studio-element-model";

/** 파란선 밑그림의 파랑. 캔버스가 처음부터 쓰는 값이라 레이어 목록의 큰 계산 파일을 끌어오지 않게 여기에 둔다. */
export const STUDIO_LAYER_VIEW_COLOR = "#2563eb";

interface LayerRef {
  readonly id: string;
  readonly groupId?: string;
}
/** 요소나 폴더의 ID. */
type StudioColoredLayers = ReadonlySet<string>;

const NONE: StudioColoredLayers = new Set();
let colored = NONE;
/** 지금 연 페이지와, 다른 페이지에 적어 둔 것. 예전 원고에는 페이지마다 같은 ID의 폴더가 있어 섞이지 않게 따로 적는다. */
let openPage = "";
let openManuscript = "";
const otherPages = new Map<string, StudioColoredLayers>();
const listeners = new Set<() => void>();

export const getStudioColoredLayers = (): StudioColoredLayers => colored;
export function subscribeStudioColoredLayers(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function setStudioColoredLayers(next: StudioColoredLayers): void {
  if (colored === next) return;
  colored = next;
  for (const listener of listeners) listener();
}

/** 페이지를 옮기면 그 페이지에서 파랗게 보던 것만 보인다. */
export function openStudioColoredPage(pageId: string, manuscript = ""): void {
  if (manuscript !== openManuscript) {
    otherPages.clear();
    openManuscript = manuscript;
    openPage = pageId;
    setStudioColoredLayers(NONE);
    return;
  }
  if (pageId === openPage) return;
  otherPages.set(openPage, colored);
  openPage = pageId;
  setStudioColoredLayers(otherPages.get(pageId) ?? NONE);
}

type OwnColorPainter = (ownColor: boolean) => void;
const painters = new Set<OwnColorPainter>();
let ownColorReaders = 0;
/** 색을 입혀 그리는 쪽이 맡겨 두는 함수. 부르면 원고의 색으로, 또는 다시 색을 입혀 바로 그린다. */
export function registerStudioLayerColorPainter(paint: OwnColorPainter): () => void {
  painters.add(paint);
  try { if (ownColorReaders > 0) paint(true); }
  catch (error) { painters.delete(paint); throw error; }
  return () => { painters.delete(paint); };
}
/** 화면에서 색을 뽑는 동안 원고의 색으로 보여 준다. 돌려받은 함수를 부르면 다시 색을 입힌다. */
export function showStudioLayersInOwnColor(): () => void {
  const paintAll = (ownColor: boolean) => {
    let failure: unknown;
    for (const paint of painters) {
      try { paint(ownColor); } catch (error) { failure ??= error; }
    }
    if (failure) throw failure;
  };
  if (ownColorReaders++ === 0) {
    try { paintAll(true); }
    catch (error) {
      ownColorReaders -= 1;
      try { paintAll(false); } catch { /* Preserve the original read failure. */ }
      throw error;
    }
  }
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    if (--ownColorReaders === 0) paintAll(false);
  };
}

export const isStudioLayerColored = (layers: StudioColoredLayers, { id, groupId }: LayerRef): boolean =>
  layers.has(id) || (groupId !== undefined && layers.has(groupId));

/** 색을 입혀 볼 그림이 있는 레이어인지. 보정과 지우개는 아래 그림을 바꾸기만 하고, 컷은 테두리와 종이라 보는 색을 바꾸지 않는다. */
export function canColorStudioLayer(element: El): boolean {
  if (element.type === "frame" || element.type === "adjustment") return false;
  return element.type === "draw" ? element.mode !== "eraser" : !(element.type === "image" && element.adjustmentLayer);
}

/** `ids`를 파랗게 보거나 원래 색으로 돌린 뒤의 목록. `layers`는 이 페이지에서 색을 입힐 수 있는 레이어다. */
export function withStudioLayerColor(current: StudioColoredLayers, ids: readonly string[], on: boolean, layers: readonly LayerRef[]): StudioColoredLayers {
  const next = new Set(current);
  const wanted = new Set(ids);
  const groupIds = new Set(layers.flatMap(({ id, groupId }) => (groupId !== undefined && wanted.has(id) ? [groupId] : [])));
  for (const groupId of groupIds) {
    const members = layers.filter((layer) => layer.groupId === groupId).map(({ id }) => id);
    // 폴더째 적힌 것 가운데 하나를 고치려면 먼저 하나씩으로 푼다.
    if (next.delete(groupId)) for (const id of members) next.add(id);
    for (const id of members) if (wanted.has(id)) next[on ? "add" : "delete"](id);
    if (!members.every((id) => next.has(id))) continue;
    for (const id of members) next.delete(id);
    next.add(groupId);
  }
  for (const { id, groupId } of layers) if (groupId === undefined && wanted.has(id)) next[on ? "add" : "delete"](id);
  return next;
}

/** 그림이 두 장이 되면 사본도 같은 색으로 보인다. `copies`는 원래 번호마다 사본의 번호다. */
export function copyStudioLayerColors(copies: ReadonlyMap<string, string>): void {
  const added = [...copies].flatMap(([id, copy]) => (colored.has(id) ? [copy] : []));
  if (added.length > 0) setStudioColoredLayers(new Set([...colored, ...added]));
}

/** 레이어 목록의 줄에서 파랗게 보기를 켜거나 끈다. */
export function colorStudioLayerRows(ids: readonly string[], on: boolean, rows: readonly (LayerRef & { readonly canShowColor?: boolean })[]): void {
  setStudioColoredLayers(withStudioLayerColor(colored, ids, on, rows.filter(({ canShowColor }) => canShowColor !== false)));
}
