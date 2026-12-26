import { Clapperboard, Columns2, History, Images, Layers, SlidersHorizontal, Zap } from "lucide-react";

import type { ProcessCompareMode, ProcessComparePresetId } from "./process-compare-model";

export const MODE_ICONS: Record<ProcessCompareMode, typeof Columns2> = {
  panes: Columns2,
  slider: SlidersHorizontal,
  blink: Zap,
  overlay: Layers,
};

export const MODE_COPY: Record<ProcessCompareMode, { ko: string; en: string }> = {
  panes: { ko: "나란히 보기", en: "Side by side" },
  slider: { ko: "비포·애프터", en: "Before / After" },
  blink: { ko: "깜빡임 비교", en: "Blink compare" },
  overlay: { ko: "오버레이", en: "Overlay" },
};

/** 검수 프리셋 3종 아이콘 (FLAGSHIP §5.7). 라벨은 모델의 PROCESS_COMPARE_PRESET_LABELS가 정본. */
export const PRESET_ICONS: Record<ProcessComparePresetId, typeof History> = {
  "previous-episode": History,
  "storyboard": Clapperboard,
  "external-brief": Images,
};

/** 프리셋 상대 소스가 풀에 없을 때의 안내 문구. 기준 원고가 없을 때는 공통 문구를 쓴다. */
export const PRESET_NO_COUNTERPART_COPY: Record<ProcessComparePresetId, { ko: string; en: string }> = {
  "previous-episode": {
    ko: "지난 회차 페이지가 소스 풀에 없어요. 이전 회차 페이지를 풀에 추가하면 바로 비교할 수 있어요.",
    en: "No previous-episode page is in the source pool yet. Add one to the pool to compare right away.",
  },
  "storyboard": {
    ko: "콘티 리비전이 소스 풀에 없어요. 콘티 버전이 불러와지면 바로 비교할 수 있어요.",
    en: "No storyboard revision is in the source pool yet. Load the storyboard version to compare.",
  },
  "external-brief": {
    ko: "시안(외부 이미지)이 소스 풀에 없어요. 아래에서 파일이나 주소를 추가해 주세요.",
    en: "No client draft (external image) is in the source pool yet. Add a file or URL below.",
  },
};
