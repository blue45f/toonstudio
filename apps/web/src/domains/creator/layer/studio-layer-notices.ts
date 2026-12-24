/**
 * 레이어 명령이 캔버스 위에 띄우는 안내와, 그때 새로 짓는 이름.
 *
 * 화면 부품이 아니라 명령이 쓰는 글이라 부르는 순간의 화면 언어로 적는다. 이름은 원고에 그대로 남는다.
 */
import { studioBlendModeName } from "./studio-blend-mode-names";

import type { LayerItemReorderDirection } from "./layers";

import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

const bt = (ko: string, en: string): string => translateBilingualPair("studio.layerNotice", ko, en);
const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>): string => formatI18nTemplate(bt(ko, en), values);

export const layerNotices = {
  childAlreadyGrouped: () => bt("기존 그룹의 자식은 다시 그룹화하지 않아요. 먼저 그룹을 해제하거나 다른 요소를 함께 선택하세요.", "This item is already in a group. Ungroup it first, or select other items with it."),
  ungroupFirst: () => bt("기존 그룹을 먼저 해제한 뒤 다시 그룹화해 주세요", "Ungroup the existing group first, then group again"),
  groupInSelection: () => bt("기존 그룹이 포함된 선택이에요. 먼저 그룹을 해제한 뒤 새 그룹을 만들어 주세요.", "The selection includes a group. Ungroup it first, then make a new group."),
  selectWholeGroup: () => bt("그룹 전체가 선택된 경우에만 해제할 수 있어요. 그룹을 한 번 클릭해 전체를 선택하세요.", "You can ungroup only when the whole group is selected. Click the group once to select all of it."),
  grouped: (count: number) => say("요소 {count}개 그룹화", "Grouped {count} items", { count }),
  ungrouped: () => bt("그룹 해제 완료", "Ungrouped"),
  insideGroup: () => bt("그룹 내부 편집 · Esc로 그룹 전체 선택", "Editing inside the group · Esc selects the whole group"),
  drawingTarget: (name: string) => say("{name} 그리기 대상", "Drawing on {name}", { name }),
  cutFolder: (count: number, clippedNow: boolean) => clippedNow
    ? say("컷 폴더 · {count}개 레이어 · 패널 클립 켬", "Cut folder · {count} layers · clipped to the cut", { count })
    : say("컷 폴더 · {count}개 레이어", "Cut folder · {count} layers", { count }),
  reordered: (count: number, direction: LayerItemReorderDirection) => {
    if (direction === "front") return say("{count}개 레이어 맨 앞으로", "Layers brought to front: {count}", { count });
    if (direction === "back") return say("{count}개 레이어 맨 뒤로", "Layers sent to back: {count}", { count });
    return direction === "forward"
      ? say("{count}개 레이어 한 단계 앞으로", "Layers moved one step forward: {count}", { count })
      : say("{count}개 레이어 한 단계 뒤로", "Layers moved one step backward: {count}", { count });
  },
  dropped: (count: number, mode: "units" | "to-root" | "within-group" | "into-group") => {
    if (mode === "into-group") return say("{count}개 레이어 그룹 이동", "Layers moved into the group: {count}", { count });
    return mode === "to-root"
      ? say("{count}개 레이어 그룹 밖으로 이동", "Layers moved out of the group: {count}", { count })
      : say("{count}개 레이어 순서 변경", "Layers reordered: {count}", { count });
  },
  clipped: (count: number) => say("{count}개 레이어 클리핑 마스크 연결", "Layers clipped to the layer below: {count}", { count }),
  restored: (count: number) => say("{count}개 레이어를 휴지통에서 복구했어요", "Layers restored from trash: {count}", { count }),
  sharedStageDeleted: (count: number) => say("공유 3D 배경을 삭제하고 캐릭터 원본 {count}개를 다시 표시했어요", "Deleted the shared 3D background. Original characters shown again: {count}", { count }),
  linked3dMerge: () => bt("연결된 3D 장면과 선화는 일반 레이어 병합으로 제거하지 않아요. 3D 원본을 유지하는 정적 복사본을 만든 뒤 그 복사본을 병합해 주세요.", "A linked 3D scene and its line art can't be merged away. Make a flat copy that keeps the 3D original, then merge the copy."),
  sharedStageBroken: () => bt("공유 3D 장면 연결 정보가 손상되어 안전하게 병합하지 않았어요. 먼저 3D 배경 연결을 확인해 주세요.", "The link to the shared 3D scene is damaged, so nothing was merged. Check the 3D background's link first."),
  sharedStageMerge: () => bt("공유 3D 장면은 일반 병합으로 일부만 지우지 않아요. 3D 배경에서 ‘3D 원본 유지 · 한 장으로 정리’를 사용하거나, 배경을 삭제해 원본 캐릭터를 복원해 주세요.", "Merging can't remove only part of a shared 3D scene. In the 3D background panel, flatten it while keeping the 3D original, or delete the background to get the original characters back."),
  mergeNeedsTwo: () => bt("합치려면 레이어가 두 개 이상 필요해요.", "Merging needs two or more layers."),
  mergeSelectTwo: () => bt("합치려면 레이어를 두 개 이상 선택하세요.", "Select two or more layers to merge."),
  mergeErased: (name: string) => say("«{name}» 레이어는 지우개를 써서 다른 레이어와 합칠 수 없어요. 합치면 아래 그림까지 지워져요.", "You erased on “{name}”, so it can't be merged with other layers. Merging would erase the drawing below too.", { name }),
  mergeAcrossFolders: () => bt("한 장으로 합쳐 얹는 폴더 안팎의 레이어는 함께 합칠 수 없어요. 같은 폴더의 레이어만 고르거나 폴더를 ‘통과’로 바꿔 주세요.", "Layers inside and outside a folder that blends as one picture can't be merged together. Pick layers from the same folder, or set the folder to Pass Through."),
  mergeNotFound: () => bt("선택한 레이어를 찾을 수 없어요.", "Couldn't find the selected layer."),
  mergeNothingBelow: () => bt("아래에 합칠 레이어가 없어요.", "There is no layer below to merge with."),
  mergeLocked: () => bt("잠긴 레이어는 합칠 수 없어요.", "Locked layers can't be merged."),
  mergeHidden: () => bt("숨긴 레이어는 합칠 수 없어요.", "Hidden layers can't be merged."),
  mergeHiddenBelow: () => bt("숨긴 레이어는 합칠 수 없어요. 표시한 뒤 다시 시도하세요.", "Hidden layers can't be merged. Show them and try again."),
  flattenLocked: () => bt("잠긴 레이어가 있어 평탄화할 수 없어요.", "Can't merge the visible layers while one of them is locked."),
  flattenNeedsMore: () => bt("평탄화할 표시 레이어가 충분하지 않아요.", "There aren't enough visible layers to merge."),
  bakeAsGroup: () => bt("이미지 외 요소가 포함되어 비파괴 그룹으로 묶어요.", "Some items aren't images, so they are grouped and nothing is lost."),
  bakeNeedsImages: () => bt("병합할 이미지 소스가 부족해요.", "There aren't enough images to merge."),
  bakeNoCanvas: () => bt("캔버스 컨텍스트를 만들 수 없어요.", "Couldn't open a canvas to merge on."),
  bakeImageFailed: () => bt("이미지 소스를 불러오지 못했어요.", "Couldn't load an image to merge."),
  bakeEncodeFailed: () => bt("병합 이미지를 인코딩하지 못했어요.", "Couldn't save the merged image."),
} as const;

/** 작가가 이름을 짓지 않은 레이어를 종류로 부르는 말. */
const UNNAMED_LAYERS: Readonly<Record<string, readonly [ko: string, en: string]>> = {
  image: ["이미지", "Image"], draw: ["그림", "Drawing"], text: ["텍스트", "Text"], bubble: ["말풍선", "Balloon"],
  sticker: ["스티커", "Sticker"], frame: ["패널", "Cut"], focusLines: ["집중선", "Focus lines"], speedLines: ["속도선", "Speed lines"],
};

export const layerNames = {
  group: (order: number) => say("그룹 {order}", "Group {order}", { order }),
  lineArt: () => bt("선화", "Line art"),
  layer: (order: number) => say("레이어 {order}", "Layer {order}", { order }),
  extendedBlend: (mode: string, label: string) => say("확장 블렌드 {mode}", "Extended blend {mode}", { mode: studioBlendModeName(bt, mode, label) }),
  /** 함께 지운 레이어를 휴지통에 적는 이름. */
  trashed: (items: readonly { readonly label: string }[]) => items.length === 1
    ? items[0]!.label
    : say("{name} 외 {count}개", "{name} and {count} more", { name: items[0]?.label ?? bt("원고", "Manuscript"), count: Math.max(0, items.length - 1) }),
  /** 합친 결과의 이름. 한 장으로 굽지 못하면 줄이 줄지 않으므로 묶기만 했다고 적는다. */
  merged: (count: number, front: { readonly name?: string; readonly type?: string }, bakesToSingleLayer: boolean) => {
    const unnamed = UNNAMED_LAYERS[front.type ?? ""];
    const name = front.name?.trim() || (unnamed ? bt(unnamed[0], unnamed[1]) : say("레이어 {count}장", "{count} layers", { count }));
    return bakesToSingleLayer ? say("{name} 병합", "{name} (merged)", { name }) : say("{name} 묶음(병합 보류)", "{name} (grouped, not merged)", { name });
  },
} as const;
