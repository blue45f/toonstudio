import { translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioSaveSizeActions", ko, en);

const BUTTON = "inline-flex min-h-11 items-center rounded-md border bg-card px-3 text-xs font-semibold transition hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

/** 서버에 저장하기에 너무 큰 원고를 알리는 글 아래에서, 그 글이 권하는 길을 바로 연다. */
export function StudioSaveSizeActions({ session: s }: {
  readonly session: Pick<StudioCuttoonEditorViewSession, "projectArchiveBusy" | "setExportMenuOpen" | "setMobileSheet" | "studioMenubarContentHandlers">;
}) {
  useBilingualI18nRevision();
  return (
    <div className="mt-1.5 flex w-full flex-wrap items-center gap-1.5 border-t border-bad/25 pt-1.5">
      <button
        type="button"
        disabled={s.projectArchiveBusy}
        onClick={() => void s.studioMenubarContentHandlers.handleExportProjectArchive()}
        className={`${BUTTON} border-accent/45 text-accent`}
      >
        {bi("아카이브 백업", "Archive backup")}
      </button>
      <button
        type="button"
        onClick={() => {
          // 모바일에서는 이 글이 열린 시트 안에 놓인다. 내보내기가 그 뒤에 열리지 않게 시트를 먼저 닫는다.
          s.setMobileSheet(null);
          s.setExportMenuOpen(true);
        }}
        className={`${BUTTON} border-line text-fg-2 hover:text-fg`}
      >
        {bi("내보내기 열기", "Open Export")}
      </button>
    </div>
  );
}
