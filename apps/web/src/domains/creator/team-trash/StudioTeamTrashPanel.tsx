import { useCallback, useEffect, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";

import {
  formatTrashDate,
  formatTrashDaysLeft,
  listStudioTeamTrash,
  permanentlyDeleteStudioTeamTrashWork,
  restoreStudioTeamTrashWork,
  STUDIO_TEAM_TRASH_RETENTION_DAYS,
  type StudioTeamTrashItem,
} from "./studio-team-trash-api";

/**
 * 서버 휴지통 패널 — 작품 라이브러리 휴지통 탭 상단에 둔다.
 *
 * 30일 자동 완전 삭제 정책 배너를 항상 위에 보여주고, 서버에 삭제된 작품마다
 * 완전 삭제일(purgeAt)과 남은 일수를 보여준다. 복원·완전 삭제는 서버 API를
 * 부른다. 브라우저 localStorage 휴지통(기기 내 원고)과는 별개 목록이다.
 */

type PanelState =
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string }
  | { readonly kind: "ready"; readonly items: readonly StudioTeamTrashItem[] };

export function StudioTeamTrashPanel() {
  const t = useBilingual("creator.team-trash");
  const [panelState, setPanelState] = useState<PanelState>({ kind: "loading" });
  const [confirmPermanentId, setConfirmPermanentId] = useState<string | null>(null);
  const [busyWorkId, setBusyWorkId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    setPanelState({ kind: "loading" });
    setNotice(null);
    try {
      const list = await listStudioTeamTrash(signal);
      if (signal?.aborted) return;
      setPanelState({ kind: "ready", items: list.items });
    } catch {
      if (signal?.aborted) return;
      setPanelState({
        kind: "error",
        message: t(
          "서버 휴지통을 불러오지 못했어요. 네트워크를 확인하고 다시 시도해주세요.",
          "Could not load the server trash. Check your connection and try again.",
        ),
      });
    }
  }, [t]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  const onRestore = useCallback(
    async (workId: string) => {
      setBusyWorkId(workId);
      try {
        const result = await restoreStudioTeamTrashWork(workId);
        setNotice(
          t(resolveJosa(`“${result.title}”을(를) 복원했어요.`), `Restored “${result.title}”.`),
        );
        await refresh();
      } catch {
        setNotice(
          t("복원하지 못했어요. 다시 시도해주세요.", "Could not restore. Please try again."),
        );
      } finally {
        setBusyWorkId(null);
      }
    },
    [refresh, t],
  );

  const onPermanentDelete = useCallback(
    async (workId: string) => {
      if (confirmPermanentId !== workId) {
        setConfirmPermanentId(workId);
        return;
      }
      setConfirmPermanentId(null);
      setBusyWorkId(workId);
      try {
        await permanentlyDeleteStudioTeamTrashWork(workId);
        setNotice(t("완전히 삭제했어요. 되돌릴 수 없어요.", "Permanently deleted. This cannot be undone."));
        await refresh();
      } catch {
        setNotice(
          t("완전히 삭제하지 못했어요. 다시 시도해주세요.", "Could not permanently delete. Please try again."),
        );
      } finally {
        setBusyWorkId(null);
      }
    },
    [confirmPermanentId, refresh, t],
  );

  return (
    <section
      className="rounded-3xl border border-line bg-panel p-6"
      aria-label={t("서버 휴지통", "Server trash")}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-fg">{t("서버 휴지통", "Server trash")}</h2>
          <p className="mt-1 text-sm leading-6 text-fg-3">
            {t(
              `삭제한 서버 작품은 ${STUDIO_TEAM_TRASH_RETENTION_DAYS}일 뒤 자동으로 완전히 삭제돼요. 완전 삭제한 작품은 되돌릴 수 없어요.`,
              `Deleted server works are permanently removed automatically after ${STUDIO_TEAM_TRASH_RETENTION_DAYS} days. Permanently deleted works cannot be restored.`,
            )}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-warn px-3 py-1 text-xs font-bold text-on-accent">
          {t(`${STUDIO_TEAM_TRASH_RETENTION_DAYS}일 보관`, `${STUDIO_TEAM_TRASH_RETENTION_DAYS}-day retention`)}
        </span>
      </div>

      {notice ? (
        <p className="mt-3 rounded-xl bg-raised px-3 py-2 text-sm text-fg" role="status">
          {notice}
        </p>
      ) : null}

      {panelState.kind === "loading" ? (
        <p className="mt-4 text-sm text-fg-3">{t("서버 휴지통을 불러오는 중…", "Loading server trash…")}</p>
      ) : panelState.kind === "error" ? (
        <div className="mt-4">
          <p className="text-sm text-danger" role="alert">{panelState.message}</p>
          <button
            type="button"
            className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11" })}
            onClick={() => void refresh()}
          >
            {t("다시 시도", "Retry")}
          </button>
        </div>
      ) : panelState.items.length === 0 ? (
        <p className="mt-4 text-sm text-fg-3">
          {t("서버 휴지통이 비어 있어요. 서버에 삭제한 작품이 이곳에 모여요.", "Server trash is empty. Works deleted on the server will appear here.")}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {panelState.items.map((item) => {
            const busy = busyWorkId === item.workId;
            const confirming = confirmPermanentId === item.workId;
            return (
              <li
                key={item.workId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-raised px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate font-bold text-fg" title={item.title}>
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-xs leading-5 text-fg-3">
                    {t("삭제일", "Deleted")}{" "}
                    {formatTrashDate(item.deletedAt)}
                    {" · "}
                    {t("완전 삭제", "Permanently deleted")}{" "}
                    {formatTrashDate(item.purgeAt)}
                    {" · "}
                    <strong className={item.daysLeft <= 7 ? "text-danger" : "text-fg"}>
                      {formatTrashDaysLeft(item.daysLeft)}
                    </strong>
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button
                    type="button"
                    className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11" })}
                    disabled={busy}
                    onClick={() => void onRestore(item.workId)}
                  >
                    {t("복원", "Restore")}
                  </button>
                  <button
                    type="button"
                    className={buttonClass({
                      variant: confirming ? "solid" : "ghost",
                      size: "sm",
                      className: "min-h-11",
                    })}
                    disabled={busy}
                    onClick={() => void onPermanentDelete(item.workId)}
                    aria-label={
                      confirming
                        ? t(`“${item.title}” 완전 삭제 확인`, `Confirm permanently deleting “${item.title}”`)
                        : t(`“${item.title}” 완전 삭제`, `Permanently delete “${item.title}”`)
                    }
                  >
                    {confirming
                      ? t("정말 삭제할까요?", "Delete for real?")
                      : t("완전 삭제", "Delete permanently")}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
