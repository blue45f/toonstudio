import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowRight, ChevronDown, ImageOff } from "lucide-react";
import Link from "@/shared/navigation/router-link";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioProjectLibraryEntry } from "../project/project-library-reader";
import { workspaceTab, type workspaceProjectLinks } from "./studio-workspace-model";

const INITIAL_VISIBLE_DESTINATIONS = 3;

type Destination = readonly [href: string, title: string, description: string];
function DestinationLinkRow({
  item: [href, title, description],
  index,
  primaryLabel,
}: {
  readonly item: Destination;
  readonly index: number;
  readonly primaryLabel?: string;
}) {
  return (
    <Link href={href} className="min-h-11 [word-break:keep-all]" data-workspace-primary-action={index === 0 ? "true" : undefined}>
      <span className="workspace-destination-index tabular-nums" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
      <span>
        <strong>
          {title}
          {index === 0 && primaryLabel ? <span className="workspace-destination-badge">{primaryLabel}</span> : null}
        </strong>
        <small className="line-clamp-2 [word-break:keep-all]">{description}</small>
      </span>
      <ArrowRight size={18} aria-hidden="true" />
    </Link>
  );
}

function DestinationList({
  items,
  primaryLabel,
  moreLabel,
}: {
  readonly items: readonly Destination[];
  readonly primaryLabel?: string;
  readonly moreLabel: string;
}) {
  const visibleItems = items.slice(0, INITIAL_VISIBLE_DESTINATIONS);
  const foldedItems = items.slice(INITIAL_VISIBLE_DESTINATIONS);
  return (
    <div className="space-y-3">
      <div className="workspace-destination-list" data-workspace-destination-primary-list="true">
        {visibleItems.map((item, index) => (
          <DestinationLinkRow
            key={`${item[0]}:${item[1]}`}
            item={item}
            index={index}
            primaryLabel={primaryLabel}
          />
        ))}
      </div>
      {foldedItems.length > 0 ? (
        <details className="workspace-disclosure group" data-workspace-more-destinations="true">
          <summary className="workspace-disclosure-summary min-h-11 [word-break:keep-all]">
            <span className="inline-flex items-center gap-2">
              <span>{moreLabel}</span>
              <span className="text-xs font-semibold tabular-nums text-fg-2">{foldedItems.length}</span>
            </span>
            <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="workspace-disclosure-body">
            <div className="workspace-destination-list">
              {foldedItems.map((item, offset) => (
                <DestinationLinkRow
                  key={`${item[0]}:${item[1]}`}
                  item={item}
                  index={INITIAL_VISIBLE_DESTINATIONS + offset}
                />
              ))}
            </div>
          </div>
        </details>
      ) : null}
    </div>
  );
}
function useWorkspaceSection<T extends string>(allowed: readonly [T, ...T[]]) {
  const [params, setParams] = useSearchParams();
  const tab = workspaceTab(params.get("tab"), allowed);
  const select = (next: T) => setParams((current) => {
    const value = new URLSearchParams(current); value.set("tab", next); return value;
  });
  return [tab, select] as const;
}

export function WorkspaceTeamContent({ project, links }: {
  readonly project: StudioProjectLibraryEntry | null;
  readonly links: ReturnType<typeof workspaceProjectLinks>;
}) {
  const bt = useBilingual("WorkspaceTeamContent");
  const [tab, select] = useWorkspaceSection(["members", "recruit", "sessions"] as const);
  const tabs = [["members", bt("멤버·권한", "Members & access")], ["recruit", bt("모집·의뢰", "Recruit & commission")], ["sessions", bt("대화·면접 준비", "Conversations & interviews")]] as const;
  const groups = {
    members: {
      title: bt("함께 만드는 사람과 권한", "People and permissions"),
      description: bt("초대 코드로 바로 합류하거나 현재 작품의 팀원 권한과 제작 보드를 관리해요.", "Join with an invite code, or manage team roles and the production board for this work."),
      items: [["/team/people/join", bt("초대 코드로 합류", "Join with an invite code"), bt("초대받은 팀에 합류 시트 한 장으로 들어가기", "Join an invited team on a single join sheet")], [project ? links.team : "/studio", project ? bt("선택 작품의 멤버·권한 관리", "Manage this work's team") : bt("팀을 관리할 작품 선택", "Choose a work"), bt("기존 작품 권한 설정으로 이동", "Open existing work permissions")], [project ? links.production : "/production", bt("진행·담당·일정 확인", "Production and assignments"), bt("실제 제작 보드 확인", "Check the production board")], ["/team/people", bt("팀 소속과 접근 권한 관리", "Manage team membership and access"), bt("팀과 작품 권한을 한 흐름에서 확인", "Review team and work access in one flow")]] satisfies Destination[],
    },
    recruit: {
      title: bt("작품에 필요한 동료를 찾으세요", "Find the right collaborators"),
      description: bt("역할·작업량·기한·보수를 정해 동료를 모집하고 공개 의뢰와 지원 이력서를 관리해요.", "Set the role, scope, deadline and pay to recruit collaborators and review proposals."),
      items: [["/collaborate/new", bt("어시스트 모집·의뢰 작성", "Post a role or commission"), bt("급한 작업은 기한과 착수 가능 일정 명시", "Specify deadlines and start dates for urgent work")], ["/collaborate", bt("구인·의뢰 게시판", "Recruitment and commissions"), bt("공개 모집과 작업자 찾기", "Find public roles and collaborators")], ["/collaborate/positions", bt("역할·도구·보수로 인력 찾기", "Find roles by tools and compensation"), bt("실제 공개 모집 조건 검색", "Search the published hiring conditions")], ["/collaborate/workspace?panel=resumes", bt("이력서·제안 관리", "Resumes and offers"), bt("비공개 이력서와 지원·제안 확인", "Review private resumes, applications and offers")]] satisfies Destination[],
    },
    sessions: {
      title: bt("대화와 작업을 연결하세요", "Connect conversations to work"),
      description: bt("프로젝트 공간에서 참여자를 확인하고 대화를 요청해요. 지원자에게 원고 권한은 자동으로 주지 않아요.", "Check participants and request a conversation in the project space without auto-granting artwork access."),
      items: [["/collaborate/workspace?panel=rooms", bt("면접 대기실·회의 관리", "Interview waiting rooms and meetings"), bt("초대와 입장 승인, 텍스트 대화(영상 통화는 별도)", "Invitations, admission and text chat; separate from video calling")], [project ? links.space : "/studio", project ? bt("이 작품의 대화 공간 입장", "Enter the conversation space") : bt("대화할 작품 선택", "Choose a work"), bt("미디어는 직접 켜고 참여 권한은 별도로 확인", "Media is opt-in and permissions are checked separately")], [project ? links.team : "/studio", bt("초대 전 공유 권한 확인", "Check access before inviting"), bt("원고와 팀의 비공개 자료 보호", "Protect private work and team materials")]] satisfies Destination[],
    },
  };
  const group = groups[tab];
  return <div className="workspace-section-content">
    <div className="workspace-tabs" role="group" aria-label={bt("팀 업무 선택", "Choose team activity")}>
      {tabs.map(([key, text]) => <button key={key} type="button" className="min-h-11 [word-break:keep-all]" aria-pressed={tab === key} onClick={() => select(key)}>{text}</button>)}
    </div>
    <section className="workspace-section-body"><div className="workspace-section-intro"><h2>{group.title}</h2><p className="line-clamp-2 [word-break:keep-all]">{group.description}</p></div><DestinationList items={group.items} primaryLabel={bt("바로 시작", "Quick start")} moreLabel={bt("추가 바로가기", "More shortcuts")} /></section>
  </div>;
}

const EXPLORE_PIPELINE_STAGES = [
  { id: "plan", num: "01", ko: "기획", en: "Plan", tab: "learn" },
  { id: "storyboard", num: "02", ko: "콘티", en: "Storyboard", tab: "learn" },
  { id: "scene-3d", num: "03", ko: "3D 배경·캐릭터", en: "3D & Character", tab: "materials" },
  { id: "ink-color", num: "04", ko: "선화·채색", en: "Ink & Color", tab: "materials" },
  { id: "letter-qc", num: "05", ko: "식자·검수", en: "Letter & QC", tab: "people" },
  { id: "release", num: "06", ko: "출고", en: "Release", tab: "works" },
] as const;

type ExploreTabId = "works" | "materials" | "people" | "learn";

const EXPLORE_VISUAL_PROFILES: Readonly<Record<ExploreTabId, {
  readonly imageSrc: string;
  readonly altKo: string;
  readonly altEn: string;
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly stageHintKo: string;
  readonly stageHintEn: string;
}>> = {
  works: {
    imageSrc: "/images/section-explore.webp",
    altKo: "공개 웹툰 쇼케이스와 작품 탐색 아틀리에 일러스트",
    altEn: "Creator showcase and story discovery atelier illustration",
    badgeKo: "06 출고 · 공개 감상",
    badgeEn: "06 Release · Showcase",
    summaryKo: "완성된 회차와 연재 리듬을 살펴보며 내 작품의 마감 기준을 가늠해 보세요.",
    summaryEn: "Study finished episodes and serialization pacing to calibrate your release bar.",
    stageHintKo: "출고·전시 단계 연동",
    stageHintEn: "Connected to Release stage",
  },
  materials: {
    imageSrc: "/images/section-market.webp",
    altKo: "브러시와 3D 배경 소재를 고르는 아틀리에 일러스트",
    altEn: "Atelier illustration for selecting brushes and 3D scene materials",
    badgeKo: "03–04 배경·작화 소재",
    badgeEn: "03–04 Scene & Ink Assets",
    summaryKo: "3D 배경, 포즈, 펜 브러시와 출처가 분명한 참고자료를 바로 원고에 연결해요.",
    summaryEn: "Connect verified 3D sets, poses, ink brushes, and sourced references straight into pages.",
    stageHintKo: "3D·선화·채색 단계 연동",
    stageHintEn: "Connected to 3D & Ink stages",
  },
  people: {
    imageSrc: "/images/section-community.webp",
    altKo: "동료 창작자와 협업·소통하는 커뮤니티 아틀리에 일러스트",
    altEn: "Creator community and collaboration atelier illustration",
    badgeKo: "05 분업·검수·커뮤니티",
    badgeEn: "05 Review & Collaboration",
    summaryKo: "역할별 어시스턴트, 포트폴리오, 공모전과 동료 창작자 피드백을 한 흐름으로 찾아요.",
    summaryEn: "Find stage specialists, verified portfolios, contests, and peer critique in one flow.",
    stageHintKo: "식자·검수·협업 단계 연동",
    stageHintEn: "Connected to Letter & QC stage",
  },
  learn: {
    imageSrc: "/images/section-learn.webp",
    altKo: "웹툰 기획과 작화 기법을 단계별로 익히는 배움 아틀리에 일러스트",
    altEn: "Learning atelier illustration for webtoon planning and drawing craft",
    badgeKo: "01–02 기획·콘티·학습",
    badgeEn: "01–02 Plan & Storyboard",
    summaryKo: "기획 워크시트와 콘티 호흡부터 막힌 툴 사용법까지 단계별 가이드로 익혀요.",
    summaryEn: "Build planning habits, storyboard pacing, and tool fluency step by step.",
    stageHintKo: "기획·콘티 단계 연동",
    stageHintEn: "Connected to Plan & Storyboard",
  },
};

function ExploreStageArt({ src, alt }: { readonly src: string; readonly alt: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <figure className="workspace-explore-art-frame">
      {failed ? (
        <div className="workspace-explore-art-fallback" aria-hidden="true"><ImageOff size={28} /></div>
      ) : (
        <img src={src} alt={alt} width={640} height={360} loading="eager" decoding="async" onError={() => setFailed(true)} />
      )}
    </figure>
  );
}

export function WorkspaceExploreContent() {
  const bt = useBilingual("WorkspaceExploreContent");
  const [tab, select] = useWorkspaceSection(["works", "materials", "people", "learn"] as const);
  const tabs = [["works", bt("작품", "Works")], ["materials", bt("소재", "Materials")], ["people", bt("사람", "People")], ["learn", bt("배움·라운지", "Learn & lounge")]] as const;
  const groups = {
    works: { title: bt("완성된 이야기에서 영감을", "Inspiration from finished work"), items: [
      ["/showcase", bt("창작 작품 전시", "Creator showcase"), bt("공개한 작품과 제작 과정", "Published work and creative process")],
      ["/discover", bt("외부 작품 탐색", "Discover titles"), bt("여러 플랫폼의 작품 발견", "Discover titles across platforms")],
      ["/ranking", bt("작품 랭킹", "Title rankings"), bt("출처와 지표를 함께 확인", "Check sources and ranking signals")],
    ] },
    materials: { title: bt("다음 작업에 쓸 소재", "Materials for your next work"), items: [
      ["/market", bt("소재 마켓", "Materials market"), bt("호환성과 사용 조건 확인", "Check compatibility and usage terms")],
      ["/research", bt("리서치와 참고자료", "Research and references"), bt("출처가 있는 자료 찾기", "Find sourced references")],
      ["/studio/assets", bt("내 작품 재료", "My materials"), bt("보유한 브러시·배경·캐릭터", "Your brushes, backgrounds and characters")],
    ] },
    people: { title: bt("함께할 사람과 기회", "People and opportunities"), items: [
      ["/collaborate", bt("구인·의뢰", "Recruitment and commissions"), bt("공개 모집과 작업자 찾기", "Find roles and collaborators")],
      ["/collaborate/gallery", bt("경력·포트폴리오", "Careers and portfolios"), bt("공개 허가된 경력과 협업 확인", "Opted-in career records and collaboration confirmations")],
      ["/community", bt("창작자 커뮤니티", "Creator community"), bt("작품과 창작 경험 나누기", "Share work and creative experience")],
      ["/opportunities", bt("창작 기회", "Creator opportunities"), bt("공모전과 지원사업 확인", "Explore contests and programs")],
    ] },
    learn: { title: bt("한 단계씩 배우고 만들기", "Learn and create step by step"), items: [
      ["/learn", bt("배우기", "Learn"), bt("입문부터 전문 제작까지", "From first steps to professional work")],
      ["/help", bt("도움말", "Help"), bt("지금 막힌 작업 해결", "Help with your current task")],
      ["/fortune", bt("라운지 · 오늘의 카드", "Lounge · today's card"), bt("작업과 구분된 선택적 오락", "Optional entertainment, separate from work")],
    ] },
  } satisfies Record<typeof tab, { title: string; items: Destination[] }>;
  const group = groups[tab];
  const visual = EXPLORE_VISUAL_PROFILES[tab];
  return <div className="workspace-section-content">
    <div className="workspace-tabs" role="group" aria-label={bt("탐색 분류", "Explore categories")}>
      {tabs.map(([key, text]) => <button type="button" key={key} aria-pressed={tab === key} onClick={() => select(key)}>{text}</button>)}
    </div>
    <section className="workspace-section-body">
      <div className="workspace-section-intro">
        <h2>{group.title}</h2>
        <p>{bt("작업 중인 비공개 원고는 공개 콘텐츠와 따로 관리돼요.", "Private work in progress stays separate from public content.")}</p>
      </div>

      <article
        className="workspace-explore-visual-card"
        data-testid="hub-atelier-pipeline-card"
        data-explore-tab={tab}
      >
        <div className="workspace-pipeline-strip" aria-label={bt("웹툰 6단계 제작 흐름", "6-stage webtoon production pipeline")}>
          <div className="workspace-pipeline-header">
            <span className="workspace-pipeline-kicker">{bt("웹툰 6단계 공정 흐름", "6-STAGE WEBTOON PIPELINE")}</span>
            <span className="workspace-pipeline-hint">{bt(visual.stageHintKo, visual.stageHintEn)}</span>
          </div>
          <svg
            className="workspace-pipeline-rail"
            viewBox="0 0 600 18"
            fill="none"
            aria-hidden="true"
            focusable="false"
          >
            <line x1="24" y1="9" x2="576" y2="9" stroke="var(--color-line-strong)" strokeWidth="2" strokeLinecap="round" />
            {EXPLORE_PIPELINE_STAGES.map((stage, idx) => {
              const cx = 24 + idx * 110.4;
              const active = stage.tab === tab;
              return (
                <g key={stage.id}>
                  <circle
                    cx={cx}
                    cy="9"
                    r={active ? 6.5 : 4}
                    fill={active ? "var(--color-accent)" : "var(--color-card)"}
                    stroke={active ? "var(--color-accent)" : "var(--color-line-strong)"}
                    strokeWidth="2"
                  />
                </g>
              );
            })}
          </svg>
          <ol className="workspace-pipeline-steps">
            {EXPLORE_PIPELINE_STAGES.map((stage) => {
              const active = stage.tab === tab;
              return (
                <li key={stage.id} data-active={active ? "true" : "false"}>
                  <span className="workspace-pipeline-num">{stage.num}</span>
                  <span className="workspace-pipeline-label">{bt(stage.ko, stage.en)}</span>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="workspace-explore-stage-grid">
          <ExploreStageArt key={visual.imageSrc} src={visual.imageSrc} alt={bt(visual.altKo, visual.altEn)} />
          <div className="workspace-explore-stage-copy">
            <span className="workspace-explore-stage-badge">{bt(visual.badgeKo, visual.badgeEn)}</span>
            <h3>{group.title}</h3>
            <p>{bt(visual.summaryKo, visual.summaryEn)}</p>
            <p className="workspace-explore-stage-count">
              {bt(`연결된 탐색 공간 ${group.items.length}곳`, `${group.items.length} linked destinations`)}
            </p>
          </div>
        </div>
      </article>

      <DestinationList items={group.items} moreLabel={bt("추가 바로가기", "More shortcuts")} />
    </section>
  </div>;
}
