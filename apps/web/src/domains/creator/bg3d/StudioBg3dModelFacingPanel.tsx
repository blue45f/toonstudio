import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioBg3dModelFacingEditor } from "./useStudioBg3dModelFacingEditor";

export function StudioBg3dModelFacingPanel({ editor, hidden }: { readonly editor: StudioBg3dModelFacingEditor; readonly hidden: boolean }) {
  const bt = useBilingual("StudioBg3dModelFacingPanel");
  return <section hidden={hidden} aria-label={bt("객체 표시 방향", "Object facing")} className="min-w-0 space-y-2 border-t border-line pt-4 [word-break:keep-all]">
    <label className="block text-sm font-bold text-fg">{bt("객체 표시 방향", "Object facing")}
      <select aria-label={bt("객체 표시 방향", "Object facing")} value={editor.value} disabled={editor.disabled}
        className="mt-2 min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-3 text-xs font-normal text-fg disabled:opacity-40"
        onChange={(event) => { const mode = event.target.value; if (mode === "fixed" || mode === "upright" || mode === "camera") editor.set(mode); }}>
        {editor.value === "mixed" ? <option value="mixed" disabled>{bt("서로 다른 방향", "Mixed orientations")}</option> : null}
        <option value="fixed">{bt("고정 방향", "Fixed orientation")}</option><option value="upright">{bt("세운 채 카메라 바라보기", "Face camera while upright")}</option><option value="camera">{bt("화면 방향 따라가기", "Align with camera plane")}</option>
      </select>
    </label>
    <p className="text-xs leading-5 text-fg-3">{bt(`선택한 객체 ${editor.count}개에 적용해요. GLB에는 저장 순간의 방향을 고정해 내보내요.`, `Applies to ${editor.count} selected objects. GLB exports freeze their orientation at the time of saving.`)}</p>
    {editor.error ? <p role="alert" className="text-xs leading-5 text-fg-2">{bt(editor.error, "The orientation could not be changed. Check the selection, edit locks and renderer.")}</p> : null}
    {editor.receipt ? <p role="status" className="text-xs leading-5 text-fg-2">{bt(editor.receipt, "Object orientation saved.")}</p> : null}
  </section>;
}
