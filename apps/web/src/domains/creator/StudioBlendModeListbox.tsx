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
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import type { StudioLayerBlendModeOption } from "./studio-blend-preview";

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

export function StudioBlendModeListbox({
  value,
  options,
  disabled = false,
  labelId,
  onCommit,
  onPreview,
}: StudioBlendModeListboxProps): ReactElement {
  const listboxId = useId();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef(new Map<string, HTMLLIElement>());
  const onPreviewRef = useRef(onPreview);
  onPreviewRef.current = onPreview;
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);

  const activeOption = options.find((option) => option.id === activeId) ?? null;
  const valueLabel =
    options.find((option) => option.id === value)?.label ?? value;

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
    if (options.length === 0) return;
    const currentIndex = Math.max(
      0,
      options.findIndex((option) => option.id === (activeId ?? value)),
    );
    const nextIndex =
      (currentIndex + delta + options.length) % options.length;
    const next = options[nextIndex]!;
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
      if (options.length > 0) {
        preview(options[0]!.id);
        focusOption(options[0]!.id);
      }
      return;
    }
    if (event.key === "End") {
      if (!open) return;
      event.preventDefault();
      if (options.length > 0) {
        preview(options[options.length - 1]!.id);
        focusOption(options[options.length - 1]!.id);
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
        className="rounded border border-line bg-card px-2 py-1 text-xs text-fg focus-visible:outline focus-visible:outline-accent cursor-pointer"
      >
        {valueLabel}
      </button>

      {open && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label="혼합 모드 목록"
          aria-labelledby={labelId}
          onMouseLeave={() => onPreview(null)}
          className="absolute right-0 z-20 mt-1 max-h-72 w-60 overflow-y-auto rounded-lg border border-line bg-card p-1 shadow-lg"
        >
          {options.map((option) => {
            const selected = option.id === value;
            const active = option.id === activeId;
            return (
              <li
                key={option.id}
                id={`${listboxId}-option-${option.id}`}
                ref={(node) => {
                  if (node) optionRefs.current.set(option.id, node);
                  else optionRefs.current.delete(option.id);
                }}
                role="option"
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
                  "flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-xs text-fg",
                  active && "bg-raised",
                  selected && "font-semibold",
                )}
              >
                <span>{option.label}</span>
                {selected && <Check size={13} aria-hidden />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
