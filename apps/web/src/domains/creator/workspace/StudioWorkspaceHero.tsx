import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ChevronDown, Plus } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import { TypographicCover } from "@/shared/components/typographic-cover";
import Link from "@/shared/navigation/router-link";
import {
  STUDIO_PROJECT_DOCUMENTS_UPDATED_EVENT,
  readStudioProjectDocuments,
} from "../project/project-document-reader";
import { manuscriptCompletion, type ManuscriptCompletion } from "./studio-workspace-hero-model";
import type { StudioProjectLibraryEntry } from "../project/project-library-reader";
import type { StudioProjectResumeTarget } from "../project/project-resume-target";
import { useResolvedStudioProjectThumbnailUrl } from "../studio-shell/useStudioProjectThumbnailUrl";
import { STUDIO_START_GATEWAY_HREF } from "./start-entry";

function useManuscriptCompletion(projectId: string | null): ManuscriptCompletion | null {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!projectId || typeof window === "undefined") return;
    const refresh = () => setRevision((value) => value + 1);
    window.addEventListener(STUDIO_PROJECT_DOCUMENTS_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(STUDIO_PROJECT_DOCUMENTS_UPDATED_EVENT, refresh);
  }, [projectId]);
  return useMemo(() => {
    // `revision` bumps whenever the project documents update event fires.
    void revision;
    if (!projectId || typeof window === "undefined") return null;
    try {
      return manuscriptCompletion(readStudioProjectDocuments(window.localStorage, projectId).documents);
    } catch {
      return null;
    }
  }, [projectId, revision]);
}

export function StudioWorkspaceHero({
  project,
  resume,
  resumeActionLabel,
  canResume,
  resumeHref,
  allWorksHref,
  t,
}: {
  readonly project: StudioProjectLibraryEntry | null;
  readonly resume: StudioProjectResumeTarget | null;
  readonly resumeActionLabel: string | null;
  readonly canResume: boolean;
  readonly resumeHref: string;
  readonly allWorksHref: string;
  readonly t: (ko: string, en: string) => string;
}) {
  const reducedMotion = useReducedMotion();
  const completion = useManuscriptCompletion(project?.id ?? null);
  const percent = completion ? Math.round(completion.ratio * 100) : 0;
  const thumbnailUrl = useResolvedStudioProjectThumbnailUrl(project?.thumbnailUrl ?? null);
  const [missingCover, setMissingCover] = useState<string | null>(null);
  const activeCount = completion ? completion.total - completion.done : 0;

  return (
    <motion.section
      className="workspace-current-work workspace-current-work--hero workspace-hero-cinematic"
      data-manuscript-shelf={project ? "selected" : "empty"}
      aria-labelledby="workspace-continue-title"
      initial={reducedMotion ? false : { opacity: 0, y: 28 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="workspace-folio-lead">
        <div className="workspace-folio-caption">
          <p className="workspace-eyebrow [word-break:keep-all]">{project ? t("이어 그리기", "Continue drawing") : t("첫 원고 시작", "Start your first manuscript")}</p>
          <h2 id="workspace-continue-title" title={project?.title}>{project?.title ?? t("첫 이야기를 시작해 보세요", "Start your first story")}</h2>
          {project ? (
            <span className="workspace-hero-stage-chip" data-workspace-stage-chip={project.status}>
              {project.status === "active"
                ? t("제작 중", "In production")
                : project.status === "archived"
                  ? t("보관됨", "Archived")
                  : t("휴지통", "Trashed")}
            </span>
          ) : null}
        </div>
        <div className="workspace-folio-print" aria-hidden="true">
          {project ? (
            thumbnailUrl && missingCover !== thumbnailUrl
              ? <img key={thumbnailUrl} src={thumbnailUrl} alt="" decoding="async" onError={() => setMissingCover(thumbnailUrl)} />
              : <TypographicCover title={project.title} seed={project.id} className="workspace-folio-lettering" />
          ) : (
            <img src="/brand/ink-tide/nib-small.jpg" width={768} height={512} alt="" decoding="async" />
          )}
        </div>
      </div>
      <p className="workspace-folio-summary line-clamp-2 [word-break:keep-all]">{resume?.summary ?? (project
        ? t("원고 목록에서 작업할 문서를 고르세요.", "Choose a manuscript from this work.")
        : t("빈 종이에 그리거나 컷을 나눠 시작하세요.", "Start with a blank page or a panel layout."))}</p>
      <div className="workspace-current-actions" data-workspace-hero-single-cta={!canResume ? "true" : undefined}>
        <Link
          className="workspace-primary workspace-hero-cta min-h-11 [word-break:keep-all]"
          data-tour-target="continue"
          data-workspace-resume={project ? "true" : undefined}
          href={canResume ? resumeHref : STUDIO_START_GATEWAY_HREF}
        >{canResume
          ? resumeActionLabel ?? (resume?.summary ? t("원고 이어하기", "Resume artwork") : t("작품 열기", "Open work"))
          : t("새 작품 만들기", "Create a work")}<ArrowRight size={18} aria-hidden="true" /></Link>
        {canResume ? (
          <Link
            className="workspace-secondary-action min-h-11 gap-1.5 [word-break:keep-all]"
            data-workspace-new-work="true"
            href={STUDIO_START_GATEWAY_HREF}
          >
            <Plus size={16} aria-hidden="true" />
            {t("새 원고", "New manuscript")}
          </Link>
        ) : null}
      </div>
      {completion ? (
        <details className="workspace-disclosure group" data-workspace-hero-stats-disclosure="true">
          <summary className="workspace-disclosure-summary min-h-11 [word-break:keep-all]">
            <span className="inline-flex min-w-0 items-center gap-2">
              <span>{t("원고 진행 현황", "Manuscript progress")}</span>
              <span className="text-xs font-semibold tabular-nums text-fg-2">
                {t(`${activeCount}개 작업 중 · ${completion.done}개 보관`, `${activeCount} active · ${completion.done} archived`)}
              </span>
            </span>
            <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="workspace-disclosure-body">
            <div className="workspace-hero-progress">
              <div
                className="workspace-hero-progress-track"
                role="meter"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                aria-label={t("원고 보관 비율", "Archived manuscripts")}
                aria-valuetext={t(`총 ${completion.total}개 중 ${completion.done}개 보관`, `${completion.done} of ${completion.total} archived`)}
              >
                <motion.div
                  className="workspace-hero-progress-fill origin-left"
                  style={{ width: "100%" }}
                  initial={reducedMotion ? false : { scaleX: 0 }}
                  animate={{ scaleX: Math.max(0, Math.min(1, percent / 100)) }}
                  transition={reducedMotion ? { duration: 0 } : { type: "spring", stiffness: 52, damping: 19 }}
                />
              </div>
              <p className="workspace-hero-progress-label tabular-nums">
                <strong>{t("작업 중", "In progress")} {activeCount}</strong>
                <span>{t("보관", "Archived")} {completion.done}</span>
                <span>{t("전체 원고", "All manuscripts")} {completion.total}</span>
              </p>
            </div>
            <Link className="workspace-secondary-action mt-3 min-h-11 w-fit [word-break:keep-all]" href={allWorksHref}>
              {t("내 작품 전체", "All my works")}
            </Link>
          </div>
        </details>
      ) : canResume ? (
        <Link className="workspace-secondary-action min-h-11 w-fit [word-break:keep-all]" href={allWorksHref}>
          {t("내 작품 전체", "All my works")}
        </Link>
      ) : null}
    </motion.section>
  );
}
