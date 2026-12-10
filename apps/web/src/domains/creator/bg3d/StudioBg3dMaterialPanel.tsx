import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioBg3dMaterialFields } from "./StudioBg3dMaterialFields";
import { StudioBg3dPersonalMaterialsPanel } from "./StudioBg3dPersonalMaterialsPanel";
import { STUDIO_BG3D_CONTROL_BUTTON } from "./studio-bg3d-editor-ui";
import type { StudioBg3dMaterialEditor } from "./useStudioBg3dMaterialEditor";

export function StudioBg3dMaterialPanel({ editor, hidden = false }: {
  readonly editor: StudioBg3dMaterialEditor; readonly hidden?: boolean;
}) {
  const copy = useBilingual("bg3d-material-panel");
  const groups = new Map<string, typeof editor.rows>();
  for (const row of editor.rows) groups.set(row.nodeId, [...(groups.get(row.nodeId) ?? []), row]);
  const selected = editor.selected;
  return <section hidden={hidden} aria-label={copy("모델 재질", "Model materials")} className="min-w-0 border-t border-line pt-4 [word-break:keep-all]">
    <h3 className="mb-2 text-sm font-bold text-fg">{copy("모델 재질", "Model materials")}</h3>
    <p className="mb-3 text-xs leading-relaxed text-fg-3">{copy("물체나 그룹을 선택하면 실제 메시 표면의 재질을 볼 수 있어요. 같은 재질을 편집하면 공유하는 표면이 함께 바뀌어요.", "Select an object or group to list its actual mesh materials. Editing a shared material updates every surface that uses it.")}</p>
    <div className="mb-3 grid grid-cols-2 gap-2">
      <button type="button" className={`${STUDIO_BG3D_CONTROL_BUTTON} min-h-11`} disabled={editor.disabled}
        aria-pressed={editor.mode === "extract"} onClick={() => editor.setMode(editor.mode === "extract" ? "none" : "extract")}>{copy("재질 추출하기", "Extract material")}</button>
      <button type="button" className={`${STUDIO_BG3D_CONTROL_BUTTON} min-h-11`} disabled={editor.disabled || !editor.canPaint}
        aria-pressed={editor.mode === "paint"} onClick={() => editor.setMode(editor.mode === "paint" ? "none" : "paint")}>{copy("칠하기", "Paint material")}</button>
    </div>
    <button type="button" className={`${STUDIO_BG3D_CONTROL_BUTTON} mb-3 min-h-11 w-full`} disabled={editor.disabled || !editor.canPaint || !editor.rows.length}
      onClick={editor.paintSelection}>{copy("추출한 재질을 선택 모델 전체에 적용", "Apply extracted material to all selected model surfaces")}</button>
    {editor.mode !== "none" ? <p role="status" className="mb-3 text-xs text-fg-2">{editor.mode === "extract"
      ? copy("화면에서 재질을 가져올 모델 표면을 선택하세요.", "Click a model surface to extract its material.")
      : copy("화면에서 추출한 재질을 칠할 모델 표면을 선택하세요.", "Click a model surface to apply the extracted material.")}</p> : null}
    {editor.rows.length ? <label className="mb-3 flex flex-col gap-1 text-xs"><span>{copy("선택 물체의 재질 표면", "Material surfaces in selection")}</span>
      <select value={selected?.key ?? ""} disabled={editor.disabled} onChange={(event) => editor.select(event.target.value)}
        className="min-h-11 min-w-0 w-full rounded-lg border border-line bg-field px-2 text-xs">
        {[...groups].map(([id, rows]) => <optgroup key={id} label={rows[0]?.node.name ?? id}>{rows.map((row) =>
          <option key={row.key} value={row.key}>{`${row.slot.meshLabel} · ${row.slot.label} · ${row.slot.slotIndex + 1}${row.editable ? "" : copy(" (지원 준비 중)", " (unsupported)")}`}</option>)}</optgroup>)}
      </select>
    </label> : <p className="mb-3 text-xs text-fg-3">{copy("재질이 있는 모델이나 그룹을 선택해 주세요.", "Select a model or group with materials.")}</p>}
    {selected ? <>
      <p className="mb-2 text-xs text-fg-2">{copy(`공유: ${editor.sharedObjectCount}개 물체 · ${editor.sharedSurfaceCount}개 표면`, `Shared by ${editor.sharedObjectCount} objects and ${editor.sharedSurfaceCount} surfaces`)}</p>
      <div className="mb-3 grid grid-cols-2 gap-2">
        <button type="button" disabled={editor.disabled || !selected.editable} className={`${STUDIO_BG3D_CONTROL_BUTTON} min-h-11`} onClick={editor.extractSelected}>{copy("목록에서 추출", "Extract from list")}</button>
        <button type="button" disabled={editor.disabled || !selected.editable} className={`${STUDIO_BG3D_CONTROL_BUTTON} min-h-11`} onClick={editor.makeUnique}>{copy("선택 표면 고유화", "Make surface unique")}</button>
      </div>
      {selected.editable ? <StudioBg3dMaterialFields key={`${selected.key}:${editor.revision}`}
        row={selected} disabled={editor.disabled} onApply={editor.apply} />
        : <p className="text-xs text-fg-3">{copy("이 재질의 특수 셰이더 또는 외부 라이브러리 설정은 표면별 편집을 아직 지원하지 않아요.", "This material's custom shader or external library settings do not yet support per-surface editing.")}</p>}
      <p className="mt-2 text-xs text-fg-3">{copy("표면별 설정이 물체 전체의 재질 설정보다 우선해요. 고유화하면 선택한 표면만 따로 편집할 수 있어요.", "Per-surface settings take priority over object-wide material settings. Make a surface unique to edit it independently.")}</p>
    </> : null}
    {editor.busy ? <p role="status" className="mt-2 text-xs">{copy("재질 이미지를 확인하고 있어요…", "Checking the material image…")}</p> : null}
    {editor.receipt ? <p role="status" className="mt-2 text-xs text-fg-2">{copy(editor.receipt, "Material action completed. Changes can be undone.")}</p> : null}
    {editor.error ? <p role="alert" className="mt-2 text-xs text-danger">{copy(editor.error, "The material could not be changed. Check the source, locks and saved values, then try again.")}</p> : null}
    {editor.personalLibrary ? <StudioBg3dPersonalMaterialsPanel key={editor.personalLibrary.scopeKey} library={editor.personalLibrary} /> : null}
  </section>;
}
