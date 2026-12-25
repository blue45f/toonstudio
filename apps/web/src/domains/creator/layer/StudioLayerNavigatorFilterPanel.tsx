import { Layers3, X } from "lucide-react";

import { StudioLayerFilterPresetShelf } from "./StudioLayerFilterPresetShelf";
import {
  STUDIO_LAYER_FLAGS,
  STUDIO_LAYER_KINDS,
  STUDIO_LAYER_SMART_VIEWS,
  type StudioLayerFlag,
  type StudioLayerNavigatorFilters,
} from "./studio-layer-navigator";
import {
  studioLayerColorName,
  studioLayerFlagName,
  studioLayerKindName,
  studioLayerRoleName,
  studioLayerSmartViewDescription,
  studioLayerSmartViewName,
} from "./studio-layer-names";
import { STUDIO_LAYER_COLORS, STUDIO_LAYER_ROLES } from "./studio-layer-role-color";
import {
  STUDIO_LAYER_NAVIGATOR_FOCUS_RING as focusRing,
  STUDIO_LAYER_NAVIGATOR_KIND_ICONS as KIND_ICONS,
} from "./studio-layer-navigator-row-ui";

import type { ChangeEvent, RefObject } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const compactControl = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors [word-break:keep-all] hover:bg-raised disabled:cursor-not-allowed disabled:opacity-40",
  focusRing
);

export interface StudioLayerNavigatorFilterPanelProps {
  id: string;
  panelRef: RefObject<HTMLDivElement | null>;
  triggerRef: RefObject<HTMLButtonElement | null>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: StudioLayerNavigatorFilters;
  setFilters: (
    updater: (current: StudioLayerNavigatorFilters) => StudioLayerNavigatorFilters
  ) => void;
  onReset: () => void;
  filterActive: boolean;
  stats: { referenced: number; masked: number; ai: number };
}

export function StudioLayerNavigatorFilterPanel({
  id,
  panelRef,
  triggerRef,
  open,
  onOpenChange,
  filters,
  setFilters,
  onReset,
  filterActive,
  stats,
}: StudioLayerNavigatorFilterPanelProps) {
  const bt = useBilingual("studio.layerFilter");
  const activeSmartView = filters.smart ?? "all";
  const activeDetailFilterCount =
    (filters.visibility !== "all" ? 1 : 0) +
    (filters.lock !== "all" ? 1 : 0) +
    (filters.role !== "all" ? 1 : 0) +
    (filters.color !== "all" ? 1 : 0) +
    filters.flags.length;

  const [notBefore, notAfter] = bt(
    "공백은 AND, 쉼표는 같은 필드 안의 OR, 앞의 {minus}는 제외예요. 따옴표로 공백이 있는 이름을 묶을 수 있어요.",
    "A space means AND, a comma means OR within one field, and a leading {minus} means NOT. Put names with spaces in quotes.",
  ).split("{minus}");

  function toggleFilterFlag(flag: StudioLayerFlag) {
    setFilters((current) => ({
      ...current,
      flags: current.flags.includes(flag)
        ? current.flags.filter((candidate) => candidate !== flag)
        : [...current.flags, flag],
    }));
  }

  return (
    <div
      id={id}
      ref={panelRef}
      role="dialog"
      aria-label={bt("레이어 필터", "Layer filters")}
      aria-modal="false"
      tabIndex={-1}
      hidden={!open}
      className={cn(
        "absolute inset-x-2 z-30 max-h-[min(36rem,62dvh)] overflow-y-auto overscroll-contain rounded-xl border border-line bg-panel p-3 shadow-2xl [word-break:keep-all]",
        filterActive ? "top-[9.5rem]" : "top-[7.75rem]"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-fg">{bt("레이어 필터", "Layer filters")}</p>
          <p className="text-xs text-fg-3">{bt("구조 필터와 검색 조건을 조합해 대형 원고를 빠르게 좁혀요.", "Combine filters with search to narrow down a large page quickly.")}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            onOpenChange(false);
            triggerRef.current?.focus();
          }}
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-md text-fg-3 hover:bg-raised hover:text-fg",
            focusRing
          )}
          aria-label={bt("레이어 필터 닫기", "Close layer filters")}
        >
          <X size={14} />
        </button>
      </div>

      <fieldset className="mt-3">
        <legend className="mb-1 text-xs font-bold text-fg-2">{bt("스마트 보기", "Smart views")}</legend>
        <div className="grid grid-cols-2 gap-1">
          {STUDIO_LAYER_SMART_VIEWS.map((view) => (
            <button
              key={view}
              type="button"
              data-studio-layer-smart-view={view}
              onClick={() =>
                setFilters((current) => {
                  if (view === "all") {
                    const next: StudioLayerNavigatorFilters = { ...current };
                    delete next.smart;
                    return next;
                  }
                  return { ...current, smart: view };
                })
              }
              aria-pressed={activeSmartView === view}
              aria-describedby={`${id}-smart-view-description`}
              className={cn(
                compactControl,
                "justify-start text-left",
                activeSmartView === view && "border-accent bg-accent-soft text-accent"
              )}
              title={studioLayerSmartViewDescription(bt, view)}
            >
              {studioLayerSmartViewName(bt, view)}
            </button>
          ))}
        </div>
        <p
          id={`${id}-smart-view-description`}
          aria-live="polite"
          className="mt-1.5 rounded-md bg-raised/70 px-2 py-1.5 text-xs leading-relaxed text-fg-3"
        >
          {studioLayerSmartViewDescription(bt, activeSmartView)}
        </p>
      </fieldset>

      <fieldset className="mt-3">
        <legend className="mb-1 text-xs font-bold text-fg-2">{bt("종류", "Type")}</legend>
        <div className="grid grid-cols-3 gap-1">
          {STUDIO_LAYER_KINDS.map((kind) => {
            const Icon = kind === "all" ? Layers3 : KIND_ICONS[kind];
            return (
              <button
                key={kind}
                type="button"
                onClick={() => setFilters((current) => ({ ...current, kind }))}
                aria-pressed={filters.kind === kind}
                className={cn(
                  compactControl,
                  "justify-start",
                  filters.kind === kind && "border-accent bg-accent-soft text-accent"
                )}
              >
                <Icon size={12} /> {studioLayerKindName(bt, kind)}
              </button>
            );
          })}
        </div>
      </fieldset>

      <details className="mt-3 border-t border-line pt-1.5">
        <summary
          className={cn(
            "flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-md text-xs font-bold text-fg-2",
            focusRing
          )}
        >
          <span>{bt("세부 조건 필터", "Detailed filters")}</span>
          {activeDetailFilterCount > 0 ? (
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-bold tabular-nums text-accent">
              {bt(`${activeDetailFilterCount}개 적용`, `${activeDetailFilterCount} active`)}
            </span>
          ) : (
            <span className="text-xs font-normal text-fg-3">
              {bt("표시·잠금·역할·색·상태", "Visibility, lock, role, color, state")}
            </span>
          )}
        </summary>
        <div className="mt-2 space-y-3 pb-1">
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-bold text-fg-2">
              {bt("표시 상태", "Visibility")}
              <select
                value={filters.visibility}
                onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                  setFilters((current) => ({
                    ...current,
                    visibility: event.target.value as StudioLayerNavigatorFilters["visibility"],
                  }))
                }
                className={cn(
                  "mt-1 min-h-11 w-full rounded-md border border-line bg-card px-2 text-xs text-fg",
                  focusRing
                )}
              >
                <option value="all">{bt("전체", "All")}</option>
                <option value="visible">{bt("표시만", "Shown only")}</option>
                <option value="hidden">{bt("숨김만", "Hidden only")}</option>
              </select>
            </label>
            <label className="text-xs font-bold text-fg-2">
              {bt("잠금 상태", "Lock")}
              <select
                value={filters.lock}
                onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                  setFilters((current) => ({
                    ...current,
                    lock: event.target.value as StudioLayerNavigatorFilters["lock"],
                  }))
                }
                className={cn(
                  "mt-1 min-h-11 w-full rounded-md border border-line bg-card px-2 text-xs text-fg",
                  focusRing
                )}
              >
                <option value="all">{bt("전체", "All")}</option>
                <option value="locked">{bt("잠김만", "Locked only")}</option>
                <option value="unlocked">{bt("잠금 해제만", "Unlocked only")}</option>
              </select>
            </label>
            <label className="text-xs font-bold text-fg-2">
              {bt("작업 역할", "Role")}
              <select
                value={filters.role}
                onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                  setFilters((current) => ({
                    ...current,
                    role: event.target.value as StudioLayerNavigatorFilters["role"],
                  }))
                }
                className={cn(
                  "mt-1 min-h-11 w-full rounded-md border border-line bg-card px-2 text-xs text-fg",
                  focusRing
                )}
              >
                <option value="all">{bt("전체 역할", "All roles")}</option>
                <option value="unassigned">{bt("역할 없음", "No role")}</option>
                {STUDIO_LAYER_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {studioLayerRoleName(bt, role)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-bold text-fg-2">
              {bt("색 라벨", "Color label")}
              <select
                value={filters.color}
                onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                  setFilters((current) => ({
                    ...current,
                    color: event.target.value as StudioLayerNavigatorFilters["color"],
                  }))
                }
                className={cn(
                  "mt-1 min-h-11 w-full rounded-md border border-line bg-card px-2 text-xs text-fg",
                  focusRing
                )}
              >
                <option value="all">{bt("전체 색", "All colors")}</option>
                <option value="none">{bt("색 없음", "No color")}</option>
                {STUDIO_LAYER_COLORS.map((color) => (
                  <option key={color} value={color}>
                    {studioLayerColorName(bt, color)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <fieldset>
            <legend className="mb-1 text-xs font-bold text-fg-2">{bt("전문 상태", "Properties")}</legend>
            <div className="grid grid-cols-2 gap-1.5">
              {STUDIO_LAYER_FLAGS.map((flag) => (
                <label
                  key={flag}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-md border border-line bg-card px-2.5 text-xs text-fg-2 hover:bg-raised",
                    focusRing
                  )}
                >
                  <input
                    type="checkbox"
                    checked={filters.flags.includes(flag)}
                    onChange={() => toggleFilterFlag(flag)}
                    className="size-4 accent-accent"
                  />
                  {studioLayerFlagName(bt, flag)}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </details>

      <details className="mt-2 border-t border-line pt-1">
        <summary className={cn("flex min-h-11 cursor-pointer items-center rounded-md text-xs font-bold text-fg-2", focusRing)}>
          {bt("고급 검색 문법", "Advanced search")}
        </summary>
        <div className="mt-1 space-y-1.5 pb-1 text-xs leading-relaxed text-fg-3">
          <p>{notBefore}<code className="text-fg-2">-</code>{notAfter}</p>
          <code className="block rounded bg-card px-2 py-1 text-fg-2">kind:draw role:lineart -is:hidden</code>
          <code className="block rounded bg-card px-2 py-1 text-fg-2">group:&quot;{bt("주인공 선화", "Hero lines")}&quot; opacity:&lt;50%</code>
          <code className="block rounded bg-card px-2 py-1 text-fg-2">is:mask-disabled</code>
          <code className="block rounded bg-card px-2 py-1 text-fg-2">kind:image,bubble view:attention</code>
          <p>{bt("필드:", "Fields:")} <span className="text-fg-2">kind, role, color, group, name, text, id, is/has, opacity, view</span></p>
        </div>
      </details>

      <StudioLayerFilterPresetShelf filters={filters} setFilters={setFilters} />

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-2">
        <span className="text-xs tabular-nums text-fg-3">
          {formatI18nTemplate(bt("참조 {referenced} · 마스크 {masked} · AI {ai}", "Reference {referenced} · Mask {masked} · AI {ai}"), stats)}
        </span>
        <button type="button" onClick={onReset} className={compactControl}>
          {bt("필터 초기화", "Reset filters")}
        </button>
      </div>
    </div>
  );
}
