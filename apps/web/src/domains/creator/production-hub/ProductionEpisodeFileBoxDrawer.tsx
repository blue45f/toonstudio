import { episodeScope, scopeIntersects, type ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { FolderOpen } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { productionAssignmentName } from "./production-labels";
import { productionManuscriptRevisionLabel, type ProductionManuscriptProcess } from "./production-manuscript-model";
import { productionSurfacePath } from "./production-project-surfaces";
import { ProductionPill } from "./production-ui";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

export type EpisodeFileBoxFilter = "all" | "manuscript" | "deliverable";

/** 리비전 종류 영어 라벨. 한국어 라벨(productionManuscriptRevisionLabel)과 짝을 이룬다. */
const REVISION_KIND_EN: Readonly<Record<string, string>> = {
  autosave: "Autosave",
  checkpoint: "Checkpoint",
  submission: "Review submission",
  "review-snapshot": "Review snapshot",
  approved: "Approved",
  release: "Release",
};

interface ProductionEpisodeFileBoxDrawerProps {
  readonly aggregate: ProductionProjectAggregate;
  readonly episodeId: string;
  readonly compareProcesses: readonly ProductionManuscriptProcess[];
  readonly bt: (ko: string, en: string) => string;
}

export function ProductionEpisodeFileBoxDrawer({
  aggregate,
  episodeId,
  compareProcesses,
  bt,
}: ProductionEpisodeFileBoxDrawerProps) {
  const [fileBoxOpen, setFileBoxOpen] = useState(false);
  const [fileBoxFilter, setFileBoxFilter] = useState<EpisodeFileBoxFilter>("all");
  const currentEpisodeScope = episodeScope(aggregate.projectId, episodeId);
  const episodeDeliverableFiles = aggregate.deliverables.filter((item) =>
    scopeIntersects(currentEpisodeScope, item.scope),
  );

  return (
    <details
      data-testid="episode-file-box-drawer"
      className="rounded-2xl border border-line bg-card"
      onToggle={(event) => {
        if (event.currentTarget.open) setFileBoxOpen(true);
      }}
    >
      <summary
        onClick={() => setFileBoxOpen(true)}
        className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-2 text-sm font-bold text-fg outline-none transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden"
      >
        <span className="flex items-center gap-2">
          <FolderOpen className="size-4 text-accent" aria-hidden="true" />
          {bt("회차 파일함 (원고 · 납품 파일 한곳 보기)", "Episode File Box (Manuscripts & Deliverables)")}
        </span>
        <span className="text-xs font-normal tabular-nums text-fg-3">
          {formatI18nTemplate(bt("공정 아티팩트 {v0}건 · 납품 {v1}건", "{v0} artifact(s) · {v1} deliverable(s)"), { v0: compareProcesses.length, v1: episodeDeliverableFiles.length })}
        </span>
      </summary>
      {fileBoxOpen ? (
        <div className="space-y-3 border-t border-line p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("파일함 분류", "File box category")}>
              {([
                ["all", "전체", "All"],
                ["manuscript", "공정 원고·리비전", "Manuscript revisions"],
                ["deliverable", "납품·산출물", "Deliverables"],
              ] as const).map(([id, ko, en]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={fileBoxFilter === id}
                  onClick={() => setFileBoxFilter(id)}
                  className={cn(
                    "min-h-10 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                    fileBoxFilter === id
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:text-fg",
                  )}
                >
                  {bt(ko, en)}
                </button>
              ))}
            </div>
            <Link
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-10 text-xs" })}
              to={productionSurfacePath(aggregate.projectId, "manuscripts", `episode=${encodeURIComponent(episodeId)}`)}
            >
              {bt("전체 원고·버전 관리 열기", "Open full manuscript versions")}
            </Link>
          </div>
          {compareProcesses.length === 0 && episodeDeliverableFiles.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line p-4 text-center text-xs text-fg-3">
              {bt(
                "이 회차에 연결된 공정 리비전이나 납품 파일이 아직 없어요. 작업 보드에서 산출물을 연결하거나 원고를 업로드하면 여기에 자동 정리돼요.",
                "No linked process revisions or deliverables for this episode yet. Attach outputs on the board or upload manuscript files to organize them here.",
              )}
            </p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {fileBoxFilter !== "deliverable"
                ? compareProcesses.map((proc) => (
                    <li key={proc.artifact.id} className="rounded-xl border border-line bg-panel p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <strong className="truncate font-semibold text-fg">{proc.artifact.title}</strong>
                        <ProductionPill tone="neutral">{proc.revisions.length} rev</ProductionPill>
                      </div>
                      <p className="mt-1 text-fg-3">
                        {proc.headRevision
                          ? formatI18nTemplate(bt("최신 리비전 · {v0} ({v1})", "Latest rev · {v0} ({v1})"), { v0: bt(productionManuscriptRevisionLabel(proc.headRevision.kind), REVISION_KIND_EN[proc.headRevision.kind] ?? proc.headRevision.kind), v1: proc.headRevision.id.slice(0, 8) })
                          : bt("리비전 없음", "No revision")}
                      </p>
                    </li>
                  ))
                : null}
              {fileBoxFilter !== "manuscript"
                ? episodeDeliverableFiles.map((item) => {
                    const submission = aggregate.submissions.find(
                      (entry) => entry.id === (item.approvedSubmissionId ?? item.currentSubmissionId),
                    );
                    return (
                      <li key={item.id} className="rounded-xl border border-line bg-panel p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <strong className="truncate font-semibold text-fg">{item.type}</strong>
                          <ProductionPill tone="accent">{item.expectedFormat}</ProductionPill>
                        </div>
                        <p className="mt-1 text-fg-3">
                          {bt("담당", "Owner")}:{" "}
                          {submission?.submittedByAssignmentId
                            ? productionAssignmentName(aggregate, submission.submittedByAssignmentId)
                            : bt("미제출", "Unsubmitted")}
                        </p>
                      </li>
                    );
                  })
                : null}
            </ul>
          )}
        </div>
      ) : null}
    </details>
  );
}
