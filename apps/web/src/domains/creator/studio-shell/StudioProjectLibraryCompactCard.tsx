import { ArrowRight, Copy, Download, MoreHorizontal, PenLine, Save } from "lucide-react";
import { useEffect, useRef } from "react";
import type { RefObject } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { StudioProjectCardThumbnail } from "./StudioProjectCardThumbnail";
import { EXAMPLE_PROJECT_ID } from "../studio-example-project-content";
import { SAMPLE_PROJECT_ID } from "../studio-sample-manuscript-content";
import type { StudioSaveProfile } from "../save-first/studio-save-profile";
import type { StudioProjectLibraryEntry } from "../studio-project-library-store";
import { StudioProjectRenameForm, StudioProjectSaveBadge, StudioProjectSelectionCheckbox } from "./StudioProjectLibraryManagementUi";
import { studioProjectLibraryDateLabel, studioProjectLibraryTypeLabel } from "./studio-project-library-management-model";
import type { StudioProjectLibraryLocale } from "./studio-project-library-management-model";
import { useStudioProjectCardRename } from "./use-studio-project-card-rename";

/** 작품 카드(최근 카드·목록 카드)가 받는 값. 카드는 이 값으로 링크 하나와 ⋯ 메뉴만 그린다. */
export interface StudioProjectLibraryCardProps {
  readonly project: StudioProjectLibraryEntry;
  readonly profile: StudioSaveProfile;
  readonly locale: StudioProjectLibraryLocale;
  readonly authUserId: string | null;
  readonly checked: boolean;
  readonly temporary: boolean;
  readonly isMostRecent?: boolean;
  readonly localFileSaved: boolean;
  readonly busy: boolean;
  readonly continueHref: string;
  readonly resumeSummary: string | null;
  readonly resumeExact: boolean;
  readonly overviewHref: string;
  readonly storageHref: string;
  readonly onToggle: () => void;
  readonly onTouch: () => void;
  readonly onOpenSave: () => void;
  readonly onSavePackage: () => void;
  readonly onDuplicate: () => void;
  readonly onArchive: () => void;
  readonly onTrash: () => void;
  /** 이름 바꾸기. 성공하면 true. */
  readonly onRename?: (nextTitle: string) => boolean;
}

type CardProps = StudioProjectLibraryCardProps;

/**
 * 카드의 ⋯(작업 관리) 메뉴. 이름 바꾸기가 첫 줄이고, 저장·작품 단계·복제·보관·휴지통이 뒤따른다.
 * 최근 원고와 나머지 목록 모두 같은 저장·복구 명령을 쓴다. Esc는 메뉴를 닫고 초점을 ⋯로 돌린다.
 */
export function StudioProjectLibraryCardActions(props: CardProps & {
  readonly onStartRename?: () => void;
  readonly menuTrigger?: RefObject<HTMLElement | null>;
}) {
  const bt = useBilingual("StudioProjectLibraryCompactCard");
  const { project, profile, locale, temporary, localFileSaved, busy, overviewHref, storageHref,
    onOpenSave, onSavePackage, onDuplicate, onArchive, onTrash, onStartRename, menuTrigger } = props;
  const menu = useRef<HTMLDetailsElement>(null);
  const closeMenu = () => {
    if (menu.current) menu.current.open = false;
  };
  useEffect(() => {
    const element = menu.current;
    if (!element) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !element.open) return;
      event.preventDefault();
      event.stopPropagation();
      element.open = false;
      element.querySelector<HTMLElement>("summary")?.focus();
    };
    element.addEventListener("keydown", onKeyDown);
    return () => element.removeEventListener("keydown", onKeyDown);
  }, []);
  const manageLabel = formatI18nTemplate(bt("{value0} 작업 관리", "Manage {value0}"), { value0: project.title });
  return (
    <details
      ref={menu}
      className="studio-library-card-menu"
      data-studio-card-menu="true"
    >
      <summary ref={menuTrigger as RefObject<HTMLElement> | undefined} aria-label={manageLabel} title={bt("작업 관리", "Manage work")}>
        <MoreHorizontal size={18} strokeWidth={1.8} aria-hidden="true" />
        <span className="sr-only">{bt("작업 관리", "Manage work")}</span>
      </summary>
      <div className="studio-library-card-menu-panel">
        {onStartRename ? (
          <button
            type="button"
            data-studio-project-rename="true"
            aria-label={formatI18nTemplate(bt("{value0} 이름 바꾸기", "Rename {value0}"), { value0: project.title })}
            onClick={() => { closeMenu(); onStartRename(); }}
          >
            <PenLine size={15} strokeWidth={1.6} aria-hidden="true" />{bt("이름 바꾸기", "Rename")}
          </button>
        ) : null}
        {temporary ? (
          <button type="button" onClick={onOpenSave}><Save size={15} strokeWidth={1.6} aria-hidden="true" />{bt("정식 저장", "Save")}</button>
        ) : localFileSaved ? (
          <button type="button" disabled={busy} onClick={onSavePackage}><Download size={15} strokeWidth={1.6} aria-hidden="true" />{bt("파일 다시 저장", "Save file again")}</button>
        ) : null}
        <Link href={overviewHref} data-studio-recent-work-overview={props.isMostRecent || undefined}>{bt("작품 단계", "Project stages")}</Link>
        <Link href={storageHref}>{temporary || localFileSaved ? bt("저장 상태 확인", "Check save status") : bt("저장·백업", "Save & backup")}</Link>
        <button
          type="button"
          disabled={busy}
          onClick={onDuplicate}
          aria-label={formatI18nTemplate(bt("{value0} 복제", "Duplicate {value0}"), { value0: project.title })}
        >
          <Copy size={15} strokeWidth={1.6} aria-hidden="true" />{bt("복제", "Duplicate")}
        </button>
        <button type="button" onClick={onArchive}>{bt("보관", "Archive")}</button>
        <button type="button" onClick={onTrash} className="text-danger">{bt("휴지통", "Trash")}</button>
        <div className="studio-library-card-menu-state">
          <p className="tabular-nums">{bt("마지막 열기", "Last opened")} {studioProjectLibraryDateLabel(project.lastOpenedAt, locale)}</p>
          <StudioProjectSaveBadge profile={profile} locale={locale} />
        </div>
      </div>
    </details>
  );
}

/**
 * 목록 카드: 누를 수 있는 것은 두 개다. 카드 전체가 그 원고를 여는 링크 하나('이어서 작업' 글자에 걸고
 * 카드 면 전체로 넓힌다), 그리고 ⋯(작업 관리) 메뉴. 이름 바꾸기·보관·삭제·복제는 모두 ⋯ 안에 있다.
 */
export function StudioProjectLibraryCompactCard(props: CardProps & { readonly selectionVisible?: boolean }) {
  const bt = useBilingual("StudioProjectLibraryCompactCard");
  const { project, profile, locale, authUserId, checked, isMostRecent, continueHref,
    resumeSummary, storageHref, onToggle, onTouch, onRename, selectionVisible = true } = props;
  const rename = useStudioProjectCardRename();
  const attention = profile.bindings.some((binding) => binding.syncState === "conflict"
    || binding.syncState === "error" || binding.connectionRequired);
  const kindLabel = studioProjectLibraryTypeLabel(project);
  const dateLabel = studioProjectLibraryDateLabel(project.lastOpenedAt, locale);
  const projectFormat = project.definition?.format ?? project.kind;
  const isPractice = !props.resumeExact && (project.id === EXAMPLE_PROJECT_ID || project.id === SAMPLE_PROJECT_ID);

  return (
    <article
      data-studio-project-card="true"
      data-project-kind={project.kind}
      data-project-format={projectFormat}
      data-selected={checked || undefined}
      data-recent-primary={isMostRecent || undefined}
      className="studio-library-project-row"
    >
      <div className="studio-library-project-row-main">
        {selectionVisible ? (
          <StudioProjectSelectionCheckbox
            checked={checked}
            label={formatI18nTemplate(bt("{value0} 선택", "Select {value0}"), { value0: project.title })}
            onChange={onToggle}
          />
        ) : null}
        <div className="studio-library-project-row-thumbnail">
          <StudioProjectCardThumbnail project={project} authUserId={authUserId} locale={locale} variant="cover" />
        </div>
        <div className="studio-library-project-row-description">
          <p className="studio-library-row-meta tabular-nums">
            <span className="studio-library-format-dot" aria-hidden="true" />
            <span>{kindLabel}</span>
            {isPractice ? <span className="studio-library-practice-badge">{bt("연습용", "Practice")}</span> : null}
            <span aria-hidden="true">·</span>
            <span>{dateLabel}</span>
          </p>
          {rename.renaming && onRename ? (
            <StudioProjectRenameForm title={project.title} onRename={onRename} onClose={rename.close} />
          ) : (
            <h3 title={project.title} data-studio-project-title="true" className="line-clamp-2 break-words [word-break:keep-all]">
              {project.title}
            </h3>
          )}
          <p className="studio-library-row-resume-context">{resumeSummary || kindLabel}</p>
          {attention ? <Link href={storageHref} className="studio-library-row-save-attention"><StudioProjectSaveBadge profile={profile} locale={locale} /></Link> : null}
          <Link
            href={continueHref}
            onClick={onTouch}
            data-studio-card-continue="true"
            data-studio-card-title-link="true"
            className="studio-library-row-continue"
            aria-label={formatI18nTemplate(bt("이어서 작업: {value0}", "Continue: {value0}"), { value0: project.title })}
          >
            <span>{bt("이어서 작업", "Continue")}</span>
            <ArrowRight size={15} strokeWidth={1.6} aria-hidden="true" className="studio-library-row-arrow" />
          </Link>
        </div>
      </div>
      <div className="studio-library-project-row-actions">
        <StudioProjectLibraryCardActions {...props} onStartRename={onRename ? rename.start : undefined} menuTrigger={rename.menuTrigger} />
      </div>
    </article>
  );
}
