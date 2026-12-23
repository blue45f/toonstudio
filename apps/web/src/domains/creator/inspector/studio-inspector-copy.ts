import { Layers3, PanelsTopLeft, SlidersHorizontal, type LucideIcon } from "lucide-react";

import type { StudioInspectorPrimaryTab } from "../studio-inspector-layout";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/**
 * 한 개념은 한 이름으로 부른다. 내부 모델의 properties/document 이름은 유지하되,
 * 화면에서는 사용자가 지금 무엇을 바꾸는지 바로 이해할 수 있는 말로 표시한다.
 */
const COPY = {
  panelTitle: ["studio.inspector.panel.title", "설정", "Settings"],
  panelHint: ["studio.inspector.panel.hint", "선택 항목, 레이어, 페이지 설정을 한곳에서 바꿔요", "Change selection, layer, and page settings in one place"],
  tabTarget: ["studio.inspector.tab.target", "선택 항목", "Selection"],
  tabLayers: ["studio.inspector.tab.layers", "레이어", "Layers"],
  tabDocument: ["studio.inspector.tab.document", "페이지", "Pages"],
  tablist: ["studio.inspector.tablist", "스튜디오 설정", "Studio settings"],
  search: ["studio.inspector.search", "찾기", "Search"],
  searchLabel: ["studio.inspector.search.label", "기능·설정 찾기", "Find features and settings"],
  close: ["studio.inspector.close", "설정 닫기", "Close settings"],
  openTarget: ["studio.inspector.openTarget", "설정 열기", "Open settings"],
  openTargetSelection: ["studio.inspector.openTarget.selection", "선택한 그림, 글자, 말풍선의 설정을 바로 열어요", "Open settings for the selected art, text, or balloon"],
  openTargetTool: ["studio.inspector.openTarget.tool", "지금 그리기 도구의 설정을 바로 열어요", "Open settings for the current drawing tool"],
  currentTool: ["studio.inspector.currentTool", "현재 도구 설정", "Current tool settings"],
  publishTitle: ["studio.inspector.publish.title", "작품 정보", "Work details"],
  publishHint: ["studio.inspector.publish.hint", "작품 정보와 게시 준비에 필요한 내용을 확인해요", "Check work details and what publishing needs"],
  publishBack: ["studio.inspector.publish.back", "편집으로 돌아가기", "Back to editing"],
  imageTablist: ["studio.inspector.imageTablist", "이미지 설정", "Image settings"],
  documentTablist: ["studio.inspector.documentTablist", "페이지 설정", "Page settings"],
  summaryLayers: ["studio.inspector.summary.layers", "순서, 그룹, 표시 상태", "Order, groups, visibility"],
  summaryPublish: ["studio.inspector.summary.publish", "게시 준비", "Publishing prep"],
  summaryDrawing: ["studio.inspector.summary.drawing", "현재 도구", "Current tool"],
  summaryEmpty: ["studio.inspector.summary.empty", "그림, 글자, 말풍선을 선택하면 설정을 바꿀 수 있어요", "Select art, text, or a balloon to change its settings"],
  summaryElement: ["studio.inspector.summary.element", "선택 항목", "Selection"],
  pin: ["studio.inspector.panel.pin", "현재 전문 탭 고정", "Pin the current pro tab"],
  unpin: ["studio.inspector.panel.unpin", "선택에 따라 전문 탭 다시 전환", "Switch pro tabs with the selection again"],
  pinned: ["studio.inspector.panel.pinned", "전문 탭 고정", "Pro tab pinned"],
  pinnedHint: ["studio.inspector.panel.pinnedHint", "선택이 바뀌어도 이미지 전문 탭을 그대로 둬요", "Keeps the image pro tab when the selection changes"],
  options: ["studio.inspector.panel.options", "작업 패널 구성", "Panel layout"],
  closeOptions: ["studio.inspector.panel.options.close", "작업 패널 구성 닫기", "Close panel layout"],
  optionsHint: ["studio.inspector.panel.optionsHint", "자주 쓰는 탭만 남기고 패널 높이를 줄일 수 있어요", "Keep only the tabs you use and make the panel shorter"],
  visibleTabs: ["studio.inspector.panel.visibleTabs", "표시할 탭", "Visible tabs"],
  compactTabs: ["studio.inspector.panel.compactTabs", "탭 이름을 아이콘으로 접기", "Show tabs as icons"],
  compactTabsHint: ["studio.inspector.panel.compactTabsHint", "보조 기술이 읽는 탭 이름은 그대로 두고 세로 공간만 줄여요", "Saves height; screen readers still hear the tab names"],
  dockSide: ["studio.inspector.panel.dockSide", "패널을 왼쪽에 배치", "Dock the panel on the left"],
  dockSideHint: ["studio.inspector.panel.dockSideHint", "데스크톱에서 작업 패널을 캔버스 왼쪽에 고정해요", "On desktop, keeps the panel left of the canvas"],
  resetPanel: ["studio.inspector.panel.reset", "패널 기본값 복원", "Reset panel"],
  hiddenSearchHint: ["studio.inspector.panel.hiddenSearchHint", "숨긴 탭도 기능·설정 찾기로 열면 다시 나타나요", "Hidden tabs come back when you open them from search"],
} as const satisfies Record<string, readonly [string, string, string]>;

export type StudioInspectorCopyKey = keyof typeof COPY;

export function useInspectorCopy(): (key: StudioInspectorCopyKey) => string {
  const t = useT(), bt = useBilingual("studio.inspector");
  return (key) => {
    const [localeKey, ko, en] = COPY[key];
    const text = t(localeKey, ko);
    // 로케일 팩에 키가 없으면 한국어 원문이 돌아온다 — 그때는 이 표의 영어 짝을 쓴다.
    return text === localeKey || text === ko ? bt(ko, en) : text;
  };
}

export const PRIMARY_TAB_ICONS: Readonly<Record<StudioInspectorPrimaryTab, LucideIcon>> = {
  properties: SlidersHorizontal,
  layers: Layers3,
  document: PanelsTopLeft,
};

export const PRIMARY_TAB_COPY: Readonly<Record<StudioInspectorPrimaryTab, StudioInspectorCopyKey>> = {
  properties: "tabTarget",
  layers: "tabLayers",
  document: "tabDocument",
};
