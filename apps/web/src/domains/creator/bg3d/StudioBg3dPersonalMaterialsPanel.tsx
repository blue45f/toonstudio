import { useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_BG3D_CONTROL_BUTTON } from "./studio-bg3d-editor-ui";
import type { StudioBg3dPersonalMaterial } from "./studio-bg3d-material-library-schema";
import type { StudioBg3dPersonalMaterials } from "./useStudioBg3dPersonalMaterials";

const INPUT = "min-h-11 w-full min-w-0 rounded-lg border border-line bg-field px-2 text-xs text-fg";
const BUTTON = `${STUDIO_BG3D_CONTROL_BUTTON} min-h-11 min-w-11`;

function SavedMaterial({ entry, library }: { readonly entry: StudioBg3dPersonalMaterial; readonly library: StudioBg3dPersonalMaterials }) {
  const copy = useBilingual("bg3d-personal-materials"), id = useId();
  const [name, setName] = useState(entry.name);
  const validName = name.trim().length > 0 && name.trim().length <= 80;
  return <li className="min-w-0 rounded-lg border border-line p-2">
    <label htmlFor={id} className="block text-xs text-fg-2">{copy("저장 재질 이름", "Saved material name")}</label>
    <input id={id} className={`${INPUT} mt-1`} value={name} maxLength={80} disabled={library.busy} onChange={event => setName(event.target.value)} />
    <p className="mt-1 break-words text-xs text-fg-3">{copy(`원본: ${entry.source.attachment.name}`, `Source: ${entry.source.attachment.name}`)}</p>
    <div className="mt-2 grid grid-cols-2 gap-2">
      <button type="button" className={`${BUTTON} col-span-2`} disabled={!library.canApply}
        onClick={() => { void library.apply(entry.id); }}>{copy("선택 모델 전체에 적용", "Apply to all selected model surfaces")}</button>
      <button type="button" className={BUTTON} disabled={library.busy || !validName || name.trim() === entry.name}
        onClick={() => { void library.rename(entry.id, name); }}>{copy("이름 저장", "Save name")}</button>
      <button type="button" className={BUTTON} disabled={library.busy}
        onClick={() => { void library.remove(entry.id); }}>{copy("재질함에서 제거", "Remove from material library")}</button>
    </div>
  </li>;
}

export function StudioBg3dPersonalMaterialsPanel({ library }: { readonly library: StudioBg3dPersonalMaterials }) {
  const copy = useBilingual("bg3d-personal-materials"), id = useId();
  const [expanded, setExpanded] = useState(false), [name, setName] = useState("");
  const validName = name.trim().length > 0 && name.trim().length <= 80;
  return <section className="mt-4 min-w-0 border-t border-line pt-3 [word-break:keep-all]" aria-label={copy("개인 재질 보관함", "Personal material library")}>
    <button type="button" className={`${BUTTON} w-full`} aria-expanded={expanded} aria-controls={id}
      onClick={() => { const next = !expanded; setExpanded(next); if (next && !library.loaded) void library.refresh(); }}>
      {copy("개인 재질 보관함", "Personal material library")}
    </button>
    {expanded ? <div id={id} className="mt-3 space-y-3">
      <p className="text-xs leading-5 text-fg-2">{copy("이 브라우저의 같은 계정에서 다른 프로젝트에도 사용할 수 있어요. 재질이 참조하는 원본 모델과 이용 권리를 함께 보존하므로, 원본을 삭제하려면 먼저 이 재질함에서 제거해 주세요.", "Use these materials across projects with the same account in this browser. Source models and their usage rights stay in the model library. Remove their saved materials before deleting a source model.")}</p>
      <label className="block text-xs text-fg-2"><span>{copy("새 개인 재질 이름", "New personal material name")}</span>
        <input className={`${INPUT} mt-1`} value={name} maxLength={80} disabled={library.busy} onChange={event => setName(event.target.value)} />
      </label>
      <button type="button" className={`${BUTTON} w-full`} disabled={!library.canSave || !validName}
        onClick={() => { void library.save(name).then(saved => { if (saved) setName(""); }); }}>{copy("현재 표면 재질 저장", "Save current surface material")}</button>
      <button type="button" className={`${BUTTON} w-full`} disabled={library.busy} onClick={() => { void library.refresh(); }}>{copy("재질함 새로고침", "Refresh material library")}</button>
      {library.entries.length ? <ul className="space-y-2" aria-label={copy("저장한 개인 재질", "Saved personal materials")}>
        {library.entries.map(entry => <SavedMaterial key={`${entry.id}:${entry.updatedAt}`} entry={entry} library={library} />)}
      </ul> : library.loaded ? <p className="text-xs text-fg-3">{copy("아직 저장한 재질이 없어요. 모델 표면을 선택해 재질을 저장하세요.", "No saved materials yet. Select a model surface to save its material.")}</p> : null}
      {library.busy ? <div className="space-y-2"><p role="status" className="text-xs text-fg-2">{copy("재질과 원본을 확인하고 있어요…", "Checking materials and sources…")}</p>
        <button type="button" className={`${BUTTON} w-full`} onClick={library.cancel}>{copy("재질함 작업 취소", "Cancel material operation")}</button></div> : null}
      {library.notice ? <p role="status" className="text-xs leading-5 text-fg-2">{copy(library.notice, "Material library action completed. Source models and their usage rights have been preserved.")}</p> : null}
      {library.error ? <p role="alert" className="text-xs leading-5 text-danger">{copy(library.error, "The material operation could not be completed. Refresh the library and check the source model and current selection.")}</p> : null}
    </div> : null}
  </section>;
}
