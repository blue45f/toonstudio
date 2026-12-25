/**
 * 구인 광장 인터랙티브 6구역 공간 미니맵.
 * - 세로형(모바일)은 실제 무대 폭 안에 펼치고 오른쪽 [전체 보기] 44px 단추와 여백을 남겨 닫기 조작이 겹치지 않게 한다.
 * - 구역 칸을 누르면 해당 직군 분야 중심으로 바로 걸어간다. 모든 인터랙션 버튼은 44×44px 이상이다.
 */

import { Map as MapIcon, X } from "lucide-react";
import { memo, useState } from "react";

import { usePlazaCopy } from "../plaza-copy";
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
}: PlazaInteractiveMinimapProps) {
  const { pc, zoneLabel } = usePlazaCopy();
  const isBlueprint = visualMode === "blueprint";
  const [openDesktop, setOpenDesktop] = useState(false);
  const [openMobile, setOpenMobile] = useState(false);
  const open = portrait ? openMobile : openDesktop;
  const setOpen = portrait ? setOpenMobile : setOpenDesktop;

  const peopleByZone = new Map<PlazaZoneId, number>();
  for (const person of people) {
    peopleByZone.set(person.zone, (peopleByZone.get(person.zone) ?? 0) + 1);
  }
  const postsByZone = new Map<PlazaZoneId, number>();
  for (const post of posts) {
    const firstSlot = post.slots[0];
    if (!firstSlot) continue;
    const zone = zoneOfRole(firstSlot.roleCode);
    postsByZone.set(zone, (postsByZone.get(zone) ?? 0) + 1);
  }

  return (
    <div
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
              type="button"
              data-testid="plaza-minimap-toggle"
              aria-expanded={true}
              aria-label={pc("minimap.close")}
              onClick={() => setOpen(false)}
              className={`inline-flex size-11 items-center justify-center rounded-lg text-fg-2 transition-colors duration-150 hover:bg-card hover:text-fg motion-reduce:transition-none ${FOCUS}`}
            >
              <X aria-hidden="true" size={15} strokeWidth={1.6} />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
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
                  aria-current={isCurrent ? "location" : undefined}
                  title={label}
                  onClick={() => {
                    onWalkToZone(zoneId);
                    if (portrait) setOpen(false);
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
                    <span className="flex shrink-0 items-center gap-0.5 tabular-nums">
                      {isCurrent ? (
                        <span
                          title={pc("minimap.you")}
                          className="size-1.5 rounded-full bg-accent"
                        />
                      ) : null}
                      {pCount > 0 ? <span className="size-1.5 rounded-full bg-good" /> : null}
                      {oCount > 0 ? <span className="size-1.5 rounded-full bg-warn" /> : null}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
});
