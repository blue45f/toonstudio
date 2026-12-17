/**
 * 문서 동기화 상태 줄과 충돌 선택 화면.
 *
 * 충돌하면 내 버전과 서버 버전을 나란히 보여 주고 보관할 쪽을 고르게
 * 한다. 고르기 전에는 어느 쪽도 덮지 않는다.
 */
import { useEffect, useRef, useState } from "react";
import { STUDIO_PROJECT_ROLE_LABELS } from "@toonstudio/contracts/studio-project-access";

import type { StudioProjectDocumentKind } from "./studio-project-persistence-client";
import {
  STUDIO_PROJECT_DOCUMENT_LABELS,
  summarizeStudioProjectDocument,
  type StudioProjectDocumentSync,
} from "./use-studio-project-document-sync";

const buttonClass =
  "inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3 text-sm text-fg disabled:opacity-40";

export function StudioProjectDocumentSyncBar<
  Kind extends StudioProjectDocumentKind,
>(props: {
  readonly kind: Kind;
  readonly sync: StudioProjectDocumentSync<Kind>;
}) {
  const { kind, sync } = props;
  const label = STUDIO_PROJECT_DOCUMENT_LABELS[kind];
  const [dialogOpen, setDialogOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (sync.conflict) setDialogOpen(true);
  }, [sync.conflict]);

  useEffect(() => {
    if (!dialogOpen) return;
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDialogOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [dialogOpen]);

  const statusText =
    sync.status === "loading"
      ? "서버 문서 확인 중…"
      : sync.status === "saving"
        ? "서버에 저장 중…"
        : sync.status === "synced"
          ? sync.canWrite
            ? "서버에 저장됨"
            : "서버 문서 · 읽기 전용"
          : sync.status === "conflict"
            ? "다른 화면과 충돌했어요"
            : sync.status === "local-only"
              ? "이 기기에만 저장 중"
              : "서버 저장에 실패했어요";

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-fg-2 [word-break:keep-all]">
      <span role="status">
        {label} · {statusText}
        {sync.role ? ` · ${STUDIO_PROJECT_ROLE_LABELS[sync.role]}` : ""}
      </span>
      {sync.status === "error" ? (
        <button type="button" className={buttonClass} onClick={sync.retry}>
          다시 시도
        </button>
      ) : null}
      {sync.conflict && !dialogOpen ? (
        <button
          type="button"
          className={buttonClass}
          onClick={() => setDialogOpen(true)}
        >
          보관할 버전 고르기
        </button>
      ) : null}

      {sync.conflict && dialogOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
          <button
            type="button"
            aria-label="충돌 선택 닫기"
            className="absolute inset-0 bg-scrim/50"
            onClick={() => setDialogOpen(false)}
          />
          <div
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={`${label} 충돌 선택`}
            className="relative w-full max-w-lg space-y-4 rounded-2xl border border-line bg-card p-5 text-fg outline-none"
          >
            <h2 className="text-base font-semibold">
              {label} 문서가 다른 화면에서 바뀌었어요
            </h2>
            <p className="text-sm leading-6 text-fg-2">
              보관할 버전을 골라 주세요. 고르지 않은 쪽은 사라지니, 필요하면
              먼저 내보내 두세요.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <section className="rounded-xl border border-line bg-panel p-3">
                <h3 className="text-sm font-semibold">내 버전</h3>
                <p className="mt-1 text-sm text-fg-2">
                  {summarizeStudioProjectDocument(kind, sync.conflict.mine)}
                </p>
              </section>
              <section className="rounded-xl border border-line bg-panel p-3">
                <h3 className="text-sm font-semibold">서버 버전</h3>
                <p className="mt-1 text-sm text-fg-2">
                  {summarizeStudioProjectDocument(kind, sync.conflict.server)}
                </p>
                {sync.conflict.serverUpdatedAt ? (
                  <p className="mt-1 text-xs tabular-nums text-fg-3">
                    {new Date(sync.conflict.serverUpdatedAt).toLocaleString(
                      "ko-KR",
                    )}{" "}
                    저장
                  </p>
                ) : null}
              </section>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={`${buttonClass} border-accent font-semibold`}
                disabled={!sync.canWrite}
                onClick={() => {
                  setDialogOpen(false);
                  sync.resolveConflict("mine");
                }}
              >
                내 버전 보관
              </button>
              <button
                type="button"
                className={buttonClass}
                onClick={() => {
                  setDialogOpen(false);
                  sync.resolveConflict("server");
                }}
              >
                서버 버전 사용
              </button>
              <button
                type="button"
                className={buttonClass}
                onClick={() => setDialogOpen(false)}
              >
                나중에 고르기
              </button>
            </div>
            {!sync.canWrite ? (
              <p className="text-xs text-fg-3">
                읽기 전용 역할이라 내 버전으로 덮을 수 없어요.
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
