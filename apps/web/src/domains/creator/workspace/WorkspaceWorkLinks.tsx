import {
  ArrowRight, BookOpen, CalendarDays, Compass, FileOutput, FolderOpen, ListChecks, MessageSquareText, PenLine,
  type LucideIcon,
} from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { studioProjectSectionHref } from "../studio-project-views";
import type { workspaceProjectLinks } from "./studio-workspace-model";

interface WorkLink {
  readonly href: string;
  readonly icon: LucideIcon;
  readonly name: string;
  readonly detail: string;
  readonly step: "story" | "board" | "review" | "export" | "series";
}

/** 개인 작품은 선택한 작품 안에서 이동한다. 팀의 연재 일정은 별도 목록에서 고른다. */
export function WorkspaceWorkLinks({ projectId, links }: {
  readonly projectId: string | undefined;
  readonly links: ReturnType<typeof workspaceProjectLinks>;
}) {
  const bt = useBilingual("StudioWorkspacePage");
  const actions: readonly WorkLink[] = projectId ? [
    {
      step: "story", icon: BookOpen, href: links.story,
      name: bt("회차 목록", "Episodes"), detail: bt("이야기와 회차 구성", "Story and episode plans"),
    },
    {
      step: "board", icon: ListChecks, href: links.production,
      name: bt("제작 보드", "Production board"), detail: bt("담당자와 진행 상황", "Assignments and progress"),
    },
    {
      step: "review", icon: MessageSquareText, href: links.review,
      name: bt("원고 검수", "Review artwork"), detail: bt("확인할 수정 요청", "Revision requests"),
    },
    {
      step: "export", icon: FileOutput, href: studioProjectSectionHref(projectId, "export", "preflight"),
      name: bt("내보내기", "Export"), detail: bt("원고 순서와 규격 확인", "Page order and size checks"),
    },
  ] : [
    {
      step: "story", icon: PenLine, href: "/create?intent=my-story",
      name: bt("이야기부터 만들기", "Start with a story"), detail: bt("줄거리와 콘티", "Plot and storyboard"),
    },
    {
      step: "board", icon: FolderOpen, href: "/studio/import",
      name: bt("기존 파일 가져오기", "Import existing work"), detail: bt("PSD와 클립스튜디오 원고", "PSD and Clip Studio pages"),
    },
    {
      step: "review", icon: Compass, href: "/hub",
      name: bt("영감 둘러보기", "Explore inspiration"), detail: bt("다른 작가의 작품과 소재", "Other creators’ work and materials"),
    },
  ];
  const series: WorkLink = {
    step: "series", icon: CalendarDays, href: "/production",
    name: bt("연재 관리", "Manage series"), detail: bt("팀 프로젝트의 마감과 공개 일정", "Team deadlines and release dates"),
  };
  return (
    <nav className="workspace-worklinks" aria-label={bt("빠른 작업", "Quick actions")} data-tour-target="quick-actions">
      {[...actions, series].map(({ step, href, icon: Icon, name, detail }) => (
        <Link key={step} data-work-link={step} href={href} prefetch={false}>
          <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
          <span><strong>{name}</strong><small>{detail}</small></span>
          <ArrowRight size={18} aria-hidden="true" />
        </Link>
      ))}
    </nav>
  );
}
