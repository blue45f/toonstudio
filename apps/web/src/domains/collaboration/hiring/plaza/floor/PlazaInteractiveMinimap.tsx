/**
 * 구인 광장 인터랙티브 6구역 공간 미니맵.
 * - 세로형(모바일)은 실제 무대 폭 안에 펼치고 오른쪽 [전체 보기] 44px 단추와 여백을 남겨 닫기 조작이 겹치지 않게 한다.
 * - 구역 칸을 누르면 해당 직군 분야 중심으로 바로 걸어간다. 모든 인터랙션 버튼은 44×44px 이상이다.
 */

import { Map as MapIcon, X } from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState } from "react";

import { usePlazaCopy } from "../plaza-copy";
import { isSlotFull } from "../plaza-fit";
import { PLAZA_GUILD_ICONS, PLAZA_ZONE_ORDER, PLAZA_ZONE_PIGMENT, zoneOfRole } from "../plaza-guild-icons";
import { PLAZA_ZONE_ROOM_ART } from "../plaza-room-art-catalog";
import type { PlazaPerson, PlazaPost, PlazaVisualMode, PlazaZoneId } from "../plaza-types";

export interface PlazaInteractiveMinimapProps {
  readonly portrait: boolean;
  readonly activeZone: PlazaZoneId | null;
  readonly visualMode?: PlazaVisualMode;
  readonly people: readonly PlazaPerson[];
  readonly posts: readonly PlazaPost[];
  readonly onWalkToZone: (zone: PlazaZoneId) => void;
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
}

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";

export const PlazaInteractiveMinimap = memo(function PlazaInteractiveMinimap({
  portrait,
  activeZone,
  visualMode = "studio",
  people,
  posts,
  onWalkToZone,
  open: controlledOpen,
  onOpenChange,
}: PlazaInteractiveMinimapProps) {
  const { pc, zoneLabel } = usePlazaCopy();
  const isBlueprint = visualMode === "blueprint";
  const [openDesktop, setOpenDesktop] = useState(false);
  const [openMobile, setOpenMobile] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : portrait ? openMobile : openDesktop;

  const rootRef = useRef<HTMLDivElement>(null);
  const closedToggleRef = useRef<HTMLButtonElement>(null);
  const openToggleRef = useRef<HTMLButtonElement>(null);
  const prevOpenRef = useRef(open);
  const restoreFocusRef = useRef(false);

  const setOpen = useCallback(
    (next: boolean, restoreFocus = false) => {
      if (!next && restoreFocus) {
        restoreFocusRef.current = true;
      }
      if (!isControlled) {
        if (portrait) setOpenMobile(next);
        else setOpenDesktop(next);
      }
      onOpenChange?.(next);
    },
    [isControlled, portrait, onOpenChange],
  );

  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    if (!wasOpen && open) {
      openToggleRef.current?.focus({ preventScroll: true });
    } else if (wasOpen && !open && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      closedToggleRef.current?.focus({ preventScroll: true });
    }
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.stopPropagation();
      setOpen(false, true);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target && rootRef.current?.contains(target)) return;
      const hadFocusInside = Boolean(rootRef.current?.contains(document.activeElement));
      const clickedInteractive = Boolean(
        target?.closest("button, a, input, select, textarea, [data-testid='plaza-spatial-floor-canvas']"),
      );
      setOpen(false, hadFocusInside && !clickedInteractive);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, setOpen]);

  const peopleByZone = new Map<PlazaZoneId, number>();
  for (const person of people) {
    peopleByZone.set(person.zone, (peopleByZone.get(person.zone) ?? 0) + 1);
  }
  const postsByZone = new Map<PlazaZoneId, number>();
  for (const post of posts) {
    for (const slot of post.slots) {
      if (isSlotFull(slot)) continue;
      const zone = zoneOfRole(slot.roleCode);
      const remaining = Math.max(1, slot.requiredCount - slot.filledIds.length);
      postsByZone.set(zone, (postsByZone.get(zone) ?? 0) + remaining);
    }
  }

  return (
    <div
      ref={rootRef}
      data-testid="plaza-interactive-minimap"
      data-plaza-minimap-open={open ? "true" : "false"}
      className={
        portrait
          ? open
            ? "absolute left-2 right-14 top-2 z-[7] flex flex-col items-start gap-1.5"
            : "absolute left-2 top-2 z-[6] flex flex-col items-start gap-1.5"
          : "absolute bottom-2.5 right-2.5 z-[6] flex flex-col-reverse items-end gap-1.5"
      }
    >
      {!open ? (
        <button
          ref={closedToggleRef}
          type="button"
          data-testid="plaza-minimap-toggle"
          aria-expanded={false}
          aria-label={pc("minimap.open")}
          title={pc("minimap.open")}
          onClick={() => setOpen(true)}
          className={`inline-flex size-11 items-center justify-center rounded-lg border border-line-strong bg-panel text-fg-2 transition-colors duration-150 hover:border-fg-3 hover:text-fg motion-reduce:transition-none ${FOCUS}`}
        >
          <MapIcon aria-hidden="true" size={18} strokeWidth={1.6} />
        </button>
      ) : (
        <div
          role="group"
          aria-label={pc("minimap.title")}
          className={`flex ${portrait ? "w-full max-w-[312px]" : "w-[min(312px,calc(100vw-24px))]"} flex-col gap-1.5 rounded-xl border border-line-strong bg-panel p-2 shadow-[var(--elevation-1)] [word-break:keep-all]`}
        >
          <div className="flex items-center justify-between gap-2 pl-1">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-fg">
              <MapIcon aria-hidden="true" size={13} strokeWidth={1.7} className="text-accent" />
              <span>{pc("minimap.title")}</span>
            </span>
            <button
              ref={openToggleRef}
              type="button"
              data-testid="plaza-minimap-toggle"
              aria-expanded={true}
              aria-label={pc("minimap.close")}
              onClick={() => setOpen(false, true)}
              className={`inline-flex size-11 items-center justify-center rounded-lg text-fg-2 transition-colors duration-150 hover:bg-card hover:text-fg motion-reduce:transition-none ${FOCUS}`}
            >
              <X aria-hidden="true" size={15} strokeWidth={1.6} />
            </button>
          </div>
          <div data-plaza-minimap-grid={portrait ? "2x3" : "3x2"} className={`grid gap-1.5 ${portrait ? "grid-cols-2" : "grid-cols-3"}`}>
            {PLAZA_ZONE_ORDER.map((zoneId, index) => {
              const isCurrent = activeZone === zoneId;
              const pCount = peopleByZone.get(zoneId) ?? 0;
              const oCount = postsByZone.get(zoneId) ?? 0;
              const label = zoneLabel(zoneId);
              const pigment = PLAZA_ZONE_PIGMENT[zoneId];
              const roomArt = PLAZA_ZONE_ROOM_ART[zoneId];
              const ZoneIcon = PLAZA_GUILD_ICONS[zoneId];
              return (
                <button
                  key={zoneId}
                  type="button"
                  data-testid={`plaza-minimap-zone-${zoneId}`}
                  aria-label={pc("minimap.jump", { zone: label })}
                  aria-description={
                    pCount > 0 || oCount > 0 ? pc("minimap.counts", { people: pCount, openings: oCount }) : undefined
                  }
                  aria-current={isCurrent ? "location" : undefined}
                  title={label}
                  onClick={() => {
                    onWalkToZone(zoneId);
                    if (portrait) setOpen(false, true);
                  }}
                  className={`relative flex min-h-11 min-w-11 flex-col items-stretch gap-1 overflow-hidden rounded-lg border p-1 text-left transition-colors duration-150 motion-reduce:transition-none ${FOCUS} ${
                    isCurrent
                      ? "border-accent bg-accent-soft text-fg"
                      : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:bg-card hover:text-fg"
                  }`}
                >
                  {isBlueprint ? (
                    <span
                      aria-hidden="true"
                      data-plaza-minimap-blueprint={zoneId}
                      className="relative flex h-8 w-full items-center justify-center overflow-hidden rounded border border-dashed border-line-strong bg-canvas text-fg-2"
                    >
                      <span
                        className="absolute inset-x-0 top-0 h-1"
                        style={{ backgroundColor: pigment }}
                      />
                      <ZoneIcon size={15} strokeWidth={1.5} aria-hidden="true" />
                    </span>
                  ) : (
                    <span
                      aria-hidden="true"
                      data-plaza-minimap-art={zoneId}
                      className="relative block h-8 w-full overflow-hidden rounded border border-line bg-card bg-cover bg-center [forced-colors:hidden]"
                      style={{ backgroundImage: `url('${roomArt.src}')` }}
                    >
                      <span
                        className="absolute inset-x-0 top-0 h-1"
                        style={{ backgroundColor: pigment }}
                      />
                    </span>
                  )}
                  <span aria-hidden="true" className="flex items-center justify-between gap-1 px-0.5">
                    <span className="truncate text-[11px] font-semibold leading-tight text-fg">
                      {index + 1}. {label}
                    </span>
                    {isCurrent ? (
                      <span
                        title={pc("minimap.you")}
                        className="size-1.5 shrink-0 rounded-full bg-accent"
                      />
                    ) : null}
                  </span>
                  {pCount > 0 || oCount > 0 ? (
                    <span
                      aria-hidden="true"
                      data-plaza-minimap-counts={zoneId}
                      className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-0.5 text-xs font-medium leading-tight text-fg-2 tabular-nums"
                    >
                      {pCount > 0 ? (
                        <span className="inline-flex items-center gap-0.5" data-plaza-minimap-people-count={pCount}>
                          <span className="size-1.5 shrink-0 rounded-full bg-good" />
                          <span>{pCount}</span>
                        </span>
                      ) : null}
                      {oCount > 0 ? (
                        <span className="inline-flex items-center gap-0.5" data-plaza-minimap-openings-count={oCount}>
                          <span className="size-1.5 shrink-0 rounded-full bg-warn" />
                          <span>{oCount}</span>
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
});
