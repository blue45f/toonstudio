import { ChevronDown } from "lucide-react";

import { useId, useState, type ReactNode } from "react";
import { useInRouterContext } from "react-router-dom";

import { StudioToolArtwork, type StudioArtworkTool } from "../tool-artwork/StudioToolArtwork";
import type { LucideIcon } from "lucide-react";

import { studioRoutePath } from "@/domains/creator/workspace/route-registry";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

type SuiteItem = {
  id: string;
  href: string;
  ko: string;
  en: string;
  purposeKo?: string;
  purposeEn?: string;
} & (
  { art: StudioArtworkTool } | { icon: LucideIcon }
);

const STUDIO_3D_MODE_IDS = [
  "bg3d-stage",
  "character-shaper",
  "poser-studio",
  "dcc-modeler",
  "lift-3d",
] as const;

export type Studio3dModeId = (typeof STUDIO_3D_MODE_IDS)[number];

const SUITE_ITEMS: readonly SuiteItem[] = [
  {
    id: "bg3d-stage",
    href: "/studio/bg3d",
    art: "environment",
    ko: "배경 3D 스테이지",
    en: "Unified 3D Stage",
    purposeKo: "배경·캐릭터·포즈·선화 통합",
    purposeEn: "Stage, cast, pose & line art",
  },
  {
    id: "character-shaper",
    href: "/studio/character",
    art: "performer",
    ko: "3D 캐릭터 작업실",
    en: "3D Character Studio",
    purposeKo: "외형·두상·체형·채색",
    purposeEn: "Body, face & paint",
  },
  {
    id: "poser-studio",
    href: studioRoutePath("poser"),
    art: "mannequin",
    ko: "관절 포저",
    en: "Joint Poser",
    purposeKo: "인체 비율·관절·손 포즈",
    purposeEn: "Joints & hand pose",
  },
  {
    id: "dcc-modeler",
    href: "/studio/3d/dcc/model",
    art: "model",
    ko: "정밀 모델러",
    en: "Precision Modeler",
    purposeKo: "점·선·면 직접 조형",
    purposeEn: "Direct mesh sculpting",
  },
  {
    id: "lift-3d",
    href: "/studio/lift3d",
    art: "layers",
    ko: "2D→3D",
    en: "2D→3D",
    purposeKo: "원화를 입체 소품으로",
    purposeEn: "Lift 2D art to 3D",
  },
  { id: "virtual-space", href: studioRoutePath("personal-space"), art: "space", ko: "가상 스튜디오", en: "Virtual studio" },
  { id: "brush-lab", href: studioRoutePath("asset-brush-new"), art: "drawingDesk", ko: "브러시 스튜디오", en: "Brush Studio" },
  { id: "audio-bgm", href: studioRoutePath("asset-audio"), art: "sound", ko: "장면 BGM · 오디오", en: "Scene BGM & Audio" },
  { id: "motion-webtoon", href: studioRoutePath("motion-webtoon"), art: "animation", ko: "모션 웹툰 타임라인", en: "Motion Webtoon" },
  { id: "luna-ai", href: studioRoutePath("ai-lab"), art: "guides", ko: "Luna AI · 엔진 큐", en: "Luna AI & Engine Queue" },
  { id: "pdf-workbench", href: studioRoutePath("pdf-workbench"), art: "manuscript", ko: "PDF 원고 워크벤치", en: "PDF Manuscript Workbench" },
];

function buildSuiteItemHref(item: SuiteItem, projectId?: string | null): string {
  if (!projectId) return item.href;
  const encoded = encodeURIComponent(projectId);
  if (item.id === "virtual-space") {
    return projectId === "." || projectId === ".." ? item.href : studioRoutePath("project-space").replace(":projectId", encoded);
  }
  return `${item.href}?project=${encoded}`;
}

function SafeSuiteLink({
  href,
  children,
  className,
  ariaCurrent,
  title,
  onFocus,
}: {
  readonly href: string;
  readonly children: ReactNode;
  readonly className?: string;
  readonly ariaCurrent?: "page";
  readonly title?: string;
  readonly onFocus?: (event: React.FocusEvent<HTMLAnchorElement>) => void;
}) {
  return useInRouterContext() ? (
    <Link href={href} aria-current={ariaCurrent} title={title} onFocus={onFocus} className={className}>
      {children}
    </Link>
  ) : (
    <a href={href} aria-current={ariaCurrent} title={title} onFocus={onFocus} className={className}>
      {children}
    </a>
  );
}

export function Studio3dModeSwitcher({
  activeMode,
  projectId,
  className = "",
  compact = false,
}: {
  /** 이름표 하나로 접는다. 화면이 넓게 필요한 작업대에서 쓴다. */
  readonly compact?: boolean;
  readonly activeMode?: Studio3dModeId;
  readonly projectId?: string | null;
  readonly className?: string;
}) {
  const bt = useBilingual("StudioSpecialistSuiteBar");
  const modeItems = SUITE_ITEMS.filter((item) =>
    (STUDIO_3D_MODE_IDS as readonly string[]).includes(item.id),
  );
  if (compact) {
    return (
      <div data-testid="studio-3d-mode-switcher" className={className}>
        <SceneSwitch label={bt("3D 작업실", "3D modes")} items={modeItems.map((item) => ({
          id: item.id, label: bt(item.ko, item.en), to: buildSuiteItemHref(item, projectId), active: item.id === activeMode,
        }))} />
      </div>
    );
  }
  return (
    <nav
      aria-label={bt("3D 스튜디오 작업 모드 전환", "3D Studio mode switcher")}
      data-testid="studio-3d-mode-switcher"
      className={`min-w-0 border-b border-line bg-panel/95 ${className}`.trim()}
    >
      <div className="mx-auto flex max-w-[96rem] items-center gap-1.5 overflow-x-auto px-3 py-1.5 [scrollbar-width:thin]">
        <span className="hidden shrink-0 border-r border-line pr-2.5 text-xs font-semibold text-fg-2 [word-break:keep-all] sm:inline">
          {bt("3D 작업실", "3D modes")}
        </span>
        {modeItems.map((item) => {
          const active = item.id === activeMode;
          const isCompact = item.id === "lift-3d";
          const icon = "art" in item
            ? <StudioToolArtwork tool={item.art} />
            : <item.icon size={18} strokeWidth={1.75} aria-hidden className="shrink-0 text-fg-2" />;
          const title = item.purposeKo
            ? `${bt(item.ko, item.en)} · ${bt(item.purposeKo, item.purposeEn ?? item.purposeKo)}`
            : bt(item.ko, item.en);
          return (
            <SafeSuiteLink
              key={item.id}
              href={buildSuiteItemHref(item, projectId)}
              ariaCurrent={active ? "page" : undefined}
              title={title}
              className={`inline-flex min-h-11 min-w-0 shrink-0 items-center gap-2 rounded-xl border px-2.5 py-1 text-xs transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] ${
                active
                  ? "border-accent bg-accent-soft text-accent shadow-[inset_2px_0_0_var(--color-accent)]"
                  : "border-transparent bg-card/70 text-fg hover:border-line hover:bg-raised"
              }`}
            >
              {icon}
              <span className="min-w-0 leading-tight">
                <span className="block font-semibold">{bt(item.ko, item.en)}</span>
                {!isCompact && item.purposeKo ? (
                  <span className="hidden text-xs font-normal text-fg-2 lg:block">
                    {bt(item.purposeKo, item.purposeEn ?? item.purposeKo)}
                  </span>
                ) : null}
              </span>
            </SafeSuiteLink>
          );
        })}
      </div>
    </nav>
  );
}

export function StudioSpecialistSuiteBar({
  projectId,
}: {
  readonly projectId?: string | null;
}) {
  const bt = useBilingual("StudioSpecialistSuiteBar");

  const listId = useId();
  const [expanded, setExpanded] = useState(false);

  function toolHref(item: SuiteItem): string {
    return buildSuiteItemHref(item, projectId);
  }

  return (
    <nav
      aria-label={bt("전문 크리에이터 보조 도구 스위트", "Specialist creator tool suite")}
      data-testid="studio-specialist-suite-bar"
      className="min-w-0 rounded-xl border border-line bg-panel"
    >
      <div>
        <button type="button" aria-expanded={expanded} aria-controls={listId}
          onClick={() => setExpanded(value => !value)}
          className="flex min-h-11 w-full items-center justify-between px-4 text-start text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
          {bt("전문 도구 전체", "All specialist tools")}
          <ChevronDown size={18} aria-hidden className={expanded ? "rotate-180" : ""} />
        </button>
        <div id={listId} className={`gap-1 px-3 pb-3 ${expanded ? "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" : "hidden"}`}>
          {SUITE_ITEMS.map((item) => {
            const icon = "art" in item
              ? <StudioToolArtwork tool={item.art} />
              : <item.icon size={21} strokeWidth={1.75} aria-hidden className="shrink-0 text-fg-2" />;
            const purpose = item.purposeKo
              ? bt(item.purposeKo, item.purposeEn ?? item.purposeKo)
              : null;
            return (
              <Link
                key={item.id}
                href={toolHref(item)}
                title={purpose ? `${bt(item.ko, item.en)} · ${purpose}` : undefined}
                onFocus={(event) => event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" })}
                className="inline-flex min-h-11 min-w-0 items-center gap-2 rounded-lg px-2.5 py-1 text-sm font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
              >
                {icon}
                <span className="min-w-0 leading-tight">
                  <span className="block">{bt(item.ko, item.en)}</span>
                  {purpose && item.id !== "lift-3d" ? (
                    <span className="hidden text-xs font-normal text-fg-2 lg:block">{purpose}</span>
                  ) : null}
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
