import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioBg3dOutputScopePorts } from "./useStudioBg3dOutputScope";

export function StudioBg3dOutputScopePanel({ ports }: { readonly ports?: StudioBg3dOutputScopePorts }) {
  const copy = useBilingual("bg3d-output-object-scope");
  if (!ports) return null;
  const mode = ports.settings?.mode ?? "all";
  return <details className="mx-4 mb-2 rounded-xl border border-line bg-panel p-3 text-fg [word-break:keep-all]">
    <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">{copy("이미지·LT 출력 객체", "Objects in image and LT exports")}</summary>
    <fieldset disabled={ports.disabled} className="flex flex-wrap gap-2">
      <legend className="sr-only">{copy("출력 범위", "Export scope")}</legend>
      {(["all", "selected", "excluded"] as const).map((value) => <label key={value} className="flex min-h-11 items-center gap-2 text-xs">
        <input type="radio" name="bg3d-output-object-scope" value={value} checked={mode === value}
          disabled={value !== "all" && ports.selectedCount === 0} onChange={() => ports.change(value)} />
        {value === "all" ? copy("전체", "All") : value === "selected" ? copy("선택만", "Selected only") : copy("선택 제외", "Exclude selected")}
      </label>)}
    </fieldset>
    {ports.settings ? <>
      <p className="my-1 text-xs leading-5 text-fg-2">{copy(`${ports.settings.nodeIds.length}개 객체와 그 하위 계층을 기록했어요. 컷에도 이 범위가 저장돼요.`, `Recorded ${ports.settings.nodeIds.length} objects and their children. Shots save this scope.`)}</p>
      <button type="button" disabled={ports.disabled || ports.selectedCount === 0} className="min-h-11 rounded-lg border border-line px-3 text-xs disabled:opacity-50"
        onClick={() => ports.change(ports.settings?.mode ?? "all")}>{copy("현재 선택으로 갱신", "Use current selection")}</button>
    </> : null}
    {ports.missingCount > 0 ? <p role="alert" className="mt-2 text-xs leading-5 text-warn">{copy("기록한 객체 일부가 없어졌어요. 현재 선택으로 갱신하거나 전체를 선택해 주세요.", "Some recorded objects are missing. Update the selection or choose All.")}</p> : null}
    {ports.error ? <p role="alert" className="mt-2 text-xs leading-5 text-warn">{copy(ports.error, "The export scope could not be changed. Check the selection and try again.")}</p> : null}
  </details>;
}
