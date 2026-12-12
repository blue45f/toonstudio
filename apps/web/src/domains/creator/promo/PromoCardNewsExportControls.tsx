import "../localization/creator-media-i18n";
import { useCallback, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { getAuthSessionRevision, listeners as authListeners } from "@/domains/auth/public/session/auth-session-state";
import { useT } from "@/shared/lib/i18n";
import { CreatorMediaLocaleBoundary } from "../localization/CreatorMediaLocaleBoundary";
import type { PromoCardNewsPack } from "./promo-card-news-bridge";
import { exportPromoCardNewsZip, PromoCardNewsExportError, renderPromoCardNewsPng } from "./promo-card-news-export";
import { downloadPromoBlob } from "./promo-media";

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
function subscribeAuth(listener: () => void): () => void {
  authListeners.add(listener); return () => { authListeners.delete(listener); };
}

export function PromoCardNewsExportControls(props: { readonly pack: PromoCardNewsPack; readonly disabled?: boolean }) {
  const revision = useSyncExternalStore(subscribeAuth, getAuthSessionRevision, () => 0);
  return <CreatorMediaLocaleBoundary><CardNewsExportSession key={revision} {...props} authRevision={revision} /></CreatorMediaLocaleBoundary>;
}

function CardNewsExportSession({ pack, disabled = false, authRevision }: {
  readonly pack: PromoCardNewsPack; readonly disabled?: boolean; readonly authRevision: number;
}) {
  const t = useT(); const id = useId();
  const [slide, setSlide] = useState(1); const [busy, setBusy] = useState(false); const [progress, setProgress] = useState(0);
  const [total, setTotal] = useState(4);
  const [statusKey, setStatusKey] = useState(""); const [errorKey, setErrorKey] = useState("");
  const [preview, setPreview] = useState<{ readonly url: string; readonly truncated: boolean } | null>(null);
  const alive = useRef(false); const epoch = useRef(0); const operation = useRef<AbortController | null>(null);
  const currentInput = useRef({ pack, disabled }); const previewUrl = useRef<string | null>(null);
  const clearPreview = useCallback(() => { if (previewUrl.current) URL.revokeObjectURL(previewUrl.current); previewUrl.current = null; }, []);
  useLayoutEffect(() => {
    alive.current = true;
    return () => { alive.current = false; epoch.current += 1; operation.current?.abort(); clearPreview(); };
  }, [clearPreview]);
  useLayoutEffect(() => {
    currentInput.current = { pack, disabled }; epoch.current += 1; operation.current?.abort(); operation.current = null;
    clearPreview(); setPreview(null); setBusy(false); setProgress(0); setErrorKey(""); setStatusKey("");
  }, [pack, disabled, clearPreview]);

  const run = async (kind: "png" | "zip") => {
    if (disabled || operation.current) return;
    const controller = new AbortController(); operation.current = controller; const started = ++epoch.current;
    const current = () => alive.current && epoch.current === started && operation.current === controller && !controller.signal.aborted
      && getAuthSessionRevision() === authRevision && currentInput.current.pack === pack && !currentInput.current.disabled;
    if (!current()) { operation.current = null; return; }
    setBusy(true); setTotal(kind === "png" ? 1 : 4); setProgress(0); setErrorKey(""); setStatusKey("");
    try {
      if (kind === "png") {
        const output = await renderPromoCardNewsPng(pack, slide, controller.signal);
        if (!current()) return;
        const url = URL.createObjectURL(output.blob);
        clearPreview(); previewUrl.current = url; setPreview({ url, truncated: output.textTruncated });
        downloadPromoBlob(output.blob, output.filename); setStatusKey("creatorMedia.cardNews.pngSaved");
      } else {
        const output = await exportPromoCardNewsZip(pack, controller.signal, (completed) => { if (current()) setProgress(completed); });
        if (!current()) return;
        downloadPromoBlob(output.blob, output.filename);
        setStatusKey(output.cards.some((card) => card.textTruncated) ? "creatorMedia.cardNews.zipSavedTruncated" : "creatorMedia.cardNews.zipSaved");
      }
    } catch (error) {
      if (current()) setErrorKey(error instanceof PromoCardNewsExportError ? error.message : "creatorMedia.cardNews.failed");
    } finally {
      if (current()) { operation.current = null; setBusy(false); }
    }
  };
  return <section data-testid="promo-card-news-export" aria-labelledby={`${id}-heading`}
    className="mt-4 min-w-0 space-y-3 rounded-xl border border-line bg-panel p-3 text-fg [word-break:keep-all]">
    <h3 id={`${id}-heading`} className="text-base font-bold">{t("creatorMedia.cardNews.title")}</h3>
    <p className="text-sm leading-6 text-fg-2">{t("creatorMedia.cardNews.description")}</p>
    <label className="block min-w-0 space-y-1 text-sm"><span>{t("creatorMedia.cardNews.card")}</span>
      <select value={slide} disabled={disabled || busy} className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-3 py-2 text-fg"
        onChange={(event) => setSlide(Number(event.target.value))}>
        {pack.slides.map((item) => <option key={item.slideNumber} value={item.slideNumber}>{item.slideNumber}. {item.headline}</option>)}
      </select>
    </label>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={disabled || busy} onClick={() => void run("png")}>{t("creatorMedia.cardNews.png")}</button>
      <button type="button" className={BUTTON} disabled={disabled || busy} onClick={() => void run("zip")}>{t("creatorMedia.cardNews.zip")}</button>
      {busy ? <button type="button" className={BUTTON} onClick={() => {
        epoch.current += 1; operation.current?.abort(); operation.current = null; setBusy(false); setStatusKey("creatorMedia.cardNews.cancelled");
      }}>{t("creatorMedia.cardNews.cancel")}</button> : null}
    </div>
    {busy ? <p role="status" className="text-sm text-fg-2">{t("creatorMedia.cardNews.working")} {progress} / {total}</p> : null}
    {errorKey ? <p role="alert" className="text-sm leading-6">{t(errorKey)}</p> : null}
    {statusKey ? <p role="status" className="text-sm leading-6 text-fg-2">{t(statusKey)}</p> : null}
    {preview ? <figure className="min-w-0 space-y-2">
      <img src={preview.url} alt={t("creatorMedia.cardNews.preview")} width={pack.preset.width} height={pack.preset.height}
        className="mx-auto h-auto w-full max-w-sm rounded-xl border border-line" />
      {preview.truncated ? <figcaption className="text-sm leading-6 text-fg-2">{t("creatorMedia.cardNews.truncated")}</figcaption> : null}
    </figure> : null}
  </section>;
}
