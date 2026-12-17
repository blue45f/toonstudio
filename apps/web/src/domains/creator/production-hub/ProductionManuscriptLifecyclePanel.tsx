import {
  ArrowRight,
  BadgeCheck,
  CircleDot,
  FileCheck2,
  GitCompareArrows,
  MessageSquare,
  PackageCheck,
  PencilLine,
  Send,
} from "lucide-react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

import {
  productionManuscriptLifecycleLabel,
  productionManuscriptRevisionLabel,
  type ProductionManuscriptLifecyclePhase,
  type ProductionManuscriptProcess,
} from "./production-manuscript-model";
import { listProductionManuscriptSnapshots } from "./production-manuscript-snapshots";
import { formatProductionShortDateTime } from "./production-format";
import { hubText } from "./production-hub-text";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

type Destination = "versions" | "feedback" | "delivery";

interface Props {
  readonly process: ProductionManuscriptProcess;
  readonly onOpen: (destination: Destination) => void;
  readonly compact?: boolean;
}

const STAGES = [
  { id: "editing", label: "작업", icon: PencilLine },
  { id: "submitted", label: "제출", icon: Send },
  { id: "review", label: "검수", icon: MessageSquare },
  { id: "approved", label: "승인", icon: BadgeCheck },
  { id: "released", label: "전달", icon: PackageCheck },
] as const;

function stageIndex(phase: ProductionManuscriptLifecyclePhase): number {
  if (phase === "released") return 4;
  if (phase === "approved" || phase === "ready-to-deliver") return 3;
  if (phase === "in-review" || phase === "changes-requested") return 2;
  if (phase === "submitted") return 1;
  return 0;
}

function phaseTone(phase: ProductionManuscriptLifecyclePhase): string {
  if (phase === "changes-requested") return "border-bad/35 bg-bad/10 text-bad";
  if (phase === "in-review" || phase === "submitted") return "border-warn/35 bg-warn/10 text-warn";
  if (phase === "approved" || phase === "ready-to-deliver" || phase === "released") {
    return "border-good/35 bg-good/10 text-good";
  }
  return "border-line bg-raised text-fg-2";
}

function RevisionIdentity({
  label,
  revision,
  fallback,
  tone = "neutral",
}: {
  readonly label: string;
  readonly revision: ProductionManuscriptProcess["headRevision"];
  readonly fallback: string;
  readonly tone?: "neutral" | "good" | "accent";
}) {
  const tones = {
    neutral: "border-line bg-panel",
    good: "border-good/25 bg-good/5",
    accent: "border-accent/25 bg-accent-soft/20",
  } as const;
  return <div className={cn("min-w-0 rounded-2xl border p-3", tones[tone])}>
    <p className="text-xs font-bold uppercase tracking-[0.14em] text-fg-3">{label}</p>
    {revision ? <>
      <p className="mt-1 truncate text-sm font-bold text-fg">
        {productionManuscriptRevisionLabel(revision.kind)}
      </p>
      <p className="mt-1 truncate font-mono text-xs text-fg-3">{revision.id}</p>
      <p className="mt-1 text-xs text-fg-2">{formatProductionShortDateTime(revision.createdAt)}</p>
    </> : <p className="mt-2 text-sm font-bold text-fg-3">{fallback}</p>}
  </div>;
}

export function ProductionManuscriptLifecyclePanel({ process, onOpen, compact = false }: Props) {
  const activeStage = stageIndex(process.lifecyclePhase);
  const hasActiveReview = process.latestReview?.status === "open"
    || process.latestReview?.status === "changes-requested";
  const snapshotCount = listProductionManuscriptSnapshots(process.artifact.id).length;
  return <section
    className={cn("rounded-3xl border border-line bg-card", compact ? "p-4" : "p-4 sm:p-6")}
    aria-labelledby={`manuscript-lifecycle-${process.artifact.id}`}
  >
    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn(
            "inline-flex min-h-7 items-center rounded-full border px-2.5 text-xs font-bold",
            phaseTone(process.lifecyclePhase),
          )}>
            <CircleDot className="mr-1 size-3.5" aria-hidden="true" />
            {productionManuscriptLifecycleLabel(process.lifecyclePhase)}
          </span>
          <span className="rounded-full border border-line bg-panel px-2.5 py-1 text-xs font-bold text-fg-2">
            {process.artifact.scope.episodeId ?? hubText("프로젝트 공통")} · {process.label}
          </span>
        </div>
        <h2 id={`manuscript-lifecycle-${process.artifact.id}`} className="mt-2 truncate text-xl font-bold text-fg">
          {process.artifact.title}
        </h2>
        <p className="mt-1 text-sm leading-6 text-fg-2">
          {hubText("HEAD는 가장 최근 작업, FINAL은 승인 기준, RELEASE는 실제 전달·게시 기준이에요. 세 상태는 서로 자동 대체되지 않아요.")}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onOpen("versions")} className={buttonClass({ variant: "outline", size: "sm" })}>
          <GitCompareArrows className="size-4" aria-hidden="true" />{" "}{hubText("버전·비교")}
          {snapshotCount > 0 ? <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-xs font-bold text-accent">
            {snapshotCount}
          </span> : null}
        </button>
        <button type="button" onClick={() => onOpen("feedback")} className={buttonClass({ variant: "outline", size: "sm" })}>
          <MessageSquare className="size-4" aria-hidden="true" />{" "}{hubText("검수")}
        </button>
        <button type="button" onClick={() => onOpen("delivery")} className={buttonClass({ size: "sm" })}>
          <PackageCheck className="size-4" aria-hidden="true" />{" "}{hubText("공유·전달")}
        </button>
      </div>
    </div>

    <ol className="mt-5 grid grid-cols-5 gap-1" aria-label={hubText("원고 제작 단계")}>
      {STAGES.map(({ id, label, icon: Icon }, index) => {
        const current = index === activeStage;
        const completed = index < activeStage || process.lifecyclePhase === "released";
        const blocked = current && process.lifecyclePhase === "changes-requested";
        return <li key={id} className="min-w-0">
          <div className={cn(
            "flex min-h-12 flex-col items-center justify-center rounded-xl border px-1 text-center",
            current && blocked ? "border-bad/40 bg-bad/10 text-bad"
              : current ? "border-accent/45 bg-accent-soft text-accent"
                : completed ? "border-good/25 bg-good/5 text-good"
                  : "border-line bg-panel text-fg-3",
          )} aria-current={current ? "step" : undefined}>
            <Icon className="size-4" aria-hidden="true" />
            <span className="mt-1 truncate text-xs font-bold">{label}</span>
          </div>
        </li>;
      })}
    </ol>

    <div className="mt-4 grid gap-3 sm:grid-cols-3">
      <RevisionIdentity label={hubText("HEAD · 최근 작업")} revision={process.headRevision} fallback={hubText("작업본 없음")} tone="accent" />
      <RevisionIdentity label={hubText("FINAL · 승인 기준")} revision={process.approvedRevision} fallback={hubText("최종본 미지정")} tone="good" />
      <RevisionIdentity label={hubText("RELEASE · 전달 기준")} revision={process.releaseRevision} fallback={hubText("아직 전달되지 않음")} />
    </div>

    {process.hasUnapprovedChanges ? <div className="mt-3 flex items-start gap-2 rounded-xl border border-warn/35 bg-warn/10 p-3 text-xs leading-5 text-fg-2" role="status">
      <FileCheck2 className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />
      <p>{hubText("승인된 FINAL 이후 HEAD가 변경됐어요. 기존 FINAL은 보존되며 새 작업본은 다시 제출·검수해야 해요.")}</p>
    </div> : null}
    {hasActiveReview && process.latestReview ? <div className="mt-3 flex flex-col gap-2 rounded-xl border border-line bg-panel p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="truncate text-xs font-bold text-fg">{process.latestReview.title}</p>
        <p className="mt-1 text-xs text-fg-3">
          {formatI18nTemplate(hubText("검토자 {v0}명 · 필수 수정 {v1}개"), { v0: process.latestReview.reviewerIds.length, v1: process.latestReview.openRequiredCommentCount })}
        </p>
      </div>
      <button type="button" onClick={() => onOpen("feedback")} className={buttonClass({ variant: "outline", size: "sm" })}>
        {hubText("검수 계속")}{" "}<ArrowRight className="size-4" aria-hidden="true" />
      </button>
    </div> : null}
  </section>;
}
