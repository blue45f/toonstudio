import { LayoutGrid } from "lucide-react";

import {
  MARKET_RESOURCE_FAMILIES,
  type MarketResourceFamily,
  type MarketResourceFamilyId,
} from "../models/market-resource-taxonomy";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

/** 선택기 한 칸 — `all`은 작업군을 고르지 않은 "전체". */
export type MarketFamilyChoice = MarketResourceFamilyId | "all";

/**
 * 칸을 눌렀을 때의 동작.
 * - `link`: 다른 화면(탐색 결과)으로 이동한다. 선택된 칸은 `aria-current="page"`.
 * - `button`: 같은 화면의 필터를 바꾼다(검색어 등 다른 조건 유지). 이름표 하나로 접히고, 누르면 갈래가 열린다.
 */
export type MarketFamilyPickerTarget =
  | { readonly kind: "link"; readonly hrefFor: (family: MarketResourceFamily | null) => string }
  | { readonly kind: "button"; readonly onSelect: (family: MarketResourceFamily | null) => void };

export interface MarketFamilyPickerProps {
  /** 현재 선택된 칸. 아무것도 표시하지 않으려면 null. */
  readonly selected: MarketFamilyChoice | null;
  readonly target: MarketFamilyPickerTarget;
  /** 묶음 이름으로 쓸 화면에 보이는 제목 요소의 id. */
  readonly labelledBy: string;
  readonly className?: string;
}

/** 이름보다 빨리 읽히는 그림. 한 목록 안에서 겹치지 않는다. */
const CHOICE_SCENES: Record<MarketFamilyChoice, SceneId> = {
  all: "cabinet",
  template: "ninepanels",
  "2d": "store",
  "3d": "model",
  brush: "brushes",
  look: "swatchwall",
};

const CHOICES: ReadonlyArray<{
  readonly id: MarketFamilyChoice;
  readonly family: MarketResourceFamily | null;
}> = [
  { id: "all", family: null },
  ...MARKET_RESOURCE_FAMILIES.map((family) => ({ id: family.id, family })),
];

function chipClass(selected: boolean): string {
  return cn(
    // 좁은 화면에서도 버튼 폭을 강제 압축하지 않고 자연스럽게 줄바꿈해 겹침 0건을 유지한다.
    "inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border px-3 text-xs font-medium transition-colors duration-150",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 sm:px-3.5",
    selected
      ? "border-accent/55 bg-accent-soft text-accent"
      : "border-line bg-card text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg",
  );
}

function FamilyIcon({
  family,
  selected,
}: {
  readonly family: MarketResourceFamily;
  readonly selected: boolean;
}) {
  const Icon = family.icon;
  return (
    <Icon
      className={cn("size-4 shrink-0", selected ? "text-accent" : "text-fg-3")}
      aria-hidden="true"
    />
  );
}

/**
 * 마켓 작업군 선택기 — 마켓 홈(바로가기 링크)과 탐색(필터 버튼)이 같은 모양·순서·라벨을 쓰게 한다.
 */
export function MarketFamilyPicker({
  selected,
  target,
  labelledBy,
  className,
}: MarketFamilyPickerProps) {
  const bt = useBilingual("MarketFamilyPicker");
  if (target.kind === "button") {
    const items = CHOICES.map(({ id, family }) => ({
      id,
      label: family ? bt(family.label, family.labelEn) : bt("전체", "All"),
      icon: family?.icon ?? LayoutGrid,
      scene: CHOICE_SCENES[id],
      active: selected === id,
      onSelect: () => target.onSelect(family),
    }));
    const current = items.find((item) => item.active)?.label ?? bt("종류", "Type");
    return (
      <div role="group" aria-labelledby={labelledBy} className={className}>
        <MoreMenu label={bt(`소재 종류: ${current}`, `Material type: ${current}`)} text={current} items={items} />
      </div>
    );
  }
  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      className={cn("flex w-full flex-wrap items-center gap-2", className)}
    >
      {CHOICES.map(({ id, family }) => {
        const isSelected = selected === id;
        const content = (
          <>
            {family ? <FamilyIcon family={family} selected={isSelected} /> : null}
            <span className="truncate">
              {family ? bt(family.label, family.labelEn) : bt("전체", "All")}
            </span>
          </>
        );
        return (
          <Link
            key={id}
            href={target.hrefFor(family)}
            aria-current={isSelected ? "page" : undefined}
            className={chipClass(isSelected)}
          >
            {content}
          </Link>
        );
      })}
    </div>
  );
}
