import { useStudioBg3dShotThumbnailText } from "./studio-bg3d-shot-thumbnail-i18n";
import { STUDIO_BG3D_SHOT_THUMBNAIL_MAX_COUNT } from "./studio-bg3d-shot-thumbnail-cache";
import type { StudioBg3dShotThumbnails } from "./useStudioBg3dShotThumbnails";
import type { StudioBg3dShotThumbnail as Thumbnail } from "./studio-bg3d-shot-thumbnail-cache";

const button = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40";

export function StudioBg3dShotThumbnailActions({ thumbnails, shotIds, disabled }: {
  readonly thumbnails: StudioBg3dShotThumbnails;
  readonly shotIds: readonly string[];
  readonly disabled: boolean;
}) {
  const t = useStudioBg3dShotThumbnailText(), { status, unavailable } = thumbnails;
  const overLimit = shotIds.length > STUDIO_BG3D_SHOT_THUMBNAIL_MAX_COUNT;
  return <section aria-label={t("title")} className="min-w-0 space-y-2 rounded-lg border border-line p-2.5">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={button} disabled={disabled || thumbnails.busy || status.running || Boolean(unavailable) || shotIds.length === 0 || overLimit}
        onClick={() => thumbnails.refresh(shotIds)}>{t("refresh")} ({shotIds.length})</button>
      {status.running ? <button type="button" className={button} onClick={thumbnails.cancel}>{t("cancel")}</button> : null}
    </div>
    <p className="text-xs leading-relaxed text-fg-2">{t("note")}</p>
    <p className="text-xs leading-relaxed text-fg-2">{t("cache")}</p>
    {unavailable ? <p className="text-xs text-fg-2">{t(unavailable)}</p> : null}
    {overLimit ? <p className="text-xs text-fg-2">{t("limit")}</p> : null}
    {status.progress ? <div role="progressbar" aria-label={t("progress")} aria-valuemin={0} aria-valuemax={status.progress.total} aria-valuenow={status.progress.completed}
      className="space-y-1 text-xs text-fg-2">
      <p className="truncate">{status.progress.name} · {status.progress.completed}/{status.progress.total}</p>
      <progress className="block h-2 w-full accent-accent" value={status.progress.completed} max={status.progress.total} aria-hidden="true" />
    </div> : null}
    {status.error ? <p role="alert" className="text-xs leading-relaxed text-fg">{status.error}</p>
      : !status.running && status.completed > 0 ? <p role="status" className="text-xs text-fg-2">{t("done")} · {status.completed}</p> : null}
  </section>;
}

export function StudioBg3dShotThumbnailImage({ thumbnail, name, onBroken }: {
  readonly thumbnail?: Thumbnail;
  readonly name: string;
  readonly onBroken: (url: string) => void;
}) {
  const t = useStudioBg3dShotThumbnailText();
  return <span className="mt-1 block min-w-0">
    {thumbnail ? <img key={thumbnail.url} src={thumbnail.url} width={thumbnail.width} height={thumbnail.height} alt={name + " · " + t("image")}
      onError={() => onBroken(thumbnail.url)} className="max-h-28 w-full rounded border border-line bg-raised object-contain" />
      : <span className="grid h-16 place-items-center rounded border border-dashed border-line bg-raised text-xs text-fg-2">{t("empty")}</span>}
    {thumbnail?.stale ? <span className="mt-1 block text-xs text-fg-2">{t("stale")}</span> : null}
  </span>;
}

export function StudioBg3dShotThumbnailRefresh({ thumbnails, shotId, name, disabled }: {
  readonly thumbnails: StudioBg3dShotThumbnails;
  readonly shotId: string;
  readonly name: string;
  readonly disabled: boolean;
}) {
  const t = useStudioBg3dShotThumbnailText();
  return <button type="button" className={button} aria-label={name + " · " + t("one")}
    disabled={disabled || thumbnails.busy || thumbnails.status.running || Boolean(thumbnails.unavailable)}
    onClick={() => thumbnails.refresh([shotId])}>{t("one")}</button>;
}
