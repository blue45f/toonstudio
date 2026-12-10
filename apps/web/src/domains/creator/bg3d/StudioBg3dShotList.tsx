import { StudioBg3dShotThumbnailActions, StudioBg3dShotThumbnailImage, StudioBg3dShotThumbnailRefresh } from "./StudioBg3dShotThumbnail";
import type { StudioBg3dShotThumbnails } from "./useStudioBg3dShotThumbnails";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useId, useState, type Dispatch, type SetStateAction } from "react";
import { Trash2 } from "lucide-react";
import { STUDIO_BG3D_CAPTURE_ASPECT_PRESETS } from "./studio-bg3d-capture-frame-geometry";
import { useStudioBg3dShotFramingText } from "./studio-bg3d-shot-framing-i18n";
import type { StudioBg3dShotAspectCommand, StudioBg3dShotAspectScope } from "./studio-bg3d-shot-aspect-authoring";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

const button = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40";
const ratioLabel = (ratio: number) => STUDIO_BG3D_CAPTURE_ASPECT_PRESETS.find(preset => preset.ratio === ratio)?.id.replace("-", ":") ?? `${Number(ratio.toFixed(3))}:1`;

export function StudioBg3dShotList({ document, excludedIds, onSetExcludedIds, onApply, onMove, onRemove, onEditAspect, thumbnails, disabled }: {
  readonly document: StudioBg3dSceneDocument;
  readonly excludedIds: ReadonlySet<string>;
  readonly onSetExcludedIds: Dispatch<SetStateAction<Set<string>>>;
  readonly onApply: (id: string) => void;
  readonly onMove: (id: string, index: number) => void;
  readonly onRemove: (id: string) => void;
  readonly onEditAspect?: StudioBg3dShotAspectCommand;
  readonly thumbnails?: StudioBg3dShotThumbnails;
  readonly disabled: boolean;
}) {
  const t = useStudioBg3dShotFramingText(), id = useId();
  const copy = useBilingual("Bg3dShotSize");
  const sizeSource = JSON.stringify([document.activeShotId, document.output.exportHeight, document.output.exportAspectRatio]);
  const [sizeDraft, setSizeDraft] = useState({ source: sizeSource, width: "", height: String(document.output.exportHeight) });
  const [keepShotRatios, setKeepShotRatios] = useState(false);
  const size = sizeDraft.source === sizeSource ? sizeDraft
    : { source: sizeSource, width: "", height: String(document.output.exportHeight) };
  const width = Number(size.width), height = Number(size.height);
  const customRatio = size.width ? width / height : null;
  const validSize = Number.isInteger(height) && height >= 256 && height <= 4096
    && (customRatio === null || (Number.isInteger(width) && width >= 64 && width <= 16384 && customRatio >= 0.25 && customRatio <= 4));
  const sourceRatio = document.output.exportAspectRatio ?? null;
  const [draft, setDraft] = useState({ source: sourceRatio, value: sourceRatio });
  const [notice, setNotice] = useState("");
  const ratio = draft.source === sourceRatio ? draft.value : sourceRatio;
  const shots = document.shots ?? [], selectedCount = shots.filter(shot => !excludedIds.has(shot.id)).length;
  const apply = (scope: StudioBg3dShotAspectScope) => {
    if (!validSize || !onEditAspect) return;
    const preserve = scope !== "current" && keepShotRatios;
    const result = customRatio !== null || height !== document.output.exportHeight || preserve
      ? onEditAspect(scope, customRatio ?? ratio, { height, keepShotRatios: preserve })
      : onEditAspect(scope, ratio);
    setNotice(result ? t("applied") : copy("지금은 컷에 적용할 수 없어요.", "Could not apply the shot settings."));
  };
  return <div className="mt-3 min-w-0 space-y-3 [word-break:keep-all]">
    {onEditAspect ? <fieldset disabled={disabled} className="min-w-0 space-y-2 rounded-lg border border-line p-2.5">
      <legend className="px-1 text-xs font-bold text-fg">{t("title")}</legend>
      <label htmlFor={id} className="block text-xs text-fg-2">{t("ratio")}</label>
      <select data-select-native id={id} className={`${button} w-full`} value={ratio === null ? "auto" : String(ratio)} onChange={event => {
        const value = event.target.value === "auto" ? null : Number(event.target.value);
        setDraft({ source: sourceRatio, value }); setSizeDraft({ ...size, width: "" }); setNotice("");
      }}>
        {STUDIO_BG3D_CAPTURE_ASPECT_PRESETS.map(preset => <option key={preset.id} value={preset.ratio === null ? "auto" : String(preset.ratio)}>
          {preset.ratio === null ? t("automatic") : ratioLabel(preset.ratio)}
        </option>)}
        {ratio !== null && !STUDIO_BG3D_CAPTURE_ASPECT_PRESETS.some(preset => preset.ratio === ratio)
          ? <option value={String(ratio)}>{ratioLabel(ratio)}</option> : null}
      </select>
      <div className="grid grid-cols-2 gap-2">
        <label className="min-w-0 text-xs text-fg-2">{copy("직접 입력할 너비 (px)", "Custom width (px)")}
          <input className={`${button} w-full`} type="number" inputMode="numeric" min={64} max={16384}
            value={size.width} placeholder={copy("비율 사용", "Use ratio")}
            onChange={event => { setSizeDraft({ ...size, width: event.target.value }); setNotice(""); }} />
        </label>
        <label className="min-w-0 text-xs text-fg-2">{copy("출력 높이 (px)", "Output height (px)")}
          <input className={`${button} w-full`} type="number" inputMode="numeric" min={256} max={4096}
            value={size.height} onChange={event => { setSizeDraft({ ...size, height: event.target.value }); setNotice(""); }} />
        </label>
      </div>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-fg-2">
        <input type="checkbox" checked={keepShotRatios} onChange={event => setKeepShotRatios(event.target.checked)} />
        {copy("선택·전체 적용 시 각 컷의 비율 유지", "Keep each ratio when applying to selected or all shots")}
      </label>
      <div className="grid grid-cols-3 gap-1">
        <button type="button" className={button} disabled={!validSize} onClick={() => apply("current")}>{t("current")}</button>
        <button type="button" className={button} disabled={!validSize || selectedCount === 0} onClick={() => apply("selected")}>{t("selected")} ({selectedCount})</button>
        <button type="button" className={button} disabled={!validSize || shots.length === 0} onClick={() => apply("all")}>{t("all")}</button>
      </div>
      <p className="text-xs leading-relaxed text-fg-2">{t("note")}</p>
      {notice ? <p role="status" className="text-xs text-fg-2">{notice}</p> : null}
    </fieldset> : null}
    {thumbnails ? <StudioBg3dShotThumbnailActions thumbnails={thumbnails} shotIds={shots.filter(shot => !excludedIds.has(shot.id)).map(shot => shot.id)} disabled={disabled} /> : null}
    {shots.length ? <ul aria-label={t("list")} className="max-h-64 space-y-2 overflow-y-auto overscroll-contain pr-1">
      {shots.map((shot, index) => {
        const active = document.activeShotId === shot.id, aspect = shot.output?.exportAspectRatio;
        return <li key={shot.id} className="grid grid-cols-[44px_minmax(0,1fr)] gap-1 rounded-lg border border-line p-1">
          <label className="grid min-h-11 min-w-11 cursor-pointer place-items-center">
            <input type="checkbox" aria-label={`${shot.name} ${t("select")}`} checked={!excludedIds.has(shot.id)} disabled={disabled}
              onChange={event => { const checked = event.target.checked; onSetExcludedIds(current => {
                const next = new Set(current); if (checked) next.delete(shot.id); else next.add(shot.id); return next;
              }); }} className="size-4 accent-accent" />
          </label>
          <button type="button" aria-current={active ? "true" : undefined} disabled={disabled} onClick={() => onApply(shot.id)}
            className={`${button} min-w-0 text-left ${active ? "border-accent bg-accent-soft" : ""}`}>
            <span className="block truncate font-semibold">{index + 1}. {shot.name}</span>{" "}
            <span className="block text-xs text-fg-2">{aspect === undefined ? t("inherit") : aspect === null ? t("automatic") : ratioLabel(aspect)}
              {active ? ` · ${t("active")}` : ""}</span>
            {thumbnails ? <StudioBg3dShotThumbnailImage thumbnail={thumbnails.images.find(image => image.shotId === shot.id)} name={shot.name} onBroken={url => thumbnails.remove(shot.id, url)} /> : null}
          </button>
          <div className="col-start-2 flex flex-wrap justify-end gap-1">
            {thumbnails ? <StudioBg3dShotThumbnailRefresh thumbnails={thumbnails} shotId={shot.id} name={shot.name} disabled={disabled} /> : null}
            <button type="button" className={button} aria-label={`${shot.name} ${t("up")}`} disabled={disabled || index === 0} onClick={() => onMove(shot.id, index - 1)}>↑</button>
            <button type="button" className={button} aria-label={`${shot.name} ${t("down")}`} disabled={disabled || index === shots.length - 1} onClick={() => onMove(shot.id, index + 1)}>↓</button>
            <button type="button" className={button} aria-label={`${shot.name} ${t("remove")}`} disabled={disabled} onClick={() => onRemove(shot.id)}><Trash2 size={14} aria-hidden /></button>
          </div>
        </li>;
      })}
    </ul> : <p className="rounded-lg border border-dashed border-line p-3 text-xs leading-relaxed text-fg-2">{t("empty")}</p>}
  </div>;
}
