import { LogOut, Map as MapIcon, Mic, MonitorUp, PanelsTopLeft, UserRound, Video } from "lucide-react";

import type { SpaceDockMenuItem } from "./space-dock-model";

/** 단순 HUD의 ⋯ 시트: 첫 화면에서 뺀 도구(지도·캐릭터·마이크·카메라·화면 공유·도구 펼치기·나가기)를 기존 더보기 앞에 둔다. */
export function spaceCalmMoreItems({ base, toolsExpanded, mapOpen, desktop, media, onToggleTools, onCharacter, onToggleMap, onExit }: {
  readonly base: readonly SpaceDockMenuItem[];
  readonly toolsExpanded: boolean;
  readonly mapOpen: boolean;
  readonly desktop: boolean;
  readonly media: { readonly micOn: boolean; readonly cameraOn: boolean; readonly screenOn: boolean; readonly onMic?: () => void; readonly onCamera?: () => void; readonly onScreen?: () => void };
  readonly onToggleTools: () => void;
  readonly onCharacter: () => void;
  readonly onToggleMap: () => void;
  readonly onExit: () => void;
}): readonly SpaceDockMenuItem[] {
  const { onMic, onCamera, onScreen } = media;
  return [
    { id: "character", labelKo: "내 캐릭터 고르기", labelEn: "Pick my character", icon: UserRound, group: "space", onSelect: onCharacter },
    { id: "map", labelKo: "지도", labelEn: "Map", icon: MapIcon, group: "space", active: mapOpen, onSelect: onToggleMap },
    ...(onMic ? [{ id: "mic", labelKo: media.micOn ? "마이크 끄기" : "마이크 켜기", labelEn: media.micOn ? "Mute mic" : "Unmute mic", icon: Mic, group: "space" as const, active: media.micOn, onSelect: onMic }] : []),
    ...(onCamera ? [{ id: "camera", labelKo: media.cameraOn ? "카메라 끄기" : "카메라 켜기", labelEn: media.cameraOn ? "Camera off" : "Camera on", icon: Video, group: "space" as const, active: media.cameraOn, onSelect: onCamera }] : []),
    ...(onScreen ? [{ id: "screen", labelKo: "화면 공유", labelEn: "Share screen", icon: MonitorUp, group: "space" as const, active: media.screenOn, onSelect: onScreen }] : []),
    { id: "tools", labelKo: toolsExpanded ? "화면 도구 접기" : "화면 도구 모두 보기", labelEn: toolsExpanded ? "Hide screen tools" : "Show all screen tools",
      icon: PanelsTopLeft, group: "help", active: toolsExpanded, onSelect: onToggleTools },
    ...base,
    ...(desktop ? [{ id: "leave", labelKo: "나가기", labelEn: "Leave", icon: LogOut, group: "help" as const, onSelect: onExit }] : []),
  ];
}
