import { ArrowRight, BookOpen, Box, Clapperboard, LayoutGrid, Palette, PenLine } from "lucide-react";
import type { ReactNode } from "react";

import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import type { StudioSaveProfile } from "../save-first/studio-save-profile";
import type { StudioProjectLibraryEntry } from "../project/project-library-store";
import { StudioProjectCardThumbnail } from "./StudioProjectCardThumbnail";
import { studioProjectLibraryDateLabel, studioProjectLibraryTypeLabel } from "./studio-project-library-management-model";

function resumeSpectrumDomain(format: string): "draw" | "character" | "3d" | "market" | "collab" {
  if (format === "cuttoon" || format === "page-comic" || format === "storyboard") return "character";
  if (format === "three-d") return "3d";
  if (format === "motion-toon" || format === "animation" || format === "design") return "market";
  if (format === "illustration" || format === "image" || format === "slides") return "collab";
  return "draw";
}

function ResumeFormatIcon({ format }: { readonly format: string }) {
  if (format === "cuttoon") return <LayoutGrid size={13} strokeWidth={1.8} aria-hidden="true" />;
  if (format === "page-comic" || format === "storyboard") return <BookOpen size={13} strokeWidth={1.8} aria-hidden="true" />;
  if (format === "motion-toon" || format === "animation") return <Clapperboard size={13} strokeWidth={1.8} aria-hidden="true" />;
  if (format === "three-d") return <Box size={13} strokeWidth={1.8} aria-hidden="true" />;
  if (format === "illustration" || format === "image" || format === "design") return <Palette size={13} strokeWidth={1.8} aria-hidden="true" />;
  return <PenLine size={13} strokeWidth={1.8} aria-hidden="true" />;
}

/**
 * 가장 최근 작품 카드. 누를 수 있는 것은 '이어서 작업' 링크 하나(카드 면 전체로 넓힌다)와 ⋯ 메뉴다.
 * 미리보기와 마지막 열기만 표시한다. 저장 프로필의 갱신을 원고 저장 완료로 승격하지 않는다.
 * 링크 이름은 "이어서 작업: {제목}"이다(목록의 카드 링크가 모두 같은 이름이 되지 않게).
 * 표지 위 '최근 작업' 표지는 두지 않는다. 맨 위 큰 카드라는 자리와 영역 이름이 같은 말을 한다.
 */
export function StudioProjectLibraryResumeCard({
  project, profile, authUserId, locale, resumeHref, overviewHref, onResume, resumeSummary, selection, management, checked, renameForm,
}: {
  readonly project: StudioProjectLibraryEntry;
  readonly profile: StudioSaveProfile;
  readonly authUserId: string | null;
  readonly locale: string;
  readonly resumeHref: string;
  readonly overviewHref: string;
  readonly onResume: () => void;
  readonly resumeSummary?: string | null;
  readonly selection?: ReactNode;
  readonly management?: ReactNode;
  readonly checked?: boolean;
  /** 이름 바꾸기 중이면 제목 자리에 입력을 놓는다. */
  readonly renameForm?: ReactNode;
}) {
  const bt = useBilingual("StudioProjectLibraryResumeCard");
  const coverTilt = usePointerTilt<HTMLDivElement>({
    maxTilt: 4.2,
    perspectivePx: 960,
    enableSpecularRim: true,
  });
  const projectFormat = project.definition?.format ?? project.kind;
  const spectrumDomain = resumeSpectrumDomain(projectFormat);
  const typeLabel = studioProjectLibraryTypeLabel(project);
  const hasConflict = profile.bindings.some((binding) => binding.syncState === "conflict");
  const hasError = profile.bindings.some((binding) => binding.syncState === "error");
  const needsConnection = profile.bindings.some((binding) => binding.connectionRequired);
  const attention = hasConflict || hasError || needsConnection;
  const saveLabel = hasConflict
    ? bt("저장 충돌 확인", "Review save conflict")
    : hasError
      ? bt("저장 오류 확인", "Review save error")
      : needsConnection
        ? bt("저장소 연결 확인", "Check storage connection")
        : bt("원고의 저장 상태 확인", "Check manuscript save status");

  return (
    <article
      role="region"
      aria-label={bt("최근 작업 빠른 이어하기", "Quick resume recent work")}
      data-studio-recent-work-bar="true"
      data-studio-project-card="true"
      data-recent-primary="true"
      data-project-kind={project.kind}
      data-project-format={projectFormat}
      data-spectrum-domain={spectrumDomain}
      data-selected={checked || undefined}
      onPointerEnter={coverTilt.handlers.onPointerEnter}
      onPointerDown={coverTilt.handlers.onPointerDown}
      onPointerMove={coverTilt.handlers.onPointerMove}
      onPointerUp={coverTilt.handlers.onPointerUp}
      onPointerLeave={coverTilt.handlers.onPointerLeave}
      onPointerCancel={coverTilt.handlers.onPointerCancel}
      className="atelier-chromatic-card studio-library-resume"
    >
      <div
        ref={coverTilt.ref}
        data-studio-resume-tilt-cover="true"
        className="studio-library-resume-cover atelier-stage-3d"
      >
        <StudioProjectCardThumbnail project={project} authUserId={authUserId} locale={locale} variant="cover" />
      </div>
      {selection ? <div className="studio-library-resume-selection">{selection}</div> : null}
      <div className="studio-library-resume-content">
        <p className="studio-library-format-chip" data-studio-resume-format-chip="true">
          <ResumeFormatIcon format={projectFormat} />
          <span>{typeLabel}</span>
        </p>
        {renameForm ?? (
          <h2
            title={project.title}
            data-studio-recent-work-title="true"
            data-studio-project-title="true"
            className="line-clamp-2 break-words [word-break:keep-all]"
          >
            {project.title}
          </h2>
        )}
        {resumeSummary ? <p className="studio-library-resume-summary">{resumeSummary}</p> : null}
        <Link
          href={resumeHref}
          onClick={onResume}
          data-studio-recent-work-open="true"
          data-studio-library-primary-action="resume"
          data-studio-card-continue="true"
          data-studio-card-title-link="true"
          aria-label={formatI18nTemplate(bt("이어서 작업: {value0}", "Continue: {value0}"), { value0: project.title })}
          className="studio-library-resume-open"
        >
          <span>{bt("이어서 작업", "Continue")}</span>
          <ArrowRight size={16} strokeWidth={1.7} aria-hidden="true" className="studio-library-resume-arrow" />
        </Link>
      </div>
      <div className="studio-library-resume-state">
        {!management ? <p className="tabular-nums">{bt("마지막 열기", "Last opened")} {studioProjectLibraryDateLabel(project.lastOpenedAt, locale)}</p> : null}
        {attention || !management ? (
          <Link
            href={`/studio?view=storage&project=${encodeURIComponent(project.id)}`}
            data-studio-recent-save-attention={attention || undefined}
          >
            {saveLabel}
          </Link>
        ) : null}
        {!management ? (
          <Link href={overviewHref} data-studio-recent-work-overview="true">
            <BookOpen size={15} strokeWidth={1.6} aria-hidden="true" />
            {bt("작품 단계", "Project stages")}
          </Link>
        ) : null}
        {management ? <div className="studio-library-resume-management">{management}</div> : null}
      </div>
    </article>
  );
}
