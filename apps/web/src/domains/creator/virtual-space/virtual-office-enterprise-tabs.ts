import { Bot, Building2, Clapperboard, MonitorUp, Presentation, SlidersHorizontal, Users, Vote, type LucideIcon } from "lucide-react";

export type EnterpriseSuiteTabId =
  | "spatial-floors-knock-audio"
  | "ai-agents-memory-mcp"
  | "dcc-presence-aikido-multishare"
  | "host-canvas-pulse-matrix"
  | "pairing-xr-floor-coaching"
  | "stage-sprint-holo-lounge"
  | "warroom-async-stage"
  | "holistic-master-command";

export const SUITE_TABS: readonly {
  readonly id: EnterpriseSuiteTabId;
  readonly labelKo: string;
  readonly icon: LucideIcon;
}[] = [
  { id: "spatial-floors-knock-audio", labelKo: "층 이동·회의실", icon: Building2 },
  { id: "ai-agents-memory-mcp", labelKo: "작업 배정·회의 기록", icon: Bot },
  { id: "dcc-presence-aikido-multishare", labelKo: "작업 상태, 메모, 화면 공유", icon: MonitorUp },
  { id: "host-canvas-pulse-matrix", labelKo: "참가자 관리·자료 고정", icon: Users },
  { id: "pairing-xr-floor-coaching", labelKo: "작업 페어링·방문자 안내", icon: Presentation },
  { id: "stage-sprint-holo-lounge", labelKo: "발표 준비, 품평, 집중 시간", icon: Clapperboard },
  { id: "warroom-async-stage", labelKo: "투표·컷 의견·상영", icon: Vote },
  { id: "holistic-master-command", labelKo: "발표, 일정, 공간 설정", icon: SlidersHorizontal },
];
