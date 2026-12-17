import {
  BookOpen,
  CalendarDays,
  MessageSquare,
  Palette,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

import { WEBTOON_STAGES, type WebtoonStageId } from "@/shared/navigation/webtoon-stages";
import type { FootageClip } from "@/shared/components/manuscript/footage/footage-types";
import type { WorkflowVisual } from "@/shared/components/site-experience/workflow-illustration";

/**
 * 공개 정본 다섯 단계(/about/workflow): 기획·콘티 → 3D·소재·리서치 →
 * 작화·채색·식자 → 검수·연재 협업 → 출고·독자 발견.
 * 각 단계는 실제 작업공간 한 곳으로 이어지고, 결과물이 다음 담당자의 입력이 된다.
 */
export type WorkflowStageId = WebtoonStageId;

interface WorkflowStageCopy {
  /** 탭에 들어가는 짧은 이름. */
  readonly tab: string;
  readonly title: string;
  readonly summary: string;
  readonly body: string;
  readonly cta: string;
  readonly outputs: readonly [string, string, string];
}

export interface WorkflowStage {
  readonly id: WorkflowStageId;
  readonly icon: LucideIcon;
  readonly art: WorkflowVisual;
  readonly href: string;
  readonly ko: WorkflowStageCopy;
  readonly en: WorkflowStageCopy;
}

export const WORKFLOW_STAGES = [
  {
    id: "plan",
    icon: BookOpen,
    art: WEBTOON_STAGES.plan.art,
    href: WEBTOON_STAGES.plan.href,
    ko: {
      tab: "기획·콘티",
      title: "기획·콘티",
      summary: "주인공에게 무슨 일이 생기나요?",
      body: "‘마감 직전, 갈매기가 작가의 원고를 물고 달아난다.’ 한 줄로 시작해 이번 화의 선택을 정하고, 달리는 발·놀란 눈·갈매기 부리의 원고처럼 컷을 세로로 놓아 독자의 손이 멈출 곳을 정해요.",
      cta: "스토리 연구실 열기",
      outputs: ["로그라인", "장면 대본", "컷 구성"],
    },
    en: {
      tab: "Plan & board",
      title: "Planning & storyboard",
      summary: "What happens to your main character?",
      body: "Start with one line — “Just before the deadline, a gull steals an artist's page.” Set the episode's choice, then stack panels and decide where readers pause as they scroll.",
      cta: "Open Story Lab",
      outputs: ["Logline", "Scene script", "Panel plan"],
    },
  },
  {
    id: "world",
    icon: UsersRound,
    art: WEBTOON_STAGES.world.art,
    href: "/studio/assets",
    ko: {
      tab: "3D·소재·리서치",
      title: "3D·소재·리서치",
      summary: "다른 컷에서도 같은 인물로 보일까요?",
      body: "캐릭터 시트와 장소·소품 기준을 정하고, 3D 배경과 작품 재료에서 필요한 것을 골라 컷에 연결해요. 자료를 찾아본 기록도 작품 안에 남아요.",
      cta: "작품 재료 열기",
      outputs: ["캐릭터 시트", "3D 배경", "소재·자료"],
    },
    en: {
      tab: "3D, materials & research",
      title: "3D, materials & research",
      summary: "Will readers recognize the character in every panel?",
      body: "Set character sheets and location references, pick 3D backgrounds and project materials for each panel, and keep research notes inside the work.",
      cta: "Open project materials",
      outputs: ["Character sheet", "3D backgrounds", "Materials & research"],
    },
  },
  {
    id: "art",
    icon: Palette,
    art: WEBTOON_STAGES.art.art,
    href: WEBTOON_STAGES.art.href,
    ko: {
      tab: "작화·채색·식자",
      title: "작화·채색·식자",
      summary: "먼저 크게 그릴 장면을 정해요.",
      body: "러프로 구도를 잡고 선과 색을 입힌 뒤 말풍선과 대사를 얹어요. 배경과 말풍선을 다른 레이어에 두면 대사나 컷 크기를 바꾸기 쉬워요.",
      cta: "새 작품 만들기",
      outputs: ["러프", "선화·채색", "말풍선·대사"],
    },
    en: {
      tab: "Art, color & lettering",
      title: "Art, color & lettering",
      summary: "Choose the moment that deserves a bigger panel.",
      body: "Sketch the composition, add ink and color, then place balloons and dialogue. Separate layers make panel sizes and lines easy to revise.",
      cta: "Start a new work",
      outputs: ["Rough", "Ink and color", "Balloons & dialogue"],
    },
  },
  {
    id: "review",
    icon: MessageSquare,
    art: WEBTOON_STAGES.review.art,
    href: WEBTOON_STAGES.review.href,
    ko: {
      tab: "검수·연재 협업",
      title: "검수·연재 협업",
      summary: "어느 컷을 어떻게 고칠지 함께 짚어요.",
      body: "원고 위에 의견을 남기고 누가 수정할지 정해요. 고친 뒤 같은 컷에서 다시 확인하고, 승인 기록이 회차에 남아요.",
      cta: "검수 예시 열기",
      outputs: ["검수 의견", "수정 상태", "승인 기록"],
    },
    en: {
      tab: "Review & collaborate",
      title: "Review & serialisation collaboration",
      summary: "Which panel needs a change?",
      body: "Leave notes on the page, choose who revises, check the same panel again, and keep the approval record with the episode.",
      cta: "Open sample review",
      outputs: ["Review notes", "Revision state", "Approval record"],
    },
  },
  {
    id: "release",
    icon: CalendarDays,
    art: WEBTOON_STAGES.release.art,
    href: WEBTOON_STAGES.release.href,
    ko: {
      tab: "출고·독자 발견",
      title: "출고·독자 발견",
      summary: "휴대폰에서 독자처럼 한 번 읽어 보세요.",
      body: "올릴 곳에 맞춰 크기와 형식을 골라 내보내고, 회차별 마감과 담당자를 연재 관리에서 이어가요. 출고한 작품은 독자가 찾을 수 있게 정리돼요.",
      cta: "연재 관리 열기",
      outputs: ["내보내기 파일", "회차별 마감", "독자 발견"],
    },
    en: {
      tab: "Ship & discovery",
      title: "Shipping & reader discovery",
      summary: "Read the episode on a phone, as your readers will.",
      body: "Export in the size and format your platform needs, keep deadlines and owners in series management, and make shipped work findable for readers.",
      cta: "Manage series",
      outputs: ["Export file", "Deadlines", "Reader discovery"],
    },
  },
] as const satisfies readonly WorkflowStage[];

/** 예전 `#workflow-stage-N` 앵커를 탭으로 연다(공유 링크가 막다른 길이 되지 않게). */
export const WORKFLOW_STAGE_ANCHORS: Readonly<Record<string, WorkflowStageId>> = Object.fromEntries(
  WORKFLOW_STAGES.map((stage, index) => [`#workflow-stage-${index + 1}`, stage.id]),
);

export interface WorkflowStageClip {
  readonly stageId: WorkflowStageId;
  readonly clip: FootageClip;
}

/**
 * 단계 칸의 제품 화면 녹화(무음, 한 번 재생 뒤 끝 프레임에 멈춤). 생성형 배경 영상은 실제 제품 화면이
 * 아니라서 걷었다. 녹화는 scripts/footage/ 촬영기가 실제 편집기에서 찍는다.
 * - art(작화): S1 "원고 그리기" — 새 빈 원고에 펜으로 한 획, 이 기기에 저장됨.
 * 나머지 단계는 녹화가 생기면 여기에 더한다.
 */
const footage = import.meta.glob<FootageClip>(
  "../../../shared/components/manuscript/footage/clips/editor-pen-stroke.generated.ts",
  { eager: true, import: "editorPenStroke" },
);
const editorPenStroke = footage["../../../shared/components/manuscript/footage/clips/editor-pen-stroke.generated.ts"];

export function workflowStageClip(stageId: string): WorkflowStageClip | undefined {
  return stageId === "art" && editorPenStroke ? { stageId, clip: editorPenStroke } : undefined;
}

/** 역할이 나뉘어도 흐름이 이어지도록 각 역할이 다음 사람에게 넘기는 결과물. */
export const WORKFLOW_HANDOFFS = [
  { id: "story", ko: { title: "스토리", detail: "대본, 감정선, 장면 목적" }, en: { title: "Story", detail: "Script, emotional arc and scene goal" } },
  { id: "board", ko: { title: "콘티", detail: "컷 분할, 구도, 스크롤 리듬" }, en: { title: "Storyboard", detail: "Panel split, composition and scroll rhythm" } },
  { id: "art", ko: { title: "작화", detail: "러프, 선화, 채색, 배경" }, en: { title: "Art", detail: "Rough, ink, color and backgrounds" } },
  { id: "edit", ko: { title: "편집·검수", detail: "말풍선, 효과, 수정, 최종 승인" }, en: { title: "Edit & review", detail: "Balloons, effects, revisions and approval" } },
] as const;
