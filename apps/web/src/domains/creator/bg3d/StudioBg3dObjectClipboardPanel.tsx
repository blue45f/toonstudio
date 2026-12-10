import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioBg3dObjectClipboard } from "./useStudioBg3dObjectClipboard";

export function StudioBg3dObjectClipboardPanel({ clipboard }: { readonly clipboard?: StudioBg3dObjectClipboard }) {
  const copy = useBilingual("bg3d-object-clipboard");
  if (!clipboard) return null;
  const button = "min-h-11 min-w-11 rounded-lg border border-line px-3 text-xs font-medium disabled:opacity-50";
  return <details className="mx-4 mb-2 rounded-xl border border-line bg-panel p-3 text-fg [word-break:keep-all]">
    <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">{copy("오브젝트 복사·붙여넣기", "Copy and paste objects")}</summary>
    <p className="mb-2 text-xs leading-5 text-fg-2">{copy("같은 브라우저의 다른 프로젝트 창에도 계층과 재질을 함께 붙여넣어요.", "Paste objects with their hierarchy and materials into another project window in this browser.")}</p>
    <div className="flex flex-wrap gap-2" role="group" aria-label={copy("배경 클립보드", "Background clipboard")}>
      <button type="button" className={button} disabled={clipboard.disabled || !clipboard.selectedCount} onClick={clipboard.copy}>{copy("복사", "Copy")}</button>
      <button type="button" className={button} disabled={clipboard.disabled || !clipboard.selectedCount} onClick={clipboard.cut}>{copy("잘라내기", "Cut")}</button>
      <button type="button" className={button} disabled={clipboard.disabled} onClick={clipboard.paste}>{copy("붙여넣기", "Paste")}</button>
      <button type="button" className={button} disabled={clipboard.disabled || !clipboard.selectedCount} onClick={clipboard.duplicate}>{copy("복제 배치", "Place duplicate")}</button>
      {clipboard.preview || clipboard.busy ? <button type="button" className={button} onClick={clipboard.cancel}>{copy("배치 취소", "Cancel placement")}</button> : null}
    </div>
    <p className="mt-2 text-xs leading-5 text-fg-2">{copy("뷰포트에서 Ctrl/Cmd+C·X·V·D. 텍스트를 입력할 때는 일반 클립보드를 사용해요.", "Use Ctrl/Cmd+C, X, V or D in the viewport. Text fields keep their normal clipboard behavior.")}</p>
    {clipboard.busy ? <p role="status" className="mt-2 text-xs leading-5">{copy("모델 원본과 배치 상태를 확인하고 있어요.", "Checking model sources and placement state.")}</p> : null}
    {clipboard.message ? <p role="status" className="mt-2 text-xs leading-5">{copy(clipboard.message, "Object clipboard operation updated.")}</p> : null}
    {clipboard.error ? <p role="alert" className="mt-2 text-xs leading-5 text-warn">{copy(clipboard.error, "The object clipboard operation could not be completed. Check the source models and try again.")}</p> : null}
  </details>;
}
