import { BookOpen, FileOutput, Handshake, Layers3, PackageCheck, PanelsTopLeft, Paintbrush, type LucideIcon } from "lucide-react";

import type { WorkflowVisual } from "@/shared/components/site-experience/workflow-illustration";

import type { StudioRegionId } from "./public/intro-studio-window";

/**
 * 작업실 둘러보기(/about/studio)의 내용.
 * 예시 편집기의 다섯 영역을 번호 순서대로 설명하고, 각 영역에서 바로 열 수 있는 실제 작업공간을 건다.
 * (모든 href는 등록된 라우트여야 한다 — marketing-destinations.test)
 */
interface StudioRegionCopy {
  /** 번호 버튼에 들어가는 짧은 이름. */
  readonly label: string;
  readonly title: string;
  readonly body: string;
  readonly points: readonly [string, string, string];
  /** 처음 이 영역을 눌러 보는 사람이 바로 해 볼 한 가지 행동. */
  readonly firstStep: string;
  readonly cta: string;
}

export interface StudioRegion {
  readonly id: StudioRegionId;
  readonly icon: LucideIcon;
  readonly href: string;
  readonly ko: StudioRegionCopy;
  readonly en: StudioRegionCopy;
}

export const STUDIO_REGIONS = [
  {
    id: "tools",
    icon: Paintbrush,
    href: "/studio/canvas",
    ko: {
      label: "그리기 도구",
      title: "첫 선은 어느 굵기가 좋을까요?",
      body: "왼쪽에서 브러시를 고르면 위에서 굵기와 색을 바꿀 수 있어요.",
      points: ["브러시로 선 그리기", "지우개로 다듬기", "말풍선에 대사 넣기"],
      firstStep: "같은 모양의 갈매기를 가는 선과 굵은 선으로 그려 보세요.",
      cta: "캔버스 열기",
    },
    en: {
      label: "Drawing tools",
      title: "How thick should that first line be?",
      body: "Choose a brush on the left. Set its size and color at the top.",
      points: ["Draw a line", "Clean it up with the eraser", "Add dialogue in a balloon"],
      firstStep: "Draw the same gull twice, once with a fine line and once with a bold one.",
      cta: "Open the canvas",
    },
  },
  {
    id: "canvas",
    icon: PanelsTopLeft,
    href: "/studio/comic",
    ko: {
      label: "캔버스",
      title: "첫 컷에 대사를 넣어 보세요",
      body: "컷을 확대하고 말풍선을 옮겨 보세요. 눈과 표정이 잘 보이는 자리를 찾으면 돼요.",
      points: ["한 장면을 두 컷으로 나누기", "3D 구도와 소재 가져오기", "말풍선 위치 조절하기"],
      firstStep: "“내 원고!”라는 대사를 넣고 주인공의 표정을 가리지 않게 옮겨 보세요.",
      cta: "컷툰 편집기 열기",
    },
    en: {
      label: "Canvas",
      title: "Give the opening panel a line of dialogue",
      body: "Zoom in and place a balloon where you can still see the character’s expression.",
      points: ["Split one scene into two panels", "Bring in a 3D view or an asset", "Move the balloon"],
      firstStep: "Add the line “My pages!” and move it clear of the character’s face.",
      cta: "Open the comic editor",
    },
  },
  {
    id: "layers",
    icon: Layers3,
    href: "/studio/canvas",
    ko: {
      label: "레이어",
      title: "배경은 그대로 두고 대사만 고쳐요",
      body: "그림과 글을 다른 레이어에 두면 한쪽만 고칠 수 있어요. 오른쪽에서 자물쇠를 누르면 그 레이어를 보호할 수 있어요.",
      points: ["레이어별 보기와 잠금, 순서", "불투명도와 혼합 모드", "이름을 붙여 정리하기"],
      firstStep: "말풍선 레이어를 숨겨 보세요. 가려졌던 그림이 보이나요?",
      cta: "캔버스 열기",
    },
    en: {
      label: "Layers",
      title: "Change a line without touching the background",
      body: "Put art and dialogue on separate layers. Use the lock on the right to protect the layer you want to keep.",
      points: ["Visibility, lock and order per layer", "Opacity and blend modes", "Name layers to stay organised"],
      firstStep: "Hide the balloon layer. What can you see behind the dialogue?",
      cta: "Open the canvas",
    },
  },
  {
    id: "pages",
    icon: BookOpen,
    href: "/studio/new",
    ko: {
      label: "컷 목록",
      title: "다음 컷은 어디에 둘까요?",
      body: "화면 아래에서 페이지와 컷을 한눈에 볼 수 있어요. 테두리로 표시된 컷이 지금 그리는 장면이에요.",
      points: ["앞뒤 컷 비교하기", "고칠 컷으로 이동하기", "+ 버튼으로 페이지나 컷 추가하기"],
      firstStep: "추격 장면 다음에 빈 컷을 하나 넣어 보세요. 갈매기는 어디로 갔을까요?",
      cta: "새 작품에서 해 보기",
    },
    en: {
      label: "Panels",
      title: "Which panel comes next?",
      body: "The strip at the bottom shows your pages and panels in order. The outline marks the panel you’re working on.",
      points: ["Compare neighboring panels", "Jump to a panel", "Add a page or panel with +"],
      firstStep: "Add a panel after the chase. Where did the gull go?",
      cta: "Try it in a new work",
    },
  },
  {
    id: "topbar",
    icon: FileOutput,
    href: "/studio/publish",
    ko: {
      label: "저장·내보내기",
      title: "원고를 보낼 준비가 됐나요?",
      body: "위쪽에서 저장 상태를 확인하세요. 검수를 마치고 파일을 받아도 작품이 자동으로 공개되지는 않아요.",
      points: ["저장 여부 확인하기", "컷 순서와 파일 규격 살피기", "완성 원고 내려받기"],
      firstStep: "내보내기에서 첫 컷과 마지막 컷이 순서대로 놓였는지 확인해 보세요.",
      cta: "검수·내보내기 열기",
    },
    en: {
      label: "Save & export",
      title: "Ready to send your episode?",
      body: "Check the save status at the top. Reviewing and downloading your files won’t publish your work.",
      points: ["Confirm the save", "Check panel order and file format", "Download the episode"],
      firstStep: "Open the export view and check that the episode starts and ends on the right panels.",
      cta: "Open review and export",
    },
  },
] as const satisfies readonly StudioRegion[];

/** 번호 핀 순서(도구 → 캔버스 → 레이어 → 페이지 → 저장). */
export const STUDIO_REGION_ORDER: readonly StudioRegionId[] = STUDIO_REGIONS.map((region) => region.id);

interface StudioSupportCopy {
  readonly tag: string;
  readonly title: string;
  readonly body: string;
}

export interface StudioSupportTile {
  readonly id: "market" | "collaborate" | "learn";
  readonly icon: LucideIcon;
  readonly art: WorkflowVisual;
  readonly href: string;
  readonly ko: StudioSupportCopy;
  readonly en: StudioSupportCopy;
}

/** 작품 밖으로 나가지 않고 재료·사람·도움을 찾는 세 입구. */
export const STUDIO_SUPPORT_TILES = [
  {
    id: "market",
    icon: PackageCheck,
    art: "assets",
    href: "/market",
    ko: { tag: "소재 마켓", title: "장면에 맞는 소재 찾기", body: "배경과 브러시, 폰트를 고르고 내 작품에 쓸 수 있는지 확인해요." },
    en: { tag: "Asset market", title: "Find assets for this scene", body: "Choose a background, brush or font and check its license before using it." },
  },
  {
    id: "collaborate",
    icon: Handshake,
    art: "collaborate",
    href: "/collaborate",
    ko: { tag: "함께 만들기", title: "함께 그릴 사람 찾기", body: "누가 어느 컷을 맡을지, 언제까지 주고받을지 정해요." },
    en: { tag: "Collaborate", title: "Find a collaborator", body: "Agree on who draws which panels and when to hand them over." },
  },
  {
    id: "learn",
    icon: BookOpen,
    art: "learn",
    href: "/learn",
    ko: { tag: "배우기", title: "예제로 따라 하기", body: "지금 쓰는 도구의 사용법과 실수했을 때 되돌리는 방법을 찾아요." },
    en: { tag: "Learn", title: "Follow a worked example", body: "See how a tool works and how to recover from a mistake." },
  },
] as const satisfies readonly StudioSupportTile[];

/** 더 깊이 알고 싶을 때 이어 읽는 소개 페이지. */
export const STUDIO_DEPTH_LINKS = [
  { href: "/about/workflow", ko: "제작 과정 일곱 단계", en: "The seven production stages" },
  { href: "/about/principles", ko: "제품 원칙 12가지", en: "Twelve product principles" },
  { href: "/product-tour", ko: "9분 18초 제품 투어", en: "9-minute 18-second product tour" },
] as const;
