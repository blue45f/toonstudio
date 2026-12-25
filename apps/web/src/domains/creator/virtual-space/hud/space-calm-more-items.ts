import { LogOut, Mic, MonitorUp, PanelsTopLeft, Video } from "lucide-react";

import type { SpaceDockMenuItem } from "./space-dock-model";

const CALM_DOCK_DIRECT_ITEM_IDS = new Set(["character", "map", "build"]);

/** 단순 HUD의 ⋯ 시트: SpaceCalmDock에 직접 노출된 캐릭터·지도·모바일 꾸미기 중복을 빼고 미디어·도구 펼치기·나가기를 정리한다. */
export function spaceCalmMoreItems({ base, toolsExpanded, desktop, media, onToggleTools, onExit }: {
  readonly base: readonly SpaceDockMenuItem[];
  readonly toolsExpanded: boolean;
  readonly desktop: boolean;
  readonly media: { readonly micOn: boolean; readonly cameraOn: boolean; readonly screenOn: boolean; readonly onMic?: () => void; readonly onCamera?: () => void; readonly onScreen?: () => void };
  readonly onToggleTools: () => void;
  readonly onExit: () => void;
}): readonly SpaceDockMenuItem[] {
  const { onMic, onCamera, onScreen } = media;
  const deduplicatedBase = base.filter((item) => !CALM_DOCK_DIRECT_ITEM_IDS.has(item.id));
  return [
    ...(onMic ? [{ id: "mic", labelKo: media.micOn ? "마이크 끄기" : "마이크 켜기", labelEn: media.micOn ? "Mute mic" : "Unmute mic", icon: Mic, group: "space" as const, active: media.micOn, onSelect: onMic }] : []),
    ...(onCamera ? [{ id: "camera", labelKo: media.cameraOn ? "카메라 끄기" : "카메라 켜기", labelEn: media.cameraOn ? "Camera off" : "Camera on", icon: Video, group: "space" as const, active: media.cameraOn, onSelect: onCamera }] : []),
    ...(onScreen ? [{ id: "screen", labelKo: "화면 공유", labelEn: "Share screen", icon: MonitorUp, group: "space" as const, active: media.screenOn, onSelect: onScreen }] : []),
    { id: "tools", labelKo: toolsExpanded ? "화면 도구 접기" : "화면 도구 모두 보기", labelEn: toolsExpanded ? "Hide screen tools" : "Show all screen tools",
      icon: PanelsTopLeft, group: "help", active: toolsExpanded, onSelect: onToggleTools },
    ...deduplicatedBase,
    ...(desktop ? [{ id: "leave", labelKo: "나가기", labelEn: "Leave", icon: LogOut, group: "help" as const, onSelect: onExit }] : []),
  ];
}
