import { SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { TitleFilterPanel } from "@/shared/components/title-filter-panel";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { countActiveTitleFilters, type TitleFilterState } from "@/shared/lib/title-filters";
import type { PlatformId } from "@/shared/lib/types";
import { CALENDAR_BM_FILTERS, type CalendarBmFilterId } from "@/shared/navigation/webtoon-platform-router-ux-model";

import "./calendar-page-layout.css";

const BM_SCENE: Readonly<Record<CalendarBmFilterId, SceneId>> = {
  all: "wall", "wait-free": "wristwatch", free: "door", new: "unveil", completed: "summit",
};

type PlatformCoverage = { id: PlatformId; label: string; color: string; count: number };
interface CalendarFiltersProps {
  filters: TitleFilterState;
  onChange: (filters: TitleFilterState) => void;
  onPreset: (preset: CalendarBmFilterId) => void;
  platforms: readonly PlatformCoverage[];
  savedCount: number;
  remember: boolean;
  onToggleRemember: () => void;
}

/** 기억한 필터·수동 변경·초기화를 실제 값과 대조해 오래된 프리셋 선택 표시를 방지한다. */
function calendarPresetForFilters(filters: TitleFilterState): CalendarBmFilterId | null {
  const { pricing, status, yearRange } = filters;
  if (!status.length && !yearRange) {
    if (!pricing.length) return "all";
    if (pricing.length === 1 && pricing[0] === "wait-free") return "wait-free";
    if (pricing.length === 1 && pricing[0] === "free") return "free";
  }
  if (!pricing.length && status.length === 1) {
    if (status[0] === "completed" && !yearRange) return "completed";
    const currentYear = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
    if (status[0] === "ongoing" && yearRange?.[0] === currentYear - 1 && yearRange[1] === currentYear) return "new";
  }
  return null;
}

export function CalendarFilters({ filters, onChange, onPreset, platforms, savedCount, remember, onToggleRemember }: CalendarFiltersProps) {
  const bt = useBilingual("CalendarPage");
  const [open, setOpen] = useState(false);
  const activePreset = calendarPresetForFilters(filters);
  // 이용권·연재 방식은 이름표 글자가 이미 말한다. 그 밖에 켜 둔 조건만 수로 덧붙인다.
  const extraCount = countActiveTitleFilters({ ...filters, pricing: [], status: [], yearRange: null });
  const controlsRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);
  const closePanel = () => {
    setOpen(false);
    controlsRef.current?.querySelector("button")?.focus();
  };
  const copy: Record<CalendarBmFilterId, readonly [string, string]> = {
    all: ["전체 연재작", "All series"],
    "wait-free": ["기다리면 무료", "Wait-free"],
    free: ["무료 공개", "Free to read"],
    // 기존 프리셋의 실제 연도 범위를 표시한다. 월 단위 신작이라고 오해시키지 않는다.
    new: [
      `${Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date())) - 1}·${Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()))} 신작`,
      `New releases in ${Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date())) - 1}–${Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()))}`,
    ],
    completed: ["완결 정주행", "Completed series"],
  };

  const presetName = activePreset ? bt(...copy[activePreset]) : bt("직접 고른 조건", "Custom");
  const menuName = bt("이용권·연재 방식", "Access and release type");

  return (
    <div className="calendar-controls" ref={controlsRef}>
      <div data-testid="calendar-bm-filter-bar">
        <MoreMenu
          label={extraCount > 0 ? bt(`${menuName}, 필터 ${extraCount}개 적용 중`, `${menuName}, ${extraCount} filters applied`) : menuName}
          text={extraCount > 0 ? `${presetName} +${extraCount}` : presetName}
          items={[
            ...CALENDAR_BM_FILTERS.map(({ id }) => ({ id, label: bt(...copy[id]), scene: BM_SCENE[id], active: activePreset === id, onSelect: () => onPreset(id) })),
            { id: "panel", label: bt("필터 더 보기", "More filters"), icon: SlidersHorizontal, opensPanel: true, onSelect: () => setOpen(true) },
          ]}
        />
      </div>
      {open && <section className="calendar-filter-panel" aria-label={bt("연재 조건과 플랫폼", "Release conditions and platforms")}>
        <button ref={closeRef} type="button" className="calendar-filter-close" onClick={closePanel}>
          <X size={16} aria-hidden="true" />
          {bt("필터 닫기", "Close filters")}
        </button>
        {platforms.length > 0 && <div>
          <div className="calendar-platform-heading">
            <p>{bt("표시할 플랫폼", "Platforms to show")}</p>
            {filters.platforms.length > 0 && <button type="button" onClick={() => onChange({ ...filters, platforms: [] })}>{bt("전체 보기", "Show all")}</button>}
          </div>
          <div className="calendar-platform-options" role="group" aria-label={bt("플랫폼 선택", "Choose platforms")}>
            {platforms.map((platform) => <button key={platform.id} type="button" className="calendar-platform-option" aria-pressed={filters.platforms.includes(platform.id)} onClick={() => onChange({
              ...filters, platforms: filters.platforms.includes(platform.id) ? filters.platforms.filter((id) => id !== platform.id) : [...filters.platforms, platform.id],
            })}>
              <span aria-hidden="true" className="calendar-platform-dot" style={{ backgroundColor: platform.color }} />
              {platform.label}<span className="numeral">{platform.count}</span>
            </button>)}
          </div>
        </div>}
        <TitleFilterPanel value={filters} onChange={onChange} facets={["saved", "genre", "pricing", "age", "minRating", "tag"]} savedCount={savedCount} remember={remember} onToggleRemember={onToggleRemember} />
      </section>}
    </div>
  );
}
