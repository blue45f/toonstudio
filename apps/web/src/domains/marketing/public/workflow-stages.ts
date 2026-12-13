import {
  BookOpen,
  CalendarDays,
  FileText,
  MessageSquare,
  Palette,
  Save,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

import { WEBTOON_STAGES, type WebtoonStageId } from "@/shared/navigation/webtoon-stages";
import type { FootageClip } from "@/shared/components/manuscript/footage/footage-types";
import type { WorkflowVisual } from "@/shared/components/site-experience/workflow-illustration";

/**
 * 웹툰 제작 일곱 단계(/about/workflow). 각 단계는 실제 작업공간 한 곳으로 이어지고,
 * 단계의 결과물이 다음 담당자와 다음 작업공간의 입력이 된다.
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
      tab: WEBTOON_STAGES.plan.ko,
      title: "작품 기획",
      summary: "주인공에게 무슨 일이 생기나요?",
      body: "‘마감 직전, 갈매기가 작가의 원고를 물고 달아난다.’ 이렇게 한 줄로 시작해 보세요. 이번 화가 끝날 때 주인공이 어떤 선택을 할지도 적어 둡니다.",
      cta: "스토리 연구실 열기",
      outputs: ["로그라인", "시놉시스", "에피소드 목표"],
    },
    en: {
      tab: WEBTOON_STAGES.plan.en,
      title: "Plan the work",
      summary: "What happens to your main character?",
      body: "Try one line. “Just before the deadline, a gull steals an artist’s page.” Then jot down the choice your character will face by the last panel.",
      cta: "Open Story Lab",
      outputs: ["Logline", "Synopsis", "Episode goal"],
    },
  },
  {
    id: "world",
    icon: UsersRound,
    art: WEBTOON_STAGES.world.art,
    href: WEBTOON_STAGES.world.href,
    ko: {
      tab: WEBTOON_STAGES.world.ko,
      title: "캐릭터와 세계 설정",
      summary: "다른 컷에서도 같은 인물로 보일까요?",
      body: "작가의 주황색 바람막이처럼 눈에 띄는 특징을 정해 보세요. 자주 등장하는 인물의 표정과 의상, 장소와 소품을 그려 두면 다음 화에서도 참고할 수 있어요.",
      cta: "캐릭터 만들기",
      outputs: ["캐릭터 시트", "관계와 설정", "장소·소품 기준"],
    },
    en: {
      tab: WEBTOON_STAGES.world.en,
      title: "Define characters and world",
      summary: "Will readers recognize the character in every panel?",
      body: "Pick a detail like the artist’s orange jacket. Keep sketches of recurring expressions, outfits, places and objects for the next episode.",
      cta: "Create a character",
      outputs: ["Character sheet", "Relationships", "Location references"],
    },
  },
  {
    id: "script",
    icon: FileText,
    art: WEBTOON_STAGES.script.art,
    href: WEBTOON_STAGES.script.href,
    ko: {
      tab: WEBTOON_STAGES.script.ko,
      title: "대본과 콘티",
      summary: "독자의 손이 어디에서 멈추면 좋을까요?",
      body: "달리는 발, 놀란 눈, 갈매기 부리의 원고. 세 컷을 세로로 놓고 ‘내 원고!’가 어느 순간에 보이면 좋을지 살펴보세요.",
      cta: "웹툰 작업공간 열기",
      outputs: ["장면 대본", "컷 구성", "스크롤 리듬"],
    },
    en: {
      tab: WEBTOON_STAGES.script.en,
      title: "Write the script and storyboard",
      summary: "Where should readers pause as they scroll?",
      body: "Running feet, startled eyes, a page in a gull’s beak. Stack three panels and try different places for the “My page!” balloon.",
      cta: "Open the webtoon workspace",
      outputs: ["Scene script", "Panel plan", "Scroll rhythm"],
    },
  },
  {
    id: "art",
    icon: Palette,
    art: WEBTOON_STAGES.art.art,
    href: WEBTOON_STAGES.art.href,
    ko: {
      tab: WEBTOON_STAGES.art.ko,
      title: "러프, 선화, 채색",
      summary: "먼저 크게 그릴 장면을 정해요.",
      body: "러프로 구도를 잡고 선과 색을 입혀요. 배경과 말풍선을 다른 레이어에 두면 대사나 컷의 크기를 바꾸기 쉬워요.",
      cta: "새 작품 만들기",
      outputs: ["러프", "선화·채색", "배경·말풍선"],
    },
    en: {
      tab: WEBTOON_STAGES.art.en,
      title: "Rough, ink and color",
      summary: "Choose the moment that deserves a bigger panel.",
      body: "Sketch the composition, then add ink and color. Keep backgrounds and balloons on separate layers so you can resize a panel or revise the dialogue.",
      cta: "Start a new work",
      outputs: ["Rough", "Ink and color", "Backgrounds and balloons"],
    },
  },
  {
    id: "review",
    icon: MessageSquare,
    art: WEBTOON_STAGES.review.art,
    href: WEBTOON_STAGES.review.href,
    ko: {
      tab: WEBTOON_STAGES.review.ko,
      title: "검수와 협업",
      summary: "어느 컷을 어떻게 고칠지 함께 짚어요.",
      body: "‘마지막 컷에서 원고를 조금 더 크게.’ 이렇게 원고 위에 의견을 남기고 누가 수정할지 정해요. 고친 뒤에는 같은 컷에서 다시 확인해요.",
      cta: "검수 예시 열기",
      outputs: ["검수 의견", "수정 상태", "담당자 전달"],
    },
    en: {
      tab: WEBTOON_STAGES.review.en,
      title: "Review and collaborate",
      summary: "Which panel needs a change?",
      body: "Leave a note on the page, such as “Make the paper a little bigger in the last panel.” Choose who will revise it and check the same panel together afterwards.",
      cta: "Open sample review",
      outputs: ["Review notes", "Revision state", "Role handoff"],
    },
  },
  {
    id: "save",
    icon: Save,
    art: WEBTOON_STAGES.save.art,
    href: WEBTOON_STAGES.save.href,
    ko: {
      tab: WEBTOON_STAGES.save.ko,
      title: "저장과 내보내기",
      summary: "휴대폰에서 독자처럼 한 번 읽어 보세요.",
      body: "원고를 저장하고 말풍선이 잘리는 곳은 없는지, 컷 사이 간격은 편한지 살펴보세요. 올릴 곳에 맞춰 크기와 형식을 고른 뒤 파일로 내보내요.",
      cta: "검수·내보내기 열기",
      outputs: ["프로젝트 저장", "복구 지점", "내보내기 파일"],
    },
    en: {
      tab: WEBTOON_STAGES.save.en,
      title: "Save and export",
      summary: "Read the episode on a phone, as your readers will.",
      body: "Save your work, then look for clipped balloons and awkward gaps. Choose the size and format for your platform before exporting the files.",
      cta: "Review and export",
      outputs: ["Project save", "Recovery point", "Export file"],
    },
  },
  {
    id: "release",
    icon: CalendarDays,
    art: WEBTOON_STAGES.release.art,
    href: WEBTOON_STAGES.release.href,
    ko: {
      tab: WEBTOON_STAGES.release.ko,
      title: "연재 관리",
      summary: "이번 화를 마쳤다면, 다음 화 마감은 언제인가요?",
      body: "회차별로 마감과 담당자를 정하고 남은 수정 요청을 확인해요. 이번 주에 검수할 원고와 다음 주에 시작할 콘티를 한곳에서 볼 수 있어요.",
      cta: "연재 관리 열기",
      outputs: ["회차별 마감", "담당자", "수정 요청"],
    },
    en: {
      tab: WEBTOON_STAGES.release.en,
      title: "Manage your series",
      summary: "When is the next episode due?",
      body: "Set deadlines, choose who will work on each episode and check open revisions. See this week’s review and next week’s storyboard together.",
      cta: "Manage series",
      outputs: ["Deadlines", "Assignments", "Revision requests"],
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
 * 나머지 단계(세계·콘티·연재)는 녹화가 생기면 여기에 더한다.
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
