import { useId, useState } from "react";

import { StudioStorySelect } from "./StudioStorySelect";
import { storyCanvasList, type StoryCanvasAction } from "./story-workspace-canvases";
import { STORY_CANVAS_LIMIT, STORY_CANVAS_NAME_LIMIT, type StoryWorkspaceDocument } from "./story-workspace-document";
import { STORY_BUTTON_CLASS as buttonClass, STORY_FIELD_CLASS as fieldClass } from "./story-workspace-ui";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface StoryCanvasesProps {
  readonly document: StoryWorkspaceDocument;
  readonly disabled: boolean;
  readonly edit: (action: StoryCanvasAction) => void;
}

export function StudioStoryCanvases({ document, disabled, edit }: StoryCanvasesProps) {
  const t = useT();
  const bt = useBilingual("StudioStoryCanvases");
  const [managing, setManaging] = useState(false);
  const id = useId();
  const { entries, activeId } = storyCanvasList(document);
  const visible = entries.filter((entry) => !entry.trashed);
  const trash = entries.filter((entry) => entry.trashed);
  const active = visible.find((entry) => entry.id === activeId);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [purging, setPurging] = useState<string | null>(null);
  const [error, setError] = useState("");
  const full = entries.length >= STORY_CANVAS_LIMIT;
  const act = (action: StoryCanvasAction) => {
    if (disabled) return;
    try {
      edit(action);
      setError(""); setRenaming(null); setPurging(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("studio.story.canvasError", "캔버스를 변경하지 못했습니다."));
    }
  };
  return <fieldset disabled={disabled} className="min-w-0">
    <legend className="sr-only">{t("studio.story.canvases", { count: visible.length }, "캔버스 {count}개")}</legend>
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <label htmlFor={id} className="min-w-0 basis-32 flex-1">
        <span className="sr-only">{t("studio.story.canvasSelect", "현재 캔버스")}</span>
        <StudioStorySelect id={id} value={activeId} onChange={(event) => act({ kind: "select", id: event.target.value })}>
          {visible.map((entry) => <option key={entry.id} value={entry.id}>
            {entry.name} · {t("studio.story.canvasCuts", { count: entry.content?.cuts.length ?? document.cuts.length }, "{count}컷")}
          </option>)}
        </StudioStorySelect>
      </label>
      <button type="button" className={buttonClass} aria-expanded={managing} aria-controls={`${id}-actions`}
        onClick={() => { setManaging(!managing); setPurging(null); }}>
        {bt("캔버스 관리", "Canvases")}
      </button>
    </div>
    <div id={`${id}-actions`} hidden={!managing} className="mt-2 rounded-lg border border-line p-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass} disabled={full} onClick={() => act({ kind: "new" })}>
          {t("studio.story.canvasNew", "새 캔버스")}
        </button>
        <button type="button" className={buttonClass} disabled={full} onClick={() => act({ kind: "duplicate" })}>
          {t("studio.story.canvasCopy", "캔버스 복제")}
        </button>
      </div>
      <details className="mt-1 text-xs">
        <summary className="min-h-11 cursor-pointer py-3 font-medium">
          {t("studio.story.canvasManage", { count: trash.length }, "이름 변경 · 휴지통 {count}개")}
        </summary>
        <div className="flex min-w-0 flex-wrap gap-1">
          <input aria-label={t("studio.story.canvasName", "캔버스 이름")} className={`${fieldClass} basis-36 flex-1`}
            value={renaming ?? active?.name ?? ""} maxLength={STORY_CANVAS_NAME_LIMIT} onChange={(event) => setRenaming(event.target.value)} />
          <button type="button" className={buttonClass} disabled={!renaming?.trim() || renaming.trim() === active?.name}
            onClick={() => act({ kind: "rename", name: renaming ?? "" })}>{t("studio.story.canvasRename", "이름 변경")}</button>
          <button type="button" className={buttonClass} disabled={visible.length < 2}
            onClick={() => act({ kind: "trash" })}>{t("studio.story.canvasTrash", "휴지통으로 이동")}</button>
        </div>
        {trash.length > 0 && <ul className="mt-2 space-y-1 border-t border-line pt-2">
          {trash.map((entry) => <li className="flex min-w-0 flex-wrap items-center gap-1" key={entry.id}>
            <span className="min-w-0 flex-1 basis-24 [overflow-wrap:anywhere]">{entry.name}</span>
            <button type="button" className={buttonClass} onClick={() => act({ kind: "restore", id: entry.id })}
              aria-label={t("studio.story.canvasRestoreLabel", { name: entry.name }, "{name} 복구")}>{t("studio.story.canvasRestore", "복구")}</button>
            {purging === entry.id ? <>
              <button type="button" className={buttonClass} onClick={() => setPurging(null)}>{t("studio.story.canvasKeep", "취소")}</button>
              <button type="button" className={buttonClass} onClick={() => act({ kind: "purge", id: entry.id })}>
                {t("studio.story.canvasConfirm", "본문과 기록 영구 삭제")}
              </button>
            </> : <button type="button" className={buttonClass} onClick={() => setPurging(entry.id)}
              aria-label={t("studio.story.canvasDeleteLabel", { name: entry.name }, "{name} 삭제")}>{t("studio.story.canvasDelete", "삭제")}</button>}
          </li>)}
        </ul>}
      </details>
    </div>
    {entries.length > 1 && <p className="text-xs text-fg-2">
      {t("studio.story.canvasScope", "선택한 캔버스만 서버에 저장·게시하거나 컷으로 전달합니다. 다른 캔버스와 휴지통은 이 기기와 백업에 보관합니다.")}
    </p>}
    {full && <p role="status" className="text-xs text-fg-2">{t("studio.story.canvasFull", "32개까지 보관할 수 있습니다. 백업 후 휴지통을 정리해 주세요.")}</p>}
    {error && <p role="alert" className="text-sm text-bad">{error}</p>}
  </fieldset>;
}
