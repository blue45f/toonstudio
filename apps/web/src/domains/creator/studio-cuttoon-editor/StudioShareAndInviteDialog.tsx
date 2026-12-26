import { Download, ExternalLink, Users, X } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { StudioInstantDrawingStart, type StudioInstantDrawingSession } from "./StudioInstantDrawingStart";

export interface StudioShareAndInviteDialogProps {
  readonly documentTitle: string;
  readonly instantDrawingSession?: StudioInstantDrawingSession;
  readonly openCommentCount: number;
  readonly returnFocus?: () => HTMLElement | null;
  readonly onClose: () => void;
  readonly onOpenTeamPanel: () => void;
  readonly onOpenComments: () => void;
  readonly onOpenExport: () => void;
}

export default function StudioShareAndInviteDialog({
  documentTitle,
  instantDrawingSession,
  openCommentCount,
  returnFocus,
  onClose,
  onOpenTeamPanel,
  onOpenComments,
  onOpenExport,
}: StudioShareAndInviteDialogProps) {
  const bt = useBilingual("studio.shareAndInvite");
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const finishClose = () => {
    onClose();
    queueMicrotask(() => {
      returnFocus?.()?.focus({ preventScroll: true });
    });
  };

  const closeFromEffect = useEffectEvent(finishClose);
  useEffect(() => {
    closeButtonRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeFromEffect();
        return;
      }
      if (event.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, []);

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-canvas/75 p-3 sm:p-6"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) finishClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-studio-shortcut-boundary="true"
        data-testid="studio-share-invite-dialog"
        className="flex max-h-[calc(100dvh-24px)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-accent/35 bg-panel text-fg shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-line bg-card/80 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/brand/toonstudio-premium-icons/team.webp"
              alt=""
              width={36}
              height={36}
              aria-hidden="true"
              className="size-9 shrink-0 rounded-xl object-cover"
            />
            <div className="min-w-0">
              <h2 id={titleId} className="break-keep text-base font-bold text-fg sm:text-lg">
                {bt("원고 공유 · 팀 관리", "Share Draft · Manage Team")}
              </h2>
              <p className="truncate text-xs text-fg-2">
                {documentTitle.trim() || bt("제목 없는 원고", "Untitled draft")}
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={finishClose}
            aria-label={bt("공유·초대 창 닫기", "Close share and invite dialog")}
            className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="space-y-4 overflow-y-auto break-keep p-5">
          {instantDrawingSession ? (
            <StudioInstantDrawingStart session={instantDrawingSession} onStart={finishClose} />
          ) : null}
          <section className="rounded-2xl border border-accent/35 bg-card p-4">
            <h3 className="flex items-center gap-2 text-sm font-bold text-fg">
              <Users size={16} className="shrink-0 text-accent" aria-hidden="true" />
              {bt("현재 원고의 팀 작업 공간", "Team workspace for this draft")}
            </h3>
            <p className="mt-2 text-sm leading-6 text-fg-2">
              {bt(
                "저장된 원고의 참여자와 권한을 확인하고, 관리 권한이 있을 때 초대를 보낼 수 있어요.",
                "View members and access for your saved draft, and send invitations when you have permission to manage the team.",
              )}
            </p>
            <p className="mt-1 text-xs leading-5 text-fg-2">
              {bt(
                "로그인이나 원고 저장이 필요하면 팀 작업 공간에서 안내해 드려요.",
                "The team workspace will guide you if you need to sign in or save your draft.",
              )}
            </p>
            <button
              type="button"
              data-testid="studio-share-open-team-panel"
              onClick={() => {
                // 팀 패널이 닫힐 때 돌아올 지속적인 트리거를 동기적으로 기억하게 한다.
                returnFocus?.()?.focus({ preventScroll: true });
                onClose();
                onOpenTeamPanel();
              }}
              className={buttonClass({ size: "sm", className: "mt-3 min-h-11 w-full gap-1.5 sm:w-auto" })}
            >
              <Users size={15} className="shrink-0" aria-hidden="true" />
              {bt("팀원과 권한 관리", "Manage team members and access")}
            </button>
          </section>

          <section className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-line bg-card p-3.5">
              <h3 className="text-sm font-bold text-fg">
                {bt("원고 검토", "Review draft")}
              </h3>
              <p className="mt-1 text-xs leading-5 text-fg-2">
                {bt(`현재 열린 댓글 ${openCommentCount}건`, `${openCommentCount} open comments`)}
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenComments();
                }}
                className={buttonClass({ variant: "outline", size: "sm", className: "mt-2.5 min-h-11 text-xs" })}
              >
                {bt("핀 댓글 열기", "Open pin comments")}
              </button>
            </div>

            <div className="rounded-2xl border border-line bg-card p-3.5">
              <h3 className="text-sm font-bold text-fg">
                {bt("원고 출고 · 협업 관제실", "Export draft · Production hub")}
              </h3>
              <p className="mt-1 text-xs leading-5 text-fg-2">
                {bt("출고 옵션을 확인하거나 협업 관제실을 열어요.", "View export options or open the production hub.")}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenExport();
                  }}
                  className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 text-xs" })}
                >
                  <Download size={14} aria-hidden="true" />
                  {bt("출고 규격 열기", "Open export")}
                </button>
                <Link
                  href="/production"
                  className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 gap-1 text-xs" })}
                >
                  {bt("협업 관제실", "Collab hub")}
                  <ExternalLink size={13} aria-hidden="true" />
                </Link>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
