import { useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { studioBg3dSectionNormalFromAngles, type StudioBg3dSectionPlane } from "../contracts/studio-bg3d-section-planes";
import type { StudioBg3dSectionPorts } from "./studio-bg3d-section-ports";

const FIELD = "min-h-11 min-w-0 w-full rounded-lg border border-line bg-panel px-2 text-sm text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
const BUTTON = "min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
function NumberField({ label, value, min, max, disabled, commit }: { readonly label: string; readonly value: number; readonly min: number; readonly max: number; readonly disabled: boolean; readonly commit: (value: number) => string | null }) {
  const [draft, setDraft] = useState(String(Number(value.toFixed(4))));
  return <label className="grid min-w-0 gap-1 text-xs text-fg-2"><span>{label}</span><input type="number" step="any" min={min} max={max} aria-label={label} className={FIELD} value={draft} disabled={disabled}
    onChange={(event) => setDraft(event.currentTarget.value)} onBlur={() => {
      const next = Number(draft);
      if (!disabled && draft.trim() && Number.isFinite(next) && next >= min && next <= max && next !== value) commit(next);
      setDraft(String(Number(value.toFixed(4))));
    }} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") setDraft(String(Number(value.toFixed(4)))); }} /></label>;
}
function TextField({ label, value, type = "text", disabled, commit }: { readonly label: string; readonly value: string; readonly type?: "text" | "color"; readonly disabled: boolean; readonly commit: (value: string) => string | null }) {
  const [draft, setDraft] = useState(value);
  return <label className="grid min-w-0 gap-1 text-xs text-fg-2"><span>{label}</span><input aria-label={label} type={type} className={FIELD} value={draft} maxLength={80} disabled={disabled}
    onChange={(event) => setDraft(event.currentTarget.value)} onBlur={() => { if (draft !== value && commit(draft)) setDraft(value); }}
    onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") setDraft(value); }} /></label>;
}
function PlaneEditor({ plane, ports, report }: { readonly plane: StudioBg3dSectionPlane; readonly ports: StudioBg3dSectionPorts; readonly report: (error: string | null) => void }) {
  const bt = useBilingual("bg3d-section-planes");
  const update = (patch: Partial<Omit<StudioBg3dSectionPlane, "id">>) => { const error = ports.update(plane.id, patch); report(error); return error; };
  const yaw = Math.atan2(plane.normal[0], plane.normal[2]) * 180 / Math.PI, pitch = Math.asin(Math.max(-1, Math.min(1, plane.normal[1]))) * 180 / Math.PI;
  const disabled = ports.disabled || Boolean(ports.pick);
  const label = (ko: string, en: string) => `${plane.name} · ${bt(ko, en)}`;
  return <details className="min-w-0 rounded-lg border border-line p-2" data-selected={ports.editor?.active && ports.editor.selectedId === plane.id || undefined}>
    <summary className="flex min-h-11 cursor-pointer items-center gap-2 break-words text-sm font-semibold text-fg">{plane.name}<span className="text-xs font-normal text-fg-2">{plane.enabled ? bt("켜짐", "On") : bt("꺼짐", "Off")}</span></summary>
    <div className="space-y-2">
      <TextField key={`name-${plane.name}`} label={label("이름", "Name")} value={plane.name} disabled={disabled} commit={(name) => update({ name })} />
      {(["enabled", "fill", "showPlane", "inFront"] as const).map((key) => {
        const text = key === "enabled" ? bt("절단 켜기", "Enable cut") : key === "fill" ? bt("단면 채우기", "Fill section") : key === "showPlane" ? bt("편집 평면 표시", "Show editing plane") : bt("편집 평면을 맨 앞에 표시", "Show editing plane in front");
        return <label key={key} className="flex min-h-11 items-center gap-2 text-xs text-fg"><input type="checkbox" checked={plane[key]} aria-label={`${plane.name} · ${text}`} disabled={disabled || (key === "enabled" && !plane.enabled && ports.planes.filter((item) => item.enabled).length >= 3)} onChange={(event) => update({ [key]: event.currentTarget.checked })} />{text}</label>;
      })}
      <div className="grid grid-cols-3 gap-2">
        {([0, 1, 2] as const).map((axis) => <NumberField key={`origin-${axis}-${plane.origin[axis]}`} label={label(`${["X", "Y", "Z"][axis]}(m)`, `${["X", "Y", "Z"][axis]} (m)`)} value={plane.origin[axis]} min={-10000} max={10000} disabled={disabled} commit={(value) => {
          const origin: [number, number, number] = [...plane.origin]; origin[axis] = value; return update({ origin });
        }} />)}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <NumberField key={`yaw-${yaw}`} label={label("수평 회전(°)", "Yaw (°)")} value={yaw} min={-180} max={180} disabled={disabled} commit={(value) => update({ normal: studioBg3dSectionNormalFromAngles(value, pitch) })} />
        <NumberField key={`pitch-${pitch}`} label={label("상하 회전(°)", "Pitch (°)")} value={pitch} min={-90} max={90} disabled={disabled} commit={(value) => update({ normal: studioBg3dSectionNormalFromAngles(yaw, value) })} />
        <NumberField key={`offset-${plane.origin.join(",")}`} label={label("법선 방향 이동(m)", "Move along normal (m)")} value={0} min={-10000} max={10000} disabled={disabled} commit={(value) => update({ origin: [plane.origin[0] + plane.normal[0] * value, plane.origin[1] + plane.normal[1] * value, plane.origin[2] + plane.normal[2] * value] })} />
        <TextField key={`color-${plane.color}`} label={label("채움 색", "Fill color")} value={plane.color} type="color" disabled={disabled} commit={(color) => update({ color })} />
      </div>
      <div className="flex flex-wrap gap-2">
        {ports.editor ? <button type="button" className={BUTTON} disabled={disabled || ports.pickDisabled} aria-pressed={ports.editor.active && ports.editor.selectedId === plane.id} onClick={() => report(ports.editor?.select(plane.id) ?? null)}>{bt("이 단면 조작", "Manipulate this plane")}</button> : null}
        <button type="button" className={BUTTON} disabled={disabled} onClick={() => report(ports.faceCamera(plane.id))}>{bt("정면으로 보기", "Face this plane")}</button>
        <button type="button" className={BUTTON} disabled={disabled} onClick={() => update({ normal: [-plane.normal[0], -plane.normal[1], -plane.normal[2]] })}>{bt("남길 방향 반전", "Flip kept side")}</button>
        <button type="button" className={BUTTON} disabled={disabled} onClick={() => report(ports.remove(plane.id))}>{bt("단면 삭제", "Delete section")}</button>
      </div>
    </div>
  </details>;
}

export function StudioBg3dSectionPanel({ ports }: { readonly ports?: StudioBg3dSectionPorts }) {
  const bt = useBilingual("bg3d-section-planes"), id = useId(), [error, setError] = useState<string | null>(null);
  const full = !ports || ports.disabled || ports.planes.length >= 24 || ports.planes.filter((plane) => plane.enabled).length >= 3 || Boolean(ports.pick);
  return <section className="mt-5 min-w-0 space-y-3 border-t border-line pt-4 [word-break:keep-all]" aria-labelledby={id} data-testid="bg3d-section-panel">
    <h3 id={id} className="text-sm font-bold text-fg">{bt("단면 컷", "Section cuts")}</h3>
    <p className="text-xs leading-relaxed text-fg-2">{bt("24개를 저장하고 3개를 동시에 적용할 수 있어요. 단면·채움은 컷, 실행 취소, 저장과 출력에 반영됩니다. 편집용 평면 표시는 출력에서 빠져요.", "Store 24 planes and apply 3 at once. Cuts and fills follow shots, undo, saving and output. Editing plane overlays are excluded from output.")}</p>
    {ports?.editor ? <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} disabled={ports.pickDisabled} aria-pressed={ports.editor.active} onClick={() => setError(ports.editor?.setActive(!ports.editor.active) ?? null)}>{bt("단면 조작 (X)", "Section controls (X)")}</button>
        {ports.editor.active ? (["translate", "rotate"] as const).map((mode) => <button key={mode} type="button" className={BUTTON} disabled={ports.disabled || Boolean(ports.pick)} aria-pressed={ports.editor?.mode === mode} onClick={() => ports.editor?.setMode(mode)}>{mode === "translate" ? bt("이동 (T)", "Move (T)") : bt("회전 (R)", "Rotate (R)")}</button>) : null}
      </div>
      {ports.editor.active ? <p className="text-xs leading-relaxed text-fg-2">{bt("단면을 선택하고 화면의 손잡이를 드래그하세요. 드래그를 놓으면 한 번에 저장되고 Esc는 현재 조작을 취소합니다. X로 단면 조작을 마쳐요.", "Select a plane and drag its viewport handles. Release to commit one edit; Esc cancels the current manipulation. Press X to leave section controls.")}</p> : null}
    </div> : null}
    <div className="grid grid-cols-3 gap-2">
      {(["x", "y", "z"] as const).map((axis) => <button key={axis} type="button" className={BUTTON} disabled={full} onClick={() => setError(ports?.addAxis(axis) ?? null)}>{`${axis.toUpperCase()} ${bt("단면 추가", "section")}`}</button>)}
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={full || ports?.pickDisabled} onClick={() => setError(ports?.beginPick("face") ?? null)}>{bt("면에서 만들기", "Create from face")}</button>
      <button type="button" className={BUTTON} disabled={full || ports?.pickDisabled} onClick={() => setError(ports?.beginPick("three-points") ?? null)}>{bt("세 점으로 만들기", "Create from three points")}</button>
    </div>
    {ports?.pick ? <div role="status" className="space-y-2 rounded-lg border border-line bg-raised p-2 text-xs text-fg">
      <p>{ports.pick.mode === "face" ? bt("장면의 보이는 면을 클릭하세요. Esc로 취소할 수 있어요.", "Click a visible scene face. Press Esc to cancel.") : `${bt("세 점 선택", "Pick three points")} (${ports.pick.count}/3). ${bt("모델 표면이나 바닥을 클릭하세요. 세 번째 점에서 한 번에 저장돼요.", "Click a model surface or the floor. The third point commits one edit.")}`}</p>
      <button type="button" className={BUTTON} onClick={ports.cancelPick}>{bt("선택 취소", "Cancel picking")}</button>
    </div> : null}
    {!ports ? <p role="status" className="text-xs text-fg-2">{bt("단면 편집기를 준비 중이에요.", "Preparing section controls.")}</p> : <>
      <p className="text-xs text-fg-2">{`${bt("저장", "Stored")} ${ports.planes.length}/24 · ${bt("활성", "Active")} ${ports.planes.filter((plane) => plane.enabled).length}/3 · ${bt("채움 삼각형", "Fill triangles")} ${ports.status.triangles}`}</p>
      {ports.planes.map((plane) => <PlaneEditor key={plane.id} plane={plane} ports={ports} report={setError} />)}
      {ports.status.message ? <p role={ports.status.error ? "alert" : "status"} className="text-xs leading-relaxed text-fg">{ports.status.message}</p> : null}
    </>}
    <p className="text-xs leading-relaxed text-fg-2">{bt("채움은 장면 전체 10만 삼각형·1만 2천 교차선까지 계산합니다. 열린 메시·모호한 경계·반투명 표면은 채우지 않아요. WebGPU·XR에서는 단면을 꺼 주세요.", "Fills support 100,000 scene triangles and 12,000 intersections. Open, ambiguous or translucent surfaces are not filled. Turn sections off for WebGPU or XR.")}</p>
    {error ? <p role="alert" className="text-xs text-fg">{error}</p> : null}
  </section>;
}
