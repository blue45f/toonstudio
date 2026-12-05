import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  translateCurrentStaticSourceText,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { Cloud, FileArchive, Trash2 } from "lucide-react";

import Link from "@/shared/navigation/router-link";
import { buttonClass } from "@/shared/components/ui/button-utils";

import { StudioProjectLibraryModal } from "./StudioProjectLibraryManagementUi";
import type { StudioProjectLibraryManagementController } from "./useStudioProjectLibraryManagementController";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioProjectLibraryManagementDialogs", ko, en);

export function StudioProjectLibraryManagementDialogs({
  controller,
}: {
  readonly controller: StudioProjectLibraryManagementController;
}) {
  useBilingualI18nRevision();
  const {
    locale: _locale, busyProjectId, saveTarget, setSaveTarget, deleteRequest,
    setDeleteRequest, listedProjects, savePackage, permanentlyDeleteProjects,
  } = controller;
  return (
    <>
      {saveTarget ? (
        <StudioProjectLibraryModal
          title={bi("어디에 정식 저장할까요?", "Where should this be formally saved?")}
          description={formatI18nTemplate(String(bi("“{value0}”의 임시 자동저장본은 그대로 유지돼요. 파일 또는 개인 드라이브를 선택하세요.", "The temporary autosave of “{value0}” remains intact. Choose a file or personal drive.")), { value0: saveTarget.title })}
          closeLabel={bi("닫기", "Close")}
          onClose={() => setSaveTarget(null)}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              disabled={busyProjectId !== null}
              onClick={() => { void savePackage(saveTarget); }}
              className="rounded-2xl border border-accent/35 bg-accent-soft/20 p-4 text-left transition-colors hover:bg-accent-soft/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              <span className="grid size-10 place-items-center rounded-xl bg-card text-accent">
                <FileArchive size={18} aria-hidden="true" />
              </span>
              <b className="mt-3 block text-sm text-fg">{bi("파일·동기화 폴더", "File or synced folder")}</b>
              <span className="mt-1 block text-xs leading-5 text-fg-3">
                {bi(".toonstudio 원본을 컴퓨터나 동기화 폴더에 저장해요.", "Save an editable .toonstudio original to your computer or synced folder.")}
              </span>
            </button>
            <Link
              href={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.studio.shell.StudioProjectLibraryManagementDialogs", "en", "/studio?view=storage&project={v0}"), { v0: String(encodeURIComponent(saveTarget.id)) })}
              className="rounded-2xl border border-line bg-panel/50 p-4 text-left transition-colors hover:border-accent/40 hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              <span className="grid size-10 place-items-center rounded-xl bg-card text-accent">
                <Cloud size={18} aria-hidden="true" />
              </span>
              <b className="mt-3 block text-sm text-fg">{bi("개인 드라이브", "Personal drive")}</b>
              <span className="mt-1 block text-xs leading-5 text-fg-3">
                {bi("Google Drive, Dropbox 또는 OneDrive를 연결해요.", "Connect Google Drive, Dropbox or OneDrive.")}
              </span>
            </Link>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-panel/60 p-3">
            <p className="text-xs leading-5 text-fg-3">
              {bi("지금 선택하지 않아도 임시 작업에서 계속 이어갈 수 있어요.", "You can keep working from Temporary work without choosing now.")}
            </p>
            <button type="button" onClick={() => setSaveTarget(null)} className={buttonClass({ variant: "quiet", size: "sm" })}>
              {bi("계속 임시 저장", "Keep temporary")}
            </button>
          </div>
        </StudioProjectLibraryModal>
      ) : null}

      {deleteRequest ? (
        <StudioProjectLibraryModal
          danger
          title={deleteRequest.source === "all"
            ? bi("휴지통을 비울까요?", "Empty Trash?")
            : bi("완전히 삭제할까요?", "Delete permanently?")}
          description={formatI18nTemplate(String(bi("{value0}개 프로젝트의 목록·저장 설정·문서 메타데이터를 삭제해요. 이 작업은 실행 취소할 수 없어요.", "This removes the library entries, save settings and document metadata for {value0} project(s). This cannot be undone.")), { value0: deleteRequest.ids.length })}
          closeLabel={bi("닫기", "Close")}
          onClose={() => setDeleteRequest(null)}
        >
          <div className="rounded-2xl border border-danger/30 bg-danger-soft/15 p-4">
            <p className="text-sm font-bold text-danger">
              {bi("백업 파일이 필요한지 먼저 확인하세요.", "Confirm that you no longer need a backup file.")}
            </p>
            <ul className="mt-3 space-y-1 text-xs text-fg-2">
              {deleteRequest.ids.slice(0, 5).map((projectId) => {
                const project = listedProjects.find((candidate) => candidate.id === projectId);
                return <li key={projectId}>• {project?.title ?? projectId}</li>;
              })}
              {deleteRequest.ids.length > 5 ? (
                <li>• {formatI18nTemplate(String(bi("외 {value0}개", "and {value0} more")), { value0: deleteRequest.ids.length - 5 })}</li>
              ) : null}
            </ul>
          </div>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setDeleteRequest(null)} className={buttonClass({ variant: "outline" })}>
              {bi("취소", "Cancel")}
            </button>
            <button
              type="button"
              onClick={() => permanentlyDeleteProjects(deleteRequest.ids)}
              className={buttonClass({ className: "bg-danger text-on-scrim hover:bg-danger/90" })}
            >
              <Trash2 size={15} aria-hidden="true" />
              {deleteRequest.source === "all"
                ? bi("휴지통 비우기", "Empty Trash")
                : bi("완전 삭제", "Delete permanently")}
            </button>
          </div>
        </StudioProjectLibraryModal>
      ) : null}
    </>
  );
}
