import type { StudioBg3dSkpInteractionPorts } from "./useStudioBg3dSkpInteractions";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function StudioBg3dSkpInteractionPanel({ ports }: { readonly ports?: StudioBg3dSkpInteractionPorts }) {
  const copy = useBilingual("bg3d-skp-interactions");
  if (!ports) return null;
  return <details className="rounded-xl border border-line bg-panel p-3 text-fg [word-break:keep-all]">
    <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">{copy("구성요소 상태 조작", "Component interactions")}</summary>
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input type="checkbox" checked={ports.enabled} disabled={ports.busy} onChange={(event) => ports.setEnabled(event.target.checked)} />
      {copy("화면의 문·창문 등을 클릭해서 조작", "Click doors and windows in the viewport")}
    </label>
    {ports.rows.length === 0 ? <p className="text-xs leading-5 text-fg-2">{copy("클릭 동작이 있는 스케치업 모델을 선택하면 구성요소 목록이 나타나요.", "Select a SketchUp model with click actions to list its components.")}</p> :
      <ul className="space-y-2">{ports.rows.map((row) => <li key={`${row.instanceId}:${row.path}`} className="rounded-lg border border-line p-2">
        <p className="break-words text-sm">{row.label} <span className="text-xs text-fg-2">· {copy(`${row.clicks}회 조작`, `${row.clicks} interactions`)}</span></p>
        {row.unsupported ? <p className="mt-1 text-xs leading-5 text-warn">{copy(row.unsupported, "This component uses an unsupported click formula.")}</p> : <div className="mt-1 flex flex-wrap gap-2">
          <button type="button" className="min-h-11 rounded-lg border border-line px-3 text-xs disabled:opacity-50"
            disabled={ports.busy} onClick={() => ports.step(row.instanceId, row.path)}>{copy("다음 상태", "Next state")}</button>
          <button type="button" className="min-h-11 rounded-lg border border-line px-3 text-xs disabled:opacity-50"
            disabled={ports.busy || row.clicks === 0} onClick={() => ports.step(row.instanceId, row.path, true)}>{copy("원래 상태", "Reset")}</button>
        </div>}
      </li>)}</ul>}
    {ports.notice ? <p role="alert" className="mt-2 text-xs leading-5 text-warn">{copy(ports.notice, "The component could not be changed. Check the current scene and try again.")}</p> : null}
  </details>;
}
