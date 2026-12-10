import { useEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { createStudioBg3dBackplateSettings, parseStudioBg3dSolarSettings, type StudioBg3dBackplateSettings,
  type StudioBg3dSolarSettings } from "../contracts/studio-bg3d-scenery-settings";
import { importStudioBg3dBackplate } from "./studio-bg3d-backplate-storage";
import { applyStudioBg3dGeographicSun, computeStudioBg3dGeographicSun, DEFAULT_STUDIO_BG3D_SOLAR_SETTINGS } from "./studio-bg3d-geographic-sun";
import type { StudioBg3dBackgroundSettings, StudioBg3dLightingSettings, StudioBg3dSceneDocument } from "./studio-bg3d-scene-document-types";

const FIELD = "min-h-11 min-w-0 w-full rounded-lg border border-line bg-card px-3 text-sm text-fg disabled:opacity-50";
const BUTTON = "min-h-11 rounded-lg border border-line bg-card px-3 py-2 text-sm font-medium text-fg hover:bg-raised disabled:opacity-50";

function NumberField({ label, value, min, max, step = "any", disabled, onCommit }: {
  readonly label: string; readonly value: number; readonly min: number; readonly max: number;
  readonly step?: number | "any"; readonly disabled?: boolean; readonly onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const valid = draft.trim() !== "" && Number.isFinite(Number(draft)) && Number(draft) >= min && Number(draft) <= max;
  const commit = () => { if (valid) onCommit(Number(draft)); else setDraft(String(value)); };
  return <label className="grid min-w-0 gap-1 text-xs text-fg-2">{label}
    <input className={FIELD} type="number" value={draft} min={min} max={max} step={step} disabled={disabled}
      aria-invalid={!valid} onChange={(event) => setDraft(event.currentTarget.value)} onBlur={commit}
      onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} />
  </label>;
}

function SolarForm({ lighting, disabled, onApply }: { readonly lighting: StudioBg3dLightingSettings;
  readonly disabled: boolean; readonly onApply: (solar: StudioBg3dSolarSettings | null) => void }) {
  const bt = useBilingual("Bg3dScenery");
  const current = lighting.solar ?? DEFAULT_STUDIO_BG3D_SOLAR_SETTINGS;
  const [draft, setDraft] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const result = lighting.solar ? computeStudioBg3dGeographicSun(lighting.solar) : null;
  const apply = () => {
    try {
      const solar = parseStudioBg3dSolarSettings(draft);
      if (!solar) return;
      onApply(solar); setError(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : bt("날짜와 위치를 확인해 주세요.", "Check the date and location.")); }
  };
  return <details className="rounded-xl border border-line bg-raised/60 p-3">
    <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-fg">{bt("날짜·위치로 태양 설정", "Sun by date and location")}</summary>
    <p className="mb-3 text-xs leading-relaxed text-fg-2">{bt("시차에는 서머타임을 포함하세요. 북쪽 0°는 장면의 +Z이며, 밤에는 태양광이 꺼집니다.", "Include daylight saving in the UTC offset. North at 0° is scene +Z; sunlight turns off at night.")}</p>
    <div className="grid grid-cols-2 gap-2">
      <label className="grid min-w-0 gap-1 text-xs text-fg-2">{bt("날짜", "Date")}
        <input className={FIELD} type="date" min="1800-01-01" max="2100-12-31" value={draft.date} disabled={disabled}
          onChange={(event) => setDraft({ ...draft, date: event.currentTarget.value })} />
      </label>
      <label className="grid min-w-0 gap-1 text-xs text-fg-2">{bt("현지 시각", "Local time")}
        <input className={FIELD} type="time" step={1} value={draft.time} disabled={disabled}
          onChange={(event) => setDraft({ ...draft, time: event.currentTarget.value.length === 5 ? `${event.currentTarget.value}:00` : event.currentTarget.value })} />
      </label>
      <NumberField key={`offset:${draft.utcOffsetMinutes}`} label={bt("UTC 시차(시간)", "UTC offset (hours)")} value={draft.utcOffsetMinutes / 60} min={-14} max={14} disabled={disabled}
        onCommit={(value) => setDraft({ ...draft, utcOffsetMinutes: value * 60 })} />
      <NumberField key={`north:${draft.northRotationDegrees}`} label={bt("북쪽 회전(°)", "North rotation (°)")} value={draft.northRotationDegrees} min={-180} max={180} disabled={disabled}
        onCommit={(value) => setDraft({ ...draft, northRotationDegrees: value })} />
      <NumberField key={`latitude:${draft.latitudeDegrees}`} label={bt("위도(북위 +)", "Latitude (north +)")} value={draft.latitudeDegrees} min={-90} max={90} disabled={disabled}
        onCommit={(value) => setDraft({ ...draft, latitudeDegrees: value })} />
      <NumberField key={`longitude:${draft.longitudeDegrees}`} label={bt("경도(동경 +)", "Longitude (east +)")} value={draft.longitudeDegrees} min={-180} max={180} disabled={disabled}
        onCommit={(value) => setDraft({ ...draft, longitudeDegrees: value })} />
    </div>
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={disabled} onClick={apply}>{bt("태양 위치 적용", "Apply sun position")}</button>
      <button type="button" className={BUTTON} disabled={disabled || !lighting.solar} onClick={() => onApply(null)}>{bt("수동 조명으로 전환", "Switch to manual lighting")}</button>
    </div>
    {result ? <p role="status" className="mt-2 text-xs text-fg-2">{bt("태양 방위각", "Sun azimuth")} {result.azimuthDegrees.toFixed(1)}° · {bt("고도", "Elevation")} {result.apparentElevationDegrees.toFixed(1)}°</p> : null}
    {error ? <p role="alert" className="mt-2 text-xs text-fg">{error}</p> : null}
  </details>;
}

export function StudioBg3dSceneryPanel({ document: sceneDocument, disabled, hidden, onBackground, onLighting, onCommit }: {
  readonly document: StudioBg3dSceneDocument; readonly disabled: boolean; readonly hidden?: boolean;
  readonly onBackground: (patch: Partial<StudioBg3dBackgroundSettings>) => void;
  readonly onLighting: (patch: Partial<StudioBg3dLightingSettings>) => void; readonly onCommit: () => void;
}) {
  const bt = useBilingual("Bg3dScenery");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef({ sceneDocument, disabled, hidden }); live.current = { sceneDocument, disabled, hidden };
  useEffect(() => () => { pending.current?.abort(); pending.current = null; if (pendingTimer.current !== null) clearTimeout(pendingTimer.current); }, []);
  const backplate = sceneDocument.background.backplate;
  const locked = disabled || busy;
  const setBackplate = (value: StudioBg3dBackplateSettings | null) => { if (live.current.disabled || live.current.hidden) return; onBackground({ backplate: value }); onCommit(); };
  const patch = (value: Partial<StudioBg3dBackplateSettings>) => { if (backplate && !locked) setBackplate({ ...backplate, ...value }); };
  const upload = async (file: File) => {
    if (locked) return;
    const controller = new AbortController(); pending.current?.abort(); pending.current = controller;
    const source = live.current.sceneDocument;
    setBusy(true); setError(null);
    const timer = setTimeout(() => controller.abort(new DOMException("이미지 준비 시간이 초과됐어요.", "TimeoutError")), 30_000);
    pendingTimer.current = timer;
    try {
      const asset = await importStudioBg3dBackplate(file, controller.signal);
      controller.signal.throwIfAborted();
      if (pending.current !== controller || live.current.sceneDocument !== source || live.current.disabled || live.current.hidden) throw new Error(bt("이미지를 준비하는 동안 장면이 바뀌었어요. 다시 선택해 주세요.", "The scene changed while loading. Choose the image again."));
      setBackplate(createStudioBg3dBackplateSettings(asset));
    } catch (cause) {
      if (pending.current === controller) setError(cause instanceof Error ? cause.message : bt("배경 이미지를 가져오지 못했어요.", "Could not import the background image."));
    } finally { clearTimeout(timer); if (pendingTimer.current === timer) pendingTimer.current = null; if (pending.current === controller) { pending.current = null; setBusy(false); } }
  };
  if (hidden) return null;
  return <section aria-label={bt("장면 배경과 태양", "Scene background and sun")} data-testid="bg3d-scenery-panel" className="mb-3 min-w-0 space-y-3 [word-break:keep-all]">
    <details className="rounded-xl border border-line bg-raised/60 p-3">
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-fg">{bt("2D 배경 이미지", "2D background image")}</summary>
      <p className="mb-3 text-xs leading-relaxed text-fg-2">{bt("PNG·JPG·JPEG, 8MiB 이하. 이미지 비율을 유지하며 화면에 맞춥니다. 투명 부분은 장면 바탕색으로 채우고, 투명 출력에서는 배경을 제외합니다. 현재 WebGL에서 지원합니다.", "PNG, JPG or JPEG up to 8 MiB. Fits the image with its aspect ratio. Transparent pixels use the scene background color; transparent export omits the background. Currently supported in WebGL.")}</p>
      <label className="grid gap-1 text-xs text-fg-2">{bt("배경 이미지 파일", "Background image file")}
        <input type="file" accept=".png,.jpg,.jpeg,image/png,image/jpeg" className={`${FIELD} py-2`} disabled={locked}
          onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void upload(file); }} />
      </label>
      {busy ? <p role="status" className="mt-2 text-xs text-fg-2">{bt("이미지를 확인하고 저장하는 중…", "Validating and saving image…")}</p> : null}
      {backplate ? <div className="mt-3 space-y-2">
        <label className="flex min-h-11 items-center gap-2 text-sm text-fg"><input type="checkbox" checked={backplate.enabled} disabled={locked} onChange={(event) => patch({ enabled: event.currentTarget.checked })} />{bt("배경 이미지 표시", "Show background image")}</label>
        <div className="grid grid-cols-2 gap-2">
          <NumberField key={`scale:${backplate.scale}`} label={bt("크기(배)", "Scale")} value={backplate.scale} min={0.05} max={20} disabled={locked} onCommit={(scale) => patch({ scale })} />
          <NumberField key={`rotation:${backplate.rotationDegrees}`} label={bt("회전(°)", "Rotation (°)")} value={backplate.rotationDegrees} min={-180} max={180} disabled={locked} onCommit={(rotationDegrees) => patch({ rotationDegrees })} />
          <NumberField key={`x:${backplate.offsetX}`} label={bt("가로 이동(화면 비율)", "Horizontal offset (frame)")} value={backplate.offsetX} min={-5} max={5} disabled={locked} onCommit={(offsetX) => patch({ offsetX })} />
          <NumberField key={`y:${backplate.offsetY}`} label={bt("세로 이동(화면 비율)", "Vertical offset (frame)")} value={backplate.offsetY} min={-5} max={5} disabled={locked} onCommit={(offsetY) => patch({ offsetY })} />
          <label className="flex min-h-11 items-center gap-2 text-sm text-fg"><input type="checkbox" checked={backplate.flipX} disabled={locked} onChange={(event) => patch({ flipX: event.currentTarget.checked })} />{bt("가로 반전", "Flip horizontal")}</label>
          <label className="flex min-h-11 items-center gap-2 text-sm text-fg"><input type="checkbox" checked={backplate.flipY} disabled={locked} onChange={(event) => patch({ flipY: event.currentTarget.checked })} />{bt("세로 반전", "Flip vertical")}</label>
          <label className="grid gap-1 text-xs text-fg-2">{bt("배경 색 보정", "Background tint")}<input type="color" className={FIELD} value={backplate.tint} disabled={locked} onChange={(event) => { if (!locked) onBackground({ backplate: { ...backplate, tint: event.currentTarget.value } }); }} onBlur={onCommit} /></label>
          <NumberField key={`tint:${backplate.tintStrength}`} label={bt("색 보정 강도", "Tint strength")} value={backplate.tintStrength} min={0} max={1} disabled={locked} onCommit={(tintStrength) => patch({ tintStrength })} />
        </div>
        <button type="button" className={BUTTON} disabled={locked} onClick={() => setBackplate(null)}>{bt("배경 이미지 해제", "Remove background image")}</button>
      </div> : null}
      {error ? <p role="alert" className="mt-2 text-xs text-fg">{error}</p> : null}
    </details>
    <SolarForm key={JSON.stringify(sceneDocument.lighting.solar ?? null)} lighting={sceneDocument.lighting} disabled={locked} onApply={(solar) => {
      if (locked) return;
      onLighting(solar ? applyStudioBg3dGeographicSun(sceneDocument.lighting, solar) : { solar: null }); onCommit();
    }} />
  </section>;
}
