/**
 * 샘플 프로젝트 체험 순서. 수정 요청부터 검수, 다음 담당자의 인계 수락까지 연결한다.
 */
import {
  ClipboardCheck,
  Handshake,
  Kanban,
  Layers3,
  LayoutDashboard,
  MessageSquareMore,
  Users,
  type LucideIcon,
} from "lucide-react";

import type { BilingualLabel } from "./production-labels";
import { productionEpisodeRoomPath, productionSurfacePath, type ProductionProjectSurface } from "./production-project-surfaces";

export const PRODUCTION_SAMPLE_PROJECT_ID = "sample-project";
export const PRODUCTION_SAMPLE_EPISODE_ID = "episode-12";

/** 샘플 체험에서 지금 보고 있는 위치. 회차 룸은 프로젝트 탭 밖의 화면이다. */
export type ProductionSampleLocation = ProductionProjectSurface | "episode-room";

interface SampleStep {
  readonly id: string;
  readonly label: BilingualLabel;
  readonly hint: BilingualLabel;
  readonly icon: LucideIcon;
  readonly location: ProductionSampleLocation;
  readonly href: string;
}

export const PRODUCTION_SAMPLE_STEPS: readonly SampleStep[] = Object.freeze([
  {
    id: "overview",
    label: { ko: "개요", en: "Overview" },
    hint: { ko: "먼저 끝낼 일", en: "Progress and what's urgent" },
    icon: LayoutDashboard,
    location: "overview",
    href: productionSurfacePath(PRODUCTION_SAMPLE_PROJECT_ID, "overview"),
  },
  {
    id: "board",
    label: { ko: "제작 보드", en: "Board" },
    hint: { ko: "콘티, 선화, 채색 담당과 마감", en: "Owners and due dates per process" },
    icon: Kanban,
    location: "production",
    href: productionSurfacePath(PRODUCTION_SAMPLE_PROJECT_ID, "production"),
  },
  {
    id: "room",
    label: { ko: "12화 검수", en: "Review episode 12" },
    hint: { ko: "고칠 컷에 의견 남기기", en: "Mark a panel for revision" },
    icon: MessageSquareMore,
    location: "episode-room",
    href: productionEpisodeRoomPath(PRODUCTION_SAMPLE_PROJECT_ID, PRODUCTION_SAMPLE_EPISODE_ID),
  },
  {
    id: "compare",
    label: { ko: "원고·버전", en: "Versions" },
    hint: { ko: "최신본과 최종본 구분", en: "Latest vs. final versions" },
    icon: Layers3,
    location: "manuscripts",
    href: productionSurfacePath(PRODUCTION_SAMPLE_PROJECT_ID, "manuscripts"),
  },
  {
    id: "review",
    label: { ko: "검수·승인", en: "Review" },
    hint: { ko: "공개 전에 받을 승인", en: "Approvals that gate publishing" },
    icon: ClipboardCheck,
    location: "review",
    href: productionSurfacePath(PRODUCTION_SAMPLE_PROJECT_ID, "review"),
  },
  {
    id: "handoff",
    label: { ko: "인계·수락", en: "Handoff & acceptance" },
    hint: { ko: "다음 담당자의 확인과 작업 시작", en: "Recipient confirmation and the next task" },
    icon: Handshake,
    location: "handoff",
    href: productionSurfacePath(PRODUCTION_SAMPLE_PROJECT_ID, "handoff", `episode=${PRODUCTION_SAMPLE_EPISODE_ID}`),
  },
  {
    id: "team",
    label: { ko: "팀·권한", en: "Team" },
    hint: { ko: "역할별로 할 수 있는 일", en: "What each role can do" },
    icon: Users,
    location: "settings",
    href: productionSurfacePath(PRODUCTION_SAMPLE_PROJECT_ID, "settings"),
  },
]);
