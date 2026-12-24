// 실시간 협업 충돌 해결 창 — 동시에 저장된 내 변경과 상대 변경을 나란히
// 보여주고, 덮어쓰기 없이 어떻게 이어갈지 고른다. 복원 흐름에서는
// 충돌 사본 저장이 해당 없어 actions 로 버튼을 줄인다.
import { AlertTriangle, LoaderCircle, X } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, type ReactElement } from "react";
import { createPortal } from "react-dom";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

import { STUDIO_Z_CLASS } from "../workspace/z-index";
import type { StudioRevisionRecord } from "./studio-project-graph-contract";
import type {
  RevisionConflictResolution,
  RevisionConflictSide,
  RevisionConflictView,
} from "./studio-revision-conflict-model";

export interface StudioRevisionConflictDialogProps {
  readonly open: boolean;
  readonly conflict: RevisionConflictView;
  readonly busy: RevisionConflictResolution | null;
  /** 보여줄 해결 버튼. 기본은 세 가지 모두, 복원은 keep-mine/keep-theirs 만. */
  readonly actions?: readonly RevisionConflictResolution[];
  readonly onKeepMine: () => void;
  readonly onKeepTheirs: () => void;
  readonly onSaveCopyOnly?: () => void;
  readonly onClose: () => void;
  readonly locale: "ko" | "en";
}

const KIND_LABELS: Readonly<Record<StudioRevisionRecord["kind"], Readonly<Record<"ko" | "en", string>>>> = {
  autosave: { ko: "자동 저장", en: "Autosave" },
  checkpoint: { ko: "체크포인트", en: "Checkpoint" },
  submission: { ko: "검수 제출본", en: "Submission" },
  "review-snapshot": { ko: "검수 스냅샷", en: "Review snapshot" },
  approved: { ko: "승인본", en: "Approved" },
  release: { ko: "게시본", en: "Release" },
};

function formatDate(value: string, copyLocale: "ko" | "en"): string {
  return new Intl.DateTimeFormat(copyLocale === "ko" ? "ko-KR" : "en-US", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

const COPY: Readonly<Record<"ko" | "en", Readonly<{
  title: string;
  reassurance: string;
  mine: string;
  theirs: string;
  changesSinceBase: string;
  noFurtherChanges: string;
  keepMine: string;
  saveCopyOnly: string;
  keepTheirs: string;
  close: string;
  working: string;
}>>> = {
  ko: {
    title: "동시에 편집한 내용이 있어요",
    reassurance: "아무것도 덮어쓰지 않았어요. 내 변경과 상대 변경을 비교하고 어떻게 이어갈지 고르세요.",
    mine: "내 변경",
    theirs: "상대 변경",
    changesSinceBase: "기준 이후 상대 변경",
    noFurtherChanges: "기준 이후 추가 변경이 없어요.",
    keepMine: "내 변경으로 다시 저장",
    saveCopyOnly: "충돌 사본만 저장",
    keepTheirs: "상대 변경 유지하고 다시 불러오기",
    close: "닫기",
    working: "처리하는 중…",
  },
  en: {
    title: "Someone else edited this at the same time",
    reassurance: "Nothing was overwritten. Compare both sides and choose how to continue.",
    mine: "My changes",
    theirs: "Their changes",
    changesSinceBase: "Their changes since base",
    noFurtherChanges: "No further changes since the base.",
    keepMine: "Save my changes again",
    saveCopyOnly: "Save a conflict copy only",
    keepTheirs: "Keep their changes and reload",
    close: "Close",
    working: "Working…",
  },
};

function ConflictSideColumn({
  heading,
  side,
  locale,
  tone,
  changesSinceBase,
}: {
  readonly heading: string;
  readonly side: RevisionConflictSide;
  readonly locale: "ko" | "en";
  readonly tone: "mine" | "theirs";
  readonly changesSinceBase?: readonly string[];
}) {
  return (
    <article
      className={cn(
        "rounded-2xl border p-4",
        tone === "mine" ? "border-accent/45 bg-accent-soft/20" : "border-line bg-panel/45",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-bold text-fg">{heading}</h3>
        <span className="rounded-full border border-line bg-card px-2 py-1 text-xs font-bold text-fg-2">
          {KIND_LABELS[side.kind][locale]}
        </span>
      </div>
      <dl className="mt-3 space-y-1.5 text-sm">
        <div className="flex gap-2">
          <dt className="shrink-0 text-fg-3">{locale === "ko" ? "작성자" : "Author"}</dt>
          <dd className="min-w-0 font-bold text-fg">{side.authorName}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="shrink-0 text-fg-3">{locale === "ko" ? "시각" : "Time"}</dt>
          <dd className="min-w-0 text-fg-2">{formatDate(side.createdAt, locale)}</dd>
        </div>
        {side.message ? (
          <div className="flex gap-2">
            <dt className="shrink-0 text-fg-3">{locale === "ko" ? "메모" : "Note"}</dt>
            <dd className="min-w-0 break-words text-fg-2">{side.message}</dd>
          </div>
        ) : null}
      </dl>
      <ul className="mt-3 space-y-1.5">
        {side.changeSummary.map((line) => (
          <li key={line} className="break-words text-sm leading-6 text-fg">
            {line}
          </li>
        ))}
      </ul>
      {changesSinceBase !== undefined ? (
        <div className="mt-4 border-t border-line pt-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-fg-3">
            {COPY[locale].changesSinceBase}
          </h4>
          {changesSinceBase.length === 0 ? (
            <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
              {COPY[locale].noFurtherChanges}
            </p>
          ) : (
            <ul className="mt-1.5 max-h-36 space-y-1 overflow-y-auto [scrollbar-width:thin]">
              {changesSinceBase.map((line) => (
                <li key={line} className="break-words text-xs leading-5 text-fg-2">
                  {line}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </article>
  );
}

export function StudioRevisionConflictDialog({
  open,
  conflict,
  busy,
  actions = ["keep-mine", "save-copy-only", "keep-theirs"],
  onKeepMine,
  onKeepTheirs,
  onSaveCopyOnly,
  onClose,
  locale,
}: StudioRevisionConflictDialogProps): ReactElement | null {
  const id = useId().replace(/:/gu, "");
  const dialogRef = useRef<HTMLElement>(null);
  const titleId = `${id}-title`;
  const descriptionId = `${id}-description`;
  const copy = COPY[locale];

  const closeFromEffect = useEffectEvent(onClose);
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeFromEffect();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus();
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  const showSaveCopy = actions.includes("save-copy-only") && onSaveCopyOnly !== undefined;

  const actionButton = (
    resolution: RevisionConflictResolution,
    label: string,
    variant: "solid" | "outline" | "quiet",
    onClick: () => void,
  ) => (
    <button
      type="button"
      onClick={onClick}
      disabled={busy !== null}
      className={buttonClass({ variant, size: "md", className: "gap-1.5" })}
    >
      {busy === resolution
        ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
        : null}
      {busy === resolution ? copy.working : label}
    </button>
  );

  const content = (
    <div
      className={cn(
        "fixed inset-0 flex items-end justify-center pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] sm:items-center sm:p-4",
        STUDIO_Z_CLASS.confirm,
      )}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-[oklch(0.08_0.01_70/0.82)]"
      />
      <section
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className="relative flex max-h-[calc(100dvh-max(0.5rem,env(safe-area-inset-top)))] w-full min-w-0 max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-line-strong bg-panel pb-[env(safe-area-inset-bottom)] text-fg shadow-2xl sm:max-h-[min(88dvh,40rem)] sm:rounded-2xl sm:pb-0"
      >
        <header className="flex shrink-0 items-start gap-3 border-b border-line px-4 py-3 sm:px-5">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl border border-warn/40 bg-warn/10 text-warn">
            <AlertTriangle size={17} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id={titleId}
              className="break-words text-base font-bold tracking-tight text-fg [overflow-wrap:anywhere]"
            >
              {copy.title}
            </h2>
            <p id={descriptionId} className="mt-1 break-words text-xs leading-relaxed text-fg-2 [overflow-wrap:anywhere]">
              {copy.reassurance}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy !== null}
            aria-label={copy.close}
            className={buttonClass({ variant: "quiet", size: "icon", className: "shrink-0" })}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-width:thin] sm:px-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <ConflictSideColumn
              heading={copy.mine}
              side={conflict.mine}
              locale={locale}
              tone="mine"
            />
            <ConflictSideColumn
              heading={copy.theirs}
              side={conflict.theirs}
              locale={locale}
              tone="theirs"
              changesSinceBase={conflict.changesSinceBase}
            />
          </div>
          <p className="rounded-xl border border-line bg-card/45 px-3 py-2 text-xs leading-relaxed text-fg-3">
            {locale === "ko"
              ? "내 변경으로 다시 저장하면 상대 변경 위에 새 체크포인트가 만들어집니다. 충돌 사본만 저장하면 내 변경은 별도 분기로 보관되고 현재 작업본은 그대로 둡니다."
              : "Saving my changes again creates a new checkpoint on top of their changes. Saving only a conflict copy keeps my changes on a separate branch and leaves the current head untouched."}
          </p>
        </div>

        <footer className="flex shrink-0 flex-col gap-2 border-t border-line bg-panel/95 px-4 py-3 sm:flex-row sm:flex-wrap sm:justify-end sm:px-5">
          {actions.includes("keep-theirs")
            ? actionButton("keep-theirs", copy.keepTheirs, "quiet", onKeepTheirs)
            : null}
          {showSaveCopy
            ? actionButton("save-copy-only", copy.saveCopyOnly, "outline", onSaveCopyOnly)
            : null}
          {actions.includes("keep-mine")
            ? actionButton("keep-mine", copy.keepMine, "solid", onKeepMine)
            : null}
        </footer>
      </section>
    </div>
  );

  return createPortal(content, document.body);
}
