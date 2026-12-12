import { CharacterShaperSheetTabs } from "./CharacterShaperSheetTabs";

import type { ReactNode, RefObject } from "react";
import type { CharacterSlotKind } from "./character-shaper-contract";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 긴 카드 목록 아래에 편집기가 묻히지 않도록 같은 자리에 번갈아 표시한다.
 * 목록의 검색 조건과 스크롤은 유지하고 정밀 도구는 필요한 동안에만 마운트한다. */
export function CharacterInspectorTabs({ id, presetScrollRef, inspectorOpen, select, shelf, inspector, slot }: {
  readonly id: string;
  readonly presetScrollRef: RefObject<HTMLDivElement | null>;
  readonly inspectorOpen: boolean;
  readonly select: (open: boolean) => void;
  readonly shelf: ReactNode;
  readonly inspector: ReactNode;
  readonly slot: CharacterSlotKind;
}) {
  const bt = useBilingual("CharacterInspectorTabs");
  const active = inspectorOpen ? "inspector" : "shelf";
  const label = bt("정밀 조절", "Fine controls");
  return <>
    <div className="flex shrink-0 border-b border-line px-2 py-1">
      <CharacterShaperSheetTabs tabs={[{ id: "shelf", label: bt("프리셋", "Presets") }, { id: "inspector", label }]}
        active={active} idBase={id} onSelect={tab => select(tab === "inspector")} />
    </div>
    <div id={id + "-panel"} role="tabpanel" aria-labelledby={id + "-" + active} className="min-h-0 min-w-0 flex-1">
      <div ref={presetScrollRef} data-character-reference-scroll="true" hidden={inspectorOpen}
        className="h-full min-h-0 min-w-0 overflow-y-auto overscroll-contain">
        <div data-character-reference-shelf="true" className="relative min-w-0">{shelf}</div>
      </div>
      {inspectorOpen && <aside key={slot} id={id} aria-label={label} data-character-shaper-inspector="column"
        className="h-full min-h-0 min-w-0 overflow-y-auto overscroll-contain">{inspector}</aside>}
    </div>
  </>;
}
