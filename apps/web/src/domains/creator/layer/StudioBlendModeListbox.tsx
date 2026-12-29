/**
 * Studio 합성 모드 목록(리스트박스) — 인스펙터 "혼합 모드" 선택기.
 *
 * 네이티브 <select>는 옵션 호버/포커스를 들여다볼 수 없어 Clip Studio 5.2식
 * 실시간 미리보기가 불가능하므로, 버튼 + 리스트박스로 바꾼다.
 *
 * - 항목에 마우스를 올리거나 키보드로 포커스하면 onPreview(mode)로 캔버스에
 *   해당 모드를 실시간 미리보기로 걸고, 벗어나면 onPreview(null)로 복원한다.
 * - 클릭·Enter·Space로 확정하면 onCommit(mode)으로 문서에 커밋한다.
 *   미리보기 중에는 onCommit이 절대 호출되지 않고, 이미 확정된 모드를
 *   다시 고르면 커밋 없이 닫는다(불필요한 히스토리 방지).
 * - Esc·바깥 클릭·포커스 이탈·언마운트는 커밋 없이 미리보기만 걷는다.
 */

import { Check } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import { BlendModeOverlapIcon } from "../components/StudioDrawingConceptIcons";
import {
  STUDIO_BLEND_MODE_GROUPS,
  type StudioBlendModeGroupId,
  type StudioLayerBlendModeOption,
} from "../studio-blend-preview";

import { studioBlendModeGroupName, studioBlendModeName, studioBlendModeTip } from "./studio-blend-mode-names";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

export type StudioBlendModeListboxProps = {
  /** 확정된(문서에 커밋된) 모드 id. */
  value: string;
  options: readonly StudioLayerBlendModeOption[];
  disabled?: boolean;
  /** 보이는 라벨("혼합 모드 (Blend)")의 id — 버튼의 접근성 이름으로 쓴다. */
  labelId?: string;
  onCommit: (mode: string) => void;
  /** 미리보기 시작(mode) / 복원(null). */
  onPreview: (mode: string | null) => void;
};

const FALLBACK_MODE_META: Readonly<Record<string, { readonly group: StudioBlendModeGroupId; readonly tip: string }>> = {
  "source-over": { group: "normal", tip: "아래 레이어를 그대로 덮어 씌워요." },
  multiply: { group: "darken", tip: "흰색은 투명해지고 어두워져 그림자·선화에 좋아요." },
  darken: { group: "darken", tip: "위아래 색 중 더 어두운 쪽만 골라 남겨요." },
  "color-burn": { group: "darken", tip: "깊고 묵직한 색감으로 진하게 눌러줘요." },
  screen: { group: "lighten", tip: "검정은 투명해지고 부드럽게 밝아져요." },
  lighten: { group: "lighten", tip: "위아래 색 중 더 밝은 쪽만 골라 남겨요." },
  "color-dodge": { group: "lighten", tip: "강렬한 역광·하이라이트처럼 환하게 태워요." },
  lighter: { group: "lighten", tip: "빛·불꽃·마법 효과처럼 눈부시게 더해요." },
  overlay: { group: "contrast", tip: "밝은 곳은 더 밝게, 어두운 곳은 더 진하게 입체감을 줘요." },
  "hard-light": { group: "contrast", tip: "강한 스포트라이트를 비춘 듯 대비가 또렷해져요." },
  "soft-light": { group: "contrast", tip: "은은한 간접 조명처럼 자연스럽게 대비를 줘요." },
  difference: { group: "contrast", tip: "서로 다른 색 부분이 반전돼 색다른 효과를 내요." },
  exclusion: { group: "contrast", tip: "차이 모드보다 부드러운 톤으로 색이 반전돼요." },
  hue: { group: "component", tip: "아래 명암은 지키고 색 종류(색상환)만 바꿔요." },
  saturation: { group: "component", tip: "아래 밝기·색조는 두고 색의 맑고 탁한 정도만 바꿔요." },
  color: { group: "component", tip: "흑백 명암 위에 색을 입힐 때 가장 많이 써요." },
  luminosity: { group: "component", tip: "아래 색상은 유지한 채 밝고 어두움만 덮어요." },
};

export function StudioBlendModeListbox({
  value,
  options,
  disabled = false,
  labelId,
  onCommit,
  onPreview,
}: StudioBlendModeListboxProps): ReactElement {
  const bt = useBilingual("studio.blendMode");
  const listboxId = useId();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef(new Map<string, HTMLLIElement>());
  const onPreviewRef = useRef(onPreview);
  onPreviewRef.current = onPreview;
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);

  const groupedSections = useMemo(() => {
    const byGroup = new Map<StudioBlendModeGroupId, StudioLayerBlendModeOption[]>();
    for (const grp of STUDIO_BLEND_MODE_GROUPS) byGroup.set(grp.id, []);
    for (const opt of options) {
      const groupId = opt.group ?? FALLBACK_MODE_META[opt.id]?.group ?? "normal";
      const list = byGroup.get(groupId) ?? byGroup.get("normal")!;
      list.push(opt);
    }
    return STUDIO_BLEND_MODE_GROUPS.map((grp) => ({
      ...grp,
      items: byGroup.get(grp.id) ?? [],
    })).filter((sec) => sec.items.length > 0);
  }, [options]);

  const orderedOptions = useMemo(
    () => groupedSections.flatMap((section) => section.items),
    [groupedSections],
  );

  const activeOption = orderedOptions.find((option) => option.id === activeId) ?? null;
  const valueOption = orderedOptions.find((option) => option.id === value) ?? null;
  const valueLabel = valueOption ? studioBlendModeName(bt, value, valueOption.label) : value;
  const valueGroup = valueOption?.group ?? FALLBACK_MODE_META[value]?.group ?? "normal";

  // 언마운트(선택 변경·패널 전환) 시점에 미리보기가 남아 있으면 걷는다.
  useEffect(() => {
    return () => {
      onPreviewRef.current(null);
    };
  }, []);

  const close = useCallback((focusButton: boolean) => {
    setOpen(false);
    setActiveId(null);
    onPreviewRef.current(null);
    if (focusButton) buttonRef.current?.focus();
  }, []);

  const openList = (initialActiveId: string) => {
    setOpen(true);
    setActiveId(initialActiveId);
  };

  const preview = (modeId: string) => {
    setActiveId(modeId);
    onPreview(modeId);
  };

  const focusOption = (modeId: string) => {
    optionRefs.current.get(modeId)?.focus({ preventScroll: true });
  };

  const moveActive = (delta: number) => {
    if (orderedOptions.length === 0) return;
    const currentIndex = Math.max(
      0,
      orderedOptions.findIndex((option) => option.id === (activeId ?? value)),
    );
    const nextIndex =
      (currentIndex + delta + orderedOptions.length) % orderedOptions.length;
    const next = orderedOptions[nextIndex]!;
    preview(next.id);
    focusOption(next.id);
  };

  const commit = (modeId: string) => {
    const changed = modeId !== value;
    close(true);
    if (changed) onCommit(modeId);
  };

  // 목록이 열린 동안 바깥 포인터는 커밋 없이 닫는다.
  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      if (
        wrapperRef.current
        && !wrapperRef.current.contains(event.target as Node | null)
      ) {
        close(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [open, close]);

  // 키보드: 버튼·옵션 어디에 포커스가 있어도 동작한다.
  // 닫힌 상태에서 방향키를 누르면 목록을 열고 그 방향으로 한 칸 미리본다.
  // selfId가 있으면(옵션에 포커스) Enter/Space는 그 항목을 확정하고,
  // 없으면(버튼에 포커스) 열려 있을 때 활성 항목을 확정한다.
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>, selfId?: string) => {
    if (disabled) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) openList(value);
      moveActive(event.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (event.key === "Home") {
      if (!open) return;
      event.preventDefault();
      if (orderedOptions.length > 0) {
        preview(orderedOptions[0]!.id);
        focusOption(orderedOptions[0]!.id);
      }
      return;
    }
    if (event.key === "End") {
      if (!open) return;
      event.preventDefault();
      if (orderedOptions.length > 0) {
        preview(orderedOptions[orderedOptions.length - 1]!.id);
        focusOption(orderedOptions[orderedOptions.length - 1]!.id);
      }
      return;
    }
    if (event.key === "Escape") {
      if (!open) return;
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (selfId !== undefined) {
        commit(selfId);
      } else if (!open) {
        openList(value);
      } else if (activeOption) {
        commit(activeOption.id);
      }
    }
  };

  return (
    <div
      ref={wrapperRef}
      className="relative"
      onBlur={(event) => {
        if (
          open
          && !event.currentTarget.contains(event.relatedTarget as Node | null)
        ) {
          close(false);
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-labelledby={labelId}
        onClick={() => {
          if (disabled) return;
          if (open) close(false);
          else openList(value);
        }}
        onKeyDown={(event) => handleKeyDown(event)}
        className="inline-flex min-h-8 items-center gap-1.5 rounded border border-line bg-card px-2 py-1 text-xs text-fg focus-visible:outline focus-visible:outline-accent cursor-pointer"
      >
        <BlendModeOverlapIcon category={valueGroup} className="w-4 h-3 shrink-0" />
        <span>{valueLabel}</span>
      </button>

      {open && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={bt("혼합 모드 목록", "Blend modes")}
          aria-labelledby={labelId}
          onMouseLeave={() => onPreview(null)}
          className="overscroll-contain absolute right-0 z-20 mt-1 max-h-80 w-72 overflow-y-auto rounded-lg border border-line bg-card p-1.5 shadow-lg [word-break:keep-all]"
        >
          {groupedSections.map((section) => (
            <li key={section.id} role="presentation" className="mb-1 last:mb-0">
              <div className="px-2 py-1 text-[11px] font-bold text-fg-3">
                {studioBlendModeGroupName(bt, section)}
              </div>
              <ul role="group" aria-label={studioBlendModeGroupName(bt, section)} className="space-y-0.5">
                {section.items.map((option) => {
                  const selected = option.id === value;
                  const active = option.id === activeId;
                  const tip = option.tip ?? FALLBACK_MODE_META[option.id]?.tip;
                  const name = studioBlendModeName(bt, option.id, option.label);
                  return (
                    <li
                      key={option.id}
                      id={`${listboxId}-option-${option.id}`}
                      ref={(node) => {
                        if (node) optionRefs.current.set(option.id, node);
                        else optionRefs.current.delete(option.id);
                      }}
                      role="option"
                      aria-label={name}
                      aria-selected={selected}
                      tabIndex={-1}
                      onMouseEnter={() => preview(option.id)}
                      // mousedown 기본 동작(포커스 이동)을 막아야 blur로 목록이
                      // 먼저 닫혀 클릭이 사라지지 않는다.
                      onMouseDown={(event) => event.preventDefault()}
                      onFocus={() => preview(option.id)}
                      onKeyDown={(event) => handleKeyDown(event, option.id)}
                      onClick={() => commit(option.id)}
                      className={cn(
                        "flex cursor-pointer items-start justify-between gap-2 rounded-md px-2 py-1.5 text-xs text-fg transition-colors duration-150 [contain-intrinsic-block-size:auto_3rem] [content-visibility:auto] motion-reduce:transition-none",
                        active && "bg-raised",
                        selected && "bg-accent-soft/45 font-semibold",
                      )}
                    >
                      <span className="flex min-w-0 items-start gap-2">
                        <BlendModeOverlapIcon category={section.id} className="mt-0.5 w-5 h-3.5 shrink-0" />
                        <span className="min-w-0">
                          <span className="block text-xs text-fg">{name}</span>
                          {tip ? (
                            <span className="block text-[11px] font-normal leading-snug text-fg-3">
                              {studioBlendModeTip(bt, option.id, tip)}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      {selected && <Check size={13} className="mt-0.5 shrink-0 text-accent" aria-hidden />}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
