import { formatI18nTemplate, translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import {
  AlertTriangle,
  Check,
  FolderOpen,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

import type { StudioSaveProfile } from "../save-first/studio-save-profile";
import type { StudioProjectLibraryEntry } from "../project/project-library-store";
import { useStudioModalSheet } from "../workspace/useStudioModalSheet";
import {
  studioProjectIsTemporaryWork,
  studioProjectLibraryTypeLabel,
  studioProjectLibraryDateLabel,
  type StudioProjectLibraryLocale,
  type StudioProjectLibraryManagementView,
} from "./studio-project-library-management-model";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioProjectLibraryManagementUi", ko, en);

export function StudioProjectSaveBadge({
  profile,
  locale: _locale,
}: {
  readonly profile: StudioSaveProfile;
  readonly locale: StudioProjectLibraryLocale;
}) {
  useBilingualI18nRevision();
  const attention = profile.bindings.some((binding) => binding.syncState === "conflict")
    ? bi("저장 충돌 확인 필요", "Review save conflict")
    : profile.bindings.some((binding) => binding.syncState === "error")
      ? bi("저장 오류 확인 필요", "Review save error")
      : profile.bindings.some((binding) => binding.connectionRequired)
        ? bi("저장소 연결 필요", "Storage connection needed")
        : null;
  const Icon = attention ? AlertTriangle : FolderOpen;
  return (
    <span className={cn(
      "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium",
      attention ? "border-warning/35 bg-warning-soft/20 text-warning" : "border-line bg-panel text-fg-2",
    )}>
      <Icon size={13} strokeWidth={1.6} aria-hidden="true" />
      {attention ?? (studioProjectIsTemporaryWork(profile) ? bi("임시 작업", "Temporary work") : bi("프로젝트", "Project"))}
    </span>
  );
}

export function StudioProjectSelectionCheckbox({
  checked,
  label,
  onChange,
}: {
  readonly checked: boolean;
  readonly label: string;
  readonly onChange: () => void;
}) {
  useBilingualI18nRevision();
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const isNext = event.key === "ArrowDown" || event.key === "ArrowRight";
    const isPrev = event.key === "ArrowUp" || event.key === "ArrowLeft";
    const isHome = event.key === "Home";
    const isEnd = event.key === "End";
    if (!isNext && !isPrev && !isHome && !isEnd) return;
    const checkboxes = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[data-studio-selection-checkbox="true"]'),
    );
    const currentIndex = checkboxes.indexOf(event.currentTarget);
    if (currentIndex === -1 || checkboxes.length <= 1) return;
    event.preventDefault();
    const targetIndex = isHome
      ? 0
      : isEnd
        ? checkboxes.length - 1
        : isNext
          ? (currentIndex + 1) % checkboxes.length
          : (currentIndex - 1 + checkboxes.length) % checkboxes.length;
    checkboxes[targetIndex]?.focus();
  };
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      data-studio-selection-checkbox="true"
      onClick={onChange}
      onKeyDown={handleKeyDown}
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
        checked
          ? "border-accent bg-accent text-on-accent"
          : "border-line bg-panel text-transparent hover:border-accent/55",
      )}
    >
      <Check size={16} aria-hidden="true" />
    </button>
  );
}

/** 작품 이름 최대 길이(저장소 normalizedTitle과 같다). */
const STUDIO_PROJECT_TITLE_MAX = 120;

/**
 * 작품 이름 바꾸기 입력. 카드의 ⋯(작업 관리) 메뉴 첫 줄 '이름 바꾸기'가 카드 안에 연다.
 * Enter 저장, Esc 취소, 빈 이름은 받지 않는다. 닫히면 onClose가 초점을 ⋯ 단추로 돌려놓는다.
 * 저장은 라이브러리의 rename 한 곳에서만 한다(원고 문서는 건드리지 않는다).
 */
export function StudioProjectRenameForm({
  title,
  onRename,
  onClose,
}: {
  readonly title: string;
  readonly onRename: (nextTitle: string) => boolean;
  readonly onClose: () => void;
}) {
  useBilingualI18nRevision();
  const [value, setValue] = useState(title);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const errorId = `${inputId}-error`;

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const save = () => {
    const next = value.trim().replace(/\s+/gu, " ");
    if (!next) {
      setError(bi("이름을 비워 둘 수 없어요.", "The name can't be empty."));
      inputRef.current?.focus();
      return;
    }
    if (next === title) {
      onClose();
      return;
    }
    if (onRename(next)) onClose();
    else setError(bi("이름을 바꾸지 못했어요. 다시 시도해 주세요.", "Couldn't rename the work. Please try again."));
  };

  return (
    <form
      data-studio-project-rename-form="true"
      noValidate
      onSubmit={(event) => { event.preventDefault(); save(); }}
      className="relative z-[2] flex w-full flex-wrap items-center gap-2"
    >
      <label htmlFor={inputId} className="sr-only">{bi("작품 이름", "Work name")}</label>
      <input
        ref={inputRef}
        id={inputId}
        value={value}
        maxLength={STUDIO_PROJECT_TITLE_MAX}
        enterKeyHint="done"
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => { setValue(event.target.value); if (error) setError(null); }}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
        className="min-h-11 min-w-0 flex-1 basis-40 rounded-lg border border-line bg-panel px-3 text-base text-fg outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/40"
      />
      <button type="submit" className={buttonClass({ size: "sm", className: "min-h-11 rounded-lg" })}>
        {bi("저장", "Save")}
      </button>
      <button type="button" onClick={onClose} className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11 rounded-lg" })}>
        {bi("취소", "Cancel")}
      </button>
      <p className="w-full text-xs text-fg-3">
        {bi("목록에 보이는 작품 이름만 바꿔요. 원고 안 제목은 그대로예요.", "Only the name in this list changes. The title inside the manuscript stays.")}
        {" "}{value.length}/{STUDIO_PROJECT_TITLE_MAX}
      </p>
      {error ? <p id={errorId} role="alert" className="w-full text-xs text-danger">{error}</p> : null}
    </form>
  );
}

export function StudioProjectLibraryModal({
  title,
  description,
  children,
  closeLabel,
  onClose,
  danger = false,
}: {
  readonly title: string;
  readonly description: string;
  readonly children: ReactNode;
  readonly closeLabel: string;
  readonly onClose: () => void;
  readonly danger?: boolean;
}) {
  useBilingualI18nRevision();
  const instanceId = useId().replace(/:/gu, "");
  const titleId = `${instanceId}-title`;
  const descriptionId = `${instanceId}-description`;
  const dialogRef = useRef<HTMLElement>(null);
  const rootRef = useRef<HTMLElement | null>(
    typeof document === "undefined" ? null : document.body,
  );
  useStudioModalSheet({
    activeKey: `project-library-modal:${instanceId}`,
    dialogRef,
    onDismiss: onClose,
    rootRef,
  });
  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[100] grid place-items-center p-3"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        data-studio-modal-backdrop="true"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-scrim/55 backdrop-blur-sm"
      />
      <section
        ref={dialogRef}
        role={danger ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-studio-shortcut-boundary="true"
        tabIndex={-1}
        className="relative max-h-[calc(100dvh-1.5rem)] w-full max-w-xl overflow-y-auto overscroll-contain rounded-3xl border border-line bg-card p-5 shadow-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id={titleId} className="text-xl font-bold text-fg">{title}</h2>
            <p id={descriptionId} className="mt-2 text-sm leading-6 text-fg-2">{description}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className={buttonClass({ variant: "quiet", size: "icon" })}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>
        <div className="mt-5">{children}</div>
      </section>
    </div>
  );
}

export function StudioProjectLibraryRecoveryRow({
  project,
  locale,
  view,
  checked,
  onToggle,
  onRestore,
  onTrash,
  onDelete,
}: {
  readonly project: StudioProjectLibraryEntry;
  readonly locale: StudioProjectLibraryLocale;
  readonly view: StudioProjectLibraryManagementView;
  readonly checked: boolean;
  readonly onToggle: () => void;
  readonly onRestore: () => void;
  readonly onTrash: () => void;
  readonly onDelete: () => void;
}) {
  useBilingualI18nRevision();
  return (
    <article
      data-studio-project-card="true"
      data-selected={checked || undefined}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4",
        checked ? "border-accent ring-2 ring-accent/15" : "border-line",
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <StudioProjectSelectionCheckbox
          checked={checked}
          label={formatI18nTemplate(String(bi("{value0} 선택", "Select {value0}")), { value0: project.title })}
          onChange={onToggle}
        />
        <div className="min-w-0 flex-1">
          <h2
            title={project.title}
            data-studio-project-title="true"
            className="line-clamp-2 break-words font-semibold leading-snug text-fg [overflow-wrap:anywhere]"
          >
            {project.title}
          </h2>
          <p className="mt-1 text-xs tabular-nums text-fg-3">
            {studioProjectLibraryTypeLabel(project)} · {studioProjectLibraryDateLabel(project.updatedAt, locale)}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 sm:justify-end">
        <button
          type="button"
          onClick={onRestore}
          className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 rounded-lg" })}
        >
          <RotateCcw size={14} strokeWidth={1.6} aria-hidden="true" />
          {bi("복원", "Restore")}
        </button>
        {view === "archived" ? (
          <button
            type="button"
            onClick={onTrash}
            className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11 rounded-lg text-danger" })}
          >
            <Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />
            {bi("휴지통", "Trash")}
          </button>
        ) : (
          <button
            type="button"
            onClick={onDelete}
            className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11 rounded-lg text-danger" })}
          >
            <Trash2 size={14} strokeWidth={1.6} aria-hidden="true" />
            {bi("완전 삭제", "Delete")}
          </button>
        )}
      </div>
    </article>
  );
}
