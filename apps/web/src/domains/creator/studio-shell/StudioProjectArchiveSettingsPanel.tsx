import { Archive, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import Link from "@/shared/navigation/router-link";

import { activateStudioProjectsBulk, archiveStudioProjectsBulk } from "../project/project-library-bulk";
import {
  readStudioProjectLibrary,
  STUDIO_PROJECT_LIBRARY_STORAGE_KEY,
  STUDIO_PROJECT_LIBRARY_UPDATED_EVENT,
  type StudioProjectLibraryEntry,
} from "../project/project-library-store";
import { studioProjectSectionHref } from "../studio-project-views";
import { StudioProjectLibraryModal } from "./StudioProjectLibraryManagementUi";
import { studioProjectLibraryManagementViewHref } from "./studio-project-library-management-model";

type ProjectLoad =
  | { readonly state: "loading" | "unavailable" }
  | { readonly state: "loaded"; readonly project: StudioProjectLibraryEntry | null };

type Notice = "archived" | "recovered" | "changed" | "failed";

const actionClass = "min-h-11 max-w-full whitespace-normal";

function findLocalProject(projectId: string): StudioProjectLibraryEntry | null {
  return readStudioProjectLibrary(window.localStorage).projects.find((project) => project.id === projectId) ?? null;
}

export function StudioProjectArchiveSettingsPanel({ projectId }: { readonly projectId: string }) {
  const bt = useBilingual("StudioProjectArchiveSettingsPanel");
  const titleId = useId();
  const [loaded, setLoaded] = useState<ProjectLoad>({ state: "loading" });
  const [confirmation, setConfirmation] = useState<StudioProjectLibraryEntry | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const refresh = useCallback(() => {
    try {
      setLoaded({ state: "loaded", project: findLocalProject(projectId) });
    } catch {
      setLoaded({ state: "unavailable" });
    }
  }, [projectId]);

  useEffect(() => {
    refresh();
    const refreshAfterStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === STUDIO_PROJECT_LIBRARY_STORAGE_KEY) refresh();
    };
    window.addEventListener(STUDIO_PROJECT_LIBRARY_UPDATED_EVENT, refresh);
    window.addEventListener("storage", refreshAfterStorage);
    return () => {
      window.removeEventListener(STUDIO_PROJECT_LIBRARY_UPDATED_EVENT, refresh);
      window.removeEventListener("storage", refreshAfterStorage);
    };
  }, [refresh]);

  const project = loaded.state === "loaded" ? loaded.project : null;
  const confirmArchiveChange = () => {
    if (!confirmation || confirmation.status === "trashed") return;
    setConfirmation(null);
    try {
      const current = findLocalProject(projectId);
      if (!current || current.status !== confirmation.status || current.updatedAt !== confirmation.updatedAt || current.title !== confirmation.title) {
        setNotice("changed");
        refresh();
        return;
      }
      const archive = current.status === "active";
      const run = archive ? archiveStudioProjectsBulk : activateStudioProjectsBulk;
      const outcome = run(window.localStorage, [projectId], { target: window });
      setNotice(outcome.affectedIds.includes(projectId) ? (archive ? "archived" : "recovered") : "changed");
      refresh();
    } catch {
      setNotice("failed");
      refresh();
    }
  };

  const noticeText = notice === "archived" ? bt("이 프로젝트를 보관함으로 옮겼어요.", "Moved this project to Archive.")
    : notice === "recovered" ? bt("이 프로젝트를 내 작업으로 되돌렸어요.", "Returned this project to My work.")
      : notice === "changed" ? bt("목록 상태가 달라졌어요. 현재 위치를 확인하고 다시 선택해 주세요.", "The library changed. Review the current location before choosing again.")
        : notice === "failed" ? bt("목록 변경을 저장하지 못했어요. 브라우저 저장 공간을 확인한 뒤 다시 시도해 주세요.", "The library change could not be saved. Check browser storage and try again.")
          : null;

  const locationLabel = project?.status === "active" ? bt("내 작업", "My work")
    : project?.status === "archived" ? bt("보관함", "Archive")
      : bt("휴지통", "Trash");

  return (
    <section className="min-w-0 rounded-3xl border border-line bg-card p-4 shadow-sm sm:p-6" aria-labelledby={titleId}>
      <div className="flex flex-wrap items-center gap-2 text-fg">
        <Archive size={22} className="shrink-0 text-accent" aria-hidden="true" />
        <h2 id={titleId} className="text-2xl font-bold tracking-tight">{bt("프로젝트 보관 및 복구", "Archive and recover project")}</h2>
      </div>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-fg-2">
        {bt("작업 목록에서 프로젝트의 위치를 바꿔요. 원고와 에셋은 기존 위치에 남아요. 파일 백업이 필요하면 원고를 따로 내보내 주세요.", "Change where the project appears in the work list. Manuscripts and assets stay in place. Export the manuscript separately for a file backup.")}
      </p>

      {project ? (
        <dl className="mt-5 grid gap-3 rounded-2xl border border-line bg-panel/50 p-3 sm:grid-cols-2 sm:p-4">
          <div className="min-w-0">
            <dt className="text-xs font-semibold text-fg-2">{bt("현재 프로젝트", "Current project")}</dt>
            <dd className="mt-1 break-words font-bold text-fg">{project.title}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-fg-2">{bt("작업 목록 위치", "Work-list location")}</dt>
            <dd className="mt-1 font-bold text-fg">{locationLabel}</dd>
          </div>
        </dl>
      ) : null}
      {loaded.state === "loading" ? (
        <p role="status" className="mt-4 text-sm text-fg-2">{bt("이 브라우저의 작업 목록을 확인하고 있어요.", "Checking the work list in this browser.")}</p>
      ) : loaded.state === "unavailable" ? (
        <div role="alert" className="mt-4 rounded-xl border border-warning/30 bg-warning-soft/15 p-3 text-sm text-fg-2">
          <p>{bt("브라우저의 작업 목록을 불러오지 못했어요.", "The browser’s work list could not be loaded.")}</p>
          <button type="button" className={buttonClass({ variant: "outline", className: `mt-2 ${actionClass}` })} onClick={refresh}>
            {bt("다시 불러오기", "Try loading again")}
          </button>
        </div>
      ) : !project ? (
        <p role="status" className="mt-4 rounded-xl border border-line bg-panel p-3 text-sm text-fg-2">
          {bt("이 브라우저의 작업 목록에서 현재 프로젝트를 찾지 못했어요. 내 작업에서 프로젝트를 확인해 주세요.", "This project was not found in the browser’s work list. Check My work to reopen it.")}
        </p>
      ) : null}
      {noticeText ? <p role={notice === "failed" ? "alert" : "status"} className="mt-3 rounded-xl border border-line bg-panel p-3 text-sm text-fg-2">{noticeText}</p> : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {project && project.status !== "trashed" ? (
          <button type="button" className={buttonClass({ className: actionClass })} onClick={() => { setNotice(null); setConfirmation(project); }}>
            {project.status === "active" ? <Archive size={16} aria-hidden="true" /> : <RotateCcw size={16} aria-hidden="true" />}
            {project.status === "active" ? bt("프로젝트 보관하기", "Archive project") : bt("내 작업으로 복구하기", "Recover to My work")}
          </button>
        ) : null}
        <Link
          href={studioProjectLibraryManagementViewHref(project?.status === "trashed" ? "trash" : project ? "archived" : "active")}
          className={buttonClass({ variant: "outline", className: actionClass })}
        >
          {project?.status === "trashed" ? bt("휴지통 열기", "Open Trash") : project ? bt("보관함 열기", "Open Archive") : bt("내 작업 열기", "Open My work")}
        </Link>
        <Link href={studioProjectSectionHref(projectId, "settings")} className={buttonClass({ variant: "quiet", className: actionClass })}>
          {bt("프로젝트 설정으로", "Back to project settings")}
        </Link>
      </div>

      {confirmation ? (
        <StudioProjectLibraryModal
          title={confirmation.status === "active" ? bt("이 프로젝트를 보관할까요?", "Archive this project?") : bt("이 프로젝트를 내 작업으로 돌릴까요?", "Return this project to My work?")}
          description={confirmation.status === "active"
            ? bt(`‘${confirmation.title}’의 목록 위치를 보관함으로 옮겨요. 원고 파일은 기존 위치에 남고, 보관함에서 내 작업으로 다시 옮길 수 있어요.`, `Move “${confirmation.title}” to Archive. Manuscript files stay in place, and you can return the project to My work.`)
            : bt(resolveJosa(`‘${confirmation.title}’이(가) 내 작업 목록에 다시 표시돼요.`), `“${confirmation.title}” will appear in My work again.`)}
          closeLabel={bt("닫기", "Close")}
          onClose={() => setConfirmation(null)}
        >
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" data-autofocus className={buttonClass({ variant: "outline", className: actionClass })} onClick={() => setConfirmation(null)}>
              {bt("취소", "Cancel")}
            </button>
            <button type="button" className={buttonClass({ className: actionClass })} onClick={confirmArchiveChange}>
              {confirmation.status === "active" ? bt("보관함으로 옮기기", "Move to Archive") : bt("내 작업으로 되돌리기", "Return to My work")}
            </button>
          </div>
        </StudioProjectLibraryModal>
      ) : null}
    </section>
  );
}
