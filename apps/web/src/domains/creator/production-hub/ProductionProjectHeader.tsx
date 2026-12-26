import { Compass, Eye, FolderKanban, PenLine, Plus, Search, type LucideIcon } from "lucide-react";
import { Suspense, useMemo, useState, type ReactNode } from "react";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import { ProductionCommandPalette } from "./ProductionCommandPalette";
import { ProductionProjectNav } from "./ProductionProjectNav";
import { ProductionProjectStatusStrip } from "./ProductionProjectStatusStrip";
import { ProductionWorkspaceDialog } from "./ProductionWorkspaceDialog";
import type { ProductionProjectAccess } from "./production-dashboard-api";
import { projectAccessRoleLabel } from "./production-labels";
import type { EpisodeStageId, ProductionProjectSurface } from "./production-project-surfaces";
import type { ProductionSaveState } from "./use-production-project-session";
import {
  parseProcessLens,
  summarizeProcessLensTasks,
  usePreferredProcessLens,
  type ProductionProcessLens,
} from "./use-preferred-process-lens";
import { parseRoleLens } from "./use-preferred-role-lens";

import { LAYOUT_TOKENS } from "@/shared/components/layout/layout-tokens";
import { MoreMenu, type MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtrasDock } from "@/shared/components/scene/PageExtras";
import { usePageExtrasMenu } from "@/shared/components/scene/use-page-extras-menu";
import type { CreatorRoleLens } from "@/shared/lib/creator-role-contract";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const ROLE_LENS_OPTIONS: readonly { readonly value: CreatorRoleLens; readonly ko: string; readonly en: string }[] = [
  { value: "story", ko: "스토리 작가", en: "Story writer" },
  { value: "art", ko: "그림 작가", en: "Artist" },
  { value: "producer", ko: "PD·편집자", en: "Producer" },
];

const PROCESS_LENS_OPTIONS: readonly { readonly value: ProductionProcessLens; readonly ko: string; readonly en: string }[] = [
  { value: "all", ko: "전체 공정", en: "All processes" },
  { value: "storyboard", ko: "콘티", en: "Storyboard" },
  { value: "line-art", ko: "선화", en: "Line art" },
  { value: "color", ko: "채색", en: "Coloring" },
  { value: "background", ko: "배경", en: "Background" },
  { value: "lettering", ko: "식자", en: "Lettering" },
];

/**
 * 선택한 공정의 작업 현황 한 줄. 역할 렌즈만으로는 "내 공정 일이 지금 어떤가"가
 * 안 보여, 공정 렌즈를 고르면 그 공정의 작업 수·진행·검수·막힘을 헤더에서 바로 읽힌다.
 * aggregate 파생만 쓰고, 전체 공정이면 아무것도 그리지 않는다.
 */
function ProcessLensSummary({ aggregate, lens }: { readonly aggregate: ProductionProjectAggregate; readonly lens: ProductionProcessLens }) {
  const bt = useBilingual("ProductionProjectHeader");
  const summary = useMemo(() => summarizeProcessLensTasks(aggregate.tasks, lens), [aggregate.tasks, lens]);
  if (lens === "all") return null;
  const option = PROCESS_LENS_OPTIONS.find((entry) => entry.value === lens);
  if (!option) return null;
  const label = bt(option.ko, option.en);
  if (summary.total === 0) {
    return (
      <span className="text-xs text-fg-3" role="status">
        {formatI18nTemplate(bt("{v0} 작업이 아직 없어요", "No {v0} tasks yet"), { v0: label })}
      </span>
    );
  }
  const koParts = [`${label} 작업 ${summary.total}건`];
  const enParts = [`${summary.total} ${label} task${summary.total === 1 ? "" : "s"}`];
  if (summary.active > 0) {
    koParts.push(`진행 중 ${summary.active}`);
    enParts.push(`${summary.active} in progress`);
  }
  if (summary.review > 0) {
    koParts.push(`검수 대기 ${summary.review}`);
    enParts.push(`${summary.review} in review`);
  }
  if (summary.blocked > 0) {
    koParts.push(`막힘 ${summary.blocked}`);
    enParts.push(`${summary.blocked} blocked`);
  }
  if (summary.active === 0 && summary.review === 0 && summary.blocked === 0) {
    koParts.push("모두 완료");
    enParts.push("all done");
  }
  return (
    <span className="text-xs tabular-nums text-fg-3" role="status">
      {bt(koParts.join(" · "), enParts.join(" · "))}
    </span>
  );
}

/** 저장 상태. 평소에는 화면 읽기에만 있고, 저장하는 동안과 끝난 뒤에만 눈에 보인다. */
function SaveStatus({ saveState, revision, isDemo }: { readonly saveState: ProductionSaveState; readonly revision: number; readonly isDemo: boolean }) {
  const bt = useBilingual("ProductionProjectHeader");
  const text = saveState === "saving"
    ? bt("저장 중…", "Saving…")
    : saveState === "saved"
      ? isDemo ? bt("이 브라우저에 반영됨", "Applied in this browser") : bt("저장됨", "Saved")
      : saveState === "error"
        ? bt("저장 실패", "Save failed")
        : isDemo ? bt("샘플 · 서버 저장 안 함", "Sample · not saved to server") : formatI18nTemplate(bt("버전 {v0}", "Version {v0}"), { v0: revision });
  const quiet = saveState !== "saving" && saveState !== "saved" && saveState !== "error";
  return (
    <span className={cn("shrink-0 text-xs tabular-nums", quiet ? "sr-only" : saveState === "error" ? "font-semibold text-bad" : "text-fg-3")} role="status">{text}</span>
  );
}

/** 표지. 없으면 제목 첫 글자를 같은 크기로 세워 머리 줄이 흔들리지 않게 한다. */
function ProductionProjectCoverTile({ aggregate }: { readonly aggregate: ProductionProjectAggregate }) {
  const size = "h-11 w-[2.0625rem] shrink-0 rounded-md";
  if (aggregate.coverImageUrl) {
    return <img src={aggregate.coverImageUrl} alt="" className={cn(size, "object-cover")} />;
  }
  return (
    <span aria-hidden="true" className={cn(size, "flex select-none items-center justify-center bg-accent-soft text-lg font-semibold text-accent")}>
      {aggregate.title.trim().charAt(0) || "?"}
    </span>
  );
}

function LensSelect<Value extends string>({ label, value, options, onChange }: {
  readonly label: string;
  readonly value: Value;
  readonly options: readonly { readonly value: Value; readonly ko: string; readonly en: string }[];
  readonly onChange: (raw: string) => void;
}) {
  const bt = useBilingual("ProductionProjectHeader");
  return (
    <label className="grid gap-1.5 text-sm font-semibold text-fg-2">
      <span>{label}</span>
      <select className="min-h-12 rounded-lg border border-line-strong bg-card px-3 text-base text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => <option key={option.value} value={option.value}>{bt(option.ko, option.en)}</option>)}
      </select>
    </label>
  );
}

/** 머리의 ⋯ 안에 더 넣을 것. panel을 주면 고를 때 판으로 열린다. */
export interface ProductionHeaderTool {
  readonly id: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly to?: string;
  readonly onSelect?: () => void;
  readonly panel?: { readonly wide?: boolean; readonly children: ReactNode };
}

/**
 * 작품 제작 화면의 머리. 한 줄(표지·작품 이름·지금 화면 이름표·⋯)과 도식 한 줄(회차 길·다음 할 일)뿐이다.
 * 빠른 이동, 보는 역할과 공정, 내 권한은 ⋯ 안에 있다.
 */
export function ProductionProjectHeader({
  aggregate,
  access,
  surface = null,
  currentStageId,
  roleLens,
  onRoleLensChange,
  saveState,
  isDemo,
  tools = [],
  compact = false,
}: {
  readonly aggregate: ProductionProjectAggregate;
  readonly access: ProductionProjectAccess;
  /** 지금 면. 회차 방처럼 면 바깥이면 비운다(이름표는 회차가 된다). */
  readonly surface?: ProductionProjectSurface | null;
  readonly currentStageId?: EpisodeStageId | null;
  readonly roleLens: CreatorRoleLens;
  readonly onRoleLensChange: (value: CreatorRoleLens) => void;
  readonly saveState: ProductionSaveState;
  readonly isDemo: boolean;
  readonly tools?: readonly ProductionHeaderTool[];
  /** 회차 방처럼 그림이 주인공인 쪽: 도식 줄을 뺀다. 제목은 그 쪽이 갖는다. */
  readonly compact?: boolean;
}) {
  const bt = useBilingual("ProductionProjectHeader");
  const [processLens, setProcessLens] = usePreferredProcessLens(aggregate.projectId);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [toolId, setToolId] = useState<string | null>(null);
  const extras = usePageExtrasMenu();
  const tool = tools.find((entry) => entry.id === toolId);
  const Title = compact ? "p" : "h1";
  const items: readonly MoreItem[] = [
    ...tools.map(({ id, label, icon, to, onSelect, panel }) => ({ id, label, icon, to, onSelect, ...(panel ? { opensPanel: true, onSelect: () => setToolId(id) } : {}) })),
    { id: "jump", label: bt("빠른 이동", "Quick jump"), icon: Search, opensPanel: true, onSelect: () => setPaletteOpen(true) },
    { id: "view", label: bt("보기·권한", "View and access"), icon: Eye, opensPanel: true, onSelect: () => setViewOpen(true) },
    isDemo
      ? { id: "start", label: bt("내 작품으로 시작", "Start my own work"), icon: Plus, to: "/studio/new" }
      : { id: "canvas", label: bt("원고 작업 열기", "Open manuscript editor"), icon: PenLine, to: `/studio/work/${encodeURIComponent(aggregate.workId)}/canvas` },
    { id: "all", label: bt("연재 관리", "Manage series"), icon: FolderKanban, to: "/production" },
  ];
  return (
    <header className="bg-canvas pt-2 px-4 sm:px-6">
      <div className={cn("relative mx-auto", LAYOUT_TOKENS.width.app)}>
        <div className="production-bar flex min-h-16 flex-wrap items-center gap-3">
          <ProductionProjectCoverTile aggregate={aggregate} />
          <div className="min-w-0 flex-1">
            <Title className="truncate text-base font-bold tracking-tight text-fg sm:text-xl" title={aggregate.title}>{aggregate.title}</Title>
            {isDemo ? <span className="flex items-center gap-1 text-xs text-fg-3"><Compass className="size-3" aria-hidden="true" />{bt("샘플", "Sample")}</span> : null}
          </div>
          <SaveStatus saveState={saveState} revision={aggregate.revision} isDemo={isDemo} />
          <ProductionProjectNav projectId={aggregate.projectId} surface={surface} currentStageId={currentStageId} />
          <PageExtrasDock control={extras.control} inMenu />
          <MoreMenu label={bt("작품 메뉴", "Project actions")} items={extras.append(items)} className="-me-2" />
        </div>
        {compact ? null : <div className="pb-3"><ProductionProjectStatusStrip aggregate={aggregate} showNextAction={surface !== "overview"} /></div>}
        {compact || processLens === "all" ? null : <div className="pb-2"><ProcessLensSummary aggregate={aggregate} lens={processLens} /></div>}
      </div>
      <ProductionCommandPalette aggregate={aggregate} open={paletteOpen} onOpenChange={setPaletteOpen} />
      {viewOpen ? (
        <ProductionWorkspaceDialog
          title={bt("보기·권한", "View and access")}
          description={formatI18nTemplate(bt("내 권한: {v0}", "My access: {v0}"), { v0: projectAccessRoleLabel(access.role, bt) })}
          onClose={() => setViewOpen(false)}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <LensSelect label={bt("내 역할", "My role")} value={roleLens} options={ROLE_LENS_OPTIONS} onChange={(raw) => {
              const next = parseRoleLens(raw);
              if (next) onRoleLensChange(next);
            }} />
            <LensSelect label={bt("내 공정", "My process")} value={processLens} options={PROCESS_LENS_OPTIONS} onChange={(raw) => {
              const next = parseProcessLens(raw);
              if (next) setProcessLens(next);
            }} />
          </div>
        </ProductionWorkspaceDialog>
      ) : null}
      {tool?.panel ? (
        <ProductionWorkspaceDialog title={tool.label} description={aggregate.title} wide={tool.panel.wide} onClose={() => setToolId(null)}>
          <Suspense fallback={<div className="h-32 rounded-xl bg-raised" role="status" />}>{tool.panel.children}</Suspense>
        </ProductionWorkspaceDialog>
      ) : null}
    </header>
  );
}
