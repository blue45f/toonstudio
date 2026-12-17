import { Ellipsis, Hand, MessageCircle, UserPlus } from "lucide-react";
import { memo, type RefObject } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioVirtualSpaceMenuSheet } from "../StudioVirtualSpaceActionSheet";
import type { StudioSpaceEmoteId } from "../studio-virtual-space-emote-catalog";
import { SpaceEmotePicker } from "./SpaceEmotePicker";
import { SPACE_DOCK_MENU_GROUPS } from "./space-dock-model";
import type { SpaceDockMenuItem, SpaceDockPopover } from "./space-dock-model";
import "./space-calm-hud.css";

/**
 * 첫 화면에 늘 보이는 도구는 넷뿐이다: 말하기 · 몸짓 · 초대 · ⋯ (이동은 바닥을 누른다).
 * 나머지 공간·작업 메뉴는 전부 ⋯ 시트에 있다. 각 칸은 44px 이상.
 */
export const SpaceCalmDock = memo(function SpaceCalmDock({ popover, moreItems, dockRef, onPopover, onEmote, onTalk, onInvite }: {
  readonly popover: SpaceDockPopover | null;
  readonly moreItems: readonly SpaceDockMenuItem[];
  readonly dockRef?: RefObject<HTMLElement | null>;
  readonly onPopover: (next: SpaceDockPopover | null) => void;
  readonly onEmote: (id: StudioSpaceEmoteId) => void;
  readonly onTalk: () => void;
  readonly onInvite: () => void;
}) {
  const bt = useBilingual("SpaceCalmDock");
  const gesturesOpen = popover === "react";
  return <nav ref={dockRef} className="space-calm-dock" data-testid="space-calm-dock" aria-label={bt("공간 도구", "Space tools")} data-space-interactive="true">
    {gesturesOpen ? <div className="space-calm-dock__gestures" data-space-interactive="true">
      <SpaceEmotePicker variant="strip" onEmote={(id) => { onPopover(null); onEmote(id); }} />
    </div> : null}
    <button type="button" className="space-calm-dock__slot" data-calm-slot="talk" onClick={onTalk}>
      <MessageCircle size={22} aria-hidden /><span>{bt("말하기", "Talk")}</span>
    </button>
    <button type="button" className="space-calm-dock__slot" data-calm-slot="gesture" aria-expanded={gesturesOpen} onClick={() => onPopover(gesturesOpen ? null : "react")}>
      <Hand size={22} aria-hidden /><span>{bt("몸짓", "Gesture")}</span>
    </button>
    <button type="button" className="space-calm-dock__slot" data-calm-slot="invite" onClick={onInvite}>
      <UserPlus size={22} aria-hidden /><span>{bt("초대", "Invite")}</span>
    </button>
    <button type="button" className="space-calm-dock__slot" data-calm-slot="more" aria-haspopup="dialog" aria-expanded={popover === "more"}
      aria-label={bt("더보기", "More")} onClick={() => onPopover(popover === "more" ? null : "more")}>
      <Ellipsis size={22} aria-hidden />
    </button>
    {popover === "more" ? <StudioVirtualSpaceMenuSheet variant="list" titleKo="공간 메뉴" titleEn="Space menu"
      items={moreItems.map((item) => {
        const Icon = item.icon;
        return {
          id: item.id, icon: <Icon size={18} aria-hidden />, labelKo: item.labelKo, labelEn: item.labelEn,
          descriptionKo: item.descriptionKo, descriptionEn: item.descriptionEn, active: item.active,
          groupKo: SPACE_DOCK_MENU_GROUPS[item.group][0], groupEn: SPACE_DOCK_MENU_GROUPS[item.group][1],
          disabledReasonKo: item.disabledReasonKo, disabledReasonEn: item.disabledReasonEn,
        };
      })}
      onSelect={(id) => moreItems.find((item) => item.id === id)?.onSelect()}
      onClose={() => onPopover(null)} /> : null}
  </nav>;
});
