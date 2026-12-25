import { Ellipsis, Hand, Map as MapIcon, MessageCircle, Palette, UserPlus, UserRound } from "lucide-react";
import { memo, useEffect, useRef, type RefObject } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioVirtualSpaceMenuSheet } from "../StudioVirtualSpaceActionSheet";
import type { StudioSpaceEmoteId } from "../studio-virtual-space-emote-catalog";
import { SpaceEmotePicker } from "./SpaceEmotePicker";
import { SPACE_DOCK_MENU_GROUPS } from "./space-dock-model";
import type { SpaceDockMenuItem, SpaceDockPopover } from "./space-dock-model";
import "./space-calm-hud.css";

/**
 * 첫 화면 아틀리에 플로팅 도크: 말하기 · 몸짓 · 캐릭터 · 테마 · 지도 · 초대 · ⋯
 * 공간 시야를 최우선으로 확보하면서 5대 테마 전환·지도 이동·캐릭터 설정에 1클릭으로 진입할 수 있다. 각 칸은 44px 이상.
 */
export const SpaceCalmDock = memo(function SpaceCalmDock({
  popover,
  moreItems,
  dockRef,
  characterOpen = false,
  themeOpen = false,
  mapOpen = false,
  onPopover,
  onEmote,
  onTalk,
  onCharacter,
  onTheme,
  onMap,
  onInvite,
}: {
  readonly popover: SpaceDockPopover | null;
  readonly moreItems: readonly SpaceDockMenuItem[];
  readonly dockRef?: RefObject<HTMLElement | null>;
  readonly characterOpen?: boolean;
  readonly themeOpen?: boolean;
  readonly mapOpen?: boolean;
  readonly onPopover: (next: SpaceDockPopover | null) => void;
  readonly onEmote: (id: StudioSpaceEmoteId) => void;
  readonly onTalk: () => void;
  readonly onCharacter?: () => void;
  readonly onTheme?: () => void;
  readonly onMap?: () => void;
  readonly onInvite: () => void;
}) {
  const bt = useBilingual("SpaceCalmDock");
  const gesturesOpen = popover === "react";
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const gestureBtnRef = useRef<HTMLButtonElement | null>(null);
  const gesturesRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!gesturesOpen) return undefined;
    gesturesRef.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.stopPropagation();
      onPopover(null);
      gestureBtnRef.current?.focus({ preventScroll: true });
    };
    const onPointerDown = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        onPopover(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [gesturesOpen, onPopover]);

  return (
    <div ref={wrapRef} className="space-calm-dock-wrap" data-space-interactive="true">
      <nav
        ref={dockRef}
        className="space-calm-dock"
        data-testid="space-calm-dock"
        aria-label={bt("공간 도구", "Space tools")}
        data-space-interactive="true"
      >
        <button type="button" className="space-calm-dock__slot" data-calm-slot="talk" onClick={onTalk}>
          <MessageCircle size={20} aria-hidden />
          <span>{bt("말하기", "Talk")}</span>
        </button>
        <button
          ref={gestureBtnRef}
          type="button"
          className="space-calm-dock__slot"
          data-calm-slot="gesture"
          aria-expanded={gesturesOpen}
          aria-controls={gesturesOpen ? "space-calm-dock-gestures" : undefined}
          onClick={() => onPopover(gesturesOpen ? null : "react")}
        >
          <Hand size={20} aria-hidden />
          <span>{bt("몸짓", "Gesture")}</span>
        </button>
        {onCharacter ? (
          <button
            type="button"
            className="space-calm-dock__slot"
            data-calm-slot="character"
            aria-pressed={characterOpen}
            onClick={onCharacter}
          >
            <UserRound size={20} aria-hidden />
            <span>{bt("캐릭터", "Avatar")}</span>
          </button>
        ) : null}
        {onTheme ? (
          <button
            type="button"
            className="space-calm-dock__slot"
            data-calm-slot="theme"
            aria-pressed={themeOpen}
            onClick={onTheme}
          >
            <Palette size={20} aria-hidden />
            <span>{bt("테마", "Theme")}</span>
          </button>
        ) : null}
        {onMap ? (
          <button
            type="button"
            className="space-calm-dock__slot"
            data-calm-slot="map"
            aria-pressed={mapOpen}
            onClick={onMap}
          >
            <MapIcon size={20} aria-hidden />
            <span>{bt("지도", "Map")}</span>
          </button>
        ) : null}
        <button type="button" className="space-calm-dock__slot" data-calm-slot="invite" onClick={onInvite}>
          <UserPlus size={20} aria-hidden />
          <span>{bt("초대", "Invite")}</span>
        </button>
        <button
          type="button"
          className="space-calm-dock__slot space-calm-dock__slot--more"
          data-calm-slot="more"
          aria-haspopup="dialog"
          aria-expanded={popover === "more"}
          aria-label={bt("더보기", "More")}
          onClick={() => onPopover(popover === "more" ? null : "more")}
        >
          <Ellipsis size={20} aria-hidden />
        </button>
      </nav>
      {gesturesOpen ? (
        <div
          id="space-calm-dock-gestures"
          ref={gesturesRef}
          role="region"
          aria-label={bt("몸짓 선택", "Choose a gesture")}
          className="space-calm-dock__gestures"
          data-testid="space-calm-dock-gestures"
          data-space-interactive="true"
        >
          <SpaceEmotePicker
            variant="strip"
            onEmote={(id) => {
              onPopover(null);
              onEmote(id);
            }}
          />
        </div>
      ) : null}
      {popover === "more" ? (
        <StudioVirtualSpaceMenuSheet
          variant="list"
          titleKo="공간 메뉴"
          titleEn="Space menu"
          items={moreItems.map((item) => {
            const Icon = item.icon;
            return {
              id: item.id,
              icon: <Icon size={18} aria-hidden />,
              labelKo: item.labelKo,
              labelEn: item.labelEn,
              descriptionKo: item.descriptionKo,
              descriptionEn: item.descriptionEn,
              active: item.active,
              groupKo: SPACE_DOCK_MENU_GROUPS[item.group][0],
              groupEn: SPACE_DOCK_MENU_GROUPS[item.group][1],
              disabledReasonKo: item.disabledReasonKo,
              disabledReasonEn: item.disabledReasonEn,
            };
          })}
          onSelect={(id) => moreItems.find((item) => item.id === id)?.onSelect()}
          onClose={() => onPopover(null)}
        />
      ) : null}
    </div>
  );
});
