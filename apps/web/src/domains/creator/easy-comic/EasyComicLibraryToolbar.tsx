import { CopyPlus, FileUp, Plus, Save } from "lucide-react";
import { useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { EasyComicLibraryController, EasyComicLibrarySnapshot } from "./easy-comic-project-controller";
import { useEasyComicSaveNotice } from "./use-easy-comic-save-notice";
import { EASY_COMIC_PORTABLE_FILE_LIMIT } from "./easy-comic-project-schema";

const CONTROL = "min-h-11 min-w-0 rounded-xl border border-line bg-panel px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const BUTTON = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-fg hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** 작품 보관함 판의 내용. 저장 상태와 오류는 판이 닫혀 있을 때 화면에서도 보인다. */
export function EasyComicLibraryToolbar({ controller, state, externalBusy = false }: {
  readonly controller: EasyComicLibraryController;
  readonly state: EasyComicLibrarySnapshot;
  readonly externalBusy?: boolean;
}) {
  const bt = useBilingual("EasyComicLibraryToolbar");
  const fileInput = useRef<HTMLInputElement>(null);
  const [readingFile, setReadingFile] = useState(false);
  const [fileError, setFileError] = useState("");
  const [query, setQuery] = useState("");
  const busy = externalBusy || state.switching || readingFile;
  const folders = [...new Set(state.entries.map(entry => entry.folder).filter(Boolean))].sort();
  const visible = state.entries.filter(entry =>
    (entry.project.title + " " + entry.folder).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const includesCurrent = visible.some(entry => entry.project.id === state.project.id);
  const { status, errorText } = useEasyComicSaveNotice(state);


  const importFile = async (file: File | undefined) => {
    if (!file) return;
    setFileError("");
    if (file.size > EASY_COMIC_PORTABLE_FILE_LIMIT) {
      setFileError(bt("64MB 이하의 작품 JSON 파일을 선택해 주세요.", "Choose a project JSON file no larger than 64 MB."));
      return;
    }
    setReadingFile(true);
    try { await controller.importJson(await file.text()); }
    catch { setFileError(bt("파일을 읽지 못했어요. 현재 작품은 유지했어요.", "Could not read the file. Your current work was preserved.")); }
    finally { setReadingFile(false); }
  };

  return <section className="min-w-0 space-y-4 [word-break:keep-all]" aria-label={bt("작품 보관함", "Work library")}>
    <p role="status" className="text-sm font-medium text-fg-2" data-testid="easy-comic-save-status">{status}</p>
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <label className="min-w-0 space-y-1 text-sm font-semibold text-fg">
        <span>{bt("작품 제목", "Work title")}</span>
        <input className={CONTROL + " w-full"} value={state.project.title} maxLength={240} disabled={busy}
          onChange={event => controller.editProject(previous => ({ ...previous, title: event.target.value }))} />
      </label>
      <label className="min-w-0 space-y-1 text-sm font-semibold text-fg">
        <span>{bt("보관 폴더", "Folder")}</span>
        <input className={CONTROL + " w-full"} value={state.folder} list="easy-comic-library-folders" maxLength={80}
          placeholder={bt("폴더 없이 보관", "No folder")} disabled={busy} onChange={event => controller.setFolder(event.target.value)} />
        <datalist id="easy-comic-library-folders">{folders.map(folder => <option key={folder} value={folder} />)}</datalist>
      </label>
      <label className="min-w-0 space-y-1 text-sm font-semibold text-fg">
        <span>{bt("제목·폴더 검색", "Search titles and folders")}</span>
        <input type="search" className={CONTROL + " w-full"} value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      <label className="min-w-0 space-y-1 text-sm font-semibold text-fg">
        <span>{bt("저장한 작품 열기", "Open saved work")}</span>
        <select className={CONTROL + " w-full"} value={state.project.id} disabled={busy}
          onChange={event => { setFileError(""); void controller.openProject(event.target.value); }}>
          {!includesCurrent && <option value={state.project.id}>{state.project.title || bt("현재 작품", "Current work")}</option>}
          {visible.map(entry => <option key={entry.project.id} value={entry.project.id}>
            {(entry.folder || bt("폴더 없음", "No folder")) + " / " + (entry.project.title || bt("제목 없는 작품", "Untitled work"))}
          </option>)}
        </select>
      </label>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={busy || state.saving} onClick={() => void controller.retrySave()}><Save size={16} aria-hidden />{bt("지금 저장", "Save now")}</button>
      <button type="button" className={BUTTON} disabled={busy} onClick={() => void controller.newProject()}><Plus size={16} aria-hidden />{bt("새 작품", "New work")}</button>
      <button type="button" className={BUTTON} disabled={busy} onClick={() => void controller.duplicateProject(bt("사본", "Copy"))}><CopyPlus size={16} aria-hidden />{state.error === "conflict" ? bt("충돌 사본 저장", "Save conflict copy") : bt("작품 복제", "Duplicate work")}</button>
      <button type="button" className={BUTTON} disabled={busy} onClick={() => fileInput.current?.click()}><FileUp size={16} aria-hidden />{bt("JSON 가져오기", "Import JSON")}</button>
      <input ref={fileInput} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1}
        aria-label={bt("가져올 작품 JSON", "Project JSON to import")} onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void importFile(file);
        }} />
    </div>
    <p className="text-xs leading-relaxed text-fg-2">{bt("계정별로 이 기기에 보관해요. 다른 기기로 옮길 때는 JSON으로 내보내고 가져오세요.", "Works are stored on this device for each account. Export and import JSON to move them to another device.")}</p>
    {!globalThis.navigator?.locks && <p className="text-xs leading-relaxed text-fg-2">{bt("이 브라우저에서는 같은 작품을 한 탭에서 편집해 주세요.", "In this browser, edit each work in only one tab at a time.")}</p>}
    {(state.error || fileError) && <p role="alert" className="rounded-xl border border-line bg-panel p-3 text-sm leading-relaxed text-fg">{fileError || errorText}</p>}
  </section>;
}
