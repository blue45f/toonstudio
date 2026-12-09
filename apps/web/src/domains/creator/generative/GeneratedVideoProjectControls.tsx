import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { GeneratedVideoProjectControlsState } from "./use-generated-video-project";

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

export function GeneratedVideoProjectControls({ project, disabled = false }: { readonly project: GeneratedVideoProjectControlsState; readonly disabled?: boolean }) {
  const t = useBilingual("studio.videoProject.controls");
  const status = {
    disabled: t("프로젝트와 계정을 선택하면 기기 저장을 사용할 수 있어요.", "Select a project and account to enable device storage."),
    loading: t("이 프로젝트의 저장본과 실제 원본 파일을 확인하고 있어요.", "Checking this project's saved edit and original media files."),
    ready: t("아직 저장본이 없어요. 편집하면 이 기기에 자동 저장합니다.", "No saved edit yet. Changes will be saved automatically on this device."),
    dirty: t("변경 내용 저장 대기 중입니다. 저장 완료 전에는 페이지를 열어 두세요.", "Changes are waiting to save. Keep this page open until saving completes."),
    saving: t("원본 파일과 편집 정보를 저장하고 다시 읽어 확인 중입니다.", "Saving the original files and edit, then verifying the saved data."),
    saved: t("현재 편집을 이 기기에 저장했어요.", "The current edit is saved on this device."),
    "restore-available": t("저장본을 찾았지만 현재 편집은 유지했어요. 저장본으로 복원하거나 현재 편집을 저장할 수 있어요.", "A saved edit was found. Your current edit was retained. Restore the save or save the current edit."),
    error: t("저장·복원을 완료하지 못했어요. 현재 편집을 유지하고 자동 덮어쓰기를 멈췄어요.", "Saving or restoring did not finish. Your current edit was retained and automatic overwriting is paused."),
  }[project.status];
  return <section data-testid="generated-video-project-controls" aria-label={t("영상 프로젝트 기기 저장", "Video project device storage")} className="min-w-0 space-y-3 rounded-2xl border border-line bg-card p-4 [overflow-wrap:anywhere] [word-break:keep-all]">
    <h3 className="text-base font-semibold text-fg">{t("영상 프로젝트 저장", "Save video project")}</h3>
    <p className="text-sm leading-6 text-fg-2">{t("원본 영상·오디오, 구간·전환, 자막과 음량을 이 브라우저의 기기 저장소에 보관합니다. 다른 기기와 자동 동기화되지는 않아요. 브라우저 사이트 데이터를 지우면 저장본도 사라집니다.", "Original video and audio, edits, transitions, captions and volume are stored in this browser on this device. They do not automatically sync to other devices. Clearing site data removes these saves.")}</p>
    <p role="status" aria-live="polite" className="text-sm leading-6 text-fg">{status}</p>
    {project.savedAtIso && <p className="text-sm text-fg-2">{t("마지막 확인된 저장", "Last verified save")}: <time dateTime={project.savedAtIso}>{new Date(project.savedAtIso).toLocaleString()}</time></p>}
    {project.error && <p role="alert" className="rounded-xl border border-line bg-panel p-3 text-sm leading-6 text-fg">{project.error}</p>}
    {project.cleanupPending && <p className="text-sm leading-6 text-fg-2">{t("저장은 확인됐지만 이전 파일 정리를 마치지 못했어요. 다음 저장에서 다시 정리합니다.", "The save is verified, but old file cleanup is pending. Cleanup will be retried on the next save.")}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={disabled || !project.canSave} onClick={() => void project.save()}>{t("현재 편집 지금 저장", "Save current edit now")}</button>
      <button type="button" className={BUTTON} disabled={disabled || !project.canRestore} onClick={() => void project.restore()}>{t("마지막 저장본으로 복원", "Restore last save")}</button>
      {project.status === "error" && <button type="button" className={BUTTON} disabled={disabled} onClick={() => void project.retry()}>{t("저장·복원 다시 시도", "Retry saving or restoring")}</button>}
    </div>
  </section>;
}
