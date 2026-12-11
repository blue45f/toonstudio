import { Check, Compass, Sun } from "lucide-react";
import { useId, type KeyboardEvent, type PointerEvent } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { Studio3DAtmosphereEngine } from "../scene-3d/studio-3d-atmosphere-weather";
import { resolveStudioBg3dAtmospherePreset } from "./studio-bg3d-atmosphere-command";
import type { StudioBg3dAtmospherePorts } from "./studio-bg3d-atmosphere-ports";
import { projectStudioBg3dAtmosphereSun, readStudioBg3dAtmosphereCompass,
  STUDIO_BG3D_ATMOSPHERE_COMPASS_SIZE as COMPASS_SIZE, STUDIO_BG3D_ATMOSPHERE_COMPASS_CENTER as COMPASS_CENTER,
  STUDIO_BG3D_ATMOSPHERE_COMPASS_RADIUS as COMPASS_RADIUS } from "./studio-bg3d-atmosphere-compass";
import { useStudioBg3dAtmosphereInput } from "./useStudioBg3dAtmosphereInput";

export interface StudioBg3dAtmospherePanelProps {
  readonly ports?: StudioBg3dAtmospherePorts;
  readonly disabled?: boolean;
}

const RANGE_KEYS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);
const QUICK_SUN_DIRECTIONS = [
  { id: "morning", labelKo: "아침 동", labelEn: "East", azimuthDeg: 90, elevationDeg: 24 },
  { id: "noon", labelKo: "정오 남", labelEn: "South", azimuthDeg: 180, elevationDeg: 62 },
  { id: "sunset", labelKo: "노을 서", labelEn: "West", azimuthDeg: 270, elevationDeg: 14 },
  { id: "backlight", labelKo: "역광 북", labelEn: "North", azimuthDeg: 0, elevationDeg: 18 },
] as const;

/** 실제 정본 포트가 준비됐을 때만 조명·거리 안개를 변경한다. 임시 입력을 성공 상태로 표시하지 않는다. */
export function StudioBg3dAtmospherePanel({ ports, disabled = false }: StudioBg3dAtmospherePanelProps) {
  const bt = useBilingual("StudioBg3dAtmospherePanel");
  const idPrefix = useId();
  const input = useStudioBg3dAtmosphereInput(ports, disabled);
  const document = ports?.document;
  const selectedId = document ? resolveStudioBg3dAtmospherePreset(document) : null;
  const selectedPreset = Studio3DAtmosphereEngine.getAllPresets().find(({ id }) => id === selectedId);
  const { azimuthDeg: azimuth, elevationDeg: elevation } = input.sun;
  const describeReason = (reason: string) => {
    if (reason === "invalid-document") return bt("현재 장면을 온전히 읽을 수 없어 기상 설정을 변경할 수 없어요.", "The current scene could not be read completely, so atmosphere changes are unavailable.");
    if (reason === "busy") return bt("진행 중인 편집·복원·출력을 마친 뒤 기상 설정을 변경하세요.", "Finish the current edit, restore or capture before changing the atmosphere.");
    if (reason === "camera-preview") return bt("카메라 조작을 마치고 돌리 줌을 종료한 뒤 변경하세요.", "Finish the camera gesture and exit Dolly Zoom before changing the atmosphere.");
    if (reason === "scene-changed") return bt("장면이나 편집 세션이 바뀌어 이전 입력을 적용하지 않았어요.", "The scene or editing session changed, so the earlier input was discarded.");
    if (reason === "invalid-command") return bt("이 설정값을 장면에 안전하게 저장할 수 없어요.", "These settings cannot be saved safely to the scene.");
    if (reason === "commit-rejected") return bt("현재 장면에 변경을 반영하지 못했어요. 장면을 확인한 뒤 다시 시도하세요.", "The change could not be applied to the current scene. Check the scene and try again.");
    return bt("현재 장면을 편집할 수 있을 때 기상 설정을 사용할 수 있어요.", "Atmosphere controls become available when the current scene is ready to edit.");
  };
  const reason = disabled ? "busy" : ports?.blockedReason ?? (!ports?.available ? "unavailable" : null);
  const descriptionId = `${idPrefix}-description`;
  const reasonId = `${idPrefix}-reason`;
  const elevationId = `${idPrefix}-elevation`;
  const azimuthId = `${idPrefix}-azimuth`;
  const titleId = `${idPrefix}-title`;
  const sunPoint = projectStudioBg3dAtmosphereSun(input.sun);
  const handleCompassPointer = (event: PointerEvent<SVGSVGElement>) => {
    if (input.locked || event.isPrimary === false || (event.type === "pointermove" && !input.drafting)) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    if (event.type === "pointerdown") {
      if (event.button !== 0 || !input.begin(event.pointerId)) return;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const sun = readStudioBg3dAtmosphereCompass({ x: (event.clientX - rect.left) * COMPASS_SIZE / rect.width,
      y: (event.clientY - rect.top) * COMPASS_SIZE / rect.height }, azimuth);
    if (sun) input.update(sun, event.pointerId);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (RANGE_KEYS.has(event.key) && !input.begin()) event.preventDefault();
  };
  const onKeyUp = (event: KeyboardEvent<HTMLInputElement>) => { if (RANGE_KEYS.has(event.key)) input.finish(); };
  const rangeEvents = {
    onPointerDown: (event: PointerEvent<HTMLInputElement>) => {
      if (event.button !== 0 || event.isPrimary === false || !input.begin(event.pointerId)) { event.preventDefault(); return; }
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerUp: (event: PointerEvent<HTMLInputElement>) => input.finish(event.pointerId),
    onPointerCancel: (event: PointerEvent<HTMLInputElement>) => input.cancelPointer(event.pointerId),
    onLostPointerCapture: (event: PointerEvent<HTMLInputElement>) => input.cancelPointer(event.pointerId),
    onBlur: input.cancel, onKeyDown, onKeyUp,
  };

  return (
    <div className="flex min-w-0 flex-col gap-3 p-3 text-xs text-fg [word-break:keep-all]"
      data-testid="bg3d-atmosphere-panel" role="region" aria-labelledby={titleId}>
      <div>
        <span id={titleId} className="mb-1 block text-xs font-semibold text-fg">
          {bt("하늘·기상 조명 (12종)", "Sky and weather lighting (12 presets)")}
        </span>
        <p id={descriptionId} className="mb-2 text-xs leading-relaxed text-fg-2">
          {bt("조명·배경색·거리 안개·노출을 현재 장면과 컷에 저장해요. 비·눈·구름·오로라·높이 안개는 적용하지 않아요.",
            "Save lighting, background color, distance fog and exposure to this scene and shot. Rain, snow, clouds, aurora and height fog are not applied.")}
        </p>
        {reason ? <p id={reasonId} role="status" className="mb-2 text-xs leading-relaxed text-fg-2">{describeReason(reason)}</p> : null}
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3" role="group"
          aria-label={bt("3D 조명과 거리 안개 프리셋", "3D lighting and distance fog presets")}>
          {Studio3DAtmosphereEngine.getAllPresets().map((preset) => (
            <button key={preset.id} type="button" disabled={input.locked}
              onClick={() => input.apply({ kind: "preset", id: preset.id })}
              title={bt(`${preset.name}의 조명·배경색·거리 안개 적용`, `Apply lighting, background color and distance fog from ${preset.name}`)}
              aria-describedby={`${descriptionId}${reason ? ` ${reasonId}` : ""}`}
              aria-pressed={selectedId === preset.id} data-testid={`bg3d-atmosphere-preset-${preset.id}`}
              className={`flex min-h-11 min-w-11 flex-col items-stretch gap-1.5 rounded-[var(--atelier-radius-inner,10px)] border p-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 ${selectedId === preset.id
                ? "border-accent bg-accent-soft text-fg shadow-[var(--atelier-active-bevel)]"
                : "border-line bg-card text-fg shadow-[var(--atelier-specular-top)] hover:border-line-strong hover:bg-raised"}`}>
              <span className="h-8 w-full rounded-md border border-line/60" aria-hidden
                style={{ background: `linear-gradient(180deg, ${preset.lighting.ambientSkyColorHex} 0%, ${preset.lighting.sunColorHex} 48%, ${preset.fog.colorHex} 100%)` }} />
              <span className="flex min-w-0 items-start justify-between gap-1.5">
                <span className="flex min-w-0 items-start gap-1.5 text-xs font-semibold">
                  <Sun className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                  <span>{preset.name}</span>
                </span>
                {selectedId === preset.id ? <Check className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden /> : null}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-2 rounded-[var(--atelier-radius-inner,10px)] border border-line bg-card p-2.5 shadow-[var(--atelier-specular-top)]"
        data-testid="bg3d-atmosphere-scene-readout">
        <span className="text-xs font-semibold text-fg-2">
          {selectedPreset?.name ?? bt("현재 장면 설정", "Current scene settings")}
        </span>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-fg-2">
          <span>{bt("태양광", "Sunlight")}: <span className="font-mono">{document?.lighting.key.color ?? "—"}</span></span>
          <span>{bt("안개색", "Fog color")}: <span className="font-mono">{document?.background.fogColor ?? "—"}</span></span>
          <span>{bt("거리 안개", "Distance fog")}: {document?.background.fogEnabled
            ? `${document.background.fogNear ?? 10}–${document.background.fogFar ?? 50}` : bt("꺼짐", "Off")}</span>
          <span>{bt("노출", "Exposure")}: {document?.render.exposure ?? "—"}</span>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-2.5 rounded-[var(--atelier-radius-inner,10px)] border border-line bg-card p-2.5 shadow-[var(--atelier-specular-top)]">
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs font-semibold text-fg-2">
          <span className="inline-flex items-center gap-1.5"><Compass className="h-3.5 w-3.5" aria-hidden />
            {bt("태양 고도·방위각", "Sun elevation and azimuth")}</span>
          <span className="font-mono text-xs tabular-nums">{azimuth.toFixed(1)}° / {elevation.toFixed(1)}°</span>
        </div>
        <p className="text-xs leading-relaxed text-fg-2">
          {bt("태양 값을 조절한 뒤 놓으면 한 번 적용해요. Esc 또는 초점 이동으로 취소해요.", "Release to apply the sun adjustment once. Press Esc or move focus to cancel.")}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <svg width={COMPASS_SIZE} height={COMPASS_SIZE} viewBox={`0 0 ${COMPASS_SIZE} ${COMPASS_SIZE}`}
            role="img" aria-label={bt(`태양 방위 컴퍼스: 방위각 ${azimuth.toFixed(1)}도, 고도 ${elevation.toFixed(1)}도`,
              `Sun compass: azimuth ${azimuth.toFixed(1)} degrees, elevation ${elevation.toFixed(1)} degrees`)}
            aria-describedby={reason ? reasonId : descriptionId} data-testid="bg3d-atmosphere-sun-compass"
            onPointerDown={handleCompassPointer} onPointerMove={handleCompassPointer}
            onPointerUp={(event) => input.finish(event.pointerId)}
            onPointerCancel={(event) => input.cancelPointer(event.pointerId)} onLostPointerCapture={(event) => input.cancelPointer(event.pointerId)}
            className={`shrink-0 touch-none select-none ${input.locked ? "cursor-not-allowed opacity-45" : "cursor-crosshair"}`}>
            <circle cx={COMPASS_CENTER} cy={COMPASS_CENTER} r={COMPASS_RADIUS} className="fill-panel stroke-line-strong" strokeWidth={1.2} />
            <circle cx={COMPASS_CENTER} cy={COMPASS_CENTER} r={COMPASS_RADIUS / 2} className="fill-none stroke-line" strokeDasharray="3 3" />
            <line x1={COMPASS_CENTER} y1={COMPASS_CENTER - COMPASS_RADIUS} x2={COMPASS_CENTER} y2={COMPASS_CENTER + COMPASS_RADIUS} className="stroke-line" />
            <line x1={COMPASS_CENTER - COMPASS_RADIUS} y1={COMPASS_CENTER} x2={COMPASS_CENTER + COMPASS_RADIUS} y2={COMPASS_CENTER} className="stroke-line" />
            <line x1={COMPASS_CENTER} y1={COMPASS_CENTER} x2={sunPoint.x} y2={sunPoint.y} className="stroke-accent" strokeWidth={1.6} />
            <circle cx={sunPoint.x} cy={sunPoint.y} r={5.5} className="fill-accent stroke-panel" strokeWidth={1.5}
              data-testid="bg3d-atmosphere-sun-knob" />
            <text x={COMPASS_CENTER} y={11} textAnchor="middle" className="fill-fg-2 text-xs font-semibold">N</text>
            <text x={COMPASS_SIZE - 8} y={COMPASS_CENTER + 4} textAnchor="middle" className="fill-fg-2 text-xs font-semibold">E</text>
            <text x={COMPASS_CENTER} y={COMPASS_SIZE - 3} textAnchor="middle" className="fill-fg-2 text-xs font-semibold">S</text>
            <text x={8} y={COMPASS_CENTER + 4} textAnchor="middle" className="fill-fg-2 text-xs font-semibold">W</text>
          </svg>
          <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5">
            {QUICK_SUN_DIRECTIONS.map((direction) => (
              <button key={direction.id} type="button" disabled={input.locked}
                aria-describedby={reason ? reasonId : descriptionId}
                onClick={() => input.apply({ kind: "sun", azimuthDeg: direction.azimuthDeg, elevationDeg: direction.elevationDeg })}
                className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-2 text-xs font-medium text-fg-2 transition-colors hover:border-accent hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-45">
                {bt(direction.labelKo, direction.labelEn)}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={elevationId} className="text-xs text-fg-2">{bt("태양 고도 (Elevation)", "Sun elevation")}</label>
          <input id={elevationId} type="range" min={-90} max={90} step={1} value={Number(elevation.toFixed(6))} disabled={input.locked}
            aria-describedby={reason ? reasonId : descriptionId} {...rangeEvents}
            onChange={(event) => input.updateRange({ elevationDeg: Number(event.target.value) })}
            className="h-11 min-h-11 w-full min-w-11 accent-accent" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={azimuthId} className="text-xs text-fg-2">{bt("태양 방위각 (Azimuth)", "Sun azimuth")}</label>
          <input id={azimuthId} type="range" min={0} max={360} step={5} value={Number(azimuth.toFixed(6))} disabled={input.locked}
            aria-describedby={reason ? reasonId : descriptionId} {...rangeEvents}
            onChange={(event) => input.updateRange({ azimuthDeg: Number(event.target.value) })}
            className="h-11 min-h-11 w-full min-w-11 accent-accent" />
        </div>
      </div>
      {input.result?.ok === false ? <p role="alert" className="text-xs leading-relaxed text-fg">{describeReason(input.result.reason)}</p> : null}
      {input.result?.ok === true ? <p role="status" className="text-xs leading-relaxed text-fg-2">
        {input.result.changed ? bt("기상 조명을 현재 장면과 컷에 반영했어요.", "Atmosphere lighting was saved to this scene and shot.")
          : bt("현재 장면과 같은 설정이에요.", "These settings already match the current scene.")}
      </p> : null}
    </div>
  );
}
